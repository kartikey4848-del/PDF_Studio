from dataclasses import dataclass
import io
from pathlib import Path
import shutil
from typing import Any, Dict, List, Optional

from PIL import Image
import pymupdf
import pytesseract

from app.services.extraction.pdf_extractor import ExtractedElementData


def find_tesseract_binary() -> Optional[str]:
    on_path = shutil.which("tesseract")
    if on_path:
        return on_path
    common_windows = Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe")
    if common_windows.exists():
        return str(common_windows)
    return None


@dataclass
class OCRPageResult:
    page_number: int
    elements: List[ExtractedElementData]


def group_tesseract_data_to_elements(
    data: Dict[str, List[Any]],
    dpi: int = 200,
) -> List[ExtractedElementData]:
    """Group pytesseract word detections into line-level editable text elements in PDF point coordinates."""
    scale = 72.0 / float(dpi)
    n = len(data.get("text", []))
    lines: Dict[tuple, Dict[str, Any]] = {}

    for i in range(n):
        word = str(data["text"][i] or "").strip()
        if not word:
            continue
        try:
            conf = float(data["conf"][i])
        except (ValueError, TypeError):
            conf = 0.0
        if conf < 15.0:
            continue

        left = float(data["left"][i]) * scale
        top = float(data["top"][i]) * scale
        width = float(data["width"][i]) * scale
        height = float(data["height"][i]) * scale
        if width <= 0 or height <= 0:
            continue

        key = (
            data.get("block_num", [0])[i],
            data.get("par_num", [0])[i],
            data.get("line_num", [0])[i],
        )

        if key not in lines:
            lines[key] = {
                "words": [word],
                "confs": [conf],
                "x0": left,
                "y0": top,
                "x1": left + width,
                "y1": top + height,
            }
        else:
            entry = lines[key]
            entry["words"].append(word)
            entry["confs"].append(conf)
            entry["x0"] = min(entry["x0"], left)
            entry["y0"] = min(entry["y0"], top)
            entry["x1"] = max(entry["x1"], left + width)
            entry["y1"] = max(entry["y1"], top + height)

    elements: List[ExtractedElementData] = []
    for entry in lines.values():
        text_val = " ".join(entry["words"]).strip()
        if not text_val:
            continue
        avg_conf = round(sum(entry["confs"]) / len(entry["confs"]), 1)
        bbox = [
            round(entry["x0"], 2),
            round(entry["y0"], 2),
            round(entry["x1"], 2),
            round(entry["y1"], 2),
        ]
        est_font_size = round(max(8.0, min(48.0, (bbox[3] - bbox[1]) * 0.85)), 1)
        elements.append(
            ExtractedElementData(
                element_type="text",
                source_type="ocr",
                content=text_val,
                bbox=bbox,
                original_metadata={
                    "content": text_val,
                    "bbox": bbox,
                    "confidence": avg_conf,
                    "editable": True,
                },
                properties={
                    "font_family": "Helvetica",
                    "font_size": est_font_size,
                    "color": "#0f172a",
                    "bold": False,
                    "italic": False,
                    "align": "left",
                    "confidence": avg_conf,
                    "replacement_mode": "overlay_cover",
                    "font_warning": "Scanned OCR region uses background-cover replacement mode.",
                },
            )
        )
    return elements


def run_ocr_on_pdf_pages(
    pdf_bytes: bytes,
    page_numbers: List[int],
    dpi: int = 200,
) -> List[OCRPageResult]:
    tesseract_cmd = find_tesseract_binary()
    if not tesseract_cmd:
        raise RuntimeError(
            "Tesseract OCR binary is not installed on this server. Install tesseract-ocr (or run via Docker) to process scanned PDFs."
        )
    pytesseract.pytesseract.tesseract_cmd = tesseract_cmd

    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    results: List[OCRPageResult] = []
    try:
        zoom = dpi / 72.0
        matrix = pymupdf.Matrix(zoom, zoom)
        for page_num in page_numbers:
            if page_num < 1 or page_num > doc.page_count:
                continue
            page = doc[page_num - 1]
            pix = page.get_pixmap(matrix=matrix, alpha=False)
            with Image.open(io.BytesIO(pix.tobytes("png"))) as img:
                ocr_dict = pytesseract.image_to_data(
                    img, output_type=pytesseract.Output.DICT
                )
            elements = group_tesseract_data_to_elements(ocr_dict, dpi=dpi)
            results.append(OCRPageResult(page_number=page_num, elements=elements))
        return results
    finally:
        doc.close()
