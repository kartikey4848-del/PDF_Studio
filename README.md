# PDF Studio

A full-stack, responsive browser-based PDF editing platform built with **Next.js (App Router, TypeScript, PDF.js, Fabric.js, Zustand)** and **FastAPI (PyMuPDF, Pillow, Tesseract OCR, SQLAlchemy, Alembic, Celery)**.

## Architecture Highlights

- **Immutable Originals**: Uploaded PDFs are stored untouched (`originals/{user_id}/{doc_id}/original.pdf`). Edits are persisted as structured `document_elements` and `editing_operations`, and applied onto a fresh copy during export (`document_versions`).
- **3-Layer Editing Engine**:
  1. **Layer 1 (PDF.js)**: High-DPI, lazy-loaded original PDF rendering with thumbnails and zoom.
  2. **Layer 2 (Extraction / OCR)**: PyMuPDF text/font/coordinate extraction and Tesseract OCR for scanned pages, mapped between PDF points and screen coordinates.
  3. **Layer 3 (Fabric.js)**: Interactive editing canvas for new text, logos/images (PNG, JPEG, sanitized SVG), shapes, borders, signatures, and full undo/redo command history.
- **Transactional Export Pipeline**: Applies PyMuPDF redactions (`PDF_REDACT_IMAGE_NONE`), background-cover fallback for scanned/OCR regions, replacement/new text, vector/raster logos, and shapes, then reopens the output PDF to verify structural integrity before returning a versioned download.

## Project Structure

```text
PDF_Studio/
├── frontend/          # Next.js App Router, Tailwind CSS, Zustand, PDF.js, Fabric.js
├── backend/           # FastAPI, PyMuPDF, SQLAlchemy, Alembic, Celery, Tesseract OCR
├── infrastructure/    # Dockerfiles & docker-compose.yml
└── docs/              # Architecture, API reference, and development guide
```

## Quick Start (Docker Compose)

```bash
cp .env.example .env
docker compose --env-file .env -f infrastructure/docker-compose.yml up --build
```

- Frontend: `http://localhost:3000`
- Backend API Docs: `http://localhost:8000/docs`

## Local Development

### Backend
```bash
cd backend
.\.venv\Scripts\activate   # or: source .venv/bin/activate
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

### Frontend
```bash
cd frontend
npm run dev
```

## Automated Tests

```bash
# Backend (12 tests: auth, upload/security, extraction, editing/SVG, export, OCR, scenarios)
cd backend
.\.venv\Scripts\pytest.exe -v

# Frontend (5 unit tests + production Next.js build)
cd frontend
npm test
npm run build
```
