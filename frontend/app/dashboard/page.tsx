"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Edit3,
  FileText,
  FolderOpen,
  Loader2,
  Pencil,
  Plus,
  Search,
  Server,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { PdfUploadDropzone } from "@/components/upload/PdfUploadDropzone";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useRequireAuth } from "@/hooks/useRequireAuth";
import { authApi } from "@/services/api";
import { documentsApi } from "@/services/documentsApi";
import { DocumentItem } from "@/types/document";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function DocumentThumbnail({ documentId }: { documentId: string }) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    documentsApi
      .fetchThumbnailUrl(documentId, 1)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setThumbUrl(url);
      })
      .catch(() => {
        if (active) setThumbUrl(null);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [documentId]);

  if (!thumbUrl) {
    return (
      <div className="flex h-44 w-full items-center justify-center bg-slate-100 text-slate-400">
        <FileText className="h-10 w-10" />
      </div>
    );
  }

  return (
    <div className="flex h-44 w-full items-center justify-center overflow-hidden bg-slate-100 p-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={thumbUrl}
        alt="Page 1 thumbnail"
        className="max-h-full max-w-full rounded border border-slate-200 bg-white object-contain shadow-xs"
      />
    </div>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const { user, isReady } = useRequireAuth();
  const [searchQuery, setSearchQuery] = useState("");
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoadingDocs, setIsLoadingDocs] = useState(true);
  const [showUpload, setShowUpload] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [apiHealth, setApiHealth] = useState<{ status: string; database: string } | null>(
    null
  );

  const loadDocuments = useCallback(async (search: string) => {
    setIsLoadingDocs(true);
    try {
      const res = await documentsApi.list({ search, limit: 50 });
      setDocuments(res.items);
      setTotal(res.total);
    } finally {
      setIsLoadingDocs(false);
    }
  }, []);

  useEffect(() => {
    authApi
      .health()
      .then((res) => setApiHealth({ status: res.status, database: res.database }))
      .catch(() => setApiHealth({ status: "offline", database: "unknown" }));
  }, []);

  useEffect(() => {
    if (!isReady) return;
    const timer = setTimeout(() => {
      void loadDocuments(searchQuery);
    }, 200);
    return () => clearTimeout(timer);
  }, [isReady, searchQuery, loadDocuments]);

  const handleRename = async (docId: string) => {
    if (!editingName.trim()) return;
    const updated = await documentsApi.rename(docId, editingName.trim());
    setDocuments((prev) => prev.map((d) => (d.id === docId ? updated : d)));
    setEditingId(null);
  };

  const handleDelete = async (docId: string) => {
    await documentsApi.remove(docId);
    setDocuments((prev) => prev.filter((d) => d.id !== docId));
    setTotal((prev) => Math.max(0, prev - 1));
  };

  if (!isReady || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading workspace...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Welcome back, {user.name}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Upload a PDF, inspect pages, edit text or logos, and export cleanly.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {apiHealth && (
              <Badge variant={apiHealth.status === "ok" ? "success" : "warning"}>
                <Server className="mr-1 h-3 w-3" />
                API {apiHealth.status === "ok" ? "Connected" : "Degraded"}
              </Badge>
            )}
            <Button onClick={() => setShowUpload((prev) => !prev)}>
              <Upload className="h-4 w-4" />
              {showUpload ? "Hide Upload" : "Upload PDF"}
            </Button>
          </div>
        </div>

        {showUpload && (
          <div className="mt-6">
            <PdfUploadDropzone
              onUploaded={(doc) => {
                router.push(`/editor/${doc.id}`);
              }}
            />
          </div>
        )}

        {/* Search & Quick Action */}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search documents by filename..."
              className="pl-9"
              aria-label="Search documents"
            />
          </div>
          <Link href="/upload">
            <Button variant="outline" size="md">
              <Plus className="h-4 w-4" />
              New PDF Project
            </Button>
          </Link>
        </div>

        {/* Document List */}
        <section className="mt-8">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
              Recent Documents
            </h2>
            <span className="text-xs text-slate-500">
              {total} {total === 1 ? "document" : "documents"}
            </span>
          </div>

          {isLoadingDocs ? (
            <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-16 text-sm text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading documents...
            </div>
          ) : documents.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-blue-600">
                  <FolderOpen className="h-6 w-6" />
                </div>
                <h3 className="mt-4 text-base font-semibold text-slate-900">
                  {searchQuery ? "No matching documents" : "No documents uploaded yet"}
                </h3>
                <p className="mt-1.5 max-w-md text-sm text-slate-500">
                  Upload any PDF document to inspect its pages, edit existing text,
                  insert logos, and export a clean modified PDF.
                </p>
                <div className="mt-6">
                  <Button onClick={() => setShowUpload(true)}>
                    <Upload className="h-4 w-4" />
                    Upload Your First PDF
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {documents.map((doc) => (
                <Card key={doc.id} className="overflow-hidden transition-shadow hover:shadow-sm">
                  <Link href={`/editor/${doc.id}`} className="block border-b border-slate-200">
                    <DocumentThumbnail documentId={doc.id} />
                  </Link>
                  <CardContent className="p-4">
                    {editingId === doc.id ? (
                      <div className="flex items-center gap-1.5">
                        <Input
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          className="h-8 text-xs"
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleRename(doc.id);
                            if (e.key === "Escape") setEditingId(null);
                          }}
                        />
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          onClick={() => void handleRename(doc.id)}
                          aria-label="Confirm rename"
                        >
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          onClick={() => setEditingId(null)}
                          aria-label="Cancel rename"
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <Link
                        href={`/editor/${doc.id}`}
                        className="block truncate text-sm font-semibold text-slate-900 hover:text-blue-600"
                        title={doc.original_filename}
                      >
                        {doc.original_filename}
                      </Link>
                    )}

                    <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500">
                      <span>
                        {doc.page_count} {doc.page_count === 1 ? "page" : "pages"} •{" "}
                        {formatFileSize(doc.file_size)}
                      </span>
                      <Link href={`/documents/${doc.id}/status`}>
                        <Badge variant={doc.status === "ready" ? "success" : "neutral"}>
                          {doc.status}
                        </Badge>
                      </Link>
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <Link href={`/editor/${doc.id}`} className="flex-1">
                        <Button size="sm" className="w-full">
                          <Edit3 className="h-3.5 w-3.5" />
                          Open Editor
                        </Button>
                      </Link>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        onClick={() => {
                          setEditingId(doc.id);
                          setEditingName(doc.original_filename);
                        }}
                        aria-label={`Rename ${doc.original_filename}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-red-600 hover:bg-red-50 hover:text-red-700"
                        onClick={() => void handleDelete(doc.id)}
                        aria-label={`Delete ${doc.original_filename}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
