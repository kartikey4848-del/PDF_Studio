"use client";

import { create } from "zustand";
import { AssetItem, editingApi, OperationPayload } from "@/services/editingApi";
import { structureApi } from "@/services/structureApi";
import {
  DocumentStructure,
  EditorCommand,
  EditorCommandType,
  EditorElement,
  StructurePage,
  TextRun,
} from "@/types/editor";
import { normalizeRuns } from "@/utils/layoutEngine";

export type SidebarTab = "pages" | "text" | "images" | "uploads" | "elements";

interface EditorState {
  documentId: string | null;
  activePage: number;
  zoom: number;
  selectedElementId: string | null;
  selectedElementIds: string[];
  editingElementId: string | null;
  editingClickPoint: { x: number; y: number } | null;
  editingBeforeSnapshot: EditorElement | null;
  multiSelectMode: boolean;
  pages: StructurePage[];
  elements: Record<string, EditorElement>;
  assets: AssetItem[];
  assetUrls: Record<string, string>;
  undoStack: EditorCommand[];
  redoStack: EditorCommand[];
  pendingOperations: OperationPayload[];
  clipboard: EditorElement | null;
  isDirty: boolean;
  isSaving: boolean;
  isLoadingStructure: boolean;
  isEncrypted: boolean;
  hasDigitalSignature: boolean;
  ocrApplied: boolean;
  activeTab: SidebarTab;
  previewMode: boolean;
  lastSavedAt: number | null;
  error: string | null;

  initializeDocument: (documentId: string) => Promise<void>;
  refreshStructure: () => Promise<void>;
  reanalyzeParagraphs: () => Promise<void>;
  setActivePage: (pageNumber: number) => void;
  setZoom: (zoom: number) => void;
  setActiveTab: (tab: SidebarTab) => void;
  setPreviewMode: (preview: boolean) => void;
  setMultiSelectMode: (enabled: boolean) => void;
  setEditingElement: (
    elementId: string | null,
    clickPoint?: { x: number; y: number } | null
  ) => void;
  updateLiveParagraph: (
    elementId: string,
    runs: TextRun[],
    plainText: string,
    measuredHeightPts: number
  ) => void;
  commitParagraphEdit: (
    elementId: string,
    runs: TextRun[],
    plainText: string,
    measuredHeightPts: number
  ) => void;
  cancelParagraphEdit: () => void;
  selectElement: (
    elementId: string | null,
    opts?: { shift?: boolean; toggle?: boolean }
  ) => void;
  mergeSelectedTextElements: () => string | null;

  executeCommand: (
    type: EditorCommandType,
    elementId: string,
    after: EditorElement | null,
    beforeOverride?: EditorElement | null
  ) => void;
  undo: () => void;
  redo: () => void;
  deleteSelected: () => void;
  copySelected: () => void;
  pasteClipboard: (pageNumber?: number) => void;

  addNewText: (pageNumber: number, text?: string) => string;
  addNewShape: (
    pageNumber: number,
    shapeKind: "rect" | "circle" | "line" | "border" | "signature"
  ) => string;
  addAssetToPage: (pageNumber: number, asset: AssetItem) => string;
  replaceSelectedImageWithAsset: (asset: AssetItem) => boolean;
  bringForward: (elementId: string) => void;
  sendBackward: (elementId: string) => void;

  uploadAsset: (file: File) => Promise<AssetItem>;
  deleteAsset: (assetId: string) => Promise<void>;
  runOcr: () => Promise<void>;
  managePages: (
    action: "add_blank" | "duplicate" | "delete" | "reorder",
    pageNumber?: number,
    newOrder?: number[]
  ) => Promise<void>;

  saveChanges: () => Promise<void>;
  reset: () => void;
}

function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `el_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function toOperationPayload(
  type: EditorCommandType,
  target: EditorElement
): OperationPayload {
  return {
    operation_type: type,
    element_id: target.id,
    page_number: target.page_number,
    element_type: target.element_type,
    source_type: target.source_type,
    content: target.content,
    bbox: target.bbox,
    original_metadata: target.original_metadata,
    properties: target.properties as Record<string, unknown>,
    z_index: target.z_index,
    is_deleted: Boolean(target.is_deleted),
  };
}

function hydrateFromStructure(structure: DocumentStructure) {
  const elements: Record<string, EditorElement> = {};
  for (const page of structure.pages) {
    for (const el of page.elements) {
      elements[el.id] = { ...el, page_number: page.page_number };
    }
  }
  return {
    pages: structure.pages,
    elements,
    isEncrypted: structure.is_encrypted,
    hasDigitalSignature: structure.has_digital_signature,
    ocrApplied: structure.ocr_applied,
  };
}

export const useEditorStore = create<EditorState>((set, get) => ({
  documentId: null,
  activePage: 1,
  zoom: 1.05,
  selectedElementId: null,
  selectedElementIds: [],
  editingElementId: null,
  editingClickPoint: null,
  editingBeforeSnapshot: null,
  multiSelectMode: false,
  pages: [],
  elements: {},
  assets: [],
  assetUrls: {},
  undoStack: [],
  redoStack: [],
  pendingOperations: [],
  clipboard: null,
  isDirty: false,
  isSaving: false,
  isLoadingStructure: false,
  isEncrypted: false,
  hasDigitalSignature: false,
  ocrApplied: false,
  activeTab: "text",
  previewMode: false,
  lastSavedAt: null,
  error: null,

  initializeDocument: async (documentId: string) => {
    set({
      documentId,
      isLoadingStructure: true,
      error: null,
      selectedElementId: null,
      undoStack: [],
      redoStack: [],
      pendingOperations: [],
      isDirty: false,
    });

    try {
      const [structure, assets] = await Promise.all([
        structureApi.getStructure(documentId),
        editingApi.listAssets(documentId),
      ]);

      const urlEntries = await Promise.all(
        assets.map(async (asset) => {
          try {
            const url = await editingApi.fetchAssetObjectUrl(documentId, asset.id);
            return [asset.id, url] as const;
          } catch {
            return [asset.id, ""] as const;
          }
        })
      );

      const assetUrls: Record<string, string> = {};
      for (const [id, url] of urlEntries) {
        if (url) assetUrls[id] = url;
      }

      set({
        ...hydrateFromStructure(structure),
        assets,
        assetUrls,
        activePage: 1,
        selectedElementId: null,
        selectedElementIds: [],
        multiSelectMode: false,
        isLoadingStructure: false,
      });
    } catch (err) {
      set({
        isLoadingStructure: false,
        error: err instanceof Error ? err.message : "Failed to initialize editor",
      });
    }
  },

  refreshStructure: async () => {
    const docId = get().documentId;
    if (!docId) return;
    const structure = await structureApi.getStructure(docId);
    set({ ...hydrateFromStructure(structure) });
  },

  reanalyzeParagraphs: async () => {
    const docId = get().documentId;
    if (!docId) return;
    set({ isLoadingStructure: true, error: null });
    try {
      const structure = await structureApi.analyze(docId, true);
      set({
        ...hydrateFromStructure(structure),
        selectedElementId: null,
        selectedElementIds: [],
        isLoadingStructure: false,
      });
    } catch (err) {
      set({
        isLoadingStructure: false,
        error: err instanceof Error ? err.message : "Failed to re-extract paragraphs",
      });
    }
  },

  setActivePage: (pageNumber) => set({ activePage: pageNumber }),
  setZoom: (zoom) => set({ zoom: Math.max(0.4, Math.min(2.5, zoom)) }),
  setActiveTab: (activeTab) => set({ activeTab }),
  setPreviewMode: (previewMode) =>
    set({
      previewMode,
      editingElementId: null,
      editingClickPoint: null,
      editingBeforeSnapshot: null,
      selectedElementId: previewMode ? null : get().selectedElementId,
      selectedElementIds: previewMode ? [] : get().selectedElementIds,
    }),
  setMultiSelectMode: (multiSelectMode) => set({ multiSelectMode }),
  setEditingElement: (elementId, clickPoint = null) => {
    const state = get();
    const prevId = state.editingElementId;
    if (prevId && prevId !== elementId) {
      const prevEl = state.elements[prevId];
      const snap = state.editingBeforeSnapshot;
      if (prevEl && snap) {
        const changed =
          snap.content !== prevEl.content ||
          JSON.stringify(snap.properties.runs || []) !==
            JSON.stringify(prevEl.properties.runs || []);
        if (changed) {
          const cmdType: EditorCommandType =
            prevEl.source_type === "original" || prevEl.source_type === "ocr"
              ? "REPLACE_TEXT"
              : "UPDATE_TEXT";
          get().executeCommand(cmdType, prevId, prevEl, snap);
        }
      }
    }

    if (!elementId) {
      set({
        editingElementId: null,
        editingClickPoint: null,
        editingBeforeSnapshot: null,
      });
      return;
    }
    const target = get().elements[elementId];
    if (!target || target.is_deleted || target.element_type !== "text") return;
    set({
      editingElementId: elementId,
      editingClickPoint: clickPoint,
      editingBeforeSnapshot: structuredClone(target),
      selectedElementId: elementId,
      selectedElementIds: [elementId],
    });
  },
  updateLiveParagraph: (elementId, runs, plainText, measuredHeightPts) => {
    const curr = get().elements[elementId];
    if (!curr) return;
    const updated: EditorElement = {
      ...structuredClone(curr),
      content: plainText,
      properties: {
        ...curr.properties,
        runs,
        measured_height: measuredHeightPts,
      },
    };
    set((state) => ({
      elements: { ...state.elements, [elementId]: updated },
      isDirty: true,
    }));
  },
  commitParagraphEdit: (elementId, runs, plainText, measuredHeightPts) => {
    const state = get();
    if (state.editingElementId !== elementId) {
      return;
    }
    const curr = state.elements[elementId];
    const snapshot = state.editingBeforeSnapshot;
    if (!curr) {
      set({ editingElementId: null, editingClickPoint: null, editingBeforeSnapshot: null });
      return;
    }

    const updated: EditorElement = {
      ...structuredClone(curr),
      content: plainText,
      properties: {
        ...curr.properties,
        runs,
        measured_height: measuredHeightPts,
      },
    };

    const changed =
      !snapshot ||
      snapshot.content !== updated.content ||
      JSON.stringify(snapshot.properties.runs || []) !== JSON.stringify(runs);

    set({
      editingElementId: null,
      editingClickPoint: null,
      editingBeforeSnapshot: null,
    });

    if (changed) {
      const cmdType: EditorCommandType =
        curr.source_type === "original" || curr.source_type === "ocr"
          ? "REPLACE_TEXT"
          : "UPDATE_TEXT";
      get().executeCommand(cmdType, elementId, updated, snapshot);
    }
  },
  cancelParagraphEdit: () => {
    const state = get();
    const id = state.editingElementId;
    const snapshot = state.editingBeforeSnapshot;
    if (id && snapshot) {
      set((curr) => ({
        elements: { ...curr.elements, [id]: snapshot },
        editingElementId: null,
        editingClickPoint: null,
        editingBeforeSnapshot: null,
      }));
    } else {
      set({
        editingElementId: null,
        editingClickPoint: null,
        editingBeforeSnapshot: null,
      });
    }
  },
  selectElement: (elementId, opts) => {
    if (!elementId) {
      set({ selectedElementId: null, selectedElementIds: [] });
      return;
    }

    const state = get();
    const clicked = state.elements[elementId];
    if (!clicked) return;

    const isToggle = Boolean(opts?.toggle) || state.multiSelectMode;
    const isShift = Boolean(opts?.shift);

    if (isShift && state.selectedElementId && state.elements[state.selectedElementId]) {
      const anchor = state.elements[state.selectedElementId];
      if (anchor.page_number === clicked.page_number) {
        const pageTexts = Object.values(state.elements)
          .filter(
            (e) =>
              !e.is_deleted &&
              e.page_number === clicked.page_number &&
              e.element_type === "text"
          )
          .sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);
        const idxA = pageTexts.findIndex((e) => e.id === anchor.id);
        const idxB = pageTexts.findIndex((e) => e.id === clicked.id);
        if (idxA !== -1 && idxB !== -1) {
          const [start, end] = idxA <= idxB ? [idxA, idxB] : [idxB, idxA];
          const rangeIds = pageTexts.slice(start, end + 1).map((e) => e.id);
          set({ selectedElementId: elementId, selectedElementIds: rangeIds });
          return;
        }
      }
    }

    if (isToggle) {
      const exists = state.selectedElementIds.includes(elementId);
      const nextIds = exists
        ? state.selectedElementIds.filter((id) => id !== elementId)
        : [...state.selectedElementIds, elementId];
      set({
        selectedElementId: nextIds[nextIds.length - 1] ?? null,
        selectedElementIds: nextIds,
      });
      return;
    }

    set({ selectedElementId: elementId, selectedElementIds: [elementId] });
  },

  mergeSelectedTextElements: () => {
    const state = get();
    const candidates = state.selectedElementIds
      .map((id) => state.elements[id])
      .filter(
        (el): el is EditorElement =>
          Boolean(el) && !el.is_deleted && el.element_type === "text"
      )
      .sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);

    if (candidates.length < 2) return null;

    const targetPage = candidates[0].page_number;
    const samePage = candidates.filter((c) => c.page_number === targetPage);
    if (samePage.length < 2) return null;

    const primary = structuredClone(samePage[0]);
    const rest = samePage.slice(1);

    const combinedText = samePage
      .map((c) => (c.content || "").trim())
      .filter(Boolean)
      .join(" ");

    const unionBbox: [number, number, number, number] = [
      Math.min(...samePage.map((c) => c.bbox[0])),
      Math.min(...samePage.map((c) => c.bbox[1])),
      Math.max(...samePage.map((c) => c.bbox[2])),
      Math.max(...samePage.map((c) => c.bbox[3])),
    ];

    const redactRects: [number, number, number, number][] = [];
    for (const item of samePage) {
      const existingRects = item.original_metadata?.redact_rects;
      if (Array.isArray(existingRects) && existingRects.length > 0) {
        for (const r of existingRects) {
          if (Array.isArray(r) && r.length === 4) {
            redactRects.push(r as [number, number, number, number]);
          }
        }
      } else {
        redactRects.push(item.bbox);
      }
    }

    const combinedRuns: TextRun[] = [];
    for (let i = 0; i < samePage.length; i++) {
      const item = samePage[i];
      if (i > 0) {
        const lastRun = combinedRuns[combinedRuns.length - 1];
        combinedRuns.push({
          ...(lastRun || {
            bold: Boolean(primary.properties.bold),
            italic: Boolean(primary.properties.italic),
            underline: Boolean(primary.properties.underline),
            color: primary.properties.color || "#000000",
            font_family: primary.properties.font_family || "Helvetica",
            font_size: primary.properties.font_size || 12,
          }),
          text: " ",
        });
      }
      combinedRuns.push(...normalizeRuns(item.content, item.properties));
    }

    const updatedPrimary: EditorElement = {
      ...primary,
      content: combinedText,
      bbox: unionBbox,
      properties: {
        ...primary.properties,
        runs: combinedRuns,
      },
      original_metadata: {
        ...(primary.original_metadata || {}),
        content: combinedText,
        bbox: unionBbox,
        redact_rects: redactRects,
        editable: true,
      },
    };

    const nextElements = { ...state.elements, [primary.id]: updatedPrimary };
    const nextOps: OperationPayload[] = [
      ...state.pendingOperations,
      toOperationPayload("REPLACE_TEXT", updatedPrimary),
    ];

    for (const sec of rest) {
      const deletedSec: EditorElement = {
        ...structuredClone(sec),
        is_deleted: true,
        properties: {
          ...sec.properties,
          merged_into: primary.id,
        },
      };
      nextElements[sec.id] = deletedSec;
      nextOps.push(toOperationPayload("DELETE_ELEMENT", deletedSec));
    }

    set({
      elements: nextElements,
      pendingOperations: nextOps,
      selectedElementId: primary.id,
      selectedElementIds: [primary.id],
      multiSelectMode: false,
      isDirty: true,
    });
    return primary.id;
  },

  executeCommand: (type, elementId, after, beforeOverride) => {
    const state = get();
    const before =
      beforeOverride !== undefined
        ? beforeOverride
        : state.elements[elementId]
        ? structuredClone(state.elements[elementId])
        : null;

    const cmd: EditorCommand = {
      id: makeId(),
      type,
      elementId,
      pageNumber: after?.page_number ?? before?.page_number ?? state.activePage,
      before,
      after: after ? structuredClone(after) : null,
      timestamp: Date.now(),
    };

    const nextElements = { ...state.elements };
    let opElement: EditorElement | null = after;

    if (after) {
      nextElements[elementId] = structuredClone(after);
    } else if (before) {
      const deleted = { ...structuredClone(before), is_deleted: true };
      nextElements[elementId] = deleted;
      opElement = deleted;
    }

    const nextOps = [...state.pendingOperations];
    if (opElement) {
      nextOps.push(toOperationPayload(type, opElement));
    }

    set({
      elements: nextElements,
      undoStack: [...state.undoStack, cmd],
      redoStack: [],
      pendingOperations: nextOps,
      isDirty: true,
    });
  },

  undo: () => {
    const state = get();
    if (state.undoStack.length === 0) return;

    const cmd = state.undoStack[state.undoStack.length - 1];
    const nextUndo = state.undoStack.slice(0, -1);
    const nextElements = { ...state.elements };
    const nextOps = [...state.pendingOperations];

    if (cmd.before) {
      nextElements[cmd.elementId] = structuredClone(cmd.before);
      nextOps.push(toOperationPayload(cmd.type, cmd.before));
    } else if (cmd.after) {
      const deleted = { ...structuredClone(cmd.after), is_deleted: true };
      nextElements[cmd.elementId] = deleted;
      nextOps.push(toOperationPayload("DELETE_ELEMENT", deleted));
    }

    set({
      elements: nextElements,
      undoStack: nextUndo,
      redoStack: [...state.redoStack, cmd],
      pendingOperations: nextOps,
      isDirty: true,
      selectedElementId:
        state.selectedElementId === cmd.elementId && !cmd.before
          ? null
          : state.selectedElementId,
    });
  },

  redo: () => {
    const state = get();
    if (state.redoStack.length === 0) return;

    const cmd = state.redoStack[state.redoStack.length - 1];
    const nextRedo = state.redoStack.slice(0, -1);
    const nextElements = { ...state.elements };
    const nextOps = [...state.pendingOperations];

    if (cmd.after) {
      nextElements[cmd.elementId] = structuredClone(cmd.after);
      nextOps.push(toOperationPayload(cmd.type, cmd.after));
    } else if (cmd.before) {
      const deleted = { ...structuredClone(cmd.before), is_deleted: true };
      nextElements[cmd.elementId] = deleted;
      nextOps.push(toOperationPayload("DELETE_ELEMENT", deleted));
    }

    set({
      elements: nextElements,
      undoStack: [...state.undoStack, cmd],
      redoStack: nextRedo,
      pendingOperations: nextOps,
      isDirty: true,
    });
  },

  deleteSelected: () => {
    const state = get();
    if (!state.selectedElementId) return;
    const current = state.elements[state.selectedElementId];
    if (!current || current.is_deleted) return;

    state.executeCommand("DELETE_ELEMENT", current.id, {
      ...structuredClone(current),
      is_deleted: true,
    });
    set({ selectedElementId: null });
  },

  copySelected: () => {
    const state = get();
    if (!state.selectedElementId) return;
    const current = state.elements[state.selectedElementId];
    if (!current || current.is_deleted) return;
    set({ clipboard: structuredClone(current) });
  },

  pasteClipboard: (pageNumber) => {
    const state = get();
    if (!state.clipboard) return;
    const targetPage = pageNumber ?? state.activePage;
    const pageObj = state.pages.find((p) => p.page_number === targetPage) ?? state.pages[0];
    if (!pageObj) return;

    const id = makeId();
    const [x0, y0, x1, y1] = state.clipboard.bbox;
    const cloned: EditorElement = {
      ...structuredClone(state.clipboard),
      id,
      page_id: pageObj.id,
      page_number: pageObj.page_number,
      source_type: state.clipboard.element_type === "image" ? "uploaded" : "user_created",
      original_metadata: null,
      bbox: [x0 + 18, y0 + 18, x1 + 18, y1 + 18],
      z_index: Object.keys(state.elements).length + 10,
      is_deleted: false,
    };

    const cmdType: EditorCommandType =
      cloned.element_type === "image"
        ? "ADD_IMAGE"
        : cloned.element_type === "text"
        ? "ADD_TEXT"
        : "ADD_SHAPE";

    state.executeCommand(cmdType, id, cloned, null);
    set({ selectedElementId: id });
  },

  addNewText: (pageNumber, text = "Double-click or edit in properties") => {
    const state = get();
    const pageObj = state.pages.find((p) => p.page_number === pageNumber) ?? state.pages[0];
    const id = makeId();
    const newEl: EditorElement = {
      id,
      page_id: pageObj?.id || "",
      page_number: pageNumber,
      element_type: "text",
      source_type: "user_created",
      content: text,
      bbox: [72, 96, 312, 134],
      original_metadata: null,
      properties: {
        font_family: "Helvetica",
        font_size: 14,
        color: "#0f172a",
        bold: false,
        italic: false,
        underline: false,
        align: "left",
        line_spacing: 1.25,
        runs: [
          {
            text,
            font_family: "Helvetica",
            font_size: 14,
            color: "#0f172a",
            bold: false,
            italic: false,
            underline: false,
          },
        ],
        rotation: 0,
      },
      z_index: Object.keys(state.elements).length + 20,
      editable: true,
    };

    state.executeCommand("ADD_TEXT", id, newEl, null);
    set({
      selectedElementId: id,
      selectedElementIds: [id],
      editingElementId: id,
      editingClickPoint: null,
      editingBeforeSnapshot: structuredClone(newEl),
    });
    return id;
  },

  addNewShape: (pageNumber, shapeKind) => {
    const state = get();
    const pageObj = state.pages.find((p) => p.page_number === pageNumber) ?? state.pages[0];
    const id = makeId();

    const isSignature = shapeKind === "signature";
    const isLine = shapeKind === "line";
    const isBorder = shapeKind === "border";

    const newEl: EditorElement = {
      id,
      page_id: pageObj?.id || "",
      page_number: pageNumber,
      element_type: isSignature ? "signature" : isLine ? "line" : "rect",
      source_type: "user_created",
      content: isSignature ? "Authorized Signature" : null,
      bbox: isBorder
        ? [36, 36, (pageObj?.width || 595) - 36, (pageObj?.height || 842) - 36]
        : isLine
        ? [80, 220, 320, 226]
        : [90, 180, 250, 260],
      original_metadata: null,
      properties: {
        shape_kind: isSignature ? "rect" : shapeKind,
        fill: isBorder || isLine ? "transparent" : isSignature ? "#f8fafc" : "#dbeafe",
        stroke: isSignature ? "#334155" : "#2563eb",
        stroke_width: isBorder ? 2 : 2,
        opacity: 1,
        rotation: 0,
        font_size: 14,
        color: "#0f172a",
      },
      z_index: Object.keys(state.elements).length + 20,
      editable: true,
    };

    state.executeCommand("ADD_SHAPE", id, newEl, null);
    set({ selectedElementId: id });
    return id;
  },

  addAssetToPage: (pageNumber, asset) => {
    const state = get();
    const pageObj = state.pages.find((p) => p.page_number === pageNumber) ?? state.pages[0];
    const id = makeId();

    const aspect =
      asset.width && asset.height && asset.height > 0
        ? asset.width / asset.height
        : 1.5;
    const widthPts = 160;
    const heightPts = Math.round(widthPts / aspect);

    const newEl: EditorElement = {
      id,
      page_id: pageObj?.id || "",
      page_number: pageNumber,
      element_type: "image",
      source_type: "uploaded",
      content: asset.filename,
      bbox: [80, 120, 80 + widthPts, 120 + heightPts],
      original_metadata: null,
      properties: {
        asset_id: asset.id,
        opacity: 1,
        rotation: 0,
      },
      z_index: Object.keys(state.elements).length + 20,
      editable: true,
    };

    state.executeCommand("ADD_IMAGE", id, newEl, null);
    set({ selectedElementId: id });
    return id;
  },

  replaceSelectedImageWithAsset: (asset) => {
    const state = get();
    if (!state.selectedElementId) return false;
    const target = state.elements[state.selectedElementId];
    if (!target || target.element_type !== "image") return false;

    const updated: EditorElement = {
      ...structuredClone(target),
      content: asset.filename,
      properties: {
        ...target.properties,
        asset_id: asset.id,
        replaced_by_asset_id: asset.id,
      },
    };
    state.executeCommand("REPLACE_IMAGE", target.id, updated);
    return true;
  },

  bringForward: (elementId) => {
    const state = get();
    const target = state.elements[elementId];
    if (!target) return;
    const updated = { ...structuredClone(target), z_index: target.z_index + 5 };
    state.executeCommand("MOVE_ELEMENT", elementId, updated);
  },

  sendBackward: (elementId) => {
    const state = get();
    const target = state.elements[elementId];
    if (!target) return;
    const updated = {
      ...structuredClone(target),
      z_index: Math.max(0, target.z_index - 5),
    };
    state.executeCommand("MOVE_ELEMENT", elementId, updated);
  },

  uploadAsset: async (file) => {
    const docId = get().documentId;
    if (!docId) throw new Error("No active document");
    const asset = await editingApi.uploadAsset(docId, file);
    const url = await editingApi.fetchAssetObjectUrl(docId, asset.id);
    set((state) => ({
      assets: [asset, ...state.assets],
      assetUrls: { ...state.assetUrls, [asset.id]: url },
    }));
    return asset;
  },

  deleteAsset: async (assetId) => {
    const docId = get().documentId;
    if (!docId) return;
    await editingApi.deleteAsset(docId, assetId);
    const oldUrl = get().assetUrls[assetId];
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    set((state) => {
      const nextUrls = { ...state.assetUrls };
      delete nextUrls[assetId];
      return {
        assets: state.assets.filter((a) => a.id !== assetId),
        assetUrls: nextUrls,
      };
    });
  },

  managePages: async (action, pageNumber, newOrder) => {
    const docId = get().documentId;
    if (!docId) return;
    if (get().isDirty) {
      await get().saveChanges();
    }
    const structure = await editingApi.managePages(docId, {
      action,
      page_number: pageNumber,
      new_order: newOrder,
    });
    const nextActive = Math.min(get().activePage, structure.page_count);
    set({
      ...hydrateFromStructure(structure),
      activePage: Math.max(1, nextActive),
      selectedElementId: null,
    });
  },

  runOcr: async () => {
    const docId = get().documentId;
    if (!docId) return;
    const structure = await structureApi.runOcr(docId);
    set({ ...hydrateFromStructure(structure) });
  },

  saveChanges: async () => {
    const state = get();
    if (!state.documentId || state.pendingOperations.length === 0 || state.isSaving) {
      return;
    }

    const batch = [...state.pendingOperations];
    set({ isSaving: true, error: null });
    try {
      await editingApi.applyOperations(state.documentId, batch);
      set((curr) => ({
        pendingOperations: curr.pendingOperations.slice(batch.length),
        isDirty: curr.pendingOperations.length > batch.length,
        isSaving: false,
        lastSavedAt: Date.now(),
      }));
    } catch (err) {
      set({
        isSaving: false,
        error: err instanceof Error ? err.message : "Failed to save edits",
      });
      throw err;
    }
  },

  reset: () => {
    const urls = Object.values(get().assetUrls);
    for (const u of urls) {
      URL.revokeObjectURL(u);
    }
    set({
      documentId: null,
      pages: [],
      elements: {},
      assets: [],
      assetUrls: {},
      undoStack: [],
      redoStack: [],
      pendingOperations: [],
      selectedElementId: null,
      isDirty: false,
      isSaving: false,
    });
  },
}));
