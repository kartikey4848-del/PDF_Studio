"use client";

import { useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  FilePlus2,
  FolderUp,
  ImagePlus,
  Layers,
  Minus,
  PenTool,
  Plus,
  Search,
  Shapes,
  Square,
  Trash2,
  Type,
  Upload,
} from "lucide-react";
import { PdfThumbnailStrip } from "@/components/pdf-viewer/PdfThumbnailStrip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AssetItem } from "@/services/editingApi";
import { SidebarTab } from "@/stores/editorStore";
import { DocumentPageInfo } from "@/types/document";
import { EditorElement, StructurePage } from "@/types/editor";
import { cn } from "@/utils/cn";

interface EditorLeftSidebarProps {
  documentId: string;
  activeTab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  pages: StructurePage[];
  docPages: DocumentPageInfo[];
  activePage: number;
  elements: Record<string, EditorElement>;
  selectedElementId: string | null;
  selectedElementIds: string[];
  multiSelectMode: boolean;
  assets: AssetItem[];
  assetUrls: Record<string, string>;
  onSelectPage: (pageNumber: number) => void;
  onSelectElement: (
    elementId: string,
    pageNumber: number,
    opts?: { shift?: boolean; toggle?: boolean }
  ) => void;
  onToggleMultiSelectMode: () => void;
  onMergeSelectedText: () => void;
  onReanalyzeParagraphs: () => Promise<void>;
  onAddText: () => void;
  onAddShape: (kind: "rect" | "circle" | "line" | "border" | "signature") => void;
  onUploadAsset: (file: File) => Promise<void>;
  onInsertAsset: (asset: AssetItem) => void;
  onReplaceSelectedImage: (asset: AssetItem) => void;
  onDeleteAsset: (assetId: string) => void;
  onManagePage: (
    action: "add_blank" | "duplicate" | "delete" | "reorder",
    pageNumber?: number,
    newOrder?: number[]
  ) => Promise<void>;
}

const TABS: { id: SidebarTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "pages", label: "Pages", icon: Layers },
  { id: "text", label: "Text", icon: Type },
  { id: "images", label: "Images", icon: ImagePlus },
  { id: "uploads", label: "Uploads", icon: FolderUp },
  { id: "elements", label: "Elements", icon: Shapes },
];

export function EditorLeftSidebar({
  documentId,
  activeTab,
  onTabChange,
  pages,
  docPages,
  activePage,
  elements,
  selectedElementId,
  selectedElementIds,
  multiSelectMode,
  assets,
  assetUrls,
  onSelectPage,
  onSelectElement,
  onToggleMultiSelectMode,
  onMergeSelectedText,
  onReanalyzeParagraphs,
  onAddText,
  onAddShape,
  onUploadAsset,
  onInsertAsset,
  onReplaceSelectedImage,
  onDeleteAsset,
  onManagePage,
}: EditorLeftSidebarProps) {
  const [textSearch, setTextSearch] = useState("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isUploadingAsset, setIsUploadingAsset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedElement = selectedElementId ? elements[selectedElementId] : null;
  const isImageSelected = selectedElement?.element_type === "image";

  const searchableTexts = useMemo(() => {
    const query = textSearch.trim().toLowerCase();
    return Object.values(elements)
      .filter((el) => !el.is_deleted && el.element_type === "text" && el.content)
      .filter((el) => (!query ? true : (el.content || "").toLowerCase().includes(query)))
      .sort((a, b) => a.page_number - b.page_number || a.z_index - b.z_index)
      .slice(0, 80);
  }, [elements, textSearch]);

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    setIsUploadingAsset(true);
    try {
      await onUploadAsset(file);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setIsUploadingAsset(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleMovePage = (direction: -1 | 1) => {
    const nums = pages.map((p) => p.page_number);
    const idx = nums.indexOf(activePage);
    if (idx === -1) return;
    const swapIdx = idx + direction;
    if (swapIdx < 0 || swapIdx >= nums.length) return;
    const nextOrder = [...nums];
    [nextOrder[idx], nextOrder[swapIdx]] = [nextOrder[swapIdx], nextOrder[idx]];
    void onManagePage("reorder", undefined, nextOrder);
  };

  return (
    <div className="flex h-full bg-white">
      {/* Vertical icon rail */}
      <div className="flex w-16 shrink-0 flex-col items-center gap-1 border-r border-slate-200 bg-slate-50 py-3">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={cn(
                "flex w-13 flex-col items-center gap-1 rounded-lg py-2 text-[11px] font-medium transition-colors cursor-pointer",
                active
                  ? "bg-blue-50 text-blue-600"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Panel body */}
      <div className="flex w-64 flex-1 flex-col overflow-hidden border-r border-slate-200">
        <div className="border-b border-slate-200 px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
          {TABS.find((t) => t.id === activeTab)?.label}
        </div>

        <div className="flex-1 overflow-y-auto">
          {activeTab === "pages" && (
            <div>
              <div className="grid grid-cols-2 gap-1.5 border-b border-slate-100 p-3">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void onManagePage("add_blank")}
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  Add
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void onManagePage("duplicate", activePage)}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Duplicate
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={activePage <= 1}
                  onClick={() => handleMovePage(-1)}
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                  Move Up
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={activePage >= pages.length}
                  onClick={() => handleMovePage(1)}
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                  Move Down
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="col-span-2 text-red-600 hover:bg-red-50"
                  disabled={pages.length <= 1}
                  onClick={() => void onManagePage("delete", activePage)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Page {activePage}
                </Button>
              </div>
              <PdfThumbnailStrip
                documentId={documentId}
                pages={
                  docPages.length === pages.length
                    ? docPages
                    : pages.map((p) => ({
                        id: p.id,
                        page_number: p.page_number,
                        width: p.width,
                        height: p.height,
                        rotation: p.rotation,
                        is_scanned: p.is_scanned,
                        has_thumbnail: false,
                      }))
                }
                activePage={activePage}
                onSelectPage={onSelectPage}
              />
            </div>
          )}

          {activeTab === "text" && (
            <div className="space-y-3 p-3">
              <Button className="w-full" size="sm" onClick={onAddText}>
                <Plus className="h-4 w-4" />
                Add Text Box
              </Button>

              <div className="grid grid-cols-1 gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
                <Button
                  variant={multiSelectMode ? "secondary" : "outline"}
                  size="sm"
                  className="w-full text-xs"
                  onClick={onToggleMultiSelectMode}
                >
                  {multiSelectMode
                    ? "Multi-Select Active (Tap Lines)"
                    : "Select Range / Multi-Line"}
                </Button>
                <p className="text-[10px] leading-snug text-slate-500">
                  Tip: Hold <strong>Shift + Click</strong> from start line to end
                  line on the page, or toggle Multi-Select above.
                </p>
                {selectedElementIds.length >= 2 && (
                  <Button
                    size="sm"
                    className="w-full text-xs"
                    onClick={onMergeSelectedText}
                  >
                    Merge {selectedElementIds.length} Lines into 1 Paragraph
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 w-full text-[11px] text-slate-600"
                  onClick={() => void onReanalyzeParagraphs()}
                >
                  Re-extract Paragraphs from PDF
                </Button>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <Input
                  value={textSearch}
                  onChange={(e) => setTextSearch(e.target.value)}
                  placeholder="Search PDF text..."
                  className="h-8 pl-8 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-slate-500">
                  Extracted & Added Text ({searchableTexts.length})
                </p>
                {searchableTexts.map((el) => {
                  const isSel =
                    el.id === selectedElementId ||
                    selectedElementIds.includes(el.id);
                  return (
                    <button
                      key={el.id}
                      type="button"
                      onClick={(e) =>
                        onSelectElement(el.id, el.page_number, {
                          shift: e.shiftKey,
                          toggle: e.ctrlKey || e.metaKey || multiSelectMode,
                        })
                      }
                      className={cn(
                        "w-full rounded-lg border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer",
                        isSel
                          ? "border-blue-500 bg-blue-50/70 text-blue-950"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      )}
                    >
                      <p className="line-clamp-2 font-medium">{el.content}</p>
                      <p className="mt-0.5 text-[10px] text-slate-400">
                        Page {el.page_number} • {el.source_type}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {(activeTab === "images" || activeTab === "uploads") && (
            <div className="space-y-3 p-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/svg+xml,.png,.jpg,.jpeg,.svg"
                className="hidden"
                onChange={(e) => void handleFileChange(e.target.files?.[0])}
              />
              <Button
                className="w-full"
                size="sm"
                disabled={isUploadingAsset}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-4 w-4" />
                {isUploadingAsset ? "Uploading..." : "Upload Logo / Image"}
              </Button>
              <p className="text-[11px] text-slate-500">
                Supports PNG, JPEG, and sanitized SVG.
              </p>

              {uploadError && (
                <div className="rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-700">
                  {uploadError}
                </div>
              )}

              {assets.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400">
                  No images uploaded for this session yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {assets.map((asset) => {
                    const url = assetUrls[asset.id];
                    return (
                      <div
                        key={asset.id}
                        className="rounded-lg border border-slate-200 bg-white p-2"
                      >
                        {url && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={url}
                            alt={asset.filename}
                            className="h-24 w-full rounded bg-slate-50 object-contain p-1"
                          />
                        )}
                        <p className="mt-1.5 truncate text-xs font-medium text-slate-800">
                          {asset.filename}
                        </p>
                        <div className="mt-2 flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 flex-1 text-xs"
                            onClick={() => onInsertAsset(asset)}
                          >
                            Insert
                          </Button>
                          {isImageSelected && (
                            <Button
                              size="sm"
                              className="h-7 flex-1 text-xs"
                              onClick={() => onReplaceSelectedImage(asset)}
                            >
                              Replace
                            </Button>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-red-600"
                            onClick={() => onDeleteAsset(asset.id)}
                            aria-label={`Delete ${asset.filename}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === "elements" && (
            <div className="grid grid-cols-1 gap-2 p-3">
              <Button
                variant="outline"
                size="sm"
                className="justify-start"
                onClick={() => onAddShape("rect")}
              >
                <Square className="h-4 w-4 text-blue-600" />
                Add Rectangle
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start"
                onClick={() => onAddShape("line")}
              >
                <Minus className="h-4 w-4 text-blue-600" />
                Add Divider Line
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start"
                onClick={() => onAddShape("border")}
              >
                <Square className="h-4 w-4 text-slate-700" />
                Add Page Border
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start"
                onClick={() => onAddShape("signature")}
              >
                <PenTool className="h-4 w-4 text-emerald-600" />
                Add Signature Block
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
