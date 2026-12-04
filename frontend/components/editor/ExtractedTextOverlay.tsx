"use client";

import { EditorElement } from "@/types/editor";
import { pdfBboxToScreenRect } from "@/utils/coordinates";
import { cn } from "@/utils/cn";

interface ExtractedTextOverlayProps {
  elements: EditorElement[];
  scale: number;
  selectedElementId: string | null;
  selectedElementIds?: string[];
  onSelectElement: (
    elementId: string,
    opts?: { shift?: boolean; toggle?: boolean }
  ) => void;
  showHitboxes?: boolean;
}

export function ExtractedTextOverlay({
  elements,
  scale,
  selectedElementId,
  selectedElementIds = [],
  onSelectElement,
  showHitboxes = true,
}: ExtractedTextOverlayProps) {
  if (!showHitboxes) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      {elements
        .filter(
          (el) =>
            !el.is_deleted &&
            (el.source_type === "original" || el.source_type === "ocr")
        )
        .map((el) => {
          const rect = pdfBboxToScreenRect(el.bbox, scale);
          const isSelected =
            el.id === selectedElementId || selectedElementIds.includes(el.id);
          const isModifiedText =
            el.element_type === "text" &&
            el.original_metadata &&
            typeof el.original_metadata.content === "string" &&
            el.content !== el.original_metadata.content;

          return (
            <button
              key={el.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectElement(el.id, {
                  shift: e.shiftKey,
                  toggle: e.ctrlKey || e.metaKey,
                });
              }}
              style={{
                left: rect.left,
                top: rect.top,
                width: rect.width,
                height: rect.height,
              }}
              title={
                el.element_type === "text"
                  ? el.content || "Original text"
                  : "Original PDF image region"
              }
              className={cn(
                "pointer-events-auto absolute flex items-start rounded-[2px] border text-left transition-colors cursor-pointer",
                isSelected
                  ? "border-blue-600 bg-blue-500/15 ring-2 ring-blue-500/30"
                  : isModifiedText
                  ? "border-emerald-500/70 bg-white/95"
                  : "border-transparent hover:border-blue-400/70 hover:bg-blue-400/5"
              )}
            >
              {isModifiedText && el.element_type === "text" && (
                <span
                  className="block w-full overflow-hidden whitespace-pre-wrap break-words leading-snug"
                  style={{
                    fontSize: `${Math.max(6, (el.properties.font_size || 12) * scale)}px`,
                    color: el.properties.color || "#000000",
                    fontWeight: el.properties.bold ? 700 : 400,
                    fontStyle: el.properties.italic ? "italic" : "normal",
                    textAlign: el.properties.align || "left",
                  }}
                >
                  {el.content}
                </span>
              )}
            </button>
          );
        })}
    </div>
  );
}
