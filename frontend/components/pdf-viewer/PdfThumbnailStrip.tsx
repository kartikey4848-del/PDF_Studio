"use client";

import { useEffect, useState } from "react";
import { documentsApi } from "@/services/documentsApi";
import { DocumentPageInfo } from "@/types/document";
import { cn } from "@/utils/cn";

interface PdfThumbnailStripProps {
  documentId: string;
  pages: DocumentPageInfo[];
  activePage: number;
  onSelectPage: (pageNumber: number) => void;
}

function PageThumb({
  documentId,
  pageNumber,
}: {
  documentId: string;
  pageNumber: number;
}) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    documentsApi
      .fetchThumbnailUrl(documentId, pageNumber)
      .then((resUrl) => {
        if (!active) {
          URL.revokeObjectURL(resUrl);
          return;
        }
        objectUrl = resUrl;
        setUrl(resUrl);
      })
      .catch(() => {
        if (active) setUrl(null);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [documentId, pageNumber]);

  if (!url) {
    return (
      <div className="flex aspect-[3/4] w-full items-center justify-center rounded border border-slate-200 bg-slate-100 text-xs text-slate-400">
        {pageNumber}
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={`Page ${pageNumber}`}
      className="w-full rounded border border-slate-200 bg-white object-contain"
    />
  );
}

export function PdfThumbnailStrip({
  documentId,
  pages,
  activePage,
  onSelectPage,
}: PdfThumbnailStripProps) {
  return (
    <div className="space-y-3 p-3">
      {pages.map((page) => {
        const selected = page.page_number === activePage;
        return (
          <button
            key={page.id}
            type="button"
            onClick={() => onSelectPage(page.page_number)}
            className={cn(
              "group flex w-full flex-col items-center gap-1.5 rounded-lg border p-2 text-left transition-colors cursor-pointer",
              selected
                ? "border-blue-500 bg-blue-50/50"
                : "border-transparent hover:border-slate-200 hover:bg-slate-50"
            )}
          >
            <PageThumb documentId={documentId} pageNumber={page.page_number} />
            <div className="flex w-full items-center justify-between text-[11px] font-medium text-slate-600">
              <span>Page {page.page_number}</span>
              {page.rotation !== 0 && (
                <span className="text-slate-400">{page.rotation}°</span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}
