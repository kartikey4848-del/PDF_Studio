from dataclasses import dataclass, field
from typing import Any, Dict, List, Tuple

import pymupdf


def map_pymupdf_font(
    font_family: str | None,
    bold: bool = False,
    italic: bool = False,
) -> str:
    f = (font_family or "Helvetica").lower()
    if "times" in f:
        if bold and italic:
            return "tibi"
        if bold:
            return "tibo"
        if italic:
            return "tiit"
        return "tiro"
    if "courier" in f:
        if bold and italic:
            return "cobi"
        if bold:
            return "cobo"
        if italic:
            return "coit"
        return "cour"
    if bold and italic:
        return "hebi"
    if bold:
        return "hebo"
    if italic:
        return "heit"
    return "helv"


@dataclass
class StyledToken:
    text: str
    width: float
    font_code: str
    font_size: float
    color: str
    bold: bool
    italic: bool
    underline: bool
    is_space: bool = False
    is_newline: bool = False


@dataclass
class WrappedLine:
    tokens: List[StyledToken] = field(default_factory=list)
    width: float = 0.0
    max_font_size: float = 12.0
    hard_break_after: bool = False


def normalize_runs(
    content: str,
    props: Dict[str, Any],
) -> List[Dict[str, Any]]:
    raw_runs = props.get("runs")
    default_font = props.get("font_family", "Helvetica")
    default_size = float(props.get("font_size", 12.0))
    default_color = props.get("color", "#000000")
    default_bold = bool(props.get("bold", False))
    default_italic = bool(props.get("italic", False))
    default_underline = bool(props.get("underline", False))

    if isinstance(raw_runs, list) and len(raw_runs) > 0:
        runs_text = "".join(str(r.get("text", "")) for r in raw_runs)
        if runs_text.strip() == content.strip():
            return [
                {
                    "text": str(r.get("text", "")),
                    "font_family": r.get("font_family", default_font),
                    "font_size": float(r.get("font_size", default_size)),
                    "color": r.get("color", default_color),
                    "bold": bool(r.get("bold", default_bold)),
                    "italic": bool(r.get("italic", default_italic)),
                    "underline": bool(r.get("underline", default_underline)),
                }
                for r in raw_runs
                if r.get("text")
            ]

    return [
        {
            "text": content,
            "font_family": default_font,
            "font_size": default_size,
            "color": default_color,
            "bold": default_bold,
            "italic": default_italic,
            "underline": default_underline,
        }
    ]


def _tokenize_runs(runs: List[Dict[str, Any]]) -> List[StyledToken]:
    tokens: List[StyledToken] = []
    for run in runs:
        text = str(run.get("text", ""))
        if not text:
            continue
        font_family = run.get("font_family", "Helvetica")
        font_size = float(run.get("font_size", 12.0))
        color = str(run.get("color", "#000000"))
        bold = bool(run.get("bold", False))
        italic = bool(run.get("italic", False))
        underline = bool(run.get("underline", False))
        font_code = map_pymupdf_font(font_family, bold, italic)

        # Split by newlines first, then preserve spaces vs words
        segments = text.split("\n")
        for seg_idx, segment in enumerate(segments):
            if seg_idx > 0:
                tokens.append(
                    StyledToken(
                        text="\n",
                        width=0.0,
                        font_code=font_code,
                        font_size=font_size,
                        color=color,
                        bold=bold,
                        italic=italic,
                        underline=underline,
                        is_newline=True,
                    )
                )
            i = 0
            while i < len(segment):
                if segment[i] == " ":
                    j = i
                    while j < len(segment) and segment[j] == " ":
                        j += 1
                    sp_text = segment[i:j]
                    w = float(pymupdf.get_text_length(sp_text, fontname=font_code, fontsize=font_size))
                    tokens.append(
                        StyledToken(
                            text=sp_text,
                            width=w,
                            font_code=font_code,
                            font_size=font_size,
                            color=color,
                            bold=bold,
                            italic=italic,
                            underline=underline,
                            is_space=True,
                        )
                    )
                    i = j
                else:
                    j = i
                    while j < len(segment) and segment[j] != " ":
                        j += 1
                    word = segment[i:j]
                    w = float(pymupdf.get_text_length(word, fontname=font_code, fontsize=font_size))
                    tokens.append(
                        StyledToken(
                            text=word,
                            width=w,
                            font_code=font_code,
                            font_size=font_size,
                            color=color,
                            bold=bold,
                            italic=italic,
                            underline=underline,
                            is_space=False,
                        )
                    )
                    i = j
    return tokens


def wrap_runs_to_width(
    runs: List[Dict[str, Any]],
    box_width: float,
    line_spacing: float = 1.2,
) -> Tuple[List[WrappedLine], float]:
    """Word-wrap styled runs into lines fitting within box_width and return (lines, total_height)."""
    safe_width = max(20.0, float(box_width))
    tokens = _tokenize_runs(runs)
    lines: List[WrappedLine] = [WrappedLine()]

    for tok in tokens:
        curr = lines[-1]
        if tok.is_newline:
            curr.hard_break_after = True
            lines.append(WrappedLine())
            continue

        if tok.is_space and len(curr.tokens) == 0:
            # Skip leading space at start of wrapped line
            continue

        if not tok.is_space and curr.tokens and curr.width + tok.width > safe_width + 0.5:
            # Pop trailing space on current line
            while curr.tokens and curr.tokens[-1].is_space:
                popped = curr.tokens.pop()
                curr.width = max(0.0, curr.width - popped.width)
            lines.append(WrappedLine())
            curr = lines[-1]

        curr.tokens.append(tok)
        curr.width += tok.width
        curr.max_font_size = max(curr.max_font_size, tok.font_size)

    # Trim trailing spaces on each line
    for ln in lines:
        while ln.tokens and ln.tokens[-1].is_space:
            popped = ln.tokens.pop()
            ln.width = max(0.0, ln.width - popped.width)
    if lines:
        lines[-1].hard_break_after = True

    total_height = 0.0
    for ln in lines:
        sz = ln.max_font_size if ln.tokens else (runs[0].get("font_size", 12.0) if runs else 12.0)
        total_height += float(sz) * max(1.0, float(line_spacing))

    return lines, round(total_height, 2)


def compute_column_reflow(
    elements: List[Any],
    expanded_heights: Dict[str, float],
    page_height: float,
) -> Tuple[Dict[str, float], List[str]]:
    """
    Calculate downward y-shifts for elements situated below expanded paragraphs
    within the same horizontal column, avoiding overlaps without disturbing shorter edits.
    """
    text_items = [
        el
        for el in elements
        if not el.is_deleted
        and el.element_type in {"text", "signature"}
        and el.bounding_box
        and len(el.bounding_box) == 4
    ]
    text_items.sort(key=lambda e: (e.bounding_box[1], e.bounding_box[0]))

    shifts: Dict[str, float] = {el.id: 0.0 for el in text_items}
    warnings: List[str] = []

    for i, el in enumerate(text_items):
        orig_h = max(1.0, float(el.bounding_box[3]) - float(el.bounding_box[1]))
        new_h = expanded_heights.get(el.id, orig_h)
        delta = new_h - orig_h
        if delta <= 1.5:
            continue

        el_x0, el_y0, el_x1, el_y1 = [float(v) for v in el.bounding_box]
        el_shifted_bot = el_y1 + shifts[el.id] + delta

        for other in text_items[i + 1 :]:
            o_x0, o_y0, o_x1, o_y1 = [float(v) for v in other.bounding_box]
            # Must be below the expanded element and share horizontal column overlap
            if o_y0 < el_y1 - 2.0:
                continue
            overlap_w = min(el_x1, o_x1) - max(el_x0, o_x0)
            min_w = min(el_x1 - el_x0, o_x1 - o_x0)
            if overlap_w <= max(4.0, min_w * 0.15):
                continue

            current_other_top = o_y0 + shifts[other.id]
            min_allowed_top = el_shifted_bot + 3.0
            if current_other_top < min_allowed_top:
                shifts[other.id] += min_allowed_top - current_other_top

    # Verify page bottom margin
    bottom_limit = page_height - 18.0
    for el in text_items:
        shift = shifts.get(el.id, 0.0)
        new_h = expanded_heights.get(el.id, float(el.bounding_box[3]) - float(el.bounding_box[1]))
        final_bot = float(el.bounding_box[1]) + shift + new_h
        if final_bot > bottom_limit:
            warnings.append(
                f"Content near bottom of page overflows available page height ({round(final_bot - bottom_limit, 1)}pt)."
            )
            break

    return shifts, warnings
