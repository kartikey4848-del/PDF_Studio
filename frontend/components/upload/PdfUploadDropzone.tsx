"use client";

import { useRef, useState } from "react";
import { AlertCircle, FileUp, Loader2 } from "lucide-react";
import { documentsApi } from "@/services/documentsApi";
import { DocumentDetail } from "@/types/document";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";

interface PdfUploadDropzoneProps {
  onUploaded: (doc: DocumentDetail) => void;
  maxSizeMb?: number;
}

export function PdfUploadDropzone({
  onUploaded,
  maxSizeMb = 50,
}: PdfUploadDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);

    if (
      file.type &&
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setError("Please select a valid PDF document (.pdf).");
      return;
    }

    if (file.size > maxSizeMb * 1024 * 1024) {
      setError(`File exceeds the ${maxSizeMb} MB upload limit.`);
      return;
    }

    setIsUploading(true);
    try {
      const created = await documentsApi.upload(file);
      onUploaded(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload PDF.");
    } finally {
      setIsUploading(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        void handleFile(e.dataTransfer.files?.[0]);
      }}
      className={cn(
        "rounded-xl border-2 border-dashed bg-white p-8 text-center transition-colors",
        isDragging ? "border-blue-500 bg-blue-50/40" : "border-slate-200"
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => void handleFile(e.target.files?.[0])}
        aria-label="Upload PDF file"
      />

      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-blue-600">
        {isUploading ? (
          <Loader2 className="h-6 w-6 animate-spin" />
        ) : (
          <FileUp className="h-6 w-6" />
        )}
      </div>

      <h3 className="mt-4 text-base font-semibold text-slate-900">
        {isUploading ? "Inspecting & uploading PDF..." : "Drop your PDF here"}
      </h3>
      <p className="mt-1 text-sm text-slate-500">
        Supports multi-page, rotated, and scanned PDFs up to {maxSizeMb} MB. Your
        original file stays untouched.
      </p>

      {error && (
        <div
          role="alert"
          className="mx-auto mt-4 flex max-w-md items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="mt-5">
        <Button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={isUploading}
        >
          Choose PDF File
        </Button>
      </div>
    </div>
  );
}
