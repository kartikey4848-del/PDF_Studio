"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  PanelLeft,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { ExtractedTextOverlay } from "@/components/editor/ExtractedTextOverlay";
import { FabricEditingLayer } from "@/components/editor/FabricEditingLayer";
import { PdfViewer } from "@/components/pdf-viewer/PdfViewer";
import { PropertiesPanel } from "@/components/properties/PropertiesPanel";
import { EditorLeftSidebar } from "@/components/sidebar/EditorLeftSidebar";
import { EditorHeaderToolbar } from "@/components/toolbar/EditorHeaderToolbar";
import { Button } from "@/components/ui/button";
import { useRequireAuth } from "@/hooks/useRequireAuth";
import { documentsApi } from "@/services/documentsApi";
import { exportsApi } from "@/services/exportsApi";
import { useEditorStore } from "@/stores/editorStore";
import { DocumentDetail } from "@/types/document";
import { computePageReflow } from "@/utils/layoutEngine";

export default function EditorPage() {
  const params = useParams<{ documentId: string }>();
  const router = useRouter();
  const documentId = params.documentId;
  const { isReady } = useRequireAuth();

  const [docMeta, setDocMeta] = useState<DocumentDetail | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [mobilePropsOpen, setMobilePropsOpen] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isRunningOcr, setIsRunningOcr] = useState(false);

  const {
    activePage,
    zoom,
    selectedElementId,
    selectedElementIds,
    editingElementId,
    editingClickPoint,
    multiSelectMode,
    pages,
    elements,
    assets,
    assetUrls,
    undoStack,
    redoStack,
    isDirty,
    isSaving,
    isLoadingStructure,
    isEncrypted,
    hasDigitalSignature,
    ocrApplied,
    activeTab,
    previewMode,
    error: storeError,
    initializeDocument,
    reanalyzeParagraphs,
    setActivePage,
    setZoom,
    setActiveTab,
    setPreviewMode,
    setMultiSelectMode,
    setEditingElement,
    updateLiveParagraph,
    commitParagraphEdit,
    cancelParagraphEdit,
    selectElement,
    mergeSelectedTextElements,
    executeCommand,
    undo,
    redo,
    deleteSelected,
    copySelected,
    pasteClipboard,
    addNewText,
    addNewShape,
    addAssetToPage,
    replaceSelectedImageWithAsset,
    bringForward,
    sendBackward,
    uploadAsset,
    deleteAsset,
    runOcr,
    managePages,
    saveChanges,
    reset,
  } = useEditorStore();

  useEffect(() => {
    if (!isReady || !documentId) return;
    documentsApi
      .get(documentId)
      .then((res) => setDocMeta(res))
      .catch((err) =>
        setMetaError(err instanceof Error ? err.message : "Failed to load document")
      );
    void initializeDocument(documentId);

    return () => {
      reset();
    };
  }, [isReady, documentId, initializeDocument, reset]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveChanges();
        return;
      }

      if (isTyping) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        copySelected();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
        pasteClipboard();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        deleteSelected();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [saveChanges, undo, redo, copySelected, pasteClipboard, deleteSelected]);

  // Debounced autosave when dirty
  useEffect(() => {
    if (!isDirty || isSaving) return;
    const timer = setTimeout(() => {
      void saveChanges();
    }, 2500);
    return () => clearTimeout(timer);
  }, [isDirty, isSaving, saveChanges]);

  const hasScannedPages = useMemo(
    () => pages.some((p) => p.is_scanned),
    [pages]
  );

  const scrollToPage = useCallback(
    (pageNum: number) => {
      setActivePage(pageNum);
      const el = document.querySelector(`[data-page-number="${pageNum}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    [setActivePage]
  );

  const elementsByPage = useMemo(() => {
    const map: Record<number, typeof elements[string][]> = {};
    for (const el of Object.values(elements)) {
      if (el.is_deleted && !el.original_metadata) continue;
      if (!map[el.page_number]) map[el.page_number] = [];
      map[el.page_number].push(el);
    }
    return map;
  }, [elements]);

  const activePageWarnings = useMemo(() => {
    const pageInfo = pages.find((p) => p.page_number === activePage);
    if (!pageInfo) return [];
    const pageEls = elementsByPage[activePage] || [];
    return computePageReflow(pageEls, pageInfo.height).warnings;
  }, [pages, activePage, elementsByPage]);

  const selectedElement = selectedElementId ? elements[selectedElementId] ?? null : null;

  if (!isReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading workspace...
      </div>
    );
  }

  if (metaError || storeError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-6 text-center">
        <p className="text-sm font-medium text-red-600">{metaError || storeError}</p>
        <Link href="/dashboard" className="mt-4">
          <Button variant="outline">Back to Dashboard</Button>
        </Link>
      </div>
    );
  }

  if (!docMeta || isLoadingStructure) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-600" />
        Analyzing PDF structure and fonts...
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-slate-100">
      <EditorHeaderToolbar
        filename={docMeta.original_filename}
        isDirty={isDirty}
        isSaving={isSaving}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        zoom={zoom}
        previewMode={previewMode}
        isExporting={isExporting}
        onSave={() => void saveChanges()}
        onUndo={undo}
        onRedo={redo}
        onZoomChange={setZoom}
        onTogglePreview={() => setPreviewMode(!previewMode)}
        onExport={async () => {
          setIsExporting(true);
          setExportNotice(null);
          try {
            if (useEditorStore.getState().isDirty) {
              await saveChanges();
            }
            const exported = await exportsApi.exportDocument(docMeta.id);
            router.push(`/exports/${exported.id}`);
          } catch (err) {
            setExportNotice(
              err instanceof Error ? err.message : "Failed to export PDF"
            );
          } finally {
            setIsExporting(false);
          }
        }}
      />

      {(hasDigitalSignature || isEncrypted) && (
        <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            {hasDigitalSignature
              ? "This PDF contains a digital signature. Modifying and exporting will generate an unsigned copy and invalidate original signature verification."
              : "This PDF has encryption restrictions. Some original content may require fallback overlay editing."}
          </span>
        </div>
      )}

      {hasScannedPages && !ocrApplied && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200 bg-blue-50 px-4 py-1.5 text-xs text-blue-900">
          <span>
            Scanned page(s) detected. Run Tesseract OCR to recognize text regions
            for background-cover editing.
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-7 bg-white text-xs"
            disabled={isRunningOcr}
            onClick={async () => {
              setIsRunningOcr(true);
              setExportNotice(null);
              try {
                await runOcr();
              } catch (err) {
                setExportNotice(
                  err instanceof Error ? err.message : "OCR failed"
                );
              } finally {
                setIsRunningOcr(false);
              }
            }}
          >
            {isRunningOcr ? "Running OCR..." : "Run OCR"}
          </Button>
        </div>
      )}

      {activePageWarnings.length > 0 && (
        <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{activePageWarnings[0]}</span>
        </div>
      )}

      {exportNotice && (
        <div className="flex items-center justify-between border-b border-blue-200 bg-blue-50 px-4 py-1.5 text-xs text-blue-800">
          <span>{exportNotice}</span>
          <button type="button" onClick={() => setExportNotice(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main 3-column Workspace */}
      <div className="relative flex flex-1 overflow-hidden">
        {/* Desktop Left Sidebar */}
        <aside className="hidden h-full shrink-0 md:block">
          <EditorLeftSidebar
            documentId={docMeta.id}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            pages={pages}
            docPages={docMeta.pages}
            activePage={activePage}
            elements={elements}
            selectedElementId={selectedElementId}
            selectedElementIds={selectedElementIds}
            multiSelectMode={multiSelectMode}
            assets={assets}
            assetUrls={assetUrls}
            onSelectPage={scrollToPage}
            onSelectElement={(id, pg, opts) => {
              scrollToPage(pg);
              selectElement(id, opts);
            }}
            onToggleMultiSelectMode={() => setMultiSelectMode(!multiSelectMode)}
            onMergeSelectedText={() => mergeSelectedTextElements()}
            onReanalyzeParagraphs={reanalyzeParagraphs}
            onAddText={() => addNewText(activePage)}
            onAddShape={(kind) => addNewShape(activePage, kind)}
            onUploadAsset={async (file) => {
              await uploadAsset(file);
            }}
            onInsertAsset={(asset) => addAssetToPage(activePage, asset)}
            onReplaceSelectedImage={(asset) => replaceSelectedImageWithAsset(asset)}
            onDeleteAsset={(id) => void deleteAsset(id)}
            onManagePage={managePages}
          />
        </aside>

        {/* Mobile Left Drawer */}
        {mobileToolsOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div className="h-full max-w-[90vw] bg-white shadow-xl">
              <EditorLeftSidebar
                documentId={docMeta.id}
                activeTab={activeTab}
                onTabChange={setActiveTab}
                pages={pages}
                docPages={docMeta.pages}
                activePage={activePage}
                elements={elements}
                selectedElementId={selectedElementId}
                selectedElementIds={selectedElementIds}
                multiSelectMode={multiSelectMode}
                assets={assets}
                assetUrls={assetUrls}
                onSelectPage={(pg) => {
                  scrollToPage(pg);
                  setMobileToolsOpen(false);
                }}
                onSelectElement={(id, pg, opts) => {
                  scrollToPage(pg);
                  selectElement(id, opts);
                  if (!multiSelectMode && !opts?.shift && !opts?.toggle) {
                    setMobileToolsOpen(false);
                  }
                }}
                onToggleMultiSelectMode={() => setMultiSelectMode(!multiSelectMode)}
                onMergeSelectedText={() => {
                  mergeSelectedTextElements();
                  setMobileToolsOpen(false);
                }}
                onReanalyzeParagraphs={reanalyzeParagraphs}
                onAddText={() => {
                  addNewText(activePage);
                  setMobileToolsOpen(false);
                }}
                onAddShape={(kind) => {
                  addNewShape(activePage, kind);
                  setMobileToolsOpen(false);
                }}
                onUploadAsset={async (file) => {
                  await uploadAsset(file);
                }}
                onInsertAsset={(asset) => {
                  addAssetToPage(activePage, asset);
                  setMobileToolsOpen(false);
                }}
                onReplaceSelectedImage={(asset) => {
                  replaceSelectedImageWithAsset(asset);
                  setMobileToolsOpen(false);
                }}
                onDeleteAsset={(id) => void deleteAsset(id)}
                onManagePage={managePages}
              />
            </div>
            <div
              className="flex-1 bg-slate-900/40"
              onClick={() => setMobileToolsOpen(false)}
            />
          </div>
        )}

        {/* Center Canvas */}
        <main className="relative flex-1 overflow-auto pb-20 md:pb-8">
          <PdfViewer
            documentId={docMeta.id}
            activePage={activePage}
            zoom={zoom}
            onActivePageChange={setActivePage}
            renderPageOverlay={(pageNumber, scale) => {
              const pageInfo = pages.find((p) => p.page_number === pageNumber);
              const pageEls = elementsByPage[pageNumber] || [];
              return (
                <>
                  <ExtractedTextOverlay
                    elements={pageEls}
                    pageHeight={pageInfo?.height || 842}
                    scale={scale}
                    selectedElementId={previewMode ? null : selectedElementId}
                    selectedElementIds={previewMode ? [] : selectedElementIds}
                    editingElementId={previewMode ? null : editingElementId}
                    editingClickPoint={editingClickPoint}
                    onSelectElement={(id, opts) => {
                      selectElement(id, opts);
                      if (!multiSelectMode && !opts?.shift && !opts?.toggle) {
                        const targetEl = useEditorStore.getState().elements[id];
                        if (targetEl?.element_type === "text") {
                          setEditingElement(
                            id,
                            opts?.clientX !== undefined && opts?.clientY !== undefined
                              ? { x: opts.clientX, y: opts.clientY }
                              : null
                          );
                        } else {
                          setMobilePropsOpen(true);
                        }
                      }
                    }}
                    onLiveParagraphChange={updateLiveParagraph}
                    onCommitParagraphEdit={commitParagraphEdit}
                    onCancelEdit={cancelParagraphEdit}
                    showHitboxes={!previewMode}
                  />
                  <FabricEditingLayer
                    pageNumber={pageNumber}
                    pageWidth={pageInfo?.width || 595}
                    pageHeight={pageInfo?.height || 842}
                    scale={scale}
                    elements={pageEls}
                    assetUrls={assetUrls}
                    selectedElementId={previewMode ? null : selectedElementId}
                    editingElementId={previewMode ? null : editingElementId}
                    previewMode={previewMode}
                    onSelectElement={(id, opts) => {
                      selectElement(id, opts);
                      if (id && !multiSelectMode && !opts?.shift && !opts?.toggle) {
                        const targetEl = useEditorStore.getState().elements[id];
                        if (
                          targetEl?.element_type === "text" &&
                          (targetEl.source_type === "original" || targetEl.source_type === "ocr")
                        ) {
                          setEditingElement(
                            id,
                            opts?.clientX !== undefined && opts?.clientY !== undefined
                              ? { x: opts.clientX, y: opts.clientY }
                              : null
                          );
                        } else {
                          setMobilePropsOpen(true);
                        }
                      }
                    }}
                    onStartInlineEdit={(id, pt) => setEditingElement(id, pt ?? null)}
                    onUpdateElement={(id, patch) => {
                      const curr = useEditorStore.getState().elements[id];
                      if (!curr) return;
                      const updated = {
                        ...structuredClone(curr),
                        ...patch,
                        properties: patch.properties
                          ? { ...curr.properties, ...patch.properties }
                          : curr.properties,
                      };
                      executeCommand(patch.commandType || "MOVE_ELEMENT", id, updated);
                    }}
                  />
                </>
              );
            }}
          />
        </main>

        {/* Desktop Right Properties Panel */}
        <aside className="hidden w-72 shrink-0 overflow-y-auto border-l border-slate-200 bg-white lg:block">
          <div className="border-b border-slate-200 px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Properties
          </div>
          <PropertiesPanel
            element={selectedElement}
            selectedCount={selectedElementIds.length}
            onMergeSelected={() => mergeSelectedTextElements()}
            onChange={(id, updated, cmd) => executeCommand(cmd, id, updated)}
            onDelete={deleteSelected}
            onDuplicate={() => {
              copySelected();
              pasteClipboard(activePage);
            }}
            onBringForward={() => selectedElement && bringForward(selectedElement.id)}
            onSendBackward={() => selectedElement && sendBackward(selectedElement.id)}
          />
        </aside>

        {/* Mobile Bottom Bar */}
        <div className="fixed inset-x-0 bottom-0 z-40 flex h-14 items-center justify-between border-t border-slate-200 bg-white px-3 md:hidden">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setMobileToolsOpen(true)}
          >
            <PanelLeft className="h-4 w-4" />
            Tools
          </Button>

          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              disabled={activePage <= 1}
              onClick={() => scrollToPage(Math.max(1, activePage - 1))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-xs font-medium text-slate-600">
              {activePage}/{pages.length || docMeta.page_count}
            </span>
            <Button
              variant="ghost"
              size="icon"
              disabled={activePage >= (pages.length || docMeta.page_count)}
              onClick={() =>
                scrollToPage(Math.min(pages.length || docMeta.page_count, activePage + 1))
              }
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setMobilePropsOpen(true)}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Properties
          </Button>
        </div>

        {/* Mobile Bottom Sheet for Properties */}
        {mobilePropsOpen && (
          <div className="fixed inset-0 z-50 flex flex-col justify-end lg:hidden">
            <div
              className="flex-1 bg-slate-900/40"
              onClick={() => setMobilePropsOpen(false)}
            />
            <div className="max-h-[75vh] overflow-y-auto rounded-t-2xl border-t border-slate-200 bg-white shadow-2xl">
              <div className="sticky top-0 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Properties
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  onClick={() => setMobilePropsOpen(false)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <PropertiesPanel
                element={selectedElement}
                selectedCount={selectedElementIds.length}
                onMergeSelected={() => mergeSelectedTextElements()}
                onChange={(id, updated, cmd) => executeCommand(cmd, id, updated)}
                onDelete={() => {
                  deleteSelected();
                  setMobilePropsOpen(false);
                }}
                onDuplicate={() => {
                  copySelected();
                  pasteClipboard(activePage);
                }}
                onBringForward={() => selectedElement && bringForward(selectedElement.id)}
                onSendBackward={() => selectedElement && sendBackward(selectedElement.id)}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
