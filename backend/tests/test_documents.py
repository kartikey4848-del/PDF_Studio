import fitz


def _make_sample_pdf(pages: int = 2, rotate_second: bool = True) -> bytes:
    doc = fitz.open()
    for idx in range(pages):
        page = doc.new_page(width=595, height=842)
        page.insert_text((72, 100), f"PDF Studio Sample Page {idx + 1}", fontsize=18)
        if idx == 1 and rotate_second:
            page.set_rotation(90)
    data = doc.tobytes()
    doc.close()
    return data


def _register_and_headers(client, email: str, name: str = "User"):
    res = client.post(
        "/api/v1/auth/register",
        json={"name": name, "email": email, "password": "Password123!"},
    )
    assert res.status_code == 201
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_upload_list_inspect_rename_delete_pdf(client):
    headers = _register_and_headers(client, "owner@example.com", "Owner")
    pdf_bytes = _make_sample_pdf(pages=2, rotate_second=True)

    upload_res = client.post(
        "/api/v1/documents/upload",
        headers=headers,
        files={"file": ("quarterly report.pdf", pdf_bytes, "application/pdf")},
    )
    assert upload_res.status_code == 201
    doc = upload_res.json()
    doc_id = doc["id"]
    assert doc["original_filename"] == "quarterly report.pdf"
    assert doc["page_count"] == 2
    assert len(doc["pages"]) == 2
    assert doc["pages"][0]["rotation"] == 0
    assert doc["pages"][1]["rotation"] == 90
    assert doc["pages"][0]["has_thumbnail"] is True

    # List & search
    list_res = client.get("/api/v1/documents?search=quarterly", headers=headers)
    assert list_res.status_code == 200
    assert list_res.json()["total"] == 1

    # Stream original PDF
    file_res = client.get(f"/api/v1/documents/{doc_id}/file", headers=headers)
    assert file_res.status_code == 200
    assert file_res.headers["content-type"] == "application/pdf"
    assert file_res.content[:5] == b"%PDF-"

    # Stream page thumbnail
    thumb_res = client.get(
        f"/api/v1/documents/{doc_id}/pages/1/thumbnail",
        headers=headers,
    )
    assert thumb_res.status_code == 200
    assert thumb_res.headers["content-type"] == "image/png"
    assert thumb_res.content[:4] == b"\x89PNG"

    # Rename
    rename_res = client.patch(
        f"/api/v1/documents/{doc_id}",
        headers=headers,
        json={"original_filename": "final_report"},
    )
    assert rename_res.status_code == 200
    assert rename_res.json()["original_filename"] == "final_report.pdf"

    # Delete
    del_res = client.delete(f"/api/v1/documents/{doc_id}", headers=headers)
    assert del_res.status_code == 204
    assert client.get(f"/api/v1/documents/{doc_id}", headers=headers).status_code == 404


def test_malformed_and_unauthorized_documents(client):
    headers_a = _register_and_headers(client, "usera@example.com", "User A")
    headers_b = _register_and_headers(client, "userb@example.com", "User B")

    # Malformed PDF rejected
    bad_res = client.post(
        "/api/v1/documents/upload",
        headers=headers_a,
        files={"file": ("bad.pdf", b"not actually a pdf", "application/pdf")},
    )
    assert bad_res.status_code == 400

    # Wrong MIME rejected
    mime_res = client.post(
        "/api/v1/documents/upload",
        headers=headers_a,
        files={"file": ("script.html", b"<script>alert(1)</script>", "text/html")},
    )
    assert mime_res.status_code == 400

    # Valid upload by User A
    pdf_bytes = _make_sample_pdf(pages=1)
    up = client.post(
        "/api/v1/documents/upload",
        headers=headers_a,
        files={"file": ("secret.pdf", pdf_bytes, "application/pdf")},
    )
    assert up.status_code == 201
    doc_id = up.json()["id"]

    # User B cannot access, stream, rename, or delete User A's document
    assert client.get(f"/api/v1/documents/{doc_id}", headers=headers_b).status_code == 404
    assert client.get(f"/api/v1/documents/{doc_id}/file", headers=headers_b).status_code == 404
    assert (
        client.patch(
            f"/api/v1/documents/{doc_id}",
            headers=headers_b,
            json={"original_filename": "hijack.pdf"},
        ).status_code
        == 404
    )
    assert client.delete(f"/api/v1/documents/{doc_id}", headers=headers_b).status_code == 404
