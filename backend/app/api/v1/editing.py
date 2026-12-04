import io
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.v1.documents import get_owned_document
from app.api.v1.processing import build_document_structure
from app.core.config import get_settings
from app.core.database import get_db
from app.models.asset import Asset
from app.models.document_element import DocumentElement
from app.models.document_page import DocumentPage
from app.models.editing_operation import EditingOperation
from app.models.user import User
from app.schemas.editing import (
    AssetRead,
    BatchOperationsRequest,
    BatchOperationsResponse,
    ElementPatchRequest,
    PageActionRequest,
)
from app.schemas.structure import DocumentStructureRead, StructureElementRead
from app.services.images.validator import (
    ImageValidationError,
    validate_and_process_image,
)
from app.services.storage import get_storage_backend


router = APIRouter(prefix="/documents", tags=["editing"])


def _element_to_schema(el: DocumentElement, page_number: int) -> StructureElementRead:
    return StructureElementRead(
        id=el.id,
        page_id=el.page_id,
        page_number=page_number,
        element_type=el.element_type,
        source_type=el.source_type,
        content=el.current_content,
        bbox=el.bounding_box,
        original_metadata=el.original_metadata,
        properties=el.properties or {},
        z_index=el.z_index,
        editable=bool((el.original_metadata or {}).get("editable", True)),
    )


@router.patch("/{document_id}/elements/{element_id}", response_model=StructureElementRead)
def patch_element(
    document_id: str,
    element_id: str,
    payload: ElementPatchRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db)
    el = db.scalar(
        select(DocumentElement).where(
            DocumentElement.id == element_id,
            DocumentElement.document_id == doc.id,
        )
    )
    if el is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Element not found")

    if payload.content is not None:
        el.current_content = payload.content
    if payload.bbox is not None:
        el.bounding_box = [round(float(v), 2) for v in payload.bbox]
    if payload.properties is not None:
        merged_props = dict(el.properties or {})
        merged_props.update(payload.properties)
        el.properties = merged_props
    if payload.z_index is not None:
        el.z_index = payload.z_index
    if payload.is_deleted is not None:
        el.is_deleted = payload.is_deleted

    db.add(
        EditingOperation(
            document_id=doc.id,
            operation_type="PATCH_ELEMENT",
            element_id=el.id,
            operation_data=payload.model_dump(exclude_none=True),
        )
    )
    db.commit()
    db.refresh(el)
    page = db.get(DocumentPage, el.page_id)
    return _element_to_schema(el, page.page_number if page else 1)


@router.post("/{document_id}/operations", response_model=BatchOperationsResponse)
def apply_operations(
    document_id: str,
    payload: BatchOperationsRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db, with_pages=True)
    pages_by_num = {p.page_number: p for p in doc.pages}
    touched_ids: list[str] = []

    for op in payload.operations:
        page = pages_by_num.get(op.page_number)
        if page is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Page {op.page_number} does not exist in this document",
            )

        el = None
        if op.element_id:
            el = db.scalar(
                select(DocumentElement).where(
                    DocumentElement.id == op.element_id,
                    DocumentElement.document_id == doc.id,
                )
            )

        if op.operation_type.startswith("ADD_") or el is None:
            el_id = op.element_id or str(uuid.uuid4())
            el = DocumentElement(
                id=el_id,
                document_id=doc.id,
                page_id=page.id,
                element_type=op.element_type or "text",
                source_type=op.source_type or "user_created",
                original_metadata=op.original_metadata,
                current_content=op.content,
                bounding_box=[round(float(v), 2) for v in (op.bbox or [72, 72, 272, 112])],
                properties=op.properties or {},
                z_index=op.z_index if op.z_index is not None else 100,
                is_deleted=bool(op.is_deleted) if op.is_deleted is not None else False,
            )
            db.add(el)
        else:
            if op.page_number and el.page_id != page.id:
                el.page_id = page.id
            if op.content is not None:
                el.current_content = op.content
            if op.bbox is not None:
                el.bounding_box = [round(float(v), 2) for v in op.bbox]
            if op.original_metadata is not None:
                el.original_metadata = op.original_metadata
            if op.properties is not None:
                merged_props = dict(el.properties or {})
                merged_props.update(op.properties)
                el.properties = merged_props
            if op.z_index is not None:
                el.z_index = op.z_index
            if op.is_deleted is not None:
                el.is_deleted = op.is_deleted
            elif op.operation_type == "DELETE_ELEMENT":
                el.is_deleted = True

        db.add(
            EditingOperation(
                document_id=doc.id,
                operation_type=op.operation_type,
                element_id=el.id,
                operation_data={
                    "page_number": op.page_number,
                    "content": op.content,
                    "bbox": op.bbox,
                    "properties": op.properties,
                    "is_deleted": op.is_deleted,
                    **op.operation_data,
                },
            )
        )
        touched_ids.append(el.id)

    db.commit()
    return BatchOperationsResponse(applied_count=len(touched_ids), element_ids=touched_ids)


@router.post("/{document_id}/pages/manage", response_model=DocumentStructureRead)
def manage_pages(
    document_id: str,
    payload: PageActionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db, with_pages=True)
    pages = sorted(doc.pages, key=lambda p: p.page_number)

    if payload.action == "add_blank":
        ref_page = pages[-1] if pages else None
        new_num = len(pages) + 1
        new_page = DocumentPage(
            document_id=doc.id,
            page_number=new_num,
            width=ref_page.width if ref_page else 595.0,
            height=ref_page.height if ref_page else 842.0,
            rotation=0,
            is_scanned=False,
        )
        db.add(new_page)
        doc.page_count = new_num
        db.add(
            EditingOperation(
                document_id=doc.id,
                operation_type="PAGE_ADD_BLANK",
                operation_data={"page_number": new_num, "width": new_page.width, "height": new_page.height},
            )
        )

    elif payload.action == "duplicate":
        target_num = payload.page_number or 1
        source_page = next((p for p in pages if p.page_number == target_num), None)
        if source_page is None:
            raise HTTPException(status_code=404, detail="Source page not found")

        # Shift subsequent page numbers up by 1
        for p in sorted(pages, key=lambda x: x.page_number, reverse=True):
            if p.page_number > target_num:
                p.page_number += 1

        db.flush()
        dup_page = DocumentPage(
            document_id=doc.id,
            page_number=target_num + 1,
            width=source_page.width,
            height=source_page.height,
            rotation=source_page.rotation,
            thumbnail_storage_key=source_page.thumbnail_storage_key,
            is_scanned=source_page.is_scanned,
        )
        db.add(dup_page)
        db.flush()

        # Clone active elements onto duplicated page
        source_elements = db.scalars(
            select(DocumentElement).where(
                DocumentElement.page_id == source_page.id,
                DocumentElement.is_deleted.is_(False),
            )
        ).all()
        for el in source_elements:
            db.add(
                DocumentElement(
                    document_id=doc.id,
                    page_id=dup_page.id,
                    element_type=el.element_type,
                    source_type=el.source_type,
                    original_metadata=el.original_metadata,
                    current_content=el.current_content,
                    bounding_box=list(el.bounding_box),
                    properties=dict(el.properties or {}),
                    z_index=el.z_index,
                    is_deleted=False,
                )
            )
        doc.page_count = len(pages) + 1
        db.add(
            EditingOperation(
                document_id=doc.id,
                operation_type="PAGE_DUPLICATE",
                operation_data={"source_page": target_num, "new_page": target_num + 1},
            )
        )

    elif payload.action == "delete":
        if len(pages) <= 1:
            raise HTTPException(status_code=400, detail="Cannot delete the only remaining page.")
        target_num = payload.page_number or 1
        target_page = next((p for p in pages if p.page_number == target_num), None)
        if target_page is None:
            raise HTTPException(status_code=404, detail="Target page not found")

        db.delete(target_page)
        db.flush()
        remaining = sorted([p for p in pages if p.id != target_page.id], key=lambda p: p.page_number)
        for idx, p in enumerate(remaining, start=1):
            p.page_number = idx
        doc.page_count = len(remaining)
        db.add(
            EditingOperation(
                document_id=doc.id,
                operation_type="PAGE_DELETE",
                operation_data={"deleted_page": target_num},
            )
        )

    elif payload.action == "reorder":
        order = payload.new_order or []
        if sorted(order) != [p.page_number for p in pages]:
            raise HTTPException(
                status_code=400,
                detail="new_order must contain a valid permutation of existing page numbers.",
            )
        page_map = {p.page_number: p for p in pages}
        # Avoid unique constraint collision during permutation
        for idx, orig_num in enumerate(order, start=1):
            page_map[orig_num].page_number = 10000 + idx
        db.flush()
        for idx, orig_num in enumerate(order, start=1):
            page_map[orig_num].page_number = idx
        db.add(
            EditingOperation(
                document_id=doc.id,
                operation_type="PAGE_REORDER",
                operation_data={"new_order": order},
            )
        )

    db.commit()
    return build_document_structure(doc, db)


@router.post("/{document_id}/assets", response_model=AssetRead, status_code=status.HTTP_201_CREATED)
async def upload_asset(
    document_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db)
    settings = get_settings()
    max_bytes = settings.MAX_IMAGE_UPLOAD_SIZE_MB * 1024 * 1024
    raw_bytes = await file.read(max_bytes + 1)

    try:
        validated = validate_and_process_image(
            raw_bytes=raw_bytes,
            filename=file.filename,
            content_type=file.content_type,
            max_size_bytes=max_bytes,
        )
    except ImageValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    asset_id = str(uuid.uuid4())
    storage_key = f"assets/{current_user.id}/{doc.id}/{asset_id}_{validated.filename}"
    storage = get_storage_backend()
    storage.save_bytes(storage_key, validated.data, content_type=validated.mime_type)

    asset = Asset(
        id=asset_id,
        document_id=doc.id,
        user_id=current_user.id,
        storage_key=storage_key,
        filename=validated.filename,
        mime_type=validated.mime_type,
        file_size=len(validated.data),
        width=validated.width,
        height=validated.height,
    )
    db.add(asset)
    db.commit()
    db.refresh(asset)
    return AssetRead.model_validate(asset)


@router.get("/{document_id}/assets", response_model=list[AssetRead])
def list_assets(
    document_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db)
    assets = db.scalars(
        select(Asset)
        .where(Asset.document_id == doc.id)
        .order_by(Asset.created_at.desc())
    ).all()
    return [AssetRead.model_validate(a) for a in assets]


@router.get("/{document_id}/assets/{asset_id}/file")
def download_asset_file(
    document_id: str,
    asset_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db)
    asset = db.scalar(
        select(Asset).where(Asset.id == asset_id, Asset.document_id == doc.id)
    )
    if asset is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found")

    storage = get_storage_backend()
    data = storage.read_bytes(asset.storage_key)
    return StreamingResponse(
        io.BytesIO(data),
        media_type=asset.mime_type,
        headers={"Cache-Control": "private, max-age=300"},
    )


@router.delete("/{document_id}/assets/{asset_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_asset(
    document_id: str,
    asset_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db)
    asset = db.scalar(
        select(Asset).where(Asset.id == asset_id, Asset.document_id == doc.id)
    )
    if asset is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found")

    storage = get_storage_backend()
    storage.delete_object(asset.storage_key)
    db.delete(asset)
    db.commit()
