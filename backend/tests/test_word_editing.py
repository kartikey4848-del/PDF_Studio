import pymupdf


def _make_resume_style_pdf() -> bytes:
    """Create a realistic resume-like PDF with headings, horizontal line, mixed bold/regular paragraph, bullets, and subsequent section."""
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)

    # Header + horizontal divider
    page.insert_text((50, 60), "PROFESSIONAL SUMMARY", fontname="hebo", fontsize=12)
    page.draw_line(pymupdf.Point(50, 66), pymupdf.Point(545, 66), color=(0.2, 0.2, 0.2), width=1.0)

    # Multi-line paragraph across separate blocks AND mixed bold + regular spans
    page.insert_text((50, 86), "Software Engineer with ", fontname="helv", fontsize=10)
    w1 = pymupdf.get_text_length("Software Engineer with ", fontname="helv", fontsize=10)
    page.insert_text((50 + w1, 86), "AI/ML", fontname="hebo", fontsize=10)
    w2 = pymupdf.get_text_length("AI/ML", fontname="hebo", fontsize=10)
    page.insert_text((50 + w1 + w2, 86), " experience building", fontname="helv", fontsize=10)
    page.insert_text((50, 100), "scalable backend systems and enterprise tools.", fontname="helv", fontsize=10)

    # Subsequent heading + bullet section immediately below
    page.insert_text((50, 130), "WORK EXPERIENCE", fontname="hebo", fontsize=12)
    page.insert_text((50, 148), "• Built Python ETL pipelines for regulated documents", fontname="helv", fontsize=10)
    page.insert_text((58, 161), "and automated validation workflows.", fontname="helv", fontsize=10)

    data = doc.tobytes()
    doc.close()
    return data


def test_cross_block_paragraph_and_mixed_spans_extraction(client):
    reg = client.post(
        "/api/v1/auth/register",
        json={"name": "Word Tester", "email": "word@example.com", "password": "Password123!"},
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    up = client.post(
        "/api/v1/documents/upload",
        headers=headers,
        files={"file": ("resume.pdf", _make_resume_style_pdf(), "application/pdf")},
    )
    doc_id = up.json()["id"]

    struct = client.post(f"/api/v1/documents/{doc_id}/analyze", headers=headers).json()
    els = struct["pages"][0]["elements"]

    # Heading stays distinct, mixed-span summary merges into 1 logical paragraph, bullet wraps into 1 bullet paragraph
    summary_para = next(e for e in els if "Software Engineer" in (e["content"] or ""))
    assert "scalable backend systems and enterprise tools." in summary_para["content"]
    runs = summary_para["properties"]["runs"]
    assert any(r.get("bold") is True and "AI/ML" in r["text"] for r in runs)
    assert any(r.get("bold") is False and "Software Engineer" in r["text"] for r in runs)

    bullet_para = next(e for e in els if "Built Python ETL" in (e["content"] or ""))
    assert "automated validation workflows." in bullet_para["content"]


def test_long_paragraph_reflow_prevents_overlap_and_preserves_formatting(client):
    reg = client.post(
        "/api/v1/auth/register",
        json={"name": "Reflow Tester", "email": "reflow@example.com", "password": "Password123!"},
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    up = client.post(
        "/api/v1/documents/upload",
        headers=headers,
        files={"file": ("resume.pdf", _make_resume_style_pdf(), "application/pdf")},
    )
    doc_id = up.json()["id"]
    struct = client.post(f"/api/v1/documents/{doc_id}/analyze", headers=headers).json()
    els = struct["pages"][0]["elements"]

    summary_para = next(e for e in els if "Software Engineer" in (e["content"] or ""))
    work_heading = next(e for e in els if e["content"] == "WORK EXPERIENCE")
    orig_work_y0 = work_heading["bbox"][1]

    # Make summary significantly longer (wraps to 5+ lines) while keeping a bold run intact
    long_runs = [
        {"text": "Software Engineer with ", "bold": False, "font_family": "Helvetica", "font_size": 10, "color": "#000000"},
        {"text": "AI/ML and Generative AI", "bold": True, "font_family": "Helvetica", "font_size": 10, "color": "#000000"},
        {
            "text": " experience building scalable backend services, distributed PDF processing engines, automated testing pipelines, and enterprise cloud applications across multi-region environments.",
            "bold": False,
            "font_family": "Helvetica",
            "font_size": 10,
            "color": "#000000",
        },
    ]
    long_content = "".join(r["text"] for r in long_runs)

    patch_res = client.patch(
        f"/api/v1/documents/{doc_id}/elements/{summary_para['id']}",
        headers=headers,
        json={
            "content": long_content,
            "properties": {"runs": long_runs},
        },
    )
    assert patch_res.status_code == 200

    exp_res = client.post(f"/api/v1/documents/{doc_id}/export", headers=headers)
    assert exp_res.status_code == 201
    dl = client.get(f"/api/v1/exports/{exp_res.json()['id']}/download", headers=headers)
    assert dl.status_code == 200

    out = pymupdf.open(stream=dl.content, filetype="pdf")
    try:
        out_dict = out[0].get_text("dict")
        lines = []
        for b in out_dict["blocks"]:
            if b["type"] == 0:
                for ln in b["lines"]:
                    txt = "".join(sp["text"] for sp in ln["spans"]).strip()
                    if txt:
                        lines.append((txt, ln["bbox"], ln["spans"]))

        # Verify horizontal divider preserved
        assert len(out[0].get_drawings()) >= 1

        # Verify summary lines and WORK EXPERIENCE heading do not overlap
        summary_lines = [ln for ln in lines if any(w in ln[0] for w in ("Software Engineer", "scalable backend", "multi-region"))]
        work_lines = [ln for ln in lines if "WORK EXPERIENCE" in ln[0]]
        assert len(summary_lines) >= 3
        assert len(work_lines) == 1

        max_summary_y1 = max(ln[1][3] for ln in summary_lines)
        new_work_y0 = work_lines[0][1][1]
        assert new_work_y0 > orig_work_y0
        assert new_work_y0 >= max_summary_y1

        # Verify bold span preserved inside exported PDF
        assert any(
            "AI/ML" in sp["text"] and ("Bold" in sp["font"] or (sp["flags"] & 16))
            for _, _, spans in summary_lines
            for sp in spans
        )
    finally:
        out.close()


def test_short_paragraph_replacement_leaves_subsequent_layout_unchanged(client):
    reg = client.post(
        "/api/v1/auth/register",
        json={"name": "Short Tester", "email": "short@example.com", "password": "Password123!"},
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    up = client.post(
        "/api/v1/documents/upload",
        headers=headers,
        files={"file": ("resume.pdf", _make_resume_style_pdf(), "application/pdf")},
    )
    doc_id = up.json()["id"]
    struct = client.post(f"/api/v1/documents/{doc_id}/analyze", headers=headers).json()
    els = struct["pages"][0]["elements"]

    summary_para = next(e for e in els if "Software Engineer" in (e["content"] or ""))
    work_heading = next(e for e in els if e["content"] == "WORK EXPERIENCE")
    orig_work_y0 = work_heading["bbox"][1]

    client.patch(
        f"/api/v1/documents/{doc_id}/elements/{summary_para['id']}",
        headers=headers,
        json={"content": "Senior Backend Engineer."},
    )
    exp = client.post(f"/api/v1/documents/{doc_id}/export", headers=headers)
    dl = client.get(f"/api/v1/exports/{exp.json()['id']}/download", headers=headers)
    out = pymupdf.open(stream=dl.content, filetype="pdf")
    try:
        full_txt = out[0].get_text()
        assert "Senior Backend Engineer." in full_txt
        assert "scalable backend systems" not in full_txt
        # WORK EXPERIENCE remained in its exact original y position
        for b in out[0].get_text("dict")["blocks"]:
            if b["type"] == 0:
                for ln in b["lines"]:
                    txt = "".join(s["text"] for s in ln["spans"])
                    if "WORK EXPERIENCE" in txt:
                        assert abs(ln["bbox"][1] - orig_work_y0) < 1.5
    finally:
        out.close()
