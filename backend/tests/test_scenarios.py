import io

from PIL import Image
import pymupdf


def _build_complex_multi_scenario_pdf() -> bytes:
    """Create a multi-page PDF covering text, images, tables, borders, rotation, and multiple fonts."""
    doc = pymupdf.open()

    # Page 1: Simple text + multiple fonts + borders + table grid + embedded image
    p1 = doc.new_page(width=595, height=842)
    p1.draw_rect(pymupdf.Rect(24, 24, 571, 818), color=(0.2, 0.2, 0.2), width=1.5)
    p1.insert_text((50, 70), "Helvetica Title Heading", fontname="helv", fontsize=20)
    p1.insert_text((50, 105), "Times Roman Body Line", fontname="tiro", fontsize=13)
    p1.insert_text((50, 130), "Courier Monospace Code", fontname="cour", fontsize=11)

    # Table grid
    for row in range(3):
        y = 170 + row * 30
        p1.draw_rect(pymupdf.Rect(50, y, 500, y + 30), color=(0.4, 0.4, 0.4), width=0.8)
        p1.insert_text((60, y + 20), f"Row {row + 1} Metric", fontname="helv", fontsize=11)
        p1.insert_text((320, y + 20), f"${(row + 1) * 100}.00", fontname="helv", fontsize=11)

    img = Image.new("RGB", (80, 40), color=(16, 185, 129))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    p1.insert_image(pymupdf.Rect(50, 300, 130, 340), stream=buf.getvalue())

    # Page 2: Rotated page
    p2 = doc.new_page(width=595, height=842)
    p2.insert_text((80, 120), "Landscape Rotated Page", fontname="helv", fontsize=16)
    p2.set_rotation(90)

    data = doc.tobytes()
    doc.close()
    return data


def test_complex_multi_scenario_edit_and_export(client):
    reg = client.post(
        "/api/v1/auth/register",
        json={"name": "QA Engineer", "email": "qa@example.com", "password": "Password123!"},
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    up = client.post(
        "/api/v1/documents/upload",
        headers=headers,
        files={"file": ("complex.pdf", _build_complex_multi_scenario_pdf(), "application/pdf")},
    )
    assert up.status_code == 201
    doc_id = up.json()["id"]

    struct = client.post(f"/api/v1/documents/{doc_id}/analyze", headers=headers).json()
    assert len(struct["pages"]) == 2
    p1_els = struct["pages"][0]["elements"]
    table_cell = next(e for e in p1_els if "$200.00" in (e["content"] or ""))

    # Replace table value without destroying borders or other rows
    client.patch(
        f"/api/v1/documents/{doc_id}/elements/{table_cell['id']}",
        headers=headers,
        json={"content": "$250.00"},
    )

    exp1 = client.post(f"/api/v1/documents/{doc_id}/export", headers=headers)
    assert exp1.status_code == 201
    exp2 = client.post(f"/api/v1/documents/{doc_id}/export", headers=headers)
    assert exp2.status_code == 201
    assert exp2.json()["version_number"] == 2

    versions = client.get(f"/api/v1/documents/{doc_id}/versions", headers=headers).json()
    assert len(versions) == 2

    dl = client.get(f"/api/v1/exports/{exp2.json()['id']}/download", headers=headers)
    out = pymupdf.open(stream=dl.content, filetype="pdf")
    try:
        p1_text = out[0].get_text()
        assert "$250.00" in p1_text
        assert "$200.00" not in p1_text
        assert "$100.00" in p1_text
        assert "Courier Monospace Code" in p1_text
        # Page border & table drawings preserved
        assert len(out[0].get_drawings()) >= 4
        # Embedded image preserved
        assert len(out[0].get_images()) == 1
    finally:
        out.close()


def test_oversized_pdf_rejected(client, monkeypatch):
    from app.core.config import get_settings

    reg = client.post(
        "/api/v1/auth/register",
        json={"name": "Limit Tester", "email": "limit@example.com", "password": "Password123!"},
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    settings = get_settings()
    monkeypatch.setattr(settings, "MAX_UPLOAD_SIZE_MB", 0)

    res = client.post(
        "/api/v1/documents/upload",
        headers=headers,
        files={"file": ("tiny.pdf", _build_complex_multi_scenario_pdf(), "application/pdf")},
    )
    assert res.status_code == 413


def test_paragraph_grouping_and_multiline_export(client):
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((50, 70), "PROFESSIONAL SUMMARY", fontname="hebo", fontsize=12)
    # Multi-line wrapped prose paragraph
    page.insert_text((50, 95), "Software Engineer with deep experience building", fontname="helv", fontsize=10)
    page.insert_text((50, 108), "scalable backend systems and AI applications.", fontname="helv", fontsize=10)
    pdf_bytes = doc.tobytes()
    doc.close()

    reg = client.post(
        "/api/v1/auth/register",
        json={"name": "Para Tester", "email": "para@example.com", "password": "Password123!"},
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    up = client.post(
        "/api/v1/documents/upload",
        headers=headers,
        files={"file": ("resume.pdf", pdf_bytes, "application/pdf")},
    )
    doc_id = up.json()["id"]

    struct = client.post(f"/api/v1/documents/{doc_id}/analyze", headers=headers).json()
    els = [e for e in struct["pages"][0]["elements"] if e["element_type"] == "text"]

    # Heading remains separate while the 2 wrapped prose lines merge into 1 paragraph
    assert any(e["content"] == "PROFESSIONAL SUMMARY" for e in els)
    para = next(e for e in els if "Software Engineer" in (e["content"] or ""))
    assert "scalable backend systems" in para["content"]
    assert len(para["original_metadata"]["redact_rects"]) == 2

    # Replace entire paragraph in one shot and export
    client.patch(
        f"/api/v1/documents/{doc_id}/elements/{para['id']}",
        headers=headers,
        json={"content": "Staff Full-Stack Architect specializing in PDF engines and distributed APIs."},
    )
    exp = client.post(f"/api/v1/documents/{doc_id}/export", headers=headers)
    assert exp.status_code == 201
    dl = client.get(f"/api/v1/exports/{exp.json()['id']}/download", headers=headers)
    out = pymupdf.open(stream=dl.content, filetype="pdf")
    try:
        out_txt = out[0].get_text()
        assert "PROFESSIONAL SUMMARY" in out_txt
        assert "Staff Full-Stack Architect" in out_txt
        assert "scalable backend systems" not in out_txt
    finally:
        out.close()
