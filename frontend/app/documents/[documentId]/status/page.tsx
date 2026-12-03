"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  FileSearch,
  Loader2,
  ScanText,
} from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useRequireAuth } from "@/hooks/useRequireAuth";
import { structureApi } from "@/services/structureApi";
import { ProcessingStatus } from "@/types/editor";

export default function DocumentStatusPage() {
  const params = useParams<{ documentId: string }>();
  const documentId = params.documentId;
  const { isReady } = useRequireAuth();

  const [statusData, setStatusData] = useState<ProcessingStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isReady || !documentId) return;
    let active = true;

    const poll = async () => {
      try {
        const res = await structureApi.getProcessingStatus(documentId);
        if (active) setStatusData(res);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to fetch status");
        }
      }
    };

    void poll();
    const interval = setInterval(() => {
      if (statusData?.status === "processing") {
        void poll();
      }
    }, 2000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [isReady, documentId, statusData?.status]);

  if (!isReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />
      <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Dashboard
        </Link>

        <Card className="mt-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <FileSearch className="h-5 w-5 text-blue-600" />
              Document Processing Status
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {error ? (
              <p className="text-sm text-red-600">{error}</p>
            ) : !statusData ? (
              <div className="flex items-center gap-2 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                Checking document processing status...
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <span className="text-sm font-medium text-slate-700">Pipeline Status</span>
                  <Badge
                    variant={
                      statusData.status === "ready"
                        ? "success"
                        : statusData.status === "failed"
                        ? "danger"
                        : "info"
                    }
                  >
                    {statusData.status === "ready" && (
                      <CheckCircle2 className="mr-1 h-3 w-3" />
                    )}
                    {statusData.status}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-lg border border-slate-200 p-3">
                    <p className="text-xs text-slate-500">Total Pages</p>
                    <p className="mt-1 text-lg font-semibold text-slate-900">
                      {statusData.page_count}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3">
                    <p className="text-xs text-slate-500">Extracted Elements</p>
                    <p className="mt-1 text-lg font-semibold text-slate-900">
                      {statusData.element_count}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3">
                    <p className="text-xs text-slate-500">Scanned Pages</p>
                    <p className="mt-1 text-lg font-semibold text-slate-900">
                      {statusData.scanned_pages}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3">
                    <p className="text-xs text-slate-500">OCR Applied</p>
                    <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                      <ScanText className="h-4 w-4 text-blue-600" />
                      {statusData.ocr_applied ? "Yes" : "No"}
                    </p>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Link href={`/editor/${documentId}`}>
                    <Button>Open in PDF Studio Editor</Button>
                  </Link>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
