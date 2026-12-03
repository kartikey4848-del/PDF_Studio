# PDF Studio — Development Guide

## Prerequisites

- **Node.js** 20+ (tested on v22.19.0)
- **Python** 3.12+ (tested on 3.13.3)
- **PostgreSQL** 16+ (or Docker Compose; SQLite fallback supported via `DATABASE_URL` for local dev)
- **Redis** 7+ (optional for sync dev mode; required for Celery async worker)
- **Tesseract OCR** (required for scanned PDF OCR)

## 1. Backend Setup

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

## 2. Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000`.

## 3. Running Tests

### Backend
```bash
cd backend
pytest -v
```

### Frontend
```bash
cd frontend
npm test
```
