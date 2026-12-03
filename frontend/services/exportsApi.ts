import { apiFetchRaw, apiRequest } from "@/services/api";

export interface ExportRecord {
  id: string;
  document_id: string;
  version_number: number;
  file_size: number;
  status: string;
  created_at: string;
  warnings: string[];
}

export const exportsApi = {
  exportDocument: (documentId: string) =>
    apiRequest<ExportRecord>(`/documents/${documentId}/export`, {
      method: "POST",
    }),

  listVersions: (documentId: string) =>
    apiRequest<ExportRecord[]>(`/documents/${documentId}/versions`),

  getExport: (exportId: string) =>
    apiRequest<ExportRecord>(`/exports/${exportId}`),

  fetchExportPdfBytes: async (exportId: string): Promise<Uint8Array> => {
    const res = await apiFetchRaw(`/exports/${exportId}/download?inline=true`);
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  },

  downloadExportFile: async (exportId: string, filename: string) => {
    const res = await apiFetchRaw(`/exports/${exportId}/download`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
