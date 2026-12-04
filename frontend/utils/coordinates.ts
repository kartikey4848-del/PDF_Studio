export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type PdfBbox = [number, number, number, number];

export function pdfBboxToScreenRect(bbox: PdfBbox, scale: number): ScreenRect {
  const [x0, y0, x1, y1] = bbox;
  return {
    left: x0 * scale,
    top: y0 * scale,
    width: Math.max(1, (x1 - x0) * scale),
    height: Math.max(1, (y1 - y0) * scale),
  };
}

export function screenRectToPdfBbox(rect: ScreenRect, scale: number): PdfBbox {
  const safeScale = scale > 0 ? scale : 1;
  const x0 = rect.left / safeScale;
  const y0 = rect.top / safeScale;
  const x1 = (rect.left + rect.width) / safeScale;
  const y1 = (rect.top + rect.height) / safeScale;
  return [
    Number(x0.toFixed(2)),
    Number(y0.toFixed(2)),
    Number(x1.toFixed(2)),
    Number(y1.toFixed(2)),
  ];
}

export function clampBboxToPage(
  bbox: PdfBbox,
  pageWidth: number,
  pageHeight: number
): PdfBbox {
  const x0 = Math.max(0, Math.min(bbox[0], pageWidth));
  const y0 = Math.max(0, Math.min(bbox[1], pageHeight));
  const x1 = Math.max(x0 + 2, Math.min(bbox[2], pageWidth));
  const y1 = Math.max(y0 + 2, Math.min(bbox[3], pageHeight));
  return [
    Number(x0.toFixed(2)),
    Number(y0.toFixed(2)),
    Number(x1.toFixed(2)),
    Number(y1.toFixed(2)),
  ];
}

/**
 * Estimates whether replacement text will overflow a single-line or multi-line PDF bounding box.
 */
export function estimateTextOverflow(
  text: string,
  fontSize: number,
  bbox: PdfBbox
): boolean {
  if (!text) return false;
  const boxWidth = Math.max(1, bbox[2] - bbox[0]);
  const boxHeight = Math.max(1, bbox[3] - bbox[1]);
  const avgCharWidth = fontSize * 0.52;
  const charsPerLine = Math.max(1, boxWidth / avgCharWidth);
  const linesAvailable = Math.max(1, Math.floor(boxHeight / (fontSize * 1.15)));
  const totalCapacity = charsPerLine * linesAvailable;
  return text.length > totalCapacity * 1.15;
}
