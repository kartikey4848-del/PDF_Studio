from dataclasses import dataclass
from pathlib import Path
import re
from typing import List

import fitz


class PDFValidationError(ValueError):
    """Raised when an uploaded file fails PDF validation or exceeds limits."""


@dataclass
class InspectedPage:
    page_number: int
    width: float
    height: float
    rotation: int
    thumbnail_png: bytes


@dataclass
class PDFInspectionResult:
    page_count: int
    is_encrypted: bool
    has_digital_signature: bool
    pages: List[InspectedPage]


def sanitize_filename(filename: str | None) -> str:
    base = Path(filename or "document.pdf").name
    cleaned = re.sub(r"[^A-Za-z0-9._ -]+", "_", base).strip()
    if not cleaned:
        cleaned = "document.pdf"
    if not cleaned.lower().endswith(".pdf"):
        cleaned = f"{cleaned}.pdf"
    return cleaned[:200]


def render_page_thumbnail(page: fitz.Page, target_width: int = 280) -> bytes:
    rect = page.rect
    scale = target_width / max(rect.width, 1.0)
    scale = min(max(scale, 0.15), 2.0)
    pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
    return pix.tobytes("png")


def inspect_pdf_bytes(
    data: bytes,
    max_size_bytes: int,
    max_pages: int,
) -> PDFInspectionResult:
    if not data:
        raise PDFValidationError("Uploaded file is empty.")
    if len(data) > max_size_bytes:
        raise PDFValidationError(
            f"File exceeds maximum allowed size of {max_size_bytes // (1024 * 1024)} MB."
        )
    if b"%PDF-" not in data[:1024]:
        raise PDFValidationError("Invalid PDF file: missing %PDF- header.")

    try:
        doc = fitz.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise PDFValidationError("Malformed or unreadable PDF document.") from exc

    try:
        if doc.needs_pass:
            raise PDFValidationError(
                "This PDF is password-protected. Please unlock it before uploading."
            )

        page_count = doc.page_count
        if page_count <= 0:
            raise PDFValidationError("PDF contains zero pages.")
        if page_count > max_pages:
            raise PDFValidationError(
                f"PDF has {page_count} pages, exceeding the limit of {max_pages} pages."
            )

        has_signature = False
        pages: List[InspectedPage] = []

        for idx in range(page_count):
            page = doc[idx]
            if not has_signature:
                for widget in page.widgets() or []:
                    if widget.field_type == fitz.PDF_WIDGET_TYPE_SIGNATURE:
                        has_signature = True
                        break

            rect = page.rect
            thumb_bytes = render_page_thumbnail(page)
            pages.append(
                InspectedPage(
                    page_number=idx + 1,
                    width=float(rect.width),
                    height=float(rect.height),
                    rotation=int(page.rotation),
                    thumbnail_png=thumb_bytes,
                )
            )

        if not has_signature and b"/ByteRange" in data and b"/Sig" in data:
            has_signature = True

        return PDFInspectionResult(
            page_count=page_count,
            is_encrypted=bool(doc.is_encrypted),
            has_digital_signature=has_signature,
            pages=pages,
        )
    finally:
        doc.close()
