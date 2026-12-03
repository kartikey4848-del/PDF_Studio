"use client";

import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Download,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  Redo2,
  Save,
  Settings,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface EditorHeaderToolbarProps {
  filename: string;
  isDirty: boolean;
  isSaving: boolean;
  canUndo: boolean;
  canRedo: boolean;
  zoom: number;
  previewMode: boolean;
  isExporting?: boolean;
  onSave: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoomChange: (zoom: number) => void;
  onTogglePreview: () => void;
  onExport: () => void;
}

export function EditorHeaderToolbar({
  filename,
  isDirty,
  isSaving,
  canUndo,
  canRedo,
  zoom,
  previewMode,
  isExporting = false,
  onSave,
  onUndo,
  onRedo,
  onZoomChange,
  onTogglePreview,
  onExport,
}: EditorHeaderToolbarProps) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-2 sm:px-4">
      {/* Left: Back + Logo + Document Name */}
      <div className="flex min-w-0 items-center gap-2">
        <Link href="/dashboard">
          <Button variant="ghost" size="icon" aria-label="Back to dashboard">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <Link href="/dashboard" className="hidden items-center gap-2 sm:flex">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-blue-600 text-white">
            <FileText className="h-4 w-4" />
          </div>
        </Link>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900 max-w-[140px] sm:max-w-[260px]">
            {filename}
          </p>
        </div>
        {isDirty ? (
          <Badge variant="warning" className="hidden md:inline-flex">
            Unsaved
          </Badge>
        ) : (
          <Badge variant="success" className="hidden md:inline-flex">
            <Check className="mr-1 h-3 w-3" />
            Saved
          </Badge>
        )}
      </div>

      {/* Center: Undo/Redo + Zoom */}
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          disabled={!canUndo}
          onClick={onUndo}
          title="Undo (Ctrl+Z)"
          aria-label="Undo"
        >
          <Undo2 className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          disabled={!canRedo}
          onClick={onRedo}
          title="Redo (Ctrl+Y)"
          aria-label="Redo"
        >
          <Redo2 className="h-4 w-4" />
        </Button>

        <div className="mx-1 hidden h-5 w-px bg-slate-200 sm:block" />

        <Button
          variant="outline"
          size="icon"
          className="hidden sm:inline-flex"
          onClick={() => onZoomChange(Number((zoom - 0.15).toFixed(2)))}
          aria-label="Zoom out"
        >
          <ZoomOut className="h-4 w-4" />
        </Button>
        <span className="hidden min-w-11 text-center text-xs font-medium text-slate-700 sm:inline-block">
          {Math.round(zoom * 100)}%
        </span>
        <Button
          variant="outline"
          size="icon"
          className="hidden sm:inline-flex"
          onClick={() => onZoomChange(Number((zoom + 0.15).toFixed(2)))}
          aria-label="Zoom in"
        >
          <ZoomIn className="h-4 w-4" />
        </Button>
      </div>

      {/* Right: Save, Preview, Export, Profile */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={isSaving || !isDirty}
          onClick={onSave}
        >
          {isSaving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">{isSaving ? "Saving..." : "Save"}</span>
        </Button>

        <Button
          variant={previewMode ? "secondary" : "outline"}
          size="sm"
          onClick={onTogglePreview}
        >
          {previewMode ? (
            <EyeOff className="h-3.5 w-3.5" />
          ) : (
            <Eye className="h-3.5 w-3.5" />
          )}
          <span className="hidden md:inline">
            {previewMode ? "Exit Preview" : "Preview"}
          </span>
        </Button>

        <Button size="sm" onClick={onExport} disabled={isExporting}>
          {isExporting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">Export PDF</span>
        </Button>

        <Link href="/settings" className="hidden lg:inline-flex">
          <Button variant="ghost" size="icon" aria-label="User settings">
            <Settings className="h-4 w-4" />
          </Button>
        </Link>
      </div>
    </header>
  );
}
