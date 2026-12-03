import io

from PIL import Image, ImageDraw
import pymupdf


def _make_rich_pdf() -> bytes:
    doc = pymupdf.open()
    page1 = doc.new_page(width=595, height=842)
    page1.insert_text((72, 100), "Annual Financial Report", fontname="helv", fontsize=22, color=(0.1, 0.2, 0.6))
    page1.insert_text((72, 150), "Prepared by Finance Team", fontname="tiro", fontsize=12, color=(0, 0, 0))

    # Add a small PNG image
    img = Image.new("RGB", (120, 60), color=(37, 99, 235))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    page1.insert_image(pymupdf.Rect(72, 200, 192, 260), stream=buf.getvalue())

    # Page 2: scanned-style full image page with no text layer
    page2 = doc.new_page(width=595, height=842)
    scan_img = Image.new("RGB", (600, 800), color=(255, 255, 255))
    draw = ImageDraw.Draw(scan_img)
    draw.text((40, 60), "Scanned Invoice #1042", fill=(0, 0, 0))
    scan_buf = io.BytesIO()
    scan_img.save(scan_buf, format="PNG")
    page2.insert_image(pymupdf.Rect(0, 0, 595, 842), stream=scan_buf.getvalue())

    data = doc.tobytes()
    doc.close()
    return data


def test_extract_text_images_and_scanned_detection(client):
    reg = client.post(
        "/api/v1/auth/register",
        json={"name": "Extractor", "email": "ext@example.com", "password": "Password123!"},
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    up = client.post(
        "/api/v1/documents/upload",
        headers=headers,
        files={"file": ("report.pdf", _make_rich_pdf(), "application/pdf")},
    )
    assert up.status_code == 201
    doc_id = up.json()["id"]

    # Analyze document
    analyze = client.post(f"/api/v1/documents/{doc_id}/analyze", headers=headers)
    assert analyze.status_code == 200
    structure = analyze.json()
    assert structure["status"] == "ready"
    assert len(structure["pages"]) == 2

    p1 = structure["pages"][0]
    assert p1["is_scanned"] is False
    text_elems = [e for e in p1["elements"] if e["element_type"] == "text"]
    img_elems = [e for e in p1["elements"] if e["element_type"] == "image"]
    assert len(text_elems) >= 2
    assert any("Annual Financial Report" in (e["content"] or "") for e in text_elems)
    assert len(img_elems) == 1

    first_text = next(e for e in text_elems if "Annual Financial Report" in (e["content"] or ""))
    assert first_text["properties"]["font_size"] >= 20
    assert first_text["properties"]["color"] != "#000000"
    assert len(first_text["bbox"]) == 4

    p2 = structure["pages"][1]
    assert p2["is_scanned"] is True

    # Processing status endpoint
    status_res = client.get(f"/api/v1/documents/{doc_id}/processing-status", headers=headers)
    assert status_res.status_code == 200
    assert status_res.json()["scanned_pages"] == 1
    assert status_res.json()["element_count"] >= 3
