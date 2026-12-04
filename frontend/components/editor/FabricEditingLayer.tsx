"use client";

import { useEffect, useRef } from "react";
import {
  Canvas,
  FabricImage,
  FabricObject,
  Line,
  Rect,
  Textbox,
} from "fabric";
import { EditorElement } from "@/types/editor";
import { pdfBboxToScreenRect, screenRectToPdfBbox } from "@/utils/coordinates";

interface FabricEditingLayerProps {
  pageNumber: number;
  pageWidth: number;
  pageHeight: number;
  scale: number;
  elements: EditorElement[];
  assetUrls: Record<string, string>;
  selectedElementId: string | null;
  editingElementId?: string | null;
  previewMode: boolean;
  onSelectElement: (
    elementId: string | null,
    opts?: { shift?: boolean; toggle?: boolean; clientX?: number; clientY?: number }
  ) => void;
  onStartInlineEdit?: (
    elementId: string,
    clickPoint?: { x: number; y: number }
  ) => void;
  onUpdateElement: (
    elementId: string,
    patch: Partial<EditorElement> & { commandType?: "MOVE_ELEMENT" | "RESIZE_ELEMENT" | "ROTATE_ELEMENT" | "UPDATE_TEXT" }
  ) => void;
}

type TaggedFabricObject = FabricObject & { dataElementId?: string };

function isFabricManaged(el: EditorElement): boolean {
  if (el.is_deleted) return false;
  if (el.source_type === "user_created" || el.source_type === "uploaded") {
    return true;
  }
  // Original image replaced by an uploaded asset renders in Fabric layer
  if (el.element_type === "image" && el.properties?.replaced_by_asset_id) {
    return true;
  }
  return false;
}

function mapFontFamily(font?: string): string {
  const f = (font || "Helvetica").toLowerCase();
  if (f.includes("times")) return "Times New Roman, serif";
  if (f.includes("courier")) return "Courier New, monospace";
  return "Inter, Arial, sans-serif";
}

export function FabricEditingLayer({
  pageNumber,
  pageWidth,
  pageHeight,
  scale,
  elements,
  assetUrls,
  selectedElementId,
  editingElementId = null,
  previewMode,
  onSelectElement,
  onStartInlineEdit,
  onUpdateElement,
}: FabricEditingLayerProps) {
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const fabricRef = useRef<Canvas | null>(null);
  const isSyncingRef = useRef(false);

  const elementsRef = useRef(elements);
  elementsRef.current = elements;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const onSelectRef = useRef(onSelectElement);
  onSelectRef.current = onSelectElement;
  const onStartInlineEditRef = useRef(onStartInlineEdit);
  onStartInlineEditRef.current = onStartInlineEdit;
  const onUpdateRef = useRef(onUpdateElement);
  onUpdateRef.current = onUpdateElement;

  const widthPx = Math.max(1, Math.round(pageWidth * scale));
  const heightPx = Math.max(1, Math.round(pageHeight * scale));

  // Initialize Fabric Canvas once per page mount
  useEffect(() => {
    const el = canvasElRef.current;
    if (!el) return;

    const canvas = new Canvas(el, {
      width: widthPx,
      height: heightPx,
      preserveObjectStacking: true,
      selection: true,
    });
    fabricRef.current = canvas;

    const handleSelection = (e: { selected?: FabricObject[] }) => {
      if (isSyncingRef.current) return;
      const target = e.selected?.[0] as TaggedFabricObject | undefined;
      if (target?.dataElementId) {
        onSelectRef.current(target.dataElementId);
      }
    };

    const handleMouseDown = (opt: {
      target?: FabricObject | null;
      scenePoint?: { x: number; y: number };
      e?: MouseEvent | PointerEvent | TouchEvent;
    }) => {
      if (opt.target) return;
      // Clicked empty Fabric space -> check Layer 2 original/OCR hitboxes underneath
      const pt = opt.scenePoint;
      if (!pt) {
        onSelectRef.current(null);
        return;
      }
      const s = scaleRef.current;
      const pdfX = pt.x / s;
      const pdfY = pt.y / s;

      const hit = [...elementsRef.current]
        .reverse()
        .find(
          (item) =>
            !item.is_deleted &&
            (item.source_type === "original" || item.source_type === "ocr") &&
            pdfX >= item.bbox[0] &&
            pdfX <= item.bbox[2] &&
            pdfY >= item.bbox[1] &&
            pdfY <= item.bbox[3]
        );

      const ev = opt.e as MouseEvent | undefined;
      if (hit && hit.element_type === "text") {
        ev?.preventDefault?.();
      }
      onSelectRef.current(hit ? hit.id : null, {
        shift: Boolean(ev?.shiftKey),
        toggle: Boolean(ev?.ctrlKey || ev?.metaKey),
        clientX: ev?.clientX,
        clientY: ev?.clientY,
      });
    };

    const handleDblClick = (opt: {
      target?: FabricObject | null;
      e?: MouseEvent | PointerEvent | TouchEvent;
    }) => {
      const obj = opt.target as TaggedFabricObject | undefined;
      if (!obj?.dataElementId) return;
      const existing = elementsRef.current.find((item) => item.id === obj.dataElementId);
      if (!existing || existing.element_type !== "text") return;
      const ev = opt.e as MouseEvent | undefined;
      onStartInlineEditRef.current?.(
        obj.dataElementId,
        ev ? { x: ev.clientX, y: ev.clientY } : undefined
      );
    };

    const handleModified = (opt: { target?: FabricObject }) => {
      if (isSyncingRef.current) return;
      const obj = opt.target as TaggedFabricObject | undefined;
      if (!obj?.dataElementId) return;

      const s = scaleRef.current;
      const bound = obj.getBoundingRect();
      const pdfBbox = screenRectToPdfBbox(
        {
          left: obj.left ?? bound.left,
          top: obj.top ?? bound.top,
          width: (obj.width || 10) * (obj.scaleX || 1),
          height: (obj.height || 10) * (obj.scaleY || 1),
        },
        s
      );

      const elementId = obj.dataElementId;
      const existing = elementsRef.current.find((item) => item.id === elementId);
      if (!existing) return;

      const patch: Partial<EditorElement> & {
        commandType?: "MOVE_ELEMENT" | "RESIZE_ELEMENT" | "ROTATE_ELEMENT" | "UPDATE_TEXT";
      } = {
        bbox: pdfBbox,
        properties: {
          ...existing.properties,
          rotation: Math.round(obj.angle || 0),
        },
        commandType: "MOVE_ELEMENT",
      };

      if (obj instanceof Textbox) {
        patch.content = obj.text ?? existing.content;
      }

      onUpdateRef.current(elementId, patch);
    };

    const handleTextChanged = (opt: { target?: FabricObject }) => {
      if (isSyncingRef.current) return;
      const obj = opt.target as TaggedFabricObject | undefined;
      const elementId = obj?.dataElementId;
      if (!elementId || !(obj instanceof Textbox)) return;

      onUpdateRef.current(elementId, {
        content: obj.text ?? "",
        commandType: "UPDATE_TEXT",
      });
    };

    canvas.on("selection:created", handleSelection);
    canvas.on("selection:updated", handleSelection);
    canvas.on("mouse:down", handleMouseDown);
    canvas.on("mouse:dblclick", handleDblClick);
    canvas.on("object:modified", handleModified);
    canvas.on("text:changed", handleTextChanged);

    return () => {
      canvas.dispose();
      fabricRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageNumber]);

  // Resize Fabric canvas on zoom changes
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    canvas.setDimensions({ width: widthPx, height: heightPx });
    canvas.renderAll();
  }, [widthPx, heightPx]);

  // Synchronize store elements -> Fabric objects
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;

    let cancelled = false;

    const syncObjects = async () => {
      isSyncingRef.current = true;
      try {
        canvas.clear();
        canvas.selection = !previewMode;

        const managed = elements
          .filter((el) => isFabricManaged(el) && el.id !== editingElementId)
          .sort((a, b) => a.z_index - b.z_index);

        for (const el of managed) {
          if (cancelled) return;
          const rect = pdfBboxToScreenRect(el.bbox, scale);
          const rotation = el.properties.rotation || 0;
          const commonProps = {
            left: rect.left,
            top: rect.top,
            angle: rotation,
            opacity: el.properties.opacity ?? 1,
            selectable: !previewMode,
            evented: !previewMode,
            hasControls: !previewMode,
            cornerColor: "#2563eb",
            borderColor: "#2563eb",
            cornerSize: 8,
            transparentCorners: false,
          };

          let fabObj: TaggedFabricObject | null = null;

          if (el.element_type === "text" || el.element_type === "signature") {
            const fontSizePx = Math.max(8, (el.properties.font_size || 14) * scale);
            const textbox = new Textbox(el.content || "", {
              ...commonProps,
              width: Math.max(40, rect.width),
              fontSize: fontSizePx,
              fontFamily: mapFontFamily(el.properties.font_family),
              fill: el.properties.color || "#0f172a",
              fontWeight: el.properties.bold ? "bold" : "normal",
              fontStyle: el.properties.italic ? "italic" : "normal",
              textAlign: el.properties.align || "left",
              backgroundColor:
                el.element_type === "signature" ? "#f8fafc" : undefined,
              padding: el.element_type === "signature" ? 6 : 2,
            });
            fabObj = textbox as TaggedFabricObject;
          } else if (el.element_type === "line") {
            const line = new Line([0, 0, rect.width, 0], {
              ...commonProps,
              stroke: el.properties.stroke || "#2563eb",
              strokeWidth: Math.max(1, (el.properties.stroke_width || 2) * scale),
            });
            fabObj = line as TaggedFabricObject;
          } else if (el.element_type === "rect" || el.element_type === "shape") {
            const shapeRect = new Rect({
              ...commonProps,
              width: rect.width,
              height: rect.height,
              fill:
                el.properties.fill === "transparent"
                  ? "rgba(0,0,0,0)"
                  : el.properties.fill || "#dbeafe",
              stroke: el.properties.stroke || "#2563eb",
              strokeWidth: Math.max(0, (el.properties.stroke_width ?? 2) * scale),
              rx: 2,
              ry: 2,
            });
            fabObj = shapeRect as TaggedFabricObject;
          } else if (el.element_type === "image") {
            const assetId = el.properties.asset_id;
            const url = assetId ? assetUrls[assetId] : undefined;
            if (url) {
              try {
                const img = await FabricImage.fromURL(url);
                if (cancelled) return;
                const naturalW = img.width || rect.width;
                const naturalH = img.height || rect.height;
                img.set({
                  ...commonProps,
                  scaleX: rect.width / Math.max(1, naturalW),
                  scaleY: rect.height / Math.max(1, naturalH),
                });
                fabObj = img as TaggedFabricObject;
              } catch {
                // Fallback placeholder rect if image URL fails
                fabObj = new Rect({
                  ...commonProps,
                  width: rect.width,
                  height: rect.height,
                  fill: "#f1f5f9",
                  stroke: "#94a3b8",
                  strokeWidth: 1,
                }) as TaggedFabricObject;
              }
            }
          }

          if (fabObj) {
            fabObj.dataElementId = el.id;
            canvas.add(fabObj);
            if (!previewMode && el.id === selectedElementId) {
              canvas.setActiveObject(fabObj);
            }
          }
        }

        canvas.renderAll();
      } finally {
        isSyncingRef.current = false;
      }
    };

    void syncObjects();

    return () => {
      cancelled = true;
    };
  }, [elements, assetUrls, scale, selectedElementId, editingElementId, previewMode]);

  return (
    <div
      className="absolute inset-0 z-20"
      style={{ width: widthPx, height: heightPx }}
    >
      <canvas ref={canvasElRef} />
    </div>
  );
}
