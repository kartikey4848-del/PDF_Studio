from dataclasses import dataclass, field
from typing import Any, Dict, List, Tuple

import pymupdf


STANDARD_FONT_MAP = {
    "helv": "Helvetica",
    "helvetica": "Helvetica",
    "arial": "Helvetica",
    "times": "Times-Roman",
    "timesnewroman": "Times-Roman",
    "courier": "Courier",
    "cour": "Courier",
    "symbol": "Symbol",
    "zapfdingbats": "ZapfDingbats",
}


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

    is_bold = "bold" in lowered or "black" in lowered or "heavy" in lowered
    is_italic = "italic" in lowered or "oblique" in lowered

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

    # Fallback substitution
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


def _merge_line_spans(spans: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Group adjacent spans on the same line sharing compatible font/size/color into editable phrase units."""
    if not spans:
        return []

    groups: List[Dict[str, Any]] = []
    for span in spans:
        text = span.get("text", "")
        if not text or not text.strip():
            continue

        font = span.get("font", "Helvetica")
        size = float(span.get("size", 12.0))
        color = int(span.get("color", 0))
        flags = int(span.get("flags", 0))
        bbox = list(span.get("bbox", [0, 0, 0, 0]))
        origin = list(span.get("origin", [bbox[0], bbox[3]]))

        if groups:
            prev = groups[-1]
            same_style = (
                prev["font"] == font
                and abs(prev["size"] - size) < 0.5
                and prev["color"] == color
                and prev["flags"] == flags
            )
            gap = bbox[0] - prev["bbox"][2]
            if same_style and -2.0 <= gap <= size * 0.75:
                spacer = " " if gap > size * 0.15 and not prev["text"].endswith(" ") and not text.startswith(" ") else ""
                prev["text"] = f"{prev['text']}{spacer}{text}"
                prev["bbox"] = [
                    min(prev["bbox"][0], bbox[0]),
                    min(prev["bbox"][1], bbox[1]),
                    max(prev["bbox"][2], bbox[2]),
                    max(prev["bbox"][3], bbox[3]),
                ]
                continue

        groups.append(
            {
                "text": text,
                "font": font,
                "size": size,
                "color": color,
                "flags": flags,
                "bbox": bbox,
                "origin": origin,
            }
        )
    return groups


BULLET_PREFIXES = ("•", "▪", "◦", "‣", "– ", "- ", "* ")


def _starts_with_bullet(text: str) -> bool:
    stripped = text.lstrip()
    return any(stripped.startswith(prefix) for prefix in BULLET_PREFIXES)


def _looks_like_heading(text: str, line_width: float, page_width: float) -> bool:
    stripped = text.strip()
    if not stripped:
        return False
    if line_width < page_width * 0.48 and len(stripped) <= 45 and not stripped.endswith((".", ",", ";")):
        return True
    return False


def _merge_block_lines_into_paragraphs(
    block_lines: List[Dict[str, Any]],
    page_width: float,
) -> List[Dict[str, Any]]:
    """Group consecutive wrapped prose lines inside a block into paragraph units."""
    if not block_lines:
        return []

    paragraphs: List[Dict[str, Any]] = []
    for entry in block_lines:
        if not paragraphs:
            entry["redact_rects"] = [list(entry["bbox"])]
            paragraphs.append(entry)
            continue

        prev = paragraphs[-1]
        can_merge = (
            entry.get("single_segment", False)
            and prev.get("single_segment", False)
            and prev["font"] == entry["font"]
            and abs(prev["size"] - entry["size"]) <= 0.6
            and prev["color"] == entry["color"]
            and prev["is_bold"] == entry["is_bold"]
            and prev["is_italic"] == entry["is_italic"]
            and prev["dir"] == entry["dir"]
        )

        if can_merge:
            v_gap = entry["bbox"][1] - prev["bbox"][3]
            x_diff = abs(entry["bbox"][0] - prev["bbox"][0])
            prev_w = prev["bbox"][2] - prev["bbox"][0]
            if (
                -3.0 <= v_gap <= max(entry["size"], prev["size"]) * 0.95
                and x_diff <= 14.0
                and not _starts_with_bullet(entry["text"])
                and not _looks_like_heading(prev["text"], prev_w, page_width)
            ):
                joiner = "" if prev["text"].endswith("-") else " "
                prev["text"] = f"{prev['text']}{joiner}{entry['text']}"
                prev["bbox"] = [
                    min(prev["bbox"][0], entry["bbox"][0]),
                    min(prev["bbox"][1], entry["bbox"][1]),
                    max(prev["bbox"][2], entry["bbox"][2]),
                    max(prev["bbox"][3], entry["bbox"][3]),
                ]
                prev["redact_rects"].append(list(entry["bbox"]))
                continue

        entry["redact_rects"] = [list(entry["bbox"])]
        paragraphs.append(entry)

    return paragraphs


def extract_document_structure(pdf_bytes: bytes) -> List[ExtractedPageData]:
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    extracted_pages: List[ExtractedPageData] = []

    try:
        for idx in range(doc.page_count):
            page = doc[idx]
            rect = page.rect
            page_dict = page.get_text("dict")
            elements: List[ExtractedElementData] = []
            text_char_count = 0
            image_count = 0

            for block in page_dict.get("blocks", []):
                block_type = block.get("type")
                if block_type == 0:  # text block
                    raw_line_entries: List[Dict[str, Any]] = []
                    for line in block.get("lines", []):
                        line_dir = list(line.get("dir", [1.0, 0.0]))
                        merged = _merge_line_spans(line.get("spans", []))
                        valid_items = [m for m in merged if m["text"].strip()]
                        for item in valid_items:
                            flags = item["flags"]
                            font_name = item["font"]
                            is_bold = bool(flags & (1 << 4)) or "bold" in font_name.lower()
                            is_italic = bool(flags & (1 << 1)) or "italic" in font_name.lower() or "oblique" in font_name.lower()
                            raw_line_entries.append(
                                {
                                    "text": item["text"].strip(),
                                    "font": font_name,
                                    "size": float(item["size"]),
                                    "color": item["color"],
                                    "flags": flags,
                                    "is_bold": is_bold,
                                    "is_italic": is_italic,
                                    "bbox": [round(float(c), 2) for c in item["bbox"]],
                                    "origin": [round(float(c), 2) for c in item["origin"]],
                                    "dir": line_dir,
                                    "single_segment": len(valid_items) == 1,
                                }
                            )

                    grouped_paragraphs = _merge_block_lines_into_paragraphs(
                        raw_line_entries, float(rect.width)
                    )
                    for item in grouped_paragraphs:
                        text_val = item["text"].strip()
                        if not text_val:
                            continue
                        text_char_count += len(text_val)
                        flags = item["flags"]
                        font_name = item["font"]
                        sub_font, exact_match = resolve_font_substitution(font_name)
                        is_bold = item["is_bold"]
                        is_italic = item["is_italic"]
                        color_hex = int_color_to_hex(item["color"])
                        bbox = [round(float(c), 2) for c in item["bbox"]]

                        elements.append(
                            ExtractedElementData(
                                element_type="text",
                                source_type="original",
                                content=text_val,
                                bbox=bbox,
                                original_metadata={
                                    "content": text_val,
                                    "bbox": bbox,
                                    "redact_rects": item.get("redact_rects", [bbox]),
                                    "origin": item["origin"],
                                    "font": font_name,
                                    "substituted_font": sub_font,
                                    "exact_font_available": exact_match,
                                    "font_size": round(float(item["size"]), 2),
                                    "color": item["color"],
                                    "color_hex": color_hex,
                                    "flags": flags,
                                    "dir": item["dir"],
                                    "editable": True,
                                },
                                properties={
                                    "font_family": sub_font,
                                    "original_font": font_name,
                                    "font_size": round(float(item["size"]), 2),
                                    "color": color_hex,
                                    "bold": is_bold,
                                    "italic": is_italic,
                                    "align": "left",
                                    "replacement_mode": "redact_and_insert",
                                    "font_warning": None
                                    if exact_match
                                    else f"Original font '{font_name}' will use '{sub_font}' on export.",
                                },
                            )
                        )
                elif block_type == 1:  # image block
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
