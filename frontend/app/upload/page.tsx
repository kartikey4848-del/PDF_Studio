"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { PdfUploadDropzone } from "@/components/upload/PdfUploadDropzone";
import { useRequireAuth } from "@/hooks/useRequireAuth";

export default function UploadPage() {
  const router = useRouter();
  const { isReady } = useRequireAuth();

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
      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Dashboard
        </Link>

        <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">
          Upload PDF Document
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          We store an immutable copy of your uploaded document and open it in the
          PDF Studio workspace.
        </p>

        <div className="mt-6">
          <PdfUploadDropzone
            onUploaded={(doc) => {
              router.push(`/editor/${doc.id}`);
            }}
          />
        </div>
      </main>
    </div>
  );
}
