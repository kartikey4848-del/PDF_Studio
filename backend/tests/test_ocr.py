import io
from unittest.mock import patch

from PIL import Image
import pymupdf

from app.services.ocr.ocr_engine import (
    OCRPageResult,
    group_tesseract_data_to_elements,
)


def _make_scanned_pdf() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    img = Image.new("RGB", (600, 800), color=(255, 255, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    page.insert_image(pymupdf.Rect(0, 0, 595, 842), stream=buf.getvalue())
    data = doc.tobytes()
    doc.close()
    return data


def test_group_tesseract_data_to_elements():
    mock_data = {
        "text": ["", "Invoice", "Total:", "Garbage"],
        "conf": ["-1", "94", "91", "5"],
        "left": [0, 100, 210, 50],
        "top": [0, 120, 122, 400],
        "width": [0, 80, 70, 40],
        "height": [0, 24, 24, 15],
        "block_num": [0, 1, 1, 2],
        "par_num": [0, 1, 1, 1],
        "line_num": [0, 1, 1, 1],
    }
    elements = group_tesseract_data_to_elements(mock_data, dpi=200)
    assert len(elements) == 1
    el = elements[0]
    assert el.source_type == "ocr"
    assert el.content == "Invoice Total:"
    assert el.properties["replacement_mode"] == "overlay_cover"
    assert el.properties["confidence"] == 92.5
    # Verify pixel -> PDF point conversion (100 * 72 / 200 = 36.0)
    assert el.bbox[0] == 36.0


def test_scanned_ocr_endpoint_and_cover_export(client):
    reg = client.post(
        "/api/v1/auth/register",
        json={"name": "OCR User", "email": "ocr@example.com", "password": "Password123!"},
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    up = client.post(
        "/api/v1/documents/upload",
        headers=headers,
        files={"file": ("scan.pdf", _make_scanned_pdf(), "application/pdf")},
    )
    assert up.status_code == 201
    doc_id = up.json()["id"]

    # Analyze detects scanned page
    struct = client.post(f"/api/v1/documents/{doc_id}/analyze", headers=headers).json()
    assert struct["pages"][0]["is_scanned"] is True

    fake_ocr_elements = group_tesseract_data_to_elements(
        {
            "text": ["Scanned", "Agreement"],
            "conf": ["95", "93"],
            "left": [100, 220],
            "top": [100, 100],
            "width": [100, 130],
            "height": [28, 28],
            "block_num": [1, 1],
            "par_num": [1, 1],
            "line_num": [1, 1],
        },
        dpi=200,
    )

    with patch(
        "app.api.v1.processing.run_ocr_on_pdf_pages",
        return_value=[OCRPageResult(page_number=1, elements=fake_ocr_elements)],
    ):
        ocr_res = client.post(f"/api/v1/documents/{doc_id}/ocr", headers=headers)

    assert ocr_res.status_code == 200
    ocr_struct = ocr_res.json()
    assert ocr_struct["ocr_applied"] is True
    ocr_el = next(e for e in ocr_struct["pages"][0]["elements"] if e["source_type"] == "ocr")
    assert ocr_el["content"] == "Scanned Agreement"

    # Replace OCR text and export via overlay_cover mode
    client.patch(
        f"/api/v1/documents/{doc_id}/elements/{ocr_el['id']}",
        headers=headers,
        json={"content": "Signed Agreement 2026"},
    )
    exp = client.post(f"/api/v1/documents/{doc_id}/export", headers=headers)
    assert exp.status_code == 201

    dl = client.get(f"/api/v1/exports/{exp.json()['id']}/download", headers=headers)
    out = pymupdf.open(stream=dl.content, filetype="pdf")
    try:
        normalized_text = " ".join(out[0].get_text().split())
        assert "Signed Agreement 2026" in normalized_text
        # Background scanned image remains preserved
        assert len(out[0].get_images()) == 1
    finally:
        out.close()
