from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user
from app.api.v1.documents import get_owned_document
from app.core.config import get_settings
from app.core.database import get_db
from app.models.document import Document
from app.models.document_element import DocumentElement
from app.models.document_page import DocumentPage
from app.models.user import User
from app.schemas.structure import (
    DocumentStructureRead,
    ProcessingStatusRead,
    StructureElementRead,
    StructurePageRead,
)
from app.services.extraction.pdf_extractor import extract_document_structure
from app.services.ocr.ocr_engine import find_tesseract_binary, run_ocr_on_pdf_pages
from app.services.storage import get_storage_backend


router = APIRouter(prefix="/documents", tags=["processing"])


def run_document_extraction(document: Document, db: Session, force: bool = False) -> Document:
    existing_elements_count = db.scalar(
        select(func.count())
        .select_from(DocumentElement)
        .where(DocumentElement.document_id == document.id)
    ) or 0

    if existing_elements_count > 0 and not force and document.status == "ready":
        return document

    storage = get_storage_backend()
    pdf_bytes = storage.read_bytes(document.original_storage_key)

    if force:
        db.execute(
            delete(DocumentElement).where(
                DocumentElement.document_id == document.id,
                DocumentElement.source_type.in_(["original", "ocr"]),
            )
        )
        db.flush()

    pages_by_num = {
        p.page_number: p
        for p in db.scalars(
            select(DocumentPage).where(DocumentPage.document_id == document.id)
        ).all()
    }

    extracted_pages = extract_document_structure(pdf_bytes)
    for ext_page in extracted_pages:
        page_row = pages_by_num.get(ext_page.page_number)
        if page_row is None:
            page_row = DocumentPage(
                document_id=document.id,
                page_number=ext_page.page_number,
                width=ext_page.width,
                height=ext_page.height,
                rotation=ext_page.rotation,
                is_scanned=ext_page.is_scanned,
            )
            db.add(page_row)
            db.flush()
            pages_by_num[ext_page.page_number] = page_row
        else:
            page_row.width = ext_page.width
            page_row.height = ext_page.height
            page_row.rotation = ext_page.rotation
            page_row.is_scanned = ext_page.is_scanned

        for z_idx, elem in enumerate(ext_page.elements):
            db.add(
                DocumentElement(
                    document_id=document.id,
                    page_id=page_row.id,
                    element_type=elem.element_type,
                    source_type=elem.source_type,
                    original_metadata=elem.original_metadata,
                    current_content=elem.content,
                    bounding_box=elem.bbox,
                    properties=elem.properties,
                    z_index=z_idx,
                    is_deleted=False,
                )
            )

    document.status = "ready"
    document.error_message = None
    db.add(document)
    db.commit()
    db.refresh(document)
    return document


def build_document_structure(document: Document, db: Session) -> DocumentStructureRead:
    pages = db.scalars(
        select(DocumentPage)
        .where(DocumentPage.document_id == document.id)
        .options(selectinload(DocumentPage.elements))
        .order_by(DocumentPage.page_number)
    ).all()

    structured_pages = []
    for page in pages:
        elems = [
            StructureElementRead(
                id=el.id,
                page_id=page.id,
                page_number=page.page_number,
                element_type=el.element_type,
                source_type=el.source_type,
                content=el.current_content,
                bbox=el.bounding_box,
                original_metadata=el.original_metadata,
                properties=el.properties or {},
                z_index=el.z_index,
                editable=bool(
                    (el.original_metadata or {}).get("editable", True)
                ),
            )
            for el in sorted(page.elements, key=lambda x: x.z_index)
            if not el.is_deleted
        ]
        structured_pages.append(
            StructurePageRead(
                id=page.id,
                page_number=page.page_number,
                width=page.width,
                height=page.height,
                rotation=page.rotation,
                is_scanned=page.is_scanned,
                elements=elems,
            )
        )

    return DocumentStructureRead(
        document_id=document.id,
        version=max(len(document.versions), 1),
        status=document.status,
        page_count=document.page_count,
        is_encrypted=document.is_encrypted,
        has_digital_signature=document.has_digital_signature,
        ocr_applied=document.ocr_applied,
        pages=structured_pages,
    )


@router.post("/{document_id}/analyze", response_model=DocumentStructureRead)
def analyze_document(
    document_id: str,
    force: bool = Query(default=False),
    async_job: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    doc = get_owned_document(document_id, current_user, db, with_pages=True)
    if (async_job or doc.page_count > settings.SYNC_ANALYSIS_MAX_PAGES) and settings.ENVIRONMENT != "test":
        try:
            from app.workers.tasks import analyze_document_task

            doc.status = "processing"
            db.add(doc)
            db.commit()
            analyze_document_task.delay(doc.id, force=force)
            return build_document_structure(doc, db)
        except Exception:
            # Fallback to synchronous analysis when Celery/Redis broker is offline
            pass

    try:
        run_document_extraction(doc, db, force=force)
    except FileNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Original PDF file missing from storage",
        )
    return build_document_structure(doc, db)


@router.get("/{document_id}/processing-status", response_model=ProcessingStatusRead)
def get_processing_status(
    document_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db, with_pages=True)
    element_count = db.scalar(
        select(func.count())
        .select_from(DocumentElement)
        .where(
            DocumentElement.document_id == doc.id,
            DocumentElement.is_deleted.is_(False),
        )
    ) or 0
    scanned_pages = sum(1 for p in doc.pages if p.is_scanned)
    return ProcessingStatusRead(
        document_id=doc.id,
        status=doc.status,
        page_count=doc.page_count,
        scanned_pages=scanned_pages,
        element_count=element_count,
        ocr_applied=doc.ocr_applied,
        ocr_available=find_tesseract_binary() is not None,
        error_message=doc.error_message,
    )


@router.post("/{document_id}/ocr", response_model=DocumentStructureRead)
def run_document_ocr(
    document_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db, with_pages=True)
    if doc.status == "uploaded":
        run_document_extraction(doc, db)
        db.refresh(doc)

    scanned_pages = [p for p in doc.pages if p.is_scanned]
    if not scanned_pages:
        return build_document_structure(doc, db)

    storage = get_storage_backend()
    pdf_bytes = storage.read_bytes(doc.original_storage_key)

    try:
        ocr_results = run_ocr_on_pdf_pages(
            pdf_bytes, [p.page_number for p in scanned_pages]
        )
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        )

    pages_by_num = {p.page_number: p for p in doc.pages}
    # Clear prior OCR elements before inserting fresh ones
    db.execute(
        delete(DocumentElement).where(
            DocumentElement.document_id == doc.id,
            DocumentElement.source_type == "ocr",
        )
    )
    db.flush()

    for page_res in ocr_results:
        page_row = pages_by_num.get(page_res.page_number)
        if not page_row:
            continue
        for idx, elem in enumerate(page_res.elements, start=50):
            db.add(
                DocumentElement(
                    document_id=doc.id,
                    page_id=page_row.id,
                    element_type=elem.element_type,
                    source_type=elem.source_type,
                    original_metadata=elem.original_metadata,
                    current_content=elem.content,
                    bounding_box=elem.bbox,
                    properties=elem.properties,
                    z_index=idx,
                    is_deleted=False,
                )
            )

    doc.ocr_applied = True
    doc.status = "ready"
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return build_document_structure(doc, db)


@router.get("/{document_id}/structure", response_model=DocumentStructureRead)
def get_document_structure(
    document_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db, with_pages=True)
    if doc.status == "uploaded":
        run_document_extraction(doc, db)
    return build_document_structure(doc, db)


@router.get("/{document_id}/pages")
def list_document_pages(
    document_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db, with_pages=True)
    return [
        {
            "id": p.id,
            "page_number": p.page_number,
            "width": p.width,
            "height": p.height,
            "rotation": p.rotation,
            "is_scanned": p.is_scanned,
        }
        for p in sorted(doc.pages, key=lambda x: x.page_number)
    ]


@router.get("/{document_id}/elements", response_model=list[StructureElementRead])
def list_document_elements(
    document_id: str,
    page_number: int | None = Query(default=None, ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db)
    structure = build_document_structure(doc, db)
    result: list[StructureElementRead] = []
    for page in structure.pages:
        if page_number is not None and page.page_number != page_number:
            continue
        result.extend(page.elements)
    return result
