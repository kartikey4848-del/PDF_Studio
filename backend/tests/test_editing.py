import io
from PIL import Image
import pymupdf


def _make_pdf() -> bytes:
    doc = pymupdf.open()
    p = doc.new_page(width=595, height=842)
    p.insert_text((72, 100), "Original Heading", fontsize=18)
    data = doc.tobytes()
    doc.close()
    return data


def _make_png() -> bytes:
    img = Image.new("RGBA", (100, 50), color=(37, 99, 235, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_editing_operations_assets_and_pages(client):
    reg = client.post(
        "/api/v1/auth/register",
        json={"name": "Editor", "email": "ed@example.com", "password": "Password123!"},
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    up = client.post(
        "/api/v1/documents/upload",
        headers=headers,
        files={"file": ("doc.pdf", _make_pdf(), "application/pdf")},
    )
    doc_id = up.json()["id"]

    struct = client.post(f"/api/v1/documents/{doc_id}/analyze", headers=headers).json()
    orig_el = struct["pages"][0]["elements"][0]

    # Replace existing text via PATCH
    patch_res = client.patch(
        f"/api/v1/documents/{doc_id}/elements/{orig_el['id']}",
        headers=headers,
        json={"content": "Updated Heading"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["content"] == "Updated Heading"

    # Batch operations: ADD_TEXT + ADD_SHAPE
    ops_res = client.post(
        f"/api/v1/documents/{doc_id}/operations",
        headers=headers,
        json={
            "operations": [
                {
                    "operation_type": "ADD_TEXT",
                    "element_id": "new-txt-1",
                    "page_number": 1,
                    "element_type": "text",
                    "source_type": "user_created",
                    "content": "Inserted Footer",
                    "bbox": [72, 750, 250, 775],
                    "properties": {"font_size": 12, "color": "#111827"},
                },
                {
                    "operation_type": "ADD_SHAPE",
                    "element_id": "new-rect-1",
                    "page_number": 1,
                    "element_type": "rect",
                    "source_type": "user_created",
                    "bbox": [72, 300, 220, 360],
                    "properties": {"fill": "#eff6ff", "stroke": "#2563eb", "stroke_width": 2},
                },
            ]
        },
    )
    assert ops_res.status_code == 200
    assert ops_res.json()["applied_count"] == 2

    # Upload PNG asset
    png_res = client.post(
        f"/api/v1/documents/{doc_id}/assets",
        headers=headers,
        files={"file": ("logo.png", _make_png(), "image/png")},
    )
    assert png_res.status_code == 201
    asset_id = png_res.json()["id"]
    assert png_res.json()["width"] == 100

    # Upload malicious SVG and verify script/onload stripped
    bad_svg = (
        b'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="40" onload="alert(1)">'
        b'<script>alert("xss")</script>'
        b'<rect width="100" height="40" fill="#2563eb" onclick="evil()"/>'
        b"</svg>"
    )
    svg_res = client.post(
        f"/api/v1/documents/{doc_id}/assets",
        headers=headers,
        files={"file": ("icon.svg", bad_svg, "image/svg+xml")},
    )
    assert svg_res.status_code == 201
    svg_id = svg_res.json()["id"]

    svg_file = client.get(f"/api/v1/documents/{doc_id}/assets/{svg_id}/file", headers=headers)
    assert svg_file.status_code == 200
    assert b"<script" not in svg_file.content.lower()
    assert b"onload" not in svg_file.content.lower()
    assert b"onclick" not in svg_file.content.lower()

    # Delete PNG asset
    assert client.delete(f"/api/v1/documents/{doc_id}/assets/{asset_id}", headers=headers).status_code == 204

    # Page management: add blank, duplicate, reorder, delete
    add_p = client.post(
        f"/api/v1/documents/{doc_id}/pages/manage",
        headers=headers,
        json={"action": "add_blank"},
    )
    assert add_p.status_code == 200
    assert add_p.json()["page_count"] == 2

    dup_p = client.post(
        f"/api/v1/documents/{doc_id}/pages/manage",
        headers=headers,
        json={"action": "duplicate", "page_number": 1},
    )
    assert dup_p.status_code == 200
    assert dup_p.json()["page_count"] == 3

    re_p = client.post(
        f"/api/v1/documents/{doc_id}/pages/manage",
        headers=headers,
        json={"action": "reorder", "new_order": [3, 1, 2]},
    )
    assert re_p.status_code == 200

    del_p = client.post(
        f"/api/v1/documents/{doc_id}/pages/manage",
        headers=headers,
        json={"action": "delete", "page_number": 2},
    )
    assert del_p.status_code == 200
    assert del_p.json()["page_count"] == 2
