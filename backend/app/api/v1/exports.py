import io
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.v1.documents import get_owned_document
from app.core.database import get_db
from app.models.asset import Asset
from app.models.document import Document
from app.models.document_element import DocumentElement
from app.models.document_page import DocumentPage
from app.models.document_version import DocumentVersion
from app.models.editing_operation import EditingOperation
from app.models.user import User
from app.schemas.export import ExportRead
from app.services.editing.pdf_exporter import PDFExportError, export_modified_pdf
from app.services.storage import get_storage_backend


router = APIRouter(tags=["exports"])


def _get_owned_export(export_id: str, user: User, db: Session) -> tuple[DocumentVersion, Document]:
    version = db.get(DocumentVersion, export_id)
    if version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Export not found")
    doc = db.get(Document, version.document_id)
    if doc is None or doc.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Export not found")
    return version, doc


@router.post(
    "/documents/{document_id}/export",
    response_model=ExportRead,
    status_code=status.HTTP_201_CREATED,
)
def export_document(
    document_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db)
    pages = db.scalars(
        select(DocumentPage)
        .where(DocumentPage.document_id == doc.id)
        .order_by(DocumentPage.page_number)
    ).all()
    elements = db.scalars(
        select(DocumentElement).where(DocumentElement.document_id == doc.id)
    ).all()
    operations = db.scalars(
        select(EditingOperation)
        .where(EditingOperation.document_id == doc.id)
        .order_by(EditingOperation.created_at)
    ).all()
    assets = db.scalars(select(Asset).where(Asset.document_id == doc.id)).all()
    assets_by_id = {a.id: a for a in assets}

    storage = get_storage_backend()
    try:
        result = export_modified_pdf(
            document=doc,
            pages=list(pages),
            elements=list(elements),
            operations=list(operations),
            assets_by_id=assets_by_id,
            storage=storage,
        )
    except PDFExportError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        )

    max_ver = db.scalar(
        select(func.max(DocumentVersion.version_number)).where(
            DocumentVersion.document_id == doc.id
        )
    ) or 0
    next_ver = max_ver + 1

    export_id = str(uuid.uuid4())
    storage_key = f"exports/{current_user.id}/{doc.id}/v{next_ver}_{export_id}.pdf"
    storage.save_bytes(storage_key, result.pdf_bytes, content_type="application/pdf")

    version = DocumentVersion(
        id=export_id,
        document_id=doc.id,
        version_number=next_ver,
        storage_key=storage_key,
        file_size=len(result.pdf_bytes),
        status="completed",
    )
    db.add(version)
    db.commit()
    db.refresh(version)

    return ExportRead(
        id=version.id,
        document_id=version.document_id,
        version_number=version.version_number,
        file_size=version.file_size,
        status=version.status,
        created_at=version.created_at,
        warnings=result.warnings,
    )


@router.get("/documents/{document_id}/versions", response_model=list[ExportRead])
def list_document_versions(
    document_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = get_owned_document(document_id, current_user, db)
    versions = db.scalars(
        select(DocumentVersion)
        .where(DocumentVersion.document_id == doc.id)
        .order_by(DocumentVersion.version_number.desc())
    ).all()
    return [ExportRead.model_validate(v) for v in versions]


@router.get("/exports/{export_id}", response_model=ExportRead)
def get_export(
    export_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    version, _ = _get_owned_export(export_id, current_user, db)
    return ExportRead.model_validate(version)


@router.get("/exports/{export_id}/download")
def download_export(
    export_id: str,
    inline: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    version, doc = _get_owned_export(export_id, current_user, db)
    storage = get_storage_backend()
    try:
        pdf_bytes = storage.read_bytes(version.storage_key)
    except FileNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Exported PDF file not found in storage",
        )

    disposition = "inline" if inline else "attachment"
    out_name = doc.original_filename.replace(".pdf", f"_v{version.version_number}.pdf")
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'{disposition}; filename="{out_name}"',
            "Cache-Control": "private, max-age=300",
        },
    )
