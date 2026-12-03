import io
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.core.rate_limit import rate_limit_uploads
from app.models.document import Document
from app.models.document_page import DocumentPage
from app.models.user import User
from app.schemas.document import (
    DocumentDetailRead,
    DocumentListResponse,
    DocumentPageRead,
    DocumentRead,
    DocumentRenameRequest,
)
from app.services.pdf.inspector import (
    PDFValidationError,
    inspect_pdf_bytes,
    sanitize_filename,
)
from app.services.storage import get_storage_backend


router = APIRouter(prefix="/documents", tags=["documents"])

ALLOWED_PDF_MIME_TYPES = {
    "application/pdf",
    "application/x-pdf",
    "application/octet-stream",
}


def get_owned_document(
    document_id: str,
    user: User,
    db: Session,
    with_pages: bool = False,
) -> Document:
    stmt = select(Document).where(Document.id == document_id)
    if with_pages:
        stmt = stmt.options(selectinload(Document.pages))
    doc = db.scalar(stmt)
    if doc is None or doc.user_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found",
        )
    return doc


def _to_document_detail(doc: Document) -> DocumentDetailRead:
    pages = [
        DocumentPageRead(
            id=p.id,
            page_number=p.page_number,
            width=p.width,
            height=p.height,
            rotation=p.rotation,
            is_scanned=p.is_scanned,
            has_thumbnail=bool(p.thumbnail_storage_key),
        )
        for p in sorted(doc.pages, key=lambda x: x.page_number)
    ]
    base = DocumentRead.model_validate(doc)
    return DocumentDetailRead(**base.model_dump(), pages=pages)


@router.post(
    "/upload",
    response_model=DocumentDetailRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit_uploads)],
)
async def upload_document(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    if file.content_type and file.content_type.lower() not in ALLOWED_PDF_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only PDF files are supported.",
        )

    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    raw_bytes = await file.read(max_bytes + 1)
    if len(raw_bytes) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum allowed size of {settings.MAX_UPLOAD_SIZE_MB} MB.",
        )

    try:
        inspection = inspect_pdf_bytes(
            data=raw_bytes,
            max_size_bytes=max_bytes,
            max_pages=settings.MAX_PDF_PAGES,
        )
    except PDFValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    storage = get_storage_backend()
    doc_id = str(uuid.uuid4())
    safe_name = sanitize_filename(file.filename)
    original_key = f"originals/{current_user.id}/{doc_id}/original.pdf"

    storage.save_bytes(original_key, raw_bytes, content_type="application/pdf")

    document = Document(
        id=doc_id,
        user_id=current_user.id,
        original_filename=safe_name,
        original_storage_key=original_key,
        status="uploaded",
        page_count=inspection.page_count,
        file_size=len(raw_bytes),
        is_encrypted=inspection.is_encrypted,
        has_digital_signature=inspection.has_digital_signature,
    )
    db.add(document)

    for page_info in inspection.pages:
        thumb_key = f"thumbnails/{current_user.id}/{doc_id}/page_{page_info.page_number}.png"
        storage.save_bytes(thumb_key, page_info.thumbnail_png, content_type="image/png")
        db.add(
            DocumentPage(
                document_id=doc_id,
                page_number=page_info.page_number,
                width=page_info.width,
                height=page_info.height,
                rotation=page_info.rotation,
                thumbnail_storage_key=thumb_key,
                is_scanned=False,
            )
        )

    db.commit()
    loaded = get_owned_document(doc_id, current_user, db, with_pages=True)
    return _to_document_detail(loaded)


@router.get("", response_model=DocumentListResponse)
def list_documents(
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
    search: str = Query(default="", max_length=120),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    base_filter = [Document.user_id == current_user.id]
    if search.strip():
        base_filter.append(Document.original_filename.ilike(f"%{search.strip()}%"))

    total = db.scalar(select(func.count()).select_from(Document).where(*base_filter)) or 0
    rows = db.scalars(
        select(Document)
        .where(*base_filter)
        .order_by(Document.updated_at.desc())
        .offset(skip)
        .limit(limit)
    ).all()

    return DocumentListResponse(
        items=[DocumentRead.model_validate(row) for row in rows],
        total=total,
        skip=skip,
        limit=limit,
    )


@router.get("/{document_id}", response_model=DocumentDetailRead)
def get_document(
    document_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db, with_pages=True)
    return _to_document_detail(doc)


@router.patch("/{document_id}", response_model=DocumentRead)
def rename_document(
    document_id: str,
    payload: DocumentRenameRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db)
    doc.original_filename = sanitize_filename(payload.original_filename)
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return DocumentRead.model_validate(doc)


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(
    document_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db, with_pages=True)
    storage = get_storage_backend()

    keys_to_delete = [doc.original_storage_key]
    for page in doc.pages:
        if page.thumbnail_storage_key:
            keys_to_delete.append(page.thumbnail_storage_key)
    for asset in doc.assets:
        keys_to_delete.append(asset.storage_key)
    for version in doc.versions:
        keys_to_delete.append(version.storage_key)

    db.delete(doc)
    db.commit()

    for key in keys_to_delete:
        try:
            storage.delete_object(key)
        except Exception:
            pass


@router.get("/{document_id}/file")
def download_original_pdf(
    document_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db)
    storage = get_storage_backend()
    try:
        pdf_bytes = storage.read_bytes(doc.original_storage_key)
    except FileNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Original PDF file not found in storage",
        )

    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'inline; filename="{doc.original_filename}"',
            "Cache-Control": "private, max-age=300",
        },
    )


@router.get("/{document_id}/pages/{page_number}/thumbnail")
def get_page_thumbnail(
    document_id: str,
    page_number: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db, with_pages=True)
    page = next((p for p in doc.pages if p.page_number == page_number), None)
    if page is None or not page.thumbnail_storage_key:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Thumbnail not found")

    storage = get_storage_backend()
    try:
        png_bytes = storage.read_bytes(page.thumbnail_storage_key)
    except FileNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Thumbnail file missing")

    return StreamingResponse(
        io.BytesIO(png_bytes),
        media_type="image/png",
        headers={"Cache-Control": "private, max-age=300"},
    )
