from dataclasses import dataclass, field
import io
from typing import Any, Dict, List, Optional, Tuple

from PIL import Image
import pymupdf

from app.models.asset import Asset
from app.models.document import Document
from app.models.document_element import DocumentElement
from app.models.document_page import DocumentPage
from app.models.editing_operation import EditingOperation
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


def _map_pymupdf_font(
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


def _map_align(align: str | None) -> int:
    if align == "center":
        return pymupdf.TEXT_ALIGN_CENTER
    if align == "right":
        return pymupdf.TEXT_ALIGN_RIGHT
    return pymupdf.TEXT_ALIGN_LEFT


def _sample_background_rgb01(page: pymupdf.Page, rect: pymupdf.Rect) -> Tuple[float, float, float]:
    """Sample top-left corner pixel around a region to match scanned/colored backgrounds."""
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

            # 1. Determine which original elements need redaction vs background cover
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

                    if el.is_deleted and props.get("merged_into"):
                        # Handled by the primary merged paragraph element
                        continue

                    if el.is_deleted or content_changed or bbox_changed or image_replaced:
                        raw_redact_rects = meta.get("redact_rects")
                        if isinstance(raw_redact_rects, list) and len(raw_redact_rects) > 0:
                            erase_rects = [
                                pymupdf.Rect(r[0], r[1], r[2], r[3])
                                for r in raw_redact_rects
                                if isinstance(r, list) and len(r) == 4
                            ]
                        elif isinstance(orig_bbox, list) and len(orig_bbox) == 4:
                            erase_rects = [
                                pymupdf.Rect(orig_bbox[0], orig_bbox[1], orig_bbox[2], orig_bbox[3])
                            ]
                        else:
                            erase_rects = [rect]

                        mode = props.get("replacement_mode", "redact_and_insert")
                        for erase_rect in erase_rects:
                            bg_rgb = (
                                _hex_to_rgb01(props.get("background_color"))
                                if props.get("background_color")
                                else _sample_background_rgb01(pdf_page, erase_rect)
                            )
                            if (
                                el.source_type == "ocr"
                                or mode == "overlay_cover"
                                or el.element_type == "image"
                            ):
                                overlay_masks.append((erase_rect, bg_rgb))
                            else:
                                redact_targets.append((erase_rect, bg_rgb))

                    if not el.is_deleted:
                        if el.element_type == "text" and (content_changed or bbox_changed):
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

            # 6. Insert replacement text, newly added text, and signature blocks
            for el in text_to_insert:
                props = el.properties or {}
                bbox = el.bounding_box
                rect = pymupdf.Rect(bbox[0], bbox[1], bbox[2], bbox[3])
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

                font_code = _map_pymupdf_font(
                    props.get("font_family"),
                    bool(props.get("bold")),
                    bool(props.get("italic")),
                )
                font_size = float(props.get("font_size", 12.0))
                color_rgb = _hex_to_rgb01(props.get("color", "#000000"))
                align = _map_align(props.get("align"))

                # Slightly expand vertical allowance for single-line replacements so descenders fit cleanly
                insert_rect = pymupdf.Rect(rect.x0, rect.y0 - 1, rect.x1 + 2, rect.y1 + 4)
                rc = pdf_page.insert_textbox(
                    insert_rect,
                    content,
                    fontsize=font_size,
                    fontname=font_code,
                    color=color_rgb,
                    align=align,
                )
                # If text overflows rect (rc < 0), retry with scaled-down font size and record warning
                if rc < 0:
                    fitted = False
                    for scale_factor in (0.85, 0.72, 0.6):
                        rc2 = pdf_page.insert_textbox(
                            insert_rect,
                            content,
                            fontsize=max(6.0, font_size * scale_factor),
                            fontname=font_code,
                            color=color_rgb,
                            align=align,
                        )
                        if rc2 >= 0:
                            fitted = True
                            warnings.append(
                                f"Page {page_num}: '{content[:28]}...' was scaled slightly to fit its bounding box."
                            )
                            break
                    if not fitted:
                        # Fallback single-point insertion at baseline so text is never dropped silently
                        pdf_page.insert_text(
                            pymupdf.Point(rect.x0, rect.y0 + font_size),
                            content,
                            fontsize=max(6.0, font_size * 0.75),
                            fontname=font_code,
                            color=color_rgb,
                        )
                        warnings.append(
                            f"Page {page_num}: '{content[:28]}...' exceeded box height and used unconstrained baseline insertion."
                        )

        exported_bytes = out_doc.tobytes(garbage=4, deflate=True)
    except Exception as exc:
        raise PDFExportError(f"PDF export failed: {exc}") from exc
    finally:
        out_doc.close()
        orig_doc.close()

    # Transactional verification: ensure the exported PDF opens cleanly and has valid pages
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
