from dataclasses import dataclass, field
import io
from typing import Any, Dict, List, Tuple

from PIL import Image
import pymupdf

from app.models.asset import Asset
from app.models.document import Document
from app.models.document_element import DocumentElement
from app.models.document_page import DocumentPage
from app.models.editing_operation import EditingOperation
from app.services.editing.layout_engine import (
    WrappedLine,
    compute_column_reflow,
    map_pymupdf_font,
    normalize_runs,
    wrap_runs_to_width,
)
from app.services.storage.base import StorageBackend


class PDFExportError(RuntimeError):
    """Raised when transactional PDF export or output validation fails."""


@dataclass
class ExportResult:
    pdf_bytes: bytes
    warnings: List[str] = field(default_factory=list)


def _hex_to_rgb01(hex_color: str | None) -> Tuple[float, float, float]:
    if not hex_color or not isinstance(hex_color, str):
        return (0.0, 0.0, 0.0)
    cleaned = hex_color.strip().lstrip("#")
    if len(cleaned) == 3:
        cleaned = "".join(c * 2 for c in cleaned)
    if len(cleaned) != 6:
        return (0.0, 0.0, 0.0)
    try:
        r = int(cleaned[0:2], 16) / 255.0
        g = int(cleaned[2:4], 16) / 255.0
        b = int(cleaned[4:6], 16) / 255.0
        return (r, g, b)
    except ValueError:
        return (0.0, 0.0, 0.0)


def _sample_background_rgb01(page: pymupdf.Page, rect: pymupdf.Rect) -> Tuple[float, float, float]:
    """Sample corner pixel around a region to match scanned/colored backgrounds."""
    try:
        clip = pymupdf.Rect(
            max(0, rect.x0 - 2),
            max(0, rect.y0 - 2),
            min(page.rect.width, rect.x0 + 2),
            min(page.rect.height, rect.y0 + 2),
        )
        if clip.is_empty or clip.width <= 0 or clip.height <= 0:
            return (1.0, 1.0, 1.0)
        pix = page.get_pixmap(clip=clip, alpha=False)
        if pix.n >= 3 and len(pix.samples) >= 3:
            return (pix.samples[0] / 255.0, pix.samples[1] / 255.0, pix.samples[2] / 255.0)
    except Exception:
        pass
    return (1.0, 1.0, 1.0)


def _apply_image_opacity(raw_bytes: bytes, opacity: float) -> bytes:
    if opacity >= 0.99:
        return raw_bytes
    with Image.open(io.BytesIO(raw_bytes)) as im:
        rgba = im.convert("RGBA")
        alpha = rgba.getchannel("A")
        alpha = alpha.point(lambda p: int(p * max(0.05, min(1.0, opacity))))
        rgba.putalpha(alpha)
        out = io.BytesIO()
        rgba.save(out, format="PNG")
        return out.getvalue()


def _build_page_plan(
    orig_page_count: int,
    page_ops: List[EditingOperation],
) -> List[Dict[str, Any]]:
    plan: List[Dict[str, Any]] = [
        {"kind": "orig", "orig_idx": i} for i in range(orig_page_count)
    ]
    for op in page_ops:
        data = op.operation_data or {}
        if op.operation_type == "PAGE_ADD_BLANK":
            plan.append(
                {
                    "kind": "blank",
                    "width": float(data.get("width", 595.0)),
                    "height": float(data.get("height", 842.0)),
                }
            )
        elif op.operation_type == "PAGE_DUPLICATE":
            src = int(data.get("source_page", 1)) - 1
            if 0 <= src < len(plan):
                plan.insert(src + 1, dict(plan[src]))
        elif op.operation_type == "PAGE_DELETE":
            target = int(data.get("deleted_page", 1)) - 1
            if 0 <= target < len(plan) and len(plan) > 1:
                plan.pop(target)
        elif op.operation_type == "PAGE_REORDER":
            order = data.get("new_order") or []
            if len(order) == len(plan) and all(1 <= n <= len(plan) for n in order):
                plan = [plan[n - 1] for n in order]
    return plan


def _draw_rich_wrapped_lines(
    pdf_page: pymupdf.Page,
    rect: pymupdf.Rect,
    lines: List[WrappedLine],
    align: str,
    line_spacing: float,
) -> None:
    """Render styled runs line-by-line preserving bold, italic, underline, color, and alignment."""
    cursor_y = rect.y0
    box_w = max(10.0, rect.width)

    for ln in lines:
        sz = ln.max_font_size if ln.tokens else 12.0
        line_h = float(sz) * max(1.0, float(line_spacing))
        baseline_y = cursor_y + sz * 0.85

        if not ln.tokens:
            cursor_y += line_h
            continue

        space_tokens = [t for t in ln.tokens if t.is_space]
        extra_space = max(0.0, box_w - ln.width)
        justify_extra_per_space = (
            extra_space / len(space_tokens)
            if align == "justify" and not ln.hard_break_after and len(space_tokens) > 0 and extra_space < box_w * 0.45
            else 0.0
        )

        if align == "center":
            cursor_x = rect.x0 + extra_space / 2.0
        elif align == "right":
            cursor_x = rect.x0 + extra_space
        else:
            cursor_x = rect.x0

        for tok in ln.tokens:
            if tok.is_space:
                cursor_x += tok.width + justify_extra_per_space
                continue

            rgb = _hex_to_rgb01(tok.color)
            pdf_page.insert_text(
                pymupdf.Point(cursor_x, baseline_y),
                tok.text,
                fontsize=tok.font_size,
                fontname=tok.font_code,
                color=rgb,
            )
            if tok.underline:
                ul_y = baseline_y + max(1.0, tok.font_size * 0.12)
                pdf_page.draw_line(
                    pymupdf.Point(cursor_x, ul_y),
                    pymupdf.Point(cursor_x + tok.width, ul_y),
                    color=rgb,
                    width=max(0.5, tok.font_size * 0.06),
                )
            cursor_x += tok.width

        cursor_y += line_h


def _collect_erase_rects(el: DocumentElement, fallback_rect: pymupdf.Rect) -> List[pymupdf.Rect]:
    meta = el.original_metadata or {}
    raw_redact_rects = meta.get("redact_rects")
    orig_bbox = meta.get("bbox")
    if isinstance(raw_redact_rects, list) and len(raw_redact_rects) > 0:
        rects = [
            pymupdf.Rect(r[0], r[1], r[2], r[3])
            for r in raw_redact_rects
            if isinstance(r, list) and len(r) == 4
        ]
        if rects:
            return rects
    if isinstance(orig_bbox, list) and len(orig_bbox) == 4:
        return [pymupdf.Rect(orig_bbox[0], orig_bbox[1], orig_bbox[2], orig_bbox[3])]
    return [fallback_rect]


def export_modified_pdf(
    document: Document,
    pages: List[DocumentPage],
    elements: List[DocumentElement],
    operations: List[EditingOperation],
    assets_by_id: Dict[str, Asset],
    storage: StorageBackend,
) -> ExportResult:
    warnings: List[str] = []
    if document.has_digital_signature:
        warnings.append(
            "Original PDF contained a digital signature; exported copy does not preserve signature validity."
        )

    orig_bytes = storage.read_bytes(document.original_storage_key)
    orig_doc = pymupdf.open(stream=orig_bytes, filetype="pdf")
    out_doc = pymupdf.open()

    try:
        page_ops = [
            op
            for op in sorted(operations, key=lambda o: o.created_at)
            if op.operation_type.startswith("PAGE_")
        ]
        page_plan = _build_page_plan(orig_doc.page_count, page_ops)

        for entry in page_plan:
            if entry["kind"] == "orig":
                idx = entry["orig_idx"]
                out_doc.insert_pdf(orig_doc, from_page=idx, to_page=idx)
            else:
                out_doc.new_page(width=entry["width"], height=entry["height"])

        pages_by_id = {p.id: p for p in pages}
        elements_by_page_num: Dict[int, List[DocumentElement]] = {}
        for el in elements:
            p = pages_by_id.get(el.page_id)
            if not p:
                continue
            elements_by_page_num.setdefault(p.page_number, []).append(el)

        for page_num in range(1, out_doc.page_count + 1):
            pdf_page = out_doc[page_num - 1]
            page_els = sorted(
                elements_by_page_num.get(page_num, []),
                key=lambda e: e.z_index,
            )

            # Precompute wrapped heights for modified/new text elements & column reflow
            wrapped_cache: Dict[str, Tuple[List[WrappedLine], float, str, float]] = {}
            expanded_heights: Dict[str, float] = {}

            for el in page_els:
                if el.is_deleted or el.element_type not in {"text", "signature"}:
                    continue
                props = el.properties or {}
                meta = el.original_metadata or {}
                bbox = el.bounding_box or [0, 0, 100, 30]
                box_w = max(10.0, float(bbox[2]) - float(bbox[0]))
                orig_h = max(1.0, float(bbox[3]) - float(bbox[1]))

                content = el.current_content or ""
                is_orig = el.source_type in {"original", "ocr"}
                orig_content = meta.get("content")
                orig_bbox = meta.get("bbox")
                bbox_changed = (
                    isinstance(orig_bbox, list)
                    and len(orig_bbox) == 4
                    and any(abs(float(bbox[i]) - float(orig_bbox[i])) > 1.0 for i in range(4))
                )
                content_changed = orig_content is not None and content != orig_content
                runs = normalize_runs(content, props)
                line_spacing = float(props.get("line_spacing") or meta.get("line_spacing") or 1.2)
                align = str(props.get("align") or meta.get("align") or "left")

                if not is_orig or content_changed or bbox_changed:
                    lines, wrapped_h = wrap_runs_to_width(runs, box_w, line_spacing=line_spacing)
                    wrapped_cache[el.id] = (lines, wrapped_h, align, line_spacing)
                    expanded_heights[el.id] = max(orig_h, wrapped_h)
                else:
                    expanded_heights[el.id] = orig_h

            shifts, reflow_warnings = compute_column_reflow(
                page_els, expanded_heights, float(pdf_page.rect.height)
            )
            for w in reflow_warnings:
                warnings.append(f"Page {page_num}: {w}")

            # 1. Classify redactions, overlay masks, shifted elements, images, and shapes
            redact_targets: List[Tuple[pymupdf.Rect, Tuple[float, float, float]]] = []
            overlay_masks: List[Tuple[pymupdf.Rect, Tuple[float, float, float]]] = []
            text_to_insert: List[DocumentElement] = []
            images_to_insert: List[DocumentElement] = []
            shapes_to_draw: List[DocumentElement] = []

            for el in page_els:
                bbox = el.bounding_box or [0, 0, 100, 30]
                rect = pymupdf.Rect(bbox[0], bbox[1], bbox[2], bbox[3])
                props = el.properties or {}
                meta = el.original_metadata or {}

                if el.source_type in {"original", "ocr"}:
                    if el.is_deleted and props.get("merged_into"):
                        continue

                    orig_content = meta.get("content")
                    orig_bbox = meta.get("bbox")
                    bbox_changed = (
                        isinstance(orig_bbox, list)
                        and len(orig_bbox) == 4
                        and any(abs(float(bbox[i]) - float(orig_bbox[i])) > 1.0 for i in range(4))
                    )
                    content_changed = (
                        el.element_type == "text"
                        and orig_content is not None
                        and el.current_content != orig_content
                    )
                    image_replaced = (
                        el.element_type == "image"
                        and bool(props.get("replaced_by_asset_id"))
                    )
                    was_shifted = shifts.get(el.id, 0.0) > 1.0

                    if el.is_deleted or content_changed or bbox_changed or image_replaced or was_shifted:
                        erase_rects = _collect_erase_rects(el, rect)
                        mode = props.get("replacement_mode", "redact_and_insert")
                        for erase_rect in erase_rects:
                            # Inset vertically slightly on multi-line blocks so neighboring lines are untouched
                            inset = min(0.35, erase_rect.height * 0.05) if erase_rect.height > 6.0 else 0.0
                            safe_erase = pymupdf.Rect(
                                erase_rect.x0,
                                erase_rect.y0 + inset,
                                erase_rect.x1,
                                erase_rect.y1 - inset,
                            )
                            bg_rgb = (
                                _hex_to_rgb01(props.get("background_color"))
                                if props.get("background_color")
                                else _sample_background_rgb01(pdf_page, safe_erase)
                            )
                            if (
                                el.source_type == "ocr"
                                or mode == "overlay_cover"
                                or el.element_type == "image"
                            ):
                                overlay_masks.append((erase_rect, bg_rgb))
                            else:
                                redact_targets.append((safe_erase, bg_rgb))

                    if not el.is_deleted:
                        if el.element_type == "text" and (content_changed or bbox_changed or was_shifted):
                            if el.id not in wrapped_cache:
                                runs = normalize_runs(el.current_content or "", props)
                                line_spacing = float(props.get("line_spacing") or meta.get("line_spacing") or 1.2)
                                align = str(props.get("align") or meta.get("align") or "left")
                                lines, wrapped_h = wrap_runs_to_width(
                                    runs, max(10.0, rect.width), line_spacing=line_spacing
                                )
                                wrapped_cache[el.id] = (lines, wrapped_h, align, line_spacing)
                            text_to_insert.append(el)
                        elif image_replaced:
                            images_to_insert.append(el)
                else:
                    if el.is_deleted:
                        continue
                    if el.element_type in {"text", "signature"}:
                        text_to_insert.append(el)
                    elif el.element_type == "image":
                        images_to_insert.append(el)
                    else:
                        shapes_to_draw.append(el)

            # 2. Apply native PyMuPDF text redactions without removing underlying images
            if redact_targets:
                for erase_rect, fill_rgb in redact_targets:
                    pdf_page.add_redact_annot(erase_rect, fill=fill_rgb)
                pdf_page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE)

            # 3. Apply fallback/OCR background cover masks
            for erase_rect, fill_rgb in overlay_masks:
                pdf_page.draw_rect(erase_rect, color=None, fill=fill_rgb)

            # 4. Draw shapes (rectangles, lines, borders)
            for el in shapes_to_draw:
                bbox = el.bounding_box
                rect = pymupdf.Rect(bbox[0], bbox[1], bbox[2], bbox[3])
                props = el.properties or {}
                stroke_rgb = _hex_to_rgb01(props.get("stroke", "#2563eb"))
                stroke_w = float(props.get("stroke_width", 2))
                fill_raw = props.get("fill")
                fill_rgb = None if not fill_raw or fill_raw == "transparent" else _hex_to_rgb01(fill_raw)

                if el.element_type == "line":
                    mid_y = (rect.y0 + rect.y1) / 2.0
                    pdf_page.draw_line(
                        pymupdf.Point(rect.x0, mid_y),
                        pymupdf.Point(rect.x1, mid_y),
                        color=stroke_rgb,
                        width=max(0.5, stroke_w),
                    )
                else:
                    pdf_page.draw_rect(
                        rect,
                        color=stroke_rgb if stroke_w > 0 else None,
                        fill=fill_rgb,
                        width=stroke_w,
                    )

            # 5. Insert images and logos (PNG, JPEG, sanitized SVG)
            for el in images_to_insert:
                props = el.properties or {}
                asset_id = props.get("replaced_by_asset_id") or props.get("asset_id")
                asset = assets_by_id.get(asset_id) if asset_id else None
                if not asset:
                    continue

                raw_asset = storage.read_bytes(asset.storage_key)
                bbox = el.bounding_box
                rect = pymupdf.Rect(bbox[0], bbox[1], bbox[2], bbox[3])
                opacity = float(props.get("opacity", 1.0))
                rotation = int(round(float(props.get("rotation", 0)))) % 360

                if asset.mime_type == "image/svg+xml":
                    svg_doc = pymupdf.open(stream=raw_asset, filetype="svg")
                    try:
                        svg_pdf_bytes = svg_doc.convert_to_pdf()
                    finally:
                        svg_doc.close()
                    vec_doc = pymupdf.open(stream=svg_pdf_bytes, filetype="pdf")
                    try:
                        pdf_page.show_pdf_page(rect, vec_doc, 0, rotate=rotation)
                    finally:
                        vec_doc.close()
                else:
                    img_bytes = _apply_image_opacity(raw_asset, opacity)
                    pdf_page.insert_image(
                        rect,
                        stream=img_bytes,
                        rotate=rotation,
                        keep_proportion=False,
                    )

            # 6. Insert replacement text, shifted paragraphs, newly added text, and signature blocks
            for el in text_to_insert:
                props = el.properties or {}
                bbox = el.bounding_box
                shift_y = shifts.get(el.id, 0.0)
                rect = pymupdf.Rect(
                    bbox[0],
                    bbox[1] + shift_y,
                    bbox[2],
                    bbox[3] + shift_y,
                )
                content = el.current_content or ""
                if not content.strip():
                    continue

                if el.element_type == "signature":
                    pdf_page.draw_rect(
                        rect,
                        color=_hex_to_rgb01(props.get("stroke", "#334155")),
                        fill=_hex_to_rgb01(props.get("fill", "#f8fafc")),
                        width=1.0,
                    )

                cached = wrapped_cache.get(el.id)
                if cached:
                    lines, wrapped_h, align, line_spacing = cached
                else:
                    runs = normalize_runs(content, props)
                    line_spacing = float(props.get("line_spacing", 1.2))
                    align = str(props.get("align", "left"))
                    lines, wrapped_h = wrap_runs_to_width(
                        runs, max(10.0, rect.width), line_spacing=line_spacing
                    )

                render_rect = pymupdf.Rect(
                    rect.x0,
                    rect.y0,
                    rect.x1,
                    max(rect.y1, rect.y0 + wrapped_h),
                )
                _draw_rich_wrapped_lines(pdf_page, render_rect, lines, align, line_spacing)

        exported_bytes = out_doc.tobytes(garbage=4, deflate=True)
    except Exception as exc:
        raise PDFExportError(f"PDF export failed: {exc}") from exc
    finally:
        out_doc.close()
        orig_doc.close()

    try:
        verify_doc = pymupdf.open(stream=exported_bytes, filetype="pdf")
        if verify_doc.page_count <= 0:
            raise PDFExportError("Exported PDF contains zero pages.")
        verify_doc.close()
    except PDFExportError:
        raise
    except Exception as exc:
        raise PDFExportError("Exported PDF failed integrity verification.") from exc

    return ExportResult(pdf_bytes=exported_bytes, warnings=warnings)
