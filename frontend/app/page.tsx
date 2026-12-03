"use client";

import { useEffect } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  FileText,
  ImagePlus,
  Layers,
  Lock,
  ScanText,
  ShieldCheck,
  Type,
  Upload,
} from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useAuthStore } from "@/stores/authStore";

const FEATURES = [
  {
    icon: Type,
    title: "Existing Text Replacement",
    description:
      "Select original PDF text spans by exact coordinates, edit content inline, and replace text cleanly using server-side PyMuPDF redaction and font matching.",
  },
  {
    icon: ImagePlus,
    title: "Logos, Images & Shapes",
    description:
      "Upload PNG, JPEG, or sanitized SVG assets. Drag, resize, rotate, adjust opacity, and replace existing image regions while keeping layout intact.",
  },
  {
    icon: ScanText,
    title: "Scanned PDF & OCR Ready",
    description:
      "Automatically detect scanned pages and extract selectable text regions with Tesseract OCR confidence scoring and background-cover editing.",
  },
  {
    icon: Layers,
    title: "3-Layer Precision Canvas",
    description:
      "High-DPI PDF.js rendering underneath an interactive Fabric.js editing layer with full undo/redo command history and multi-page thumbnails.",
  },
];

const STEPS = [
  {
    step: "01",
    title: "Upload Your PDF",
    detail:
      "Your original file is validated and stored immutably. We never overwrite your source document.",
  },
  {
    step: "02",
    title: "Edit Text & Visuals",
    detail:
      "Click existing text to replace it, insert new text boxes, drag logos onto pages, and fine-tune typography and dimensions.",
  },
  {
    step: "03",
    title: "Preview & Export",
    detail:
      "Review every page before export. Our backend applies your operations onto a fresh copy and verifies the output PDF.",
  },
];

export default function LandingPage() {
  const { user, isInitialized, hydrate } = useAuthStore();

  useEffect(() => {
    if (!isInitialized) {
      void hydrate();
    }
  }, [isInitialized, hydrate]);

  const primaryHref = user ? "/dashboard" : "/register";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar />

      <main>
        {/* Hero */}
        <section className="border-b border-slate-200 bg-white">
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
            <div className="mx-auto max-w-3xl text-center">
              <Badge variant="info" className="mb-4">
                Precision Browser PDF Workspace
              </Badge>
              <h1 className="text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
                Edit existing PDFs without breaking your layout
              </h1>
              <p className="mt-5 text-lg leading-relaxed text-slate-600">
                PDF Studio combines high-fidelity PDF rendering, structured text
                extraction, and an intuitive interactive canvas so you can modify
                existing text, insert logos, and export print-ready PDFs from any
                device.
              </p>

              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link href={primaryHref}>
                  <Button size="lg" className="w-full sm:w-auto">
                    <Upload className="h-4 w-4" />
                    {user ? "Open Dashboard & Upload PDF" : "Upload PDF Free"}
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link href={user ? "/dashboard" : "/login"}>
                  <Button variant="outline" size="lg" className="w-full sm:w-auto">
                    {user ? "Go to My Documents" : "Sign in to Workspace"}
                  </Button>
                </Link>
              </div>

              <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Immutable original preservation
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Desktop, tablet & mobile responsive
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Verified PDF export pipeline
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <div className="mb-10 max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
              Built for real PDF modification, not surface-level overlays
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Every edit is modeled as a structured operation with exact PDF point
              coordinates, undo/redo support, and server-side PyMuPDF export.
            </p>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <Card key={feature.title} className="h-full">
                  <CardContent className="p-6">
                    <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-blue-600">
                      <Icon className="h-5 w-5" />
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">
                      {feature.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">
                      {feature.description}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>

        {/* How it works */}
        <section className="border-y border-slate-200 bg-white">
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
              How PDF Studio works
            </h2>
            <div className="mt-8 grid gap-6 md:grid-cols-3">
              {STEPS.map((item) => (
                <div
                  key={item.step}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-6"
                >
                  <span className="text-xs font-semibold tracking-wider text-blue-600">
                    STEP {item.step}
                  </span>
                  <h3 className="mt-2 text-base font-semibold text-slate-900">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    {item.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Supported Formats + Security */}
        <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardContent className="p-6">
                <div className="flex items-center gap-2.5 text-slate-900">
                  <FileCheck2 className="h-5 w-5 text-blue-600" />
                  <h3 className="text-lg font-semibold">Supported Document & Asset Formats</h3>
                </div>
                <p className="mt-2 text-sm text-slate-600">
                  Import standard multi-page PDFs, rotated layouts, and scanned
                  documents, then enrich them with vector or raster assets.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  <Badge>PDF (Text & Scanned)</Badge>
                  <Badge>PNG (Transparent Logos)</Badge>
                  <Badge>JPEG / JPG</Badge>
                  <Badge>Sanitized SVG</Badge>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-6">
                <div className="flex items-center gap-2.5 text-slate-900">
                  <ShieldCheck className="h-5 w-5 text-emerald-600" />
                  <h3 className="text-lg font-semibold">Privacy & Document Security</h3>
                </div>
                <ul className="mt-3 space-y-2 text-sm text-slate-600">
                  <li className="flex items-start gap-2">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    Strict per-user ownership checks on every document, asset, and export route.
                  </li>
                  <li className="flex items-start gap-2">
                    <FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    Files are validated by magic bytes, size limits, and SVG script sanitization.
                  </li>
                  <li className="flex items-start gap-2">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    Documents are processed privately on your backend without external AI sharing.
                  </li>
                </ul>
              </CardContent>
            </Card>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-6">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 text-xs text-slate-500 sm:flex-row sm:px-6">
          <span>PDF Studio — Precision Document Editing Platform</span>
          <span>Preserving layout integrity from upload to export</span>
        </div>
      </footer>
    </div>
  );
}
