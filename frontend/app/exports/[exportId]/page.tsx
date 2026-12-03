"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
} from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { PdfPageCanvas } from "@/components/pdf-viewer/PdfPageCanvas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useRequireAuth } from "@/hooks/useRequireAuth";
import { documentsApi } from "@/services/documentsApi";
import { ExportRecord, exportsApi } from "@/services/exportsApi";
import { DocumentDetail } from "@/types/document";

export default function ExportPreviewPage() {
  const params = useParams<{ exportId: string }>();
  const exportId = params.exportId;
  const { isReady } = useRequireAuth();

  const [exportInfo, setExportInfo] = useState<ExportRecord | null>(null);
  const [versions, setVersions] = useState<ExportRecord[]>([]);
  const [docInfo, setDocInfo] = useState<DocumentDetail | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);

  useEffect(() => {
    if (!isReady || !exportId) return;
    let active = true;
    let loadedDoc: PDFDocumentProxy | null = null;

    const load = async () => {
      try {
        const exp = await exportsApi.getExport(exportId);
        if (!active) return;
        setExportInfo(exp);

        const [doc, vers, pdfjsLib, bytes] = await Promise.all([
          documentsApi.get(exp.document_id),
          exportsApi.listVersions(exp.document_id),
          import("pdfjs-dist"),
          exportsApi.fetchExportPdfBytes(exportId),
        ]);
        if (!active) return;
        setDocInfo(doc);
        setVersions(vers);

        pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        loadedDoc = await pdfjsLib.getDocument({ data: bytes }).promise;
        if (!active) {
          await loadedDoc.destroy();
          return;
        }
        setPdfDoc(loadedDoc);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load export preview");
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
  }, [isReady, exportId]);

  const handleDownload = async () => {
    if (!exportInfo || !docInfo) return;
    setIsDownloading(true);
    try {
      const targetName = docInfo.original_filename.replace(
        /\.pdf$/i,
        `_v${exportInfo.version_number}.pdf`
      );
      await exportsApi.downloadExportFile(exportInfo.id, targetName);
    } finally {
      setIsDownloading(false);
    }
  };

  if (!isReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading export preview...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <Navbar />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {error ? (
          <Card>
            <CardContent className="p-8 text-center">
              <p className="text-sm font-medium text-red-600">{error}</p>
              <Link href="/dashboard" className="mt-4 inline-block">
                <Button variant="outline">Back to Dashboard</Button>
              </Link>
            </CardContent>
          </Card>
        ) : !exportInfo || !docInfo ? (
          <div className="flex h-64 items-center justify-center text-sm text-slate-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-600" />
            Generating export preview...
          </div>
        ) : (
          <>
            <div className="mb-6 flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <Link
                    href={`/editor/${docInfo.id}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back to Editor
                  </Link>
                  <Badge variant="success">
                    <CheckCircle2 className="mr-1 h-3 w-3" />
                    Export Verified • v{exportInfo.version_number}
                  </Badge>
                </div>
                <h1 className="mt-2 flex items-center gap-2 text-lg font-bold text-slate-900">
                  <FileText className="h-5 w-5 text-blue-600" />
                  {docInfo.original_filename}
                </h1>
                <p className="mt-0.5 text-xs text-slate-500">
                  Size: {(exportInfo.file_size / 1024).toFixed(1)} KB • Original PDF
                  remains preserved separately
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/editor/${docInfo.id}`}>
                  <Button variant="outline">Continue Editing</Button>
                </Link>
                <Button onClick={() => void handleDownload()} disabled={isDownloading}>
                  {isDownloading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  Download Modified PDF
                </Button>
              </div>
            </div>

            {exportInfo.warnings?.length > 0 && (
              <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="h-4 w-4" />
                  Export Notes
                </div>
                <ul className="mt-1.5 list-disc space-y-1 pl-5">
                  {exportInfo.warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {versions.length > 1 && (
              <div className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs">
                <span className="font-semibold text-slate-600">Export Versions:</span>
                {versions.map((v) => (
                  <Link key={v.id} href={`/exports/${v.id}`}>
                    <Badge variant={v.id === exportInfo.id ? "info" : "neutral"}>
                      v{v.version_number}
                    </Badge>
                  </Link>
                ))}
              </div>
            )}

            {!pdfDoc ? (
              <div className="flex h-80 items-center justify-center rounded-xl border border-slate-200 bg-white text-sm text-slate-500">
                <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-600" />
                Rendering exported PDF preview...
              </div>
            ) : (
              <div className="space-y-8 pb-12">
                {Array.from({ length: pdfDoc.numPages }, (_, idx) => idx + 1).map(
                  (pageNum) => (
                    <PdfPageCanvas
                      key={pageNum}
                      pdfDoc={pdfDoc}
                      pageNumber={pageNum}
                      scale={1.0}
                      isActive={false}
                    />
                  )
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
