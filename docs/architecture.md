# PDF Studio — Architecture

## 1. System Overview

PDF Studio separates document storage, structural analysis, interactive browser editing, and PDF export into decoupled layers:

```text
USER BROWSER (Next.js + PDF.js + Fabric.js + Zustand)
        │
        ▼  REST / JSON / Multipart (JWT Auth)
FASTAPI BACKEND
  ├── Auth & Ownership Verification
  ├── PDF Inspection & Extraction (PyMuPDF)
  ├── OCR Pipeline (Tesseract / pytesseract)
  ├── Image & SVG Sanitization (Pillow / defusedxml)
  ├── Export Engine (PyMuPDF Redaction + Insertion)
  ├── Storage Abstraction (Local FS / S3 / R2)
  └── Async Workers (Celery + Redis)
        │
        ▼
POSTGRESQL + OBJECT STORAGE
```

## 2. Core Data Separation Principle

1. **Original PDF (`documents.original_storage_key`)**: Immutable after upload. Never overwritten by editing operations.
2. **Internal Document Representation (`document_pages`, `document_elements`)**: Normalized page dimensions, rotation, and extracted/inserted elements using stable IDs and PDF point coordinates `[x0, y0, x1, y1]`.
3. **Editing Operations (`editing_operations`)**: Append-only audit trail of user actions (`REPLACE_TEXT`, `ADD_TEXT`, `MOVE_ELEMENT`, `ADD_IMAGE`, etc.) synchronized with the frontend Zustand command stack.

## 3. Three-Layer Editing Canvas

1. **Layer 1 — PDF.js Base Canvas**: Renders the immutable PDF page at `scale * devicePixelRatio` without duplicating interactive objects.
2. **Layer 2 — Extracted Text Hit-Targets**: Coordinate-transformed bounding boxes from PyMuPDF/OCR so users can click any existing text span or block to inspect and replace it.
3. **Layer 3 — Fabric.js Interactive Canvas**: Manages newly added text boxes, images/logos, shapes, signatures, and replacement previews (with background mask + new text preview), supporting drag, resize, rotate, z-order, copy/paste, and undo/redo.

## 4. Coordinate Transformation

PyMuPDF returns coordinates in PDF points (`72 DPI`, top-left origin in `page.get_text("dict")` when using PyMuPDF's standard unrotated/derotated page rect, or `page.rect` dimensions). The frontend converts PDF points `(x0, y0, x1, y1)` to canvas CSS pixels via:

- `px = pt * renderScale`
- Accounting for `page.rotation` (`0`, `90`, `180`, `270`) and viewport transform matrices.

## 5. Security & Untrusted Input Handling

- Uploaded PDFs are validated via magic bytes (`%PDF-`), MIME type, size limit, and `fitz.open` parsing.
- Uploaded SVGs are sanitized to strip `<script>`, event handlers (`on*`), and external entity references (`defusedxml`).
- Every document, page, element, asset, and export route verifies `document.user_id == current_user.id`.
- Storage keys are server-generated UUID paths; user filenames are sanitized for display only.
