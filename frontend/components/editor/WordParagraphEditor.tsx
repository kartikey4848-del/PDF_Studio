"use client";

import { useEffect, useRef } from "react";
import { ElementProperties, TextRun } from "@/types/editor";
import { mapFontToCss, mergeAdjacentRuns, normalizeRuns } from "@/utils/layoutEngine";

interface WordParagraphEditorProps {
  elementId: string;
  initialContent: string;
  properties: ElementProperties;
  left: number;
  top: number;
  width: number;
  minHeight: number;
  scale: number;
  clickPoint: { x: number; y: number } | null;
  onLiveChange: (runs: TextRun[], plainText: string, measuredHeightPts: number) => void;
  onCommitAndClose: (runs: TextRun[], plainText: string, measuredHeightPts: number) => void;
  onCancel: () => void;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function runsToEditorHtml(runs: TextRun[], baseProps: ElementProperties, scale: number): string {
  return runs
    .map((run) => {
      const sz = Math.max(6, (run.font_size || baseProps.font_size || 12) * scale);
      const color = run.color || baseProps.color || "#000000";
      const weight = run.bold ? "700" : "400";
      const style = run.italic ? "italic" : "normal";
      const deco = run.underline ? "underline" : "none";
      const font = mapFontToCss(run.font_family || baseProps.font_family);
      const safeText = escapeHtml(run.text).replace(/\n/g, "<br>");
      return `<span data-run="1" data-bold="${run.bold ? "1" : "0"}" data-italic="${
        run.italic ? "1" : "0"
      }" data-underline="${run.underline ? "1" : "0"}" data-color="${escapeHtml(
        color
      )}" data-font="${escapeHtml(
        run.font_family || baseProps.font_family || "Helvetica"
      )}" data-size="${
        run.font_size || baseProps.font_size || 12
      }" style="font-weight:${weight};font-style:${style};text-decoration:${deco};color:${color};font-size:${sz}px;font-family:${font};">${safeText}</span>`;
    })
    .join("");
}

function rgbToHex(rgb: string): string | null {
  const m = rgb.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (!m) return null;
  const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, "0");
  return `#${toHex(Number(m[1]))}${toHex(Number(m[2]))}${toHex(Number(m[3]))}`;
}

function serializeDomToRuns(
  root: HTMLElement,
  baseProps: ElementProperties,
  scale: number
): { runs: TextRun[]; plainText: string } {
  const collected: TextRun[] = [];

  const defaultRunStyle: Omit<TextRun, "text"> = {
    bold: Boolean(baseProps.bold),
    italic: Boolean(baseProps.italic),
    underline: Boolean(baseProps.underline),
    color: baseProps.color || "#000000",
    font_family: baseProps.font_family || "Helvetica",
    font_size: baseProps.font_size || 12,
  };

  const walk = (node: Node, inherited: Omit<TextRun, "text">) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const val = (node.textContent || "").replace(/\u00a0/g, " ");
      if (val) {
        collected.push({ ...inherited, text: val });
      }
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === "br") {
      collected.push({ ...inherited, text: "\n" });
      return;
    }

    const nextStyle: Omit<TextRun, "text"> = { ...inherited };
    if (tag === "b" || tag === "strong") nextStyle.bold = true;
    if (tag === "i" || tag === "em") nextStyle.italic = true;
    if (tag === "u") nextStyle.underline = true;

    if (el.dataset.bold !== undefined) nextStyle.bold = el.dataset.bold === "1";
    if (el.dataset.italic !== undefined) nextStyle.italic = el.dataset.italic === "1";
    if (el.dataset.underline !== undefined) nextStyle.underline = el.dataset.underline === "1";
    if (el.dataset.color) nextStyle.color = el.dataset.color;
    if (el.dataset.font) nextStyle.font_family = el.dataset.font;
    if (el.dataset.size) nextStyle.font_size = Number(el.dataset.size) || nextStyle.font_size;

    const inlineWeight = el.style.fontWeight;
    if (inlineWeight === "bold" || Number(inlineWeight) >= 600) nextStyle.bold = true;
    else if (inlineWeight === "normal" || inlineWeight === "400") nextStyle.bold = false;

    if (el.style.fontStyle === "italic") nextStyle.italic = true;
    else if (el.style.fontStyle === "normal") nextStyle.italic = false;

    if (el.style.textDecoration.includes("underline")) nextStyle.underline = true;
    if (el.style.color) {
      const hex = rgbToHex(el.style.color);
      if (hex) nextStyle.color = hex;
    }
    if (el.style.fontSize && el.style.fontSize.endsWith("px") && scale > 0) {
      const px = parseFloat(el.style.fontSize);
      if (!Number.isNaN(px) && px > 0) {
        nextStyle.font_size = Number((px / scale).toFixed(2));
      }
    }

    const isBlockDiv = (tag === "div" || tag === "p") && el !== root;
    if (isBlockDiv && collected.length > 0 && !collected[collected.length - 1].text.endsWith("\n")) {
      collected.push({ ...nextStyle, text: "\n" });
    }

    for (const child of Array.from(el.childNodes)) {
      walk(child, nextStyle);
    }
  };

  walk(root, defaultRunStyle);
  const merged = mergeAdjacentRuns(collected);
  const plainText = merged.map((r) => r.text).join("").replace(/\n+$/, "");
  if (merged.length > 0) {
    merged[merged.length - 1].text = merged[merged.length - 1].text.replace(/\n+$/, "");
  }
  return {
    runs: merged.filter((r) => r.text.length > 0),
    plainText,
  };
}

function placeCaretAtPoint(el: HTMLElement, x: number, y: number) {
  const sel = window.getSelection();
  if (!sel) return;

  try {
    const docAny = document as unknown as {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };

    if (typeof docAny.caretPositionFromPoint === "function") {
      const pos = docAny.caretPositionFromPoint(x, y);
      if (pos && el.contains(pos.offsetNode)) {
        const range = document.createRange();
        range.setStart(pos.offsetNode, pos.offset);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        return;
      }
    }
    if (typeof docAny.caretRangeFromPoint === "function") {
      const range = docAny.caretRangeFromPoint(x, y);
      if (range && el.contains(range.startContainer)) {
        sel.removeAllRanges();
        sel.addRange(range);
        return;
      }
    }
  } catch {
    // Fallback to end of paragraph
  }

  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

export function WordParagraphEditor({
  elementId,
  initialContent,
  properties,
  left,
  top,
  width,
  minHeight,
  scale,
  clickPoint,
  onLiveChange,
  onCommitAndClose,
  onCancel,
}: WordParagraphEditorProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const propsRef = useRef(properties);
  propsRef.current = properties;

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;

    const runs = normalizeRuns(initialContent, properties);
    el.innerHTML = runsToEditorHtml(runs, properties, scale);
    el.focus();

    if (clickPoint) {
      requestAnimationFrame(() => {
        if (editorRef.current) {
          placeCaretAtPoint(editorRef.current, clickPoint.x, clickPoint.y);
        }
      });
    }
    // Initialize contenteditable DOM only when switching edited elementId or zoom
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elementId, scale]);

  const measureAndSerialize = () => {
    const el = editorRef.current;
    if (!el) return null;
    const { runs, plainText } = serializeDomToRuns(el, propsRef.current, scaleRef.current);
    const measuredHeightPts = Number(
      (el.scrollHeight / Math.max(0.1, scaleRef.current)).toFixed(2)
    );
    return { runs, plainText, measuredHeightPts };
  };

  const fontSizePx = Math.max(6, (properties.font_size || 12) * scale);
  const lineSpacing = properties.line_spacing || 1.2;

  return (
    <div
      ref={editorRef}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label="Edit paragraph inline"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onInput={() => {
        const res = measureAndSerialize();
        if (res) {
          onLiveChange(res.runs, res.plainText, res.measuredHeightPts);
        }
      }}
      onBlur={() => {
        const res = measureAndSerialize();
        if (res) {
          onCommitAndClose(res.runs, res.plainText, res.measuredHeightPts);
        } else {
          onCancel();
        }
      }}
      onKeyDown={(e) => {
        e.stopPropagation();

        if (e.key === "Escape") {
          e.preventDefault();
          const res = measureAndSerialize();
          if (res) {
            onCommitAndClose(res.runs, res.plainText, res.measuredHeightPts);
          } else {
            onCancel();
          }
          return;
        }

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
          e.preventDefault();
          document.execCommand("bold");
          const res = measureAndSerialize();
          if (res) onLiveChange(res.runs, res.plainText, res.measuredHeightPts);
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "i") {
          e.preventDefault();
          document.execCommand("italic");
          const res = measureAndSerialize();
          if (res) onLiveChange(res.runs, res.plainText, res.measuredHeightPts);
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "u") {
          e.preventDefault();
          document.execCommand("underline");
          const res = measureAndSerialize();
          if (res) onLiveChange(res.runs, res.plainText, res.measuredHeightPts);
        }
      }}
      style={{
        left,
        top: Math.max(0, top - 1),
        width: Math.max(40, width + 4),
        minHeight: Math.max(14, minHeight + 2),
        fontSize: `${fontSizePx}px`,
        lineHeight: String(lineSpacing),
        fontFamily: mapFontToCss(properties.font_family),
        color: properties.color || "#000000",
        textAlign: properties.align || "left",
        backgroundColor: properties.background_color || "#ffffff",
      }}
      className="pointer-events-auto absolute z-30 cursor-text rounded-[2px] px-[1px] py-0 outline-2 outline-blue-600 ring-2 ring-blue-500/20 shadow-xs whitespace-pre-wrap break-words"
    />
  );
}
