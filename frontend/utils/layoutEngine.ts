import { EditorElement, ElementProperties, TextRun } from "@/types/editor";

export function mapFontToCss(font?: string): string {
  const f = (font || "Helvetica").toLowerCase();
  if (f.includes("times")) return '"Times New Roman", Georgia, serif';
  if (f.includes("courier")) return '"Courier New", monospace';
  return 'Arial, Helvetica, "Liberation Sans", sans-serif';
}

export function normalizeRuns(
  content: string | null | undefined,
  properties: ElementProperties
): TextRun[] {
  const text = content || "";
  const raw = properties.runs;
  const fallback: TextRun = {
    text,
    bold: Boolean(properties.bold),
    italic: Boolean(properties.italic),
    underline: Boolean(properties.underline),
    color: properties.color || "#000000",
    font_family: properties.font_family || "Helvetica",
    font_size: properties.font_size || 12,
  };

  if (Array.isArray(raw) && raw.length > 0) {
    const joined = raw.map((r) => r.text || "").join("");
    if (joined.trim() === text.trim()) {
      return raw.map((r) => ({
        text: r.text || "",
        bold: r.bold ?? fallback.bold,
        italic: r.italic ?? fallback.italic,
        underline: r.underline ?? fallback.underline,
        color: r.color || fallback.color,
        font_family: r.font_family || fallback.font_family,
        font_size: r.font_size || fallback.font_size,
      }));
    }
  }
  return [fallback];
}

export function mergeAdjacentRuns(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  for (const r of runs) {
    if (!r.text) continue;
    const prev = out[out.length - 1];
    if (
      prev &&
      Boolean(prev.bold) === Boolean(r.bold) &&
      Boolean(prev.italic) === Boolean(r.italic) &&
      Boolean(prev.underline) === Boolean(r.underline) &&
      (prev.color || "#000000") === (r.color || "#000000") &&
      (prev.font_family || "Helvetica") === (r.font_family || "Helvetica") &&
      Math.abs((prev.font_size || 12) - (r.font_size || 12)) < 0.3
    ) {
      prev.text += r.text;
    } else {
      out.push({ ...r });
    }
  }
  return out;
}

export function runsToPlainText(runs: TextRun[]): string {
  return runs.map((r) => r.text).join("");
}

export function applyPatchToRuns(
  runs: TextRun[],
  patch: Partial<TextRun>
): TextRun[] {
  return mergeAdjacentRuns(
    runs.map((r) => ({
      ...r,
      ...patch,
    }))
  );
}

export interface PageReflowResult {
  shiftsById: Record<string, number>;
  expandedHeights: Record<string, number>;
  warnings: string[];
}

/**
 * Computes live column-aware downward shifts when edited paragraphs grow taller,
 * preventing overlap with subsequent headings or paragraphs while keeping shorter
 * edits in place.
 */
export function computePageReflow(
  elements: EditorElement[],
  pageHeight: number
): PageReflowResult {
  const textItems = elements
    .filter((el) => !el.is_deleted && (el.element_type === "text" || el.element_type === "signature"))
    .sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);

  const shiftsById: Record<string, number> = {};
  const expandedHeights: Record<string, number> = {};
  const warnings: string[] = [];

  for (const el of textItems) {
    shiftsById[el.id] = 0;
    const origH = Math.max(1, el.bbox[3] - el.bbox[1]);
    const measured = el.properties.measured_height;
    expandedHeights[el.id] =
      typeof measured === "number" && measured > origH ? measured : origH;
  }

  for (let i = 0; i < textItems.length; i++) {
    const el = textItems[i];
    const origH = Math.max(1, el.bbox[3] - el.bbox[1]);
    const newH = expandedHeights[el.id];
    const delta = newH - origH;
    if (delta <= 1.5) continue;

    const [elX0, , elX1, elY1] = el.bbox;
    const shiftedBottom = elY1 + shiftsById[el.id] + delta;

    for (let j = i + 1; j < textItems.length; j++) {
      const other = textItems[j];
      const [oX0, oY0, oX1] = other.bbox;
      if (oY0 < elY1 - 2) continue;

      const overlapW = Math.min(elX1, oX1) - Math.max(elX0, oX0);
      const minW = Math.min(elX1 - elX0, oX1 - oX0);
      if (overlapW <= Math.max(4, minW * 0.15)) continue;

      const currOtherTop = oY0 + shiftsById[other.id];
      const minAllowedTop = shiftedBottom + 3;
      if (currOtherTop < minAllowedTop) {
        shiftsById[other.id] += minAllowedTop - currOtherTop;
      }
    }
  }

  const bottomLimit = pageHeight - 18;
  for (const el of textItems) {
    const finalBot = el.bbox[1] + (shiftsById[el.id] || 0) + expandedHeights[el.id];
    if (finalBot > bottomLimit) {
      warnings.push(
        `Paragraph expansion overflows bottom page margin by ${Math.round(finalBot - bottomLimit)}pt.`
      );
      break;
    }
  }

  return { shiftsById, expandedHeights, warnings };
}
