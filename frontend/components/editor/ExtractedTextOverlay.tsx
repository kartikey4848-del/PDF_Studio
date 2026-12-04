"use client";

import { useMemo } from "react";
import { WordParagraphEditor } from "@/components/editor/WordParagraphEditor";
import { EditorElement, TextRun } from "@/types/editor";
import { cn } from "@/utils/cn";
import { PdfBbox, pdfBboxToScreenRect } from "@/utils/coordinates";
import { computePageReflow, mapFontToCss, normalizeRuns } from "@/utils/layoutEngine";

interface ExtractedTextOverlayProps {
  elements: EditorElement[];
  pageHeight: number;
  scale: number;
  selectedElementId: string | null;
  selectedElementIds?: string[];
  editingElementId: string | null;
  editingClickPoint: { x: number; y: number } | null;
  onSelectElement: (
    elementId: string,
    opts?: { shift?: boolean; toggle?: boolean; clientX?: number; clientY?: number }
  ) => void;
  onLiveParagraphChange: (
    elementId: string,
    runs: TextRun[],
    plainText: string,
    measuredHeightPts: number
  ) => void;
  onCommitParagraphEdit: (
    elementId: string,
    runs: TextRun[],
    plainText: string,
    measuredHeightPts: number
  ) => void;
  onCancelEdit: () => void;
  showHitboxes?: boolean;
}

function getMaskRects(el: EditorElement): PdfBbox[] {
  const raw = el.original_metadata?.redact_rects;
  if (Array.isArray(raw) && raw.length > 0) {
    const valid = raw.filter(
      (r): r is PdfBbox => Array.isArray(r) && r.length === 4
    );
    if (valid.length > 0) return valid;
  }
  const origBbox = el.original_metadata?.bbox;
  if (Array.isArray(origBbox) && origBbox.length === 4) {
    return [origBbox as PdfBbox];
  }
  return [el.bbox];
}

export function ExtractedTextOverlay({
  elements,
  pageHeight,
  scale,
  selectedElementId,
  selectedElementIds = [],
  editingElementId,
  editingClickPoint,
  onSelectElement,
  onLiveParagraphChange,
  onCommitParagraphEdit,
  onCancelEdit,
  showHitboxes = true,
}: ExtractedTextOverlayProps) {
  const reflow = useMemo(
    () => computePageReflow(elements, pageHeight),
    [elements, pageHeight]
  );

  const originalAndOcr = useMemo(
    () =>
      elements.filter(
        (el) =>
          el.source_type === "original" || el.source_type === "ocr"
      ),
    [elements]
  );

  const activeUserTextBeingEdited = useMemo(
    () =>
      elements.find(
        (el) =>
          !el.is_deleted &&
          el.id === editingElementId &&
          el.source_type === "user_created" &&
          el.element_type === "text"
      ) || null,
    [elements, editingElementId]
  );

  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      {/* 1. Opaque masks covering original PDF.js glyphs for deleted, modified, or shifted elements */}
      {originalAndOcr.map((el) => {
        if (el.is_deleted && el.properties.merged_into) return null;
        const shiftY = reflow.shiftsById[el.id] || 0;
        const isModifiedText =
          el.element_type === "text" &&
          el.original_metadata &&
          typeof el.original_metadata.content === "string" &&
          el.content !== el.original_metadata.content;
        const needsMask =
          el.is_deleted ||
          isModifiedText ||
          shiftY > 1 ||
          el.id === editingElementId ||
          Boolean(el.properties.replaced_by_asset_id);

        if (!needsMask) return null;

        const masks = getMaskRects(el);
        const bg = el.properties.background_color || "#ffffff";
        return masks.map((m, idx) => {
          const r = pdfBboxToScreenRect(m, scale);
          return (
            <div
              key={`${el.id}-mask-${idx}`}
              style={{
                left: Math.max(0, r.left - 1),
                top: Math.max(0, r.top - 1),
                width: r.width + 2,
                height: r.height + 2,
                backgroundColor: bg,
              }}
              className="pointer-events-none absolute z-10"
            />
          );
        });
      })}

      {/* 2. Rendered previews & interactive hit-targets for active original/OCR elements */}
      {originalAndOcr
        .filter((el) => !el.is_deleted)
        .map((el) => {
          const shiftY = reflow.shiftsById[el.id] || 0;
          const rect = pdfBboxToScreenRect(
            [el.bbox[0], el.bbox[1] + shiftY, el.bbox[2], el.bbox[3] + shiftY],
            scale
          );
          const expandedH = reflow.expandedHeights[el.id];
          const renderH = Math.max(
            rect.height,
            typeof expandedH === "number" ? expandedH * scale : rect.height
          );

          const isEditing = el.id === editingElementId;
          const isSelected =
            el.id === selectedElementId || selectedElementIds.includes(el.id);
          const isModifiedText =
            el.element_type === "text" &&
            el.original_metadata &&
            typeof el.original_metadata.content === "string" &&
            el.content !== el.original_metadata.content;

          const showReplacementPreview =
            el.element_type === "text" && (isModifiedText || shiftY > 1) && !isEditing;

          if (isEditing && el.element_type === "text") {
            return (
              <WordParagraphEditor
                key={el.id}
                elementId={el.id}
                initialContent={el.content || ""}
                properties={el.properties}
                left={rect.left}
                top={rect.top}
                width={rect.width}
                minHeight={renderH}
                scale={scale}
                clickPoint={editingClickPoint}
                onLiveChange={(runs, text, h) =>
                  onLiveParagraphChange(el.id, runs, text, h)
                }
                onCommitAndClose={(runs, text, h) =>
                  onCommitParagraphEdit(el.id, runs, text, h)
                }
                onCancel={onCancelEdit}
              />
            );
          }

          if (!showHitboxes && !showReplacementPreview) {
            return null;
          }

          const runs = showReplacementPreview
            ? normalizeRuns(el.content, el.properties)
            : [];
          const lineSpacing = el.properties.line_spacing || 1.2;

          return (
            <button
              key={el.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectElement(el.id, {
                  shift: e.shiftKey,
                  toggle: e.ctrlKey || e.metaKey,
                  clientX: e.clientX,
                  clientY: e.clientY,
                });
              }}
              style={{
                left: rect.left,
                top: rect.top,
                width: rect.width + 2,
                minHeight: renderH,
                backgroundColor: showReplacementPreview
                  ? el.properties.background_color || "#ffffff"
                  : undefined,
                textAlign: el.properties.align || "left",
                lineHeight: String(lineSpacing),
              }}
              title={
                el.element_type === "text"
                  ? "Click to edit paragraph"
                  : "Original PDF image region"
              }
              className={cn(
                "pointer-events-auto absolute z-15 block rounded-[2px] border text-left transition-colors cursor-text",
                !showHitboxes
                  ? "border-transparent"
                  : isSelected
                  ? "border-blue-600 bg-blue-500/10 ring-2 ring-blue-500/25"
                  : isModifiedText
                  ? "border-emerald-500/60"
                  : "border-transparent hover:border-blue-400/70 hover:bg-blue-400/5"
              )}
            >
              {showReplacementPreview && (
                <span className="block w-full whitespace-pre-wrap break-words">
                  {runs.map((run, idx) => (
                    <span
                      key={idx}
                      style={{
                        fontSize: `${Math.max(
                          6,
                          (run.font_size || el.properties.font_size || 12) * scale
                        )}px`,
                        fontFamily: mapFontToCss(
                          run.font_family || el.properties.font_family
                        ),
                        color: run.color || el.properties.color || "#000000",
                        fontWeight: run.bold ? 700 : 400,
                        fontStyle: run.italic ? "italic" : "normal",
                        textDecoration: run.underline ? "underline" : "none",
                      }}
                    >
                      {run.text}
                    </span>
                  ))}
                </span>
              )}
            </button>
          );
        })}

      {/* 3. Inline WordParagraphEditor when double-clicking a newly added user text box */}
      {activeUserTextBeingEdited && (
        <WordParagraphEditor
          key={activeUserTextBeingEdited.id}
          elementId={activeUserTextBeingEdited.id}
          initialContent={activeUserTextBeingEdited.content || ""}
          properties={activeUserTextBeingEdited.properties}
          left={pdfBboxToScreenRect(activeUserTextBeingEdited.bbox, scale).left}
          top={pdfBboxToScreenRect(activeUserTextBeingEdited.bbox, scale).top}
          width={pdfBboxToScreenRect(activeUserTextBeingEdited.bbox, scale).width}
          minHeight={pdfBboxToScreenRect(activeUserTextBeingEdited.bbox, scale).height}
          scale={scale}
          clickPoint={editingClickPoint}
          onLiveChange={(runs, text, h) =>
            onLiveParagraphChange(activeUserTextBeingEdited.id, runs, text, h)
          }
          onCommitAndClose={(runs, text, h) =>
            onCommitParagraphEdit(activeUserTextBeingEdited.id, runs, text, h)
          }
          onCancel={onCancelEdit}
        />
      )}
    </div>
  );
}
