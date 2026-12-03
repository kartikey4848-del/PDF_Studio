import io

from PIL import Image
import pymupdf


def _make_sample_doc(rotated: bool = False) -> bytes:
    doc = pymupdf.open()
    p1 = doc.new_page(width=595, height=842)
    p1.insert_text((72, 100), "Quarterly Revenue Summary", fontname="helv", fontsize=18)
    p1.insert_text((72, 140), "Unchanged Paragraph Text", fontname="tiro", fontsize=12)
    if rotated:
        p1.set_rotation(90)

    # Embedded image to test image replacement
    img = Image.new("RGB", (100, 50), color=(200, 200, 200))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    p1.insert_image(pymupdf.Rect(72, 220, 172, 270), stream=buf.getvalue())

    data = doc.tobytes()
    doc.close()
    return data


def _make_logo_png() -> bytes:
    img = Image.new("RGBA", (120, 60), color=(37, 99, 235, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_full_pdf_export_redaction_text_images_and_ownership(client):
    reg_a = client.post(
        "/api/v1/auth/register",
        json={"name": "Owner", "email": "exp_owner@example.com", "password": "Password123!"},
    )
    headers_a = {"Authorization": f"Bearer {reg_a.json()['access_token']}"}

    reg_b = client.post(
        "/api/v1/auth/register",
        json={"name": "Other", "email": "exp_other@example.com", "password": "Password123!"},
    )
    headers_b = {"Authorization": f"Bearer {reg_b.json()['access_token']}"}

    up = client.post(
        "/api/v1/documents/upload",
        headers=headers_a,
        files={"file": ("summary.pdf", _make_sample_doc(), "application/pdf")},
    )
    assert up.status_code == 201
    doc_id = up.json()["id"]

    structure = client.post(f"/api/v1/documents/{doc_id}/analyze", headers=headers_a).json()
    p1_elements = structure["pages"][0]["elements"]
    heading_el = next(e for e in p1_elements if "Quarterly Revenue Summary" in (e["content"] or ""))
    orig_img_el = next(e for e in p1_elements if e["element_type"] == "image")

    # Upload PNG + SVG assets
    png_asset = client.post(
        f"/api/v1/documents/{doc_id}/assets",
        headers=headers_a,
        files={"file": ("brand.png", _make_logo_png(), "image/png")},
    ).json()

    svg_bytes = b'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="#10b981"/></svg>'
    svg_asset = client.post(
        f"/api/v1/documents/{doc_id}/assets",
        headers=headers_a,
        files={"file": ("badge.svg", svg_bytes, "image/svg+xml")},
    ).json()

    # Apply operations: replace existing text, add new text, replace existing image, add SVG, add shape
    ops_res = client.post(
        f"/api/v1/documents/{doc_id}/operations",
        headers=headers_a,
        json={
            "operations": [
                {
                    "operation_type": "REPLACE_TEXT",
                    "element_id": heading_el["id"],
                    "page_number": 1,
                    "content": "Annual Executive Summary",
                    "properties": {"font_family": "Helvetica-Bold", "font_size": 16, "color": "#1e3a8a"},
                },
                {
                    "operation_type": "ADD_TEXT",
                    "element_id": "added-footer-1",
                    "page_number": 1,
                    "element_type": "text",
                    "source_type": "user_created",
                    "content": "Confidential Internal Copy",
                    "bbox": [72, 740, 320, 770],
                    "properties": {"font_family": "Helvetica", "font_size": 12, "color": "#0f172a"},
                },
                {
                    "operation_type": "REPLACE_IMAGE",
                    "element_id": orig_img_el["id"],
                    "page_number": 1,
                    "properties": {"replaced_by_asset_id": png_asset["id"], "opacity": 0.9},
                },
                {
                    "operation_type": "ADD_IMAGE",
                    "element_id": "added-svg-1",
                    "page_number": 1,
                    "element_type": "image",
                    "source_type": "uploaded",
                    "bbox": [420, 60, 500, 100],
                    "properties": {"asset_id": svg_asset["id"], "opacity": 1.0},
                },
                {
                    "operation_type": "ADD_SHAPE",
                    "element_id": "added-box-1",
                    "page_number": 1,
                    "element_type": "rect",
                    "source_type": "user_created",
                    "bbox": [70, 320, 260, 380],
                    "properties": {"fill": "#eff6ff", "stroke": "#2563eb", "stroke_width": 2},
                },
            ]
        },
    )
    assert ops_res.status_code == 200

    # Add a second blank page
    page_res = client.post(
        f"/api/v1/documents/{doc_id}/pages/manage",
        headers=headers_a,
        json={"action": "add_blank"},
    )
    assert page_res.status_code == 200

    # Export document
    exp_res = client.post(f"/api/v1/documents/{doc_id}/export", headers=headers_a)
    assert exp_res.status_code == 201
    export_id = exp_res.json()["id"]
    assert exp_res.json()["version_number"] == 1

    # Download exported PDF and inspect with PyMuPDF
    dl_res = client.get(f"/api/v1/exports/{export_id}/download", headers=headers_a)
    assert dl_res.status_code == 200
    assert dl_res.content[:5] == b"%PDF-"

    out_doc = pymupdf.open(stream=dl_res.content, filetype="pdf")
    try:
        assert out_doc.page_count == 2
        p1_text = out_doc[0].get_text()
        assert "Quarterly Revenue Summary" not in p1_text
        assert "Annual Executive Summary" in p1_text
        assert "Unchanged Paragraph Text" in p1_text
        assert "Confidential Internal Copy" in p1_text
        assert len(out_doc[0].get_images()) >= 1
    finally:
        out_doc.close()

    # Original PDF remains untouched
    orig_dl = client.get(f"/api/v1/documents/{doc_id}/file", headers=headers_a)
    orig_check = pymupdf.open(stream=orig_dl.content, filetype="pdf")
    try:
        assert orig_check.page_count == 1
        assert "Quarterly Revenue Summary" in orig_check[0].get_text()
    finally:
        orig_check.close()

    # Ownership check on export routes
    assert client.get(f"/api/v1/exports/{export_id}", headers=headers_b).status_code == 404
    assert client.get(f"/api/v1/exports/{export_id}/download", headers=headers_b).status_code == 404


def test_rotated_pdf_text_replacement_export(client):
    reg = client.post(
        "/api/v1/auth/register",
        json={"name": "Rot", "email": "rot@example.com", "password": "Password123!"},
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    up = client.post(
        "/api/v1/documents/upload",
        headers=headers,
        files={"file": ("rotated.pdf", _make_sample_doc(rotated=True), "application/pdf")},
    )
    doc_id = up.json()["id"]
    struct = client.post(f"/api/v1/documents/{doc_id}/analyze", headers=headers).json()
    target = next(
        e for e in struct["pages"][0]["elements"] if "Quarterly Revenue Summary" in (e["content"] or "")
    )

    client.patch(
        f"/api/v1/documents/{doc_id}/elements/{target['id']}",
        headers=headers,
        json={"content": "Rotated Replacement OK"},
    )
    exp = client.post(f"/api/v1/documents/{doc_id}/export", headers=headers)
    assert exp.status_code == 201
    dl = client.get(f"/api/v1/exports/{exp.json()['id']}/download", headers=headers)

    out = pymupdf.open(stream=dl.content, filetype="pdf")
    try:
        text = out[0].get_text()
        assert "Rotated Replacement OK" in text
        assert "Quarterly Revenue Summary" not in text
    finally:
        out.close()
