"use client";

import { useEffect, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Loader2 } from "lucide-react";
import { documentsApi } from "@/services/documentsApi";
import { PdfPageCanvas } from "@/components/pdf-viewer/PdfPageCanvas";

interface PdfViewerProps {
  documentId: string;
  activePage: number;
  zoom: number;
  onActivePageChange?: (pageNumber: number) => void;
  onNumPagesLoaded?: (numPages: number) => void;
  renderPageOverlay?: (pageNumber: number, scale: number) => React.ReactNode;
}

export function PdfViewer({
  documentId,
  activePage,
  zoom,
  onActivePageChange,
  onNumPagesLoaded,
  renderPageOverlay,
}: PdfViewerProps) {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let loadedDoc: PDFDocumentProxy | null = null;

    const load = async () => {
      setError(null);
      try {
        const [pdfjsLib, bytes] = await Promise.all([
          import("pdfjs-dist"),
          documentsApi.fetchPdfBytes(documentId),
        ]);
        pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const loadingTask = pdfjsLib.getDocument({ data: bytes });
        loadedDoc = await loadingTask.promise;
        if (!active) {
          await loadedDoc.destroy();
          return;
        }
        setPdfDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
        onNumPagesLoaded?.(loadedDoc.numPages);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load PDF");
        }
      }
    };

    void load();

    return () => {
      active = false;
      if (loadedDoc) {
        void loadedDoc.destroy();
      }
    };
  }, [documentId, onNumPagesLoaded]);

  if (error) {
    return (
      <div className="m-8 rounded-xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">
        {error}
      </div>
    );
  }

  if (!pdfDoc) {
    return (
      <div className="flex h-96 items-center justify-center text-sm text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-600" />
        Rendering PDF pages...
      </div>
    );
  }

  return (
    <div className="space-y-10 px-4 py-8 sm:px-8">
      {Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNumber) => (
        <PdfPageCanvas
          key={pageNumber}
          pdfDoc={pdfDoc}
          pageNumber={pageNumber}
          scale={zoom}
          isActive={pageNumber === activePage}
          onSelectPage={onActivePageChange}
        >
          {renderPageOverlay?.(pageNumber, zoom)}
        </PdfPageCanvas>
      ))}
    </div>
  );
}
