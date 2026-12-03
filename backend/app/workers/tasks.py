from app.core.database import SessionLocal
from app.models.document import Document
from app.workers.celery_app import celery_app


@celery_app.task(name="pdf_studio.analyze_document")
def analyze_document_task(document_id: str, force: bool = False) -> str:
    from app.api.v1.processing import run_document_extraction

    db = SessionLocal()
    try:
        doc = db.get(Document, document_id)
        if doc is None:
            return "not_found"
        try:
            run_document_extraction(doc, db, force=force)
            return "ready"
        except Exception as exc:
            doc.status = "failed"
            doc.error_message = str(exc)
            db.add(doc)
            db.commit()
            return "failed"
    finally:
        db.close()
