# PDF Studio — API Reference

Base URL: `/api/v1`

## Health
- `GET /health` — Service & database connectivity status.

## Authentication
- `POST /auth/register` — Create user account and return access/refresh tokens.
- `POST /auth/login` — Authenticate with email/password and return tokens.
- `POST /auth/refresh` — Exchange refresh token for a new access/refresh pair.
- `POST /auth/logout` — Revoke/acknowledge logout.
- `GET /auth/me` — Get current authenticated user profile.

## Documents (Milestone 2+)
- `POST /documents/upload` — Upload PDF (`multipart/form-data`).
- `GET /documents` — Paginated list of user's documents (supports `?search=`).
- `GET /documents/{document_id}` — Document metadata & page summary.
- `PATCH /documents/{document_id}` — Rename document.
- `DELETE /documents/{document_id}` — Delete document and associated storage objects.
- `GET /documents/{document_id}/file` — Stream original immutable PDF (owner-verified).

## Processing & Structure (Milestone 3 & 6)
- `POST /documents/{document_id}/analyze` — Run text/OCR extraction (sync for small PDFs, Celery for large/scanned PDFs).
- `GET /documents/{document_id}/processing-status` — Processing progress & OCR metadata.
- `GET /documents/{document_id}/structure` — Full normalized internal document representation.

## Editing & Assets (Milestone 4)
- `GET /documents/{document_id}/pages` — List pages.
- `POST /documents/{document_id}/pages` — Add/duplicate/reorder/delete page operations.
- `GET /documents/{document_id}/elements` — List elements across pages.
- `PATCH /documents/{document_id}/elements/{element_id}` — Update element content/bbox/properties.
- `POST /documents/{document_id}/operations` — Persist batch or single editor commands.
- `POST /documents/{document_id}/assets` — Upload PNG/JPEG/SVG asset.
- `GET /documents/{document_id}/assets` — List document assets.
- `GET /documents/{document_id}/assets/{asset_id}/file` — Stream asset image.
- `DELETE /documents/{document_id}/assets/{asset_id}` — Delete asset.

## Export (Milestone 5)
- `POST /documents/{document_id}/export` — Apply operations onto immutable original and generate new PDF version.
- `GET /exports/{export_id}` — Export metadata & status.
- `GET /exports/{export_id}/download` — Download exported PDF.
