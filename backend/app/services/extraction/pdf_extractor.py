from dataclasses import dataclass, field
import re
from typing import Any, Dict, List, Tuple

import pymupdf


STANDARD_FONT_MAP = {
    "helv": "Helvetica",
    "helvetica": "Helvetica",
    "arial": "Helvetica",
    "nimbussan": "Helvetica",
    "liberation": "Helvetica",
    "calibri": "Helvetica",
    "roboto": "Helvetica",
    "inter": "Helvetica",
    "times": "Times-Roman",
    "timesnewroman": "Times-Roman",
    "nimbusrom": "Times-Roman",
    "georgia": "Times-Roman",
    "courier": "Courier",
    "cour": "Courier",
    "nimbusmon": "Courier",
    "consolas": "Courier",
    "symbol": "Symbol",
    "zapfdingbats": "ZapfDingbats",
}

BULLET_PREFIXES = ("•", "▪", "◦", "‣", "– ", "- ", "* ")
NUMBERED_LIST_RE = re.compile(r"^\d{1,3}[.)]\s+")


def int_color_to_hex(color_int: int | None) -> str:
    if color_int is None:
        return "#000000"
    r = (color_int >> 16) & 0xFF
    g = (color_int >> 8) & 0xFF
    b = color_int & 0xFF
    return f"#{r:02x}{g:02x}{b:02x}"


def resolve_font_substitution(pdf_font_name: str) -> Tuple[str, bool]:
    """Map embedded/subset PDF font names to closest standard font and indicate if substitution occurs."""
    cleaned = pdf_font_name.split("+")[-1].strip()
    lowered = cleaned.lower().replace("-", "").replace("_", "").replace(" ", "")

    is_bold = "bold" in lowered or "black" in lowered or "heavy" in lowered or "demi" in lowered
    is_italic = "italic" in lowered or "oblique" in lowered or "ital" in lowered

    for key, base in STANDARD_FONT_MAP.items():
        if key in lowered:
            exact = lowered in {
                "helvetica",
                "helveticabold",
                "helveticaoblique",
                "helveticaboldoblique",
                "timesroman",
                "timesbold",
                "timesitalic",
                "timesbolditalic",
                "courier",
                "courierbold",
                "courieroblique",
                "courierboldoblique",
            }
            if base == "Helvetica":
                if is_bold and is_italic:
                    return "Helvetica-BoldOblique", exact
                if is_bold:
                    return "Helvetica-Bold", exact
                if is_italic:
                    return "Helvetica-Oblique", exact
                return "Helvetica", exact
            if base == "Times-Roman":
                if is_bold and is_italic:
                    return "Times-BoldItalic", exact
                if is_bold:
                    return "Times-Bold", exact
                if is_italic:
                    return "Times-Italic", exact
                return "Times-Roman", exact
            if base == "Courier":
                if is_bold and is_italic:
                    return "Courier-BoldOblique", exact
                if is_bold:
                    return "Courier-Bold", exact
                if is_italic:
                    return "Courier-Oblique", exact
                return "Courier", exact
            return base, exact

    if is_bold and is_italic:
        return "Helvetica-BoldOblique", False
    if is_bold:
        return "Helvetica-Bold", False
    if is_italic:
        return "Helvetica-Oblique", False
    return "Helvetica", False


@dataclass
class ExtractedElementData:
    element_type: str  # "text" | "image"
    source_type: str   # "original"
    content: str | None
    bbox: List[float]
    original_metadata: Dict[str, Any]
    properties: Dict[str, Any]


@dataclass
class ExtractedPageData:
    page_number: int
    width: float
    height: float
    rotation: int
    is_scanned: bool
    elements: List[ExtractedElementData] = field(default_factory=list)


def _starts_with_bullet(text: str) -> bool:
    stripped = text.lstrip()
    if any(stripped.startswith(prefix) for prefix in BULLET_PREFIXES):
        return True
    return bool(NUMBERED_LIST_RE.match(stripped))


def _merge_adjacent_runs(runs: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    merged: List[Dict[str, Any]] = []
    for run in runs:
        if not run.get("text"):
            continue
        if merged:
            prev = merged[-1]
            same_style = (
                prev.get("bold") == run.get("bold")
                and prev.get("italic") == run.get("italic")
                and prev.get("underline") == run.get("underline")
                and prev.get("color") == run.get("color")
                and prev.get("font_family") == run.get("font_family")
                and abs(float(prev.get("font_size", 12)) - float(run.get("font_size", 12))) < 0.4
            )
            if same_style:
                prev["text"] = f"{prev['text']}{run['text']}"
                continue
        merged.append(dict(run))
    return merged


def _split_line_into_segments(
    spans: List[Dict[str, Any]],
    line_dir: List[float],
) -> List[Dict[str, Any]]:
    """
    Split a PDF line into logical horizontal segments (separating multi-column cells
    or left-title + right-date pairs), while preserving every styled run inside each segment.
    """
    valid_spans = [s for s in spans if (s.get("text") or "").strip()]
    if not valid_spans:
        return []

    segments: List[Dict[str, Any]] = []
    for span in valid_spans:
        raw_text = span.get("text", "")
        font = span.get("font", "Helvetica")
        size = float(span.get("size", 12.0))
        color_int = int(span.get("color", 0))
        color_hex = int_color_to_hex(color_int)
        flags = int(span.get("flags", 0))
        bbox = [round(float(c), 2) for c in span.get("bbox", [0, 0, 0, 0])]
        origin = [round(float(c), 2) for c in span.get("origin", [bbox[0], bbox[3]])]

        sub_font, exact_match = resolve_font_substitution(font)
        is_bold = bool(flags & (1 << 4)) or "bold" in font.lower()
        is_italic = bool(flags & (1 << 1)) or "italic" in font.lower() or "oblique" in font.lower()

        run_entry = {
            "text": raw_text,
            "bbox": bbox,
            "font": font,
            "font_family": sub_font,
            "exact_font_available": exact_match,
            "font_size": round(size, 2),
            "color": color_hex,
            "color_int": color_int,
            "bold": is_bold,
            "italic": is_italic,
            "underline": False,
            "flags": flags,
        }

        if segments:
            prev_seg = segments[-1]
            prev_bbox = prev_seg["bbox"]
            gap = bbox[0] - prev_bbox[2]
            max_inline_gap = max(size * 1.8, 16.0)
            if -4.0 <= gap <= max_inline_gap:
                # Insert space between adjacent spans if gap indicates word break
                prev_text = prev_seg["runs"][-1]["text"]
                if (
                    gap > size * 0.16
                    and not prev_text.endswith((" ", "\t"))
                    and not raw_text.startswith((" ", "\t", ",", ".", ";", ":", ")", "]"))
                ):
                    prev_seg["runs"][-1]["text"] = f"{prev_text} "
                prev_seg["runs"].append(run_entry)
                prev_seg["bbox"] = [
                    min(prev_bbox[0], bbox[0]),
                    min(prev_bbox[1], bbox[1]),
                    max(prev_bbox[2], bbox[2]),
                    max(prev_bbox[3], bbox[3]),
                ]
                continue

        segments.append(
            {
                "runs": [run_entry],
                "bbox": bbox,
                "origin": origin,
                "dir": line_dir,
            }
        )

    # Finalize segment text & dominant style
    for seg in segments:
        full_text = "".join(r["text"] for r in seg["runs"]).strip()
        seg["text"] = full_text
        if seg["runs"]:
            # Trim leading/trailing whitespace on boundary runs
            seg["runs"][0]["text"] = seg["runs"][0]["text"].lstrip()
            seg["runs"][-1]["text"] = seg["runs"][-1]["text"].rstrip()
            # Dominant run = longest text run
            dom = max(seg["runs"], key=lambda r: len(r["text"]))
            seg["font"] = dom["font"]
            seg["font_family"] = dom["font_family"]
            seg["exact_font_available"] = dom["exact_font_available"]
            seg["font_size"] = dom["font_size"]
            seg["color"] = dom["color"]
            seg["color_int"] = dom["color_int"]
            seg["bold"] = dom["bold"]
            seg["italic"] = dom["italic"]
            seg["flags"] = dom["flags"]

    return [s for s in segments if s["text"]]


def _looks_like_heading(seg: Dict[str, Any], page_width: float) -> bool:
    text = seg["text"].strip()
    if not text:
        return False
    width = seg["bbox"][2] - seg["bbox"][0]
    if width >= page_width * 0.65:
        return False
    if text.isupper() and len(text) <= 60:
        return True
    if seg["bold"] and len(text) <= 55 and not text.endswith((".", ",", ";")):
        return True
    if width < page_width * 0.46 and len(text) <= 42 and not text.endswith((".", ",", ";")):
        return True
    return False


def _has_horizontal_divider_between(
    y_top: float,
    y_bot: float,
    x0: float,
    x1: float,
    h_rules: List[Tuple[float, float, float]],
) -> bool:
    for ry, rx0, rx1 in h_rules:
        if y_top - 2.0 <= ry <= y_bot + 2.0:
            if min(x1, rx1) > max(x0, rx0):
                return True
    return False


def _extract_horizontal_rules(page: pymupdf.Page) -> List[Tuple[float, float, float]]:
    rules: List[Tuple[float, float, float]] = []
    try:
        for drawing in page.get_drawings() or []:
            rect = drawing.get("rect")
            if rect and abs(rect.height) <= 3.5 and rect.width >= 30.0:
                rules.append((float((rect.y0 + rect.y1) / 2.0), float(rect.x0), float(rect.x1)))
    except Exception:
        pass
    return rules


def _detect_alignment(lines: List[Dict[str, Any]], union_bbox: List[float], page_width: float) -> str:
    if not lines:
        return "left"
    box_cx = page_width / 2.0
    if all(abs(((ln["bbox"][0] + ln["bbox"][2]) / 2.0) - box_cx) <= 14.0 for ln in lines):
        # Centered around page center (and narrower than full body width)
        if max(ln["bbox"][2] - ln["bbox"][0] for ln in lines) < page_width * 0.82:
            return "center"
    if len(lines) >= 2:
        x0s = [ln["bbox"][0] for ln in lines]
        x1s = [ln["bbox"][2] for ln in lines]
        if max(x1s) - min(x1s) <= 4.0 and max(x0s) - min(x0s) > 15.0:
            return "right"
        # Check justified (all non-last lines touch both left & right box edges)
        non_last = lines[:-1]
        if len(non_last) >= 1 and all(
            abs(ln["bbox"][0] - union_bbox[0]) <= 6.0 and abs(ln["bbox"][2] - union_bbox[2]) <= 8.0
            for ln in non_last
        ):
            return "justify"
    return "left"


def _group_segments_into_paragraphs(
    segments: List[Dict[str, Any]],
    page_width: float,
    h_rules: List[Tuple[float, float, float]],
) -> List[Dict[str, Any]]:
    """
    Spatially group visual line segments across PyMuPDF blocks into logical paragraphs
    while preserving multi-column splits, headings, bullets, and horizontal dividers.
    """
    if not segments:
        return []

    # Identify y-bands that have multiple side-by-side column segments
    # so we don't accidentally merge a left-column label with a right-column date
    multi_col_ids = set()
    for i, a in enumerate(segments):
        a_ymid = (a["bbox"][1] + a["bbox"][3]) / 2.0
        for j, b in enumerate(segments):
            if i == j:
                continue
            b_ymid = (b["bbox"][1] + b["bbox"][3]) / 2.0
            if abs(a_ymid - b_ymid) <= max(a["font_size"], b["font_size"]) * 0.5:
                # Same horizontal band, non-overlapping x -> side-by-side columns
                if min(a["bbox"][2], b["bbox"][2]) < max(a["bbox"][0], b["bbox"][0]):
                    multi_col_ids.add(i)
                    multi_col_ids.add(j)

    paragraphs: List[Dict[str, Any]] = []
    for idx, seg in enumerate(segments):
        is_multi_col = idx in multi_col_ids

        matched_para = None
        if not is_multi_col and not _starts_with_bullet(seg["text"]):
            # Look back at recent paragraphs (usually last one, or last few in multi-col layouts)
            for candidate in reversed(paragraphs[-4:]):
                if candidate.get("has_multi_col_anchor"):
                    continue
                last_line = candidate["lines"][-1]
                if _looks_like_heading(last_line, page_width) and len(candidate["lines"]) == 1:
                    continue

                # Check font size & direction compatibility
                if abs(candidate["font_size"] - seg["font_size"]) > 1.2:
                    continue
                if candidate["dir"] != seg["dir"]:
                    continue

                # Check vertical spacing
                v_gap = seg["bbox"][1] - last_line["bbox"][3]
                max_sz = max(candidate["font_size"], seg["font_size"])
                if not (-3.0 <= v_gap <= max_sz * 0.95):
                    continue

                # Check horizontal column compatibility
                x0_diff = seg["bbox"][0] - candidate["lines"][0]["bbox"][0]
                prev_x0_diff = abs(seg["bbox"][0] - last_line["bbox"][0])
                seg_cx = (seg["bbox"][0] + seg["bbox"][2]) / 2.0
                cand_cx = (last_line["bbox"][0] + last_line["bbox"][2]) / 2.0
                same_left_col = (-12.0 <= x0_diff <= 22.0) or (prev_x0_diff <= 14.0)
                same_center_col = abs(seg_cx - cand_cx) <= 12.0
                if not (same_left_col or same_center_col):
                    continue

                # Ensure horizontal overlap so unrelated columns never merge
                if min(candidate["bbox"][2], seg["bbox"][2]) <= max(candidate["bbox"][0], seg["bbox"][0]):
                    continue

                # Ensure no horizontal rule separates them
                if _has_horizontal_divider_between(
                    last_line["bbox"][3],
                    seg["bbox"][1],
                    min(candidate["bbox"][0], seg["bbox"][0]),
                    max(candidate["bbox"][2], seg["bbox"][2]),
                    h_rules,
                ):
                    continue

                matched_para = candidate
                break

        if matched_para is not None:
            last_line = matched_para["lines"][-1]
            # Use newline for centered stacked lines, space for wrapped left-aligned prose
            last_x0 = last_line["bbox"][0]
            curr_x0 = seg["bbox"][0]
            is_centered_stack = (
                abs(curr_x0 - last_x0) > 15.0
                and abs(((last_line["bbox"][0] + last_line["bbox"][2]) / 2.0) - ((seg["bbox"][0] + seg["bbox"][2]) / 2.0)) <= 12.0
            )
            joiner = "\n" if is_centered_stack else ("" if matched_para["text"].endswith("-") else " ")

            if joiner:
                matched_para["runs"].append(
                    {
                        **matched_para["runs"][-1],
                        "text": joiner,
                    }
                )
            elif matched_para["text"].endswith("-"):
                pass

            matched_para["runs"].extend(seg["runs"])
            matched_para["runs"] = _merge_adjacent_runs(matched_para["runs"])
            matched_para["text"] = "".join(r["text"] for r in matched_para["runs"]).strip()
            matched_para["lines"].append(seg)
            matched_para["bbox"] = [
                round(min(matched_para["bbox"][0], seg["bbox"][0]), 2),
                round(min(matched_para["bbox"][1], seg["bbox"][1]), 2),
                round(max(matched_para["bbox"][2], seg["bbox"][2]), 2),
                round(max(matched_para["bbox"][3], seg["bbox"][3]), 2),
            ]
            matched_para["redact_rects"].append(list(seg["bbox"]))
            matched_para["spans"].extend(seg["runs"])
            continue

        paragraphs.append(
            {
                "text": seg["text"],
                "runs": _merge_adjacent_runs(seg["runs"]),
                "spans": list(seg["runs"]),
                "lines": [seg],
                "bbox": list(seg["bbox"]),
                "redact_rects": [list(seg["bbox"])],
                "origin": seg["origin"],
                "font": seg["font"],
                "font_family": seg["font_family"],
                "exact_font_available": seg["exact_font_available"],
                "font_size": seg["font_size"],
                "color": seg["color"],
                "color_int": seg["color_int"],
                "bold": seg["bold"],
                "italic": seg["italic"],
                "flags": seg["flags"],
                "dir": seg["dir"],
                "has_multi_col_anchor": is_multi_col,
            }
        )

    # Finalize line spacing and alignment
    for para in paragraphs:
        lines = para["lines"]
        if len(lines) >= 2:
            steps = [
                lines[i]["bbox"][1] - lines[i - 1]["bbox"][1]
                for i in range(1, len(lines))
                if lines[i]["bbox"][1] > lines[i - 1]["bbox"][1]
            ]
            avg_step = sum(steps) / len(steps) if steps else para["font_size"] * 1.2
            para["line_spacing"] = round(max(1.0, min(2.2, avg_step / max(para["font_size"], 1.0))), 2)
        else:
            para["line_spacing"] = 1.2
        para["align"] = _detect_alignment(lines, para["bbox"], page_width)
        para["is_bullet"] = _starts_with_bullet(para["text"])

    return paragraphs


def extract_document_structure(pdf_bytes: bytes) -> List[ExtractedPageData]:
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    extracted_pages: List[ExtractedPageData] = []

    try:
        for idx in range(doc.page_count):
            page = doc[idx]
            rect = page.rect
            page_dict = page.get_text("dict")
            h_rules = _extract_horizontal_rules(page)
            elements: List[ExtractedElementData] = []
            text_char_count = 0
            image_count = 0

            all_segments: List[Dict[str, Any]] = []
            for block in page_dict.get("blocks", []):
                block_type = block.get("type")
                if block_type == 0:
                    for line in block.get("lines", []):
                        line_dir = list(line.get("dir", [1.0, 0.0]))
                        segs = _split_line_into_segments(line.get("spans", []), line_dir)
                        all_segments.extend(segs)
                elif block_type == 1:
                    image_count += 1
                    bbox = [round(float(c), 2) for c in block.get("bbox", [0, 0, 0, 0])]
                    if bbox[2] > bbox[0] and bbox[3] > bbox[1]:
                        elements.append(
                            ExtractedElementData(
                                element_type="image",
                                source_type="original",
                                content=None,
                                bbox=bbox,
                                original_metadata={
                                    "bbox": bbox,
                                    "width": block.get("width"),
                                    "height": block.get("height"),
                                    "ext": block.get("ext"),
                                    "editable": True,
                                },
                                properties={
                                    "opacity": 1.0,
                                    "rotation": 0,
                                    "replaced_by_asset_id": None,
                                },
                            )
                        )

            # Sort segments in reading order: top-to-bottom (with 2pt tolerance), then left-to-right
            all_segments.sort(key=lambda s: (round(s["bbox"][1] / 2.0) * 2.0, s["bbox"][0]))
            paragraphs = _group_segments_into_paragraphs(
                all_segments, float(rect.width), h_rules
            )

            for item in paragraphs:
                text_val = item["text"].strip()
                if not text_val:
                    continue
                text_char_count += len(text_val)
                bbox = [round(float(c), 2) for c in item["bbox"]]
                serializable_runs = [
                    {
                        "text": r["text"],
                        "bold": bool(r.get("bold", False)),
                        "italic": bool(r.get("italic", False)),
                        "underline": bool(r.get("underline", False)),
                        "color": r.get("color", item["color"]),
                        "font_family": r.get("font_family", item["font_family"]),
                        "font_size": round(float(r.get("font_size", item["font_size"])), 2),
                    }
                    for r in item["runs"]
                ]
                serializable_spans = [
                    {
                        "text": s["text"],
                        "bbox": s["bbox"],
                        "font": s["font"],
                        "font_family": s["font_family"],
                        "font_size": s["font_size"],
                        "color": s["color"],
                        "bold": s["bold"],
                        "italic": s["italic"],
                        "underline": s.get("underline", False),
                    }
                    for s in item["spans"]
                ]

                elements.append(
                    ExtractedElementData(
                        element_type="text",
                        source_type="original",
                        content=text_val,
                        bbox=bbox,
                        original_metadata={
                            "content": text_val,
                            "bbox": bbox,
                            "redact_rects": item["redact_rects"],
                            "spans": serializable_spans,
                            "origin": item["origin"],
                            "font": item["font"],
                            "substituted_font": item["font_family"],
                            "exact_font_available": item["exact_font_available"],
                            "font_size": round(float(item["font_size"]), 2),
                            "color": item["color_int"],
                            "color_hex": item["color"],
                            "flags": item["flags"],
                            "dir": item["dir"],
                            "line_spacing": item["line_spacing"],
                            "align": item["align"],
                            "is_bullet": item["is_bullet"],
                            "editable": True,
                        },
                        properties={
                            "font_family": item["font_family"],
                            "original_font": item["font"],
                            "font_size": round(float(item["font_size"]), 2),
                            "color": item["color"],
                            "bold": item["bold"],
                            "italic": item["italic"],
                            "underline": False,
                            "align": item["align"],
                            "line_spacing": item["line_spacing"],
                            "runs": serializable_runs,
                            "replacement_mode": "redact_and_insert",
                            "font_warning": None
                            if item["exact_font_available"]
                            else f"Original font '{item['font']}' will use '{item['font_family']}' on export.",
                        },
                    )
                )

            is_scanned = text_char_count < 10 and image_count >= 1
            extracted_pages.append(
                ExtractedPageData(
                    page_number=idx + 1,
                    width=float(rect.width),
                    height=float(rect.height),
                    rotation=int(page.rotation),
                    is_scanned=is_scanned,
                    elements=elements,
                )
            )
        return extracted_pages
    finally:
        doc.close()
