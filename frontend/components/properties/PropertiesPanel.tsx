"use client";

import { useState } from "react";
import {
  AlertTriangle,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  Copy,
  Italic,
  Trash2,
  Underline,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EditorCommandType, EditorElement, TextRun } from "@/types/editor";
import { estimateTextOverflow } from "@/utils/coordinates";
import { applyPatchToRuns, normalizeRuns } from "@/utils/layoutEngine";

interface PropertiesPanelProps {
  element: EditorElement | null;
  selectedCount?: number;
  onMergeSelected?: () => void;
  onChange: (
    elementId: string,
    updated: EditorElement,
    commandType: EditorCommandType
  ) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onBringForward: () => void;
  onSendBackward: () => void;
}

const FONT_OPTIONS = [
  "Helvetica",
  "Helvetica-Bold",
  "Times-Roman",
  "Times-Bold",
  "Courier",
];

export function PropertiesPanel({
  element,
  selectedCount = 0,
  onMergeSelected,
  onChange,
  onDelete,
  onDuplicate,
  onBringForward,
  onSendBackward,
}: PropertiesPanelProps) {
  const [lockAspectRatio, setLockAspectRatio] = useState(true);

  if (selectedCount > 1 && onMergeSelected) {
    return (
      <div className="space-y-4 p-4 text-sm">
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
          <p className="font-semibold text-blue-950">
            {selectedCount} text lines selected
          </p>
          <p className="mt-1 text-xs text-blue-800">
            Merge these lines into a single editable paragraph block so you can
            rewrite the entire section at once.
          </p>
          <Button className="mt-3 w-full" size="sm" onClick={onMergeSelected}>
            Merge &amp; Edit as Paragraph
          </Button>
        </div>
      </div>
    );
  }

  if (!element || element.is_deleted) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center text-sm text-slate-500">
        <p className="font-medium text-slate-700">No element selected</p>
        <p className="mt-1 text-xs text-slate-400">
          Click any extracted PDF text, image, or newly added element on the page to
          edit its properties.
        </p>
      </div>
    );
  }

  const [x0, y0, x1, y1] = element.bbox;
  const width = Math.max(1, Math.round(x1 - x0));
  const height = Math.max(1, Math.round(y1 - y0));

  const updateBbox = (
    nextX: number,
    nextY: number,
    nextW: number,
    nextH: number,
    cmd: EditorCommandType = "RESIZE_ELEMENT"
  ) => {
    const safeW = Math.max(8, nextW);
    const safeH = Math.max(4, nextH);
    onChange(
      element.id,
      {
        ...structuredClone(element),
        bbox: [nextX, nextY, nextX + safeW, nextY + safeH],
      },
      cmd
    );
  };

  const updateProps = (
    patchProps: Record<string, unknown>,
    cmd: EditorCommandType = "UPDATE_TEXT"
  ) => {
    const nextProps = { ...element.properties, ...patchProps };
    const runKeys = ["bold", "italic", "underline", "color", "font_family", "font_size"] as const;
    const runPatch: Partial<TextRun> = {};
    let hasRunPatch = false;
    for (const k of runKeys) {
      if (k in patchProps) {
        (runPatch as Record<string, unknown>)[k] = patchProps[k];
        hasRunPatch = true;
      }
    }
    if (hasRunPatch && (element.element_type === "text" || element.element_type === "signature")) {
      const currRuns = normalizeRuns(element.content, element.properties);
      nextProps.runs = applyPatchToRuns(currRuns, runPatch);
    }

    onChange(
      element.id,
      {
        ...structuredClone(element),
        properties: nextProps,
      },
      cmd
    );
  };

  const isOriginal = element.source_type === "original" || element.source_type === "ocr";
  const originalContent =
    typeof element.original_metadata?.content === "string"
      ? element.original_metadata.content
      : null;

  const hasOverflow =
    element.element_type === "text" &&
    isOriginal &&
    estimateTextOverflow(
      element.content || "",
      element.properties.font_size || 12,
      element.bbox
    );

  return (
    <div className="space-y-5 p-4 text-sm">
      {/* Header + Actions */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {element.element_type}
          </span>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <Badge variant={isOriginal ? "info" : "neutral"}>
              {element.source_type}
            </Badge>
            {typeof element.properties.confidence === "number" && (
              <Badge variant="warning">
                OCR {Math.round(element.properties.confidence)}%
              </Badge>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            onClick={onDuplicate}
            title="Duplicate"
            aria-label="Duplicate element"
          >
            <Copy className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-red-600 hover:bg-red-50"
            onClick={onDelete}
            title="Delete"
            aria-label="Delete element"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Text properties */}
      {(element.element_type === "text" || element.element_type === "signature") && (
        <div className="space-y-3">
          {originalContent && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
              <p className="font-medium text-slate-500">Original PDF Text</p>
              <p className="mt-0.5 text-slate-700">{originalContent}</p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="prop-text-content">
              {isOriginal ? "Replacement Text" : "Text Content"}
            </Label>
            <textarea
              id="prop-text-content"
              rows={5}
              value={element.content || ""}
              onChange={(e) => {
                const val = e.target.value;
                const nextEl = structuredClone(element);
                nextEl.content = val;
                nextEl.properties = {
                  ...nextEl.properties,
                  runs: [
                    {
                      text: val,
                      bold: Boolean(nextEl.properties.bold),
                      italic: Boolean(nextEl.properties.italic),
                      underline: Boolean(nextEl.properties.underline),
                      color: nextEl.properties.color || "#000000",
                      font_family: nextEl.properties.font_family || "Helvetica",
                      font_size: nextEl.properties.font_size || 12,
                    },
                  ],
                };
                onChange(
                  element.id,
                  nextEl,
                  isOriginal ? "REPLACE_TEXT" : "UPDATE_TEXT"
                );
              }}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          {hasOverflow && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Replacement text may overflow the original box width. Reduce font size
                or widen the bounding box below.
              </span>
            </div>
          )}

          {element.properties.font_warning && (
            <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-2.5 text-xs text-blue-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{element.properties.font_warning}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="prop-font">Font</Label>
              <select
                id="prop-font"
                value={element.properties.font_family || "Helvetica"}
                onChange={(e) => updateProps({ font_family: e.target.value })}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900"
              >
                {FONT_OPTIONS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="prop-font-size">Size (pt)</Label>
              <Input
                id="prop-font-size"
                type="number"
                min={6}
                max={120}
                value={element.properties.font_size || 12}
                onChange={(e) =>
                  updateProps({ font_size: Number(e.target.value) || 12 })
                }
                className="h-9 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <Button
                type="button"
                size="icon"
                variant={element.properties.bold ? "secondary" : "outline"}
                className="h-8 w-8"
                onClick={() => updateProps({ bold: !element.properties.bold })}
                aria-label="Bold"
              >
                <Bold className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant={element.properties.italic ? "secondary" : "outline"}
                className="h-8 w-8"
                onClick={() => updateProps({ italic: !element.properties.italic })}
                aria-label="Italic"
              >
                <Italic className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant={element.properties.underline ? "secondary" : "outline"}
                className="h-8 w-8"
                onClick={() => updateProps({ underline: !element.properties.underline })}
                aria-label="Underline"
              >
                <Underline className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant={element.properties.align === "left" || !element.properties.align ? "secondary" : "outline"}
                className="h-8 w-8"
                onClick={() => updateProps({ align: "left" })}
                aria-label="Align left"
              >
                <AlignLeft className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant={element.properties.align === "center" ? "secondary" : "outline"}
                className="h-8 w-8"
                onClick={() => updateProps({ align: "center" })}
                aria-label="Align center"
              >
                <AlignCenter className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant={element.properties.align === "right" ? "secondary" : "outline"}
                className="h-8 w-8"
                onClick={() => updateProps({ align: "right" })}
                aria-label="Align right"
              >
                <AlignRight className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant={element.properties.align === "justify" ? "secondary" : "outline"}
                className="h-8 w-8"
                onClick={() => updateProps({ align: "justify" })}
                aria-label="Justify"
              >
                <AlignJustify className="h-3.5 w-3.5" />
              </Button>
            </div>

            <input
              type="color"
              aria-label="Text color"
              value={element.properties.color || "#000000"}
              onChange={(e) => updateProps({ color: e.target.value })}
              className="h-8 w-9 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="prop-line-spacing">Line Spacing</Label>
            <Input
              id="prop-line-spacing"
              type="number"
              min={1}
              max={2.5}
              step={0.05}
              value={element.properties.line_spacing || 1.2}
              onChange={(e) =>
                updateProps({ line_spacing: Math.max(1, Number(e.target.value) || 1.2) })
              }
              className="h-9 text-xs"
            />
          </div>

          {isOriginal && (
            <div className="space-y-1">
              <Label htmlFor="prop-mode">Replacement Strategy</Label>
              <select
                id="prop-mode"
                value={element.properties.replacement_mode || "redact_and_insert"}
                onChange={(e) =>
                  updateProps({ replacement_mode: e.target.value }, "REPLACE_TEXT")
                }
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900"
              >
                <option value="redact_and_insert">
                  Native Redact &amp; Re-insert
                </option>
                <option value="overlay_cover">
                  Background Cover Overlay (Fallback)
                </option>
              </select>
            </div>
          )}
        </div>
      )}

      {/* Image properties */}
      {element.element_type === "image" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <Label htmlFor="prop-aspect">Lock Aspect Ratio</Label>
            <input
              id="prop-aspect"
              type="checkbox"
              checked={lockAspectRatio}
              onChange={(e) => setLockAspectRatio(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <Label>Opacity</Label>
              <span className="text-slate-500">
                {Math.round((element.properties.opacity ?? 1) * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={element.properties.opacity ?? 1}
              onChange={(e) =>
                updateProps({ opacity: Number(e.target.value) }, "UPDATE_IMAGE")
              }
              className="w-full"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="prop-rotation">Rotation (deg)</Label>
            <Input
              id="prop-rotation"
              type="number"
              min={-180}
              max={180}
              value={element.properties.rotation ?? 0}
              onChange={(e) =>
                updateProps({ rotation: Number(e.target.value) || 0 }, "ROTATE_ELEMENT")
              }
              className="h-9 text-xs"
            />
          </div>
        </div>
      )}

      {/* Shape properties */}
      {(element.element_type === "rect" ||
        element.element_type === "line" ||
        element.element_type === "shape") && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            {element.element_type !== "line" && (
              <div className="space-y-1">
                <Label>Fill Color</Label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={
                      element.properties.fill &&
                      element.properties.fill !== "transparent"
                        ? element.properties.fill
                        : "#dbeafe"
                    }
                    onChange={(e) =>
                      updateProps({ fill: e.target.value }, "UPDATE_SHAPE")
                    }
                    className="h-8 w-9 cursor-pointer rounded border border-slate-200 p-0.5"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-[11px]"
                    onClick={() =>
                      updateProps({ fill: "transparent" }, "UPDATE_SHAPE")
                    }
                  >
                    None
                  </Button>
                </div>
              </div>
            )}

            <div className="space-y-1">
              <Label>Border Color</Label>
              <input
                type="color"
                value={element.properties.stroke || "#2563eb"}
                onChange={(e) =>
                  updateProps({ stroke: e.target.value }, "UPDATE_SHAPE")
                }
                className="h-8 w-9 cursor-pointer rounded border border-slate-200 p-0.5"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="prop-stroke-w">Border Thickness (pt)</Label>
            <Input
              id="prop-stroke-w"
              type="number"
              min={0}
              max={20}
              value={element.properties.stroke_width ?? 2}
              onChange={(e) =>
                updateProps(
                  { stroke_width: Number(e.target.value) || 0 },
                  "UPDATE_SHAPE"
                )
              }
              className="h-9 text-xs"
            />
          </div>
        </div>
      )}

      {/* Position & Dimensions */}
      <div className="space-y-2 border-t border-slate-100 pt-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Position &amp; Size (pt)
        </p>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label className="text-[11px] text-slate-500">X</Label>
            <Input
              type="number"
              value={Math.round(x0)}
              onChange={(e) =>
                updateBbox(Number(e.target.value) || 0, y0, width, height, "MOVE_ELEMENT")
              }
              className="mt-1 h-8 text-xs"
            />
          </div>
          <div>
            <Label className="text-[11px] text-slate-500">Y</Label>
            <Input
              type="number"
              value={Math.round(y0)}
              onChange={(e) =>
                updateBbox(x0, Number(e.target.value) || 0, width, height, "MOVE_ELEMENT")
              }
              className="mt-1 h-8 text-xs"
            />
          </div>
          <div>
            <Label className="text-[11px] text-slate-500">Width</Label>
            <Input
              type="number"
              value={width}
              onChange={(e) => {
                const newW = Math.max(8, Number(e.target.value) || 8);
                const newH =
                  lockAspectRatio && element.element_type === "image"
                    ? Math.round((newW * height) / width)
                    : height;
                updateBbox(x0, y0, newW, newH);
              }}
              className="mt-1 h-8 text-xs"
            />
          </div>
          <div>
            <Label className="text-[11px] text-slate-500">Height</Label>
            <Input
              type="number"
              value={height}
              onChange={(e) => {
                const newH = Math.max(4, Number(e.target.value) || 4);
                const newW =
                  lockAspectRatio && element.element_type === "image"
                    ? Math.round((newH * width) / height)
                    : width;
                updateBbox(x0, y0, newW, newH);
              }}
              className="mt-1 h-8 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Layer order */}
      <div className="flex items-center gap-2 border-t border-slate-100 pt-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-1 text-xs"
          onClick={onBringForward}
        >
          <ArrowUp className="h-3.5 w-3.5" />
          Forward
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-1 text-xs"
          onClick={onSendBackward}
        >
          <ArrowDown className="h-3.5 w-3.5" />
          Backward
        </Button>
      </div>
    </div>
  );
}
