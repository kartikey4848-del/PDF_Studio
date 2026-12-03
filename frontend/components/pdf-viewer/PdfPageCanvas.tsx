"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  isActive: boolean;
  onBecomeVisible?: (pageNumber: number) => void;
  onSelectPage?: (pageNumber: number) => void;
  children?: React.ReactNode;
}

export function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  scale,
  isActive,
  onBecomeVisible,
  onSelectPage,
  children,
}: PdfPageCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [inView, setInView] = useState(pageNumber <= 2);
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>({
    width: Math.round(595 * scale),
    height: Math.round(842 * scale),
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true);
            if (entry.intersectionRatio >= 0.45) {
              onBecomeVisible?.(pageNumber);
            }
          }
        }
      },
      { rootMargin: "400px 0px", threshold: [0.05, 0.45] }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [pageNumber, onBecomeVisible]);

  useEffect(() => {
    let cancelled = false;
    let renderTask: RenderTask | null = null;

    const renderPage = async () => {
      const page = await pdfDoc.getPage(pageNumber);
      if (cancelled) return;

      const viewport = page.getViewport({ scale });
      setDimensions({
        width: Math.round(viewport.width),
        height: Math.round(viewport.height),
      });

      if (!inView || !canvasRef.current) return;

      const canvas = canvasRef.current;
      const context = canvas.getContext("2d");
      if (!context) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;

      renderTask = page.render({
        canvasContext: context,
        viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
      });

      try {
        await renderTask.promise;
      } catch (err: unknown) {
        if (
          err &&
          typeof err === "object" &&
          "name" in err &&
          (err as { name: string }).name === "RenderingCancelledException"
        ) {
          return;
        }
        throw err;
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
      if (renderTask) {
        renderTask.cancel();
      }
    };
  }, [pdfDoc, pageNumber, scale, inView]);

  return (
    <div
      ref={containerRef}
      data-page-number={pageNumber}
      onClick={() => onSelectPage?.(pageNumber)}
      style={{ width: dimensions.width, height: dimensions.height }}
      className={`relative mx-auto bg-white shadow-sm transition-shadow ${
        isActive ? "ring-2 ring-blue-500" : "ring-1 ring-slate-200"
      }`}
    >
      <canvas ref={canvasRef} className="block" />
      {children}
      <div className="pointer-events-none absolute -bottom-6 left-1/2 -translate-x-1/2 text-[11px] font-medium text-slate-400">
        Page {pageNumber}
      </div>
    </div>
  );
}
