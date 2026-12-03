from dataclasses import dataclass
import io
from pathlib import Path
import re
import xml.etree.ElementTree as ET

from defusedxml import ElementTree as DefusedET
from PIL import Image


class ImageValidationError(ValueError):
    """Raised when an uploaded image/SVG fails validation."""


ALLOWED_IMAGE_MIMES = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/svg+xml": ".svg",
}

FORBIDDEN_SVG_TAGS = {
    "script",
    "foreignobject",
    "iframe",
    "object",
    "embed",
    "applet",
}


@dataclass
class ValidatedAsset:
    data: bytes
    filename: str
    mime_type: str
    width: int | None
    height: int | None


def sanitize_asset_filename(filename: str | None, ext: str) -> str:
    base = Path(filename or f"asset{ext}").name
    cleaned = re.sub(r"[^A-Za-z0-9._ -]+", "_", base).strip() or f"asset{ext}"
    if not cleaned.lower().endswith(ext):
        cleaned = f"{Path(cleaned).stem}{ext}"
    return cleaned[:160]


def sanitize_svg_bytes(svg_bytes: bytes) -> bytes:
    """Parse SVG with defusedxml, strip dangerous tags/attributes, and re-serialize cleanly."""
    try:
        root = DefusedET.fromstring(svg_bytes)
    except Exception as exc:
        raise ImageValidationError("Malformed or unsafe SVG document.") from exc

    local_root_tag = root.tag.split("}")[-1].lower()
    if local_root_tag != "svg":
        raise ImageValidationError("Invalid SVG root element.")

    def _clean_element(elem: ET.Element) -> None:
        # Remove forbidden child elements
        to_remove = []
        for child in list(elem):
            local_name = child.tag.split("}")[-1].lower()
            if local_name in FORBIDDEN_SVG_TAGS:
                to_remove.append(child)
            else:
                _clean_element(child)
        for child in to_remove:
            elem.remove(child)

        # Remove inline JS event handlers and javascript: hrefs
        for attr_name in list(elem.attrib.keys()):
            lower_attr = attr_name.split("}")[-1].lower()
            val = (elem.attrib.get(attr_name) or "").strip()
            if lower_attr.startswith("on"):
                del elem.attrib[attr_name]
            elif lower_attr in {"href", "src", "xlink:href"} and "javascript:" in val.lower():
                del elem.attrib[attr_name]

    _clean_element(root)
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def validate_and_process_image(
    raw_bytes: bytes,
    filename: str | None,
    content_type: str | None,
    max_size_bytes: int,
) -> ValidatedAsset:
    if not raw_bytes:
        raise ImageValidationError("Uploaded image file is empty.")
    if len(raw_bytes) > max_size_bytes:
        raise ImageValidationError(
            f"Image exceeds maximum allowed size of {max_size_bytes // (1024 * 1024)} MB."
        )

    mime = (content_type or "").lower().strip()
    ext = Path(filename or "").suffix.lower()

    if mime == "image/svg+xml" or ext == ".svg":
        sanitized = sanitize_svg_bytes(raw_bytes)
        safe_name = sanitize_asset_filename(filename, ".svg")
        return ValidatedAsset(
            data=sanitized,
            filename=safe_name,
            mime_type="image/svg+xml",
            width=None,
            height=None,
        )

    if mime and mime not in ALLOWED_IMAGE_MIMES and ext not in {".png", ".jpg", ".jpeg"}:
        raise ImageValidationError("Supported image formats are PNG, JPEG, JPG, and SVG.")

    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            fmt = (img.format or "").upper()
            if fmt not in {"PNG", "JPEG"}:
                raise ImageValidationError("Unsupported raster image format; use PNG or JPEG.")
            width, height = img.size
            resolved_mime = "image/png" if fmt == "PNG" else "image/jpeg"
            resolved_ext = ".png" if fmt == "PNG" else ".jpg"
    except ImageValidationError:
        raise
    except Exception as exc:
        raise ImageValidationError("Corrupted or unreadable image file.") from exc

    safe_name = sanitize_asset_filename(filename, resolved_ext)
    return ValidatedAsset(
        data=raw_bytes,
        filename=safe_name,
        mime_type=resolved_mime,
        width=int(width),
        height=int(height),
    )
