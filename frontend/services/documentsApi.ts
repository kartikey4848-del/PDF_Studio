import { apiFetchRaw, apiRequest } from "@/services/api";
import { DocumentDetail, DocumentItem, DocumentListResponse } from "@/types/document";

export const documentsApi = {
  list: (params: { skip?: number; limit?: number; search?: string } = {}) => {
    const query = new URLSearchParams();
    if (params.skip !== undefined) query.set("skip", String(params.skip));
    if (params.limit !== undefined) query.set("limit", String(params.limit));
    if (params.search) query.set("search", params.search);
    const qs = query.toString();
    return apiRequest<DocumentListResponse>(`/documents${qs ? `?${qs}` : ""}`);
  },

  get: (documentId: string) => apiRequest<DocumentDetail>(`/documents/${documentId}`),

  upload: (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return apiRequest<DocumentDetail>("/documents/upload", {
      method: "POST",
      body: formData,
    });
  },

  rename: (documentId: string, originalFilename: string) =>
    apiRequest<DocumentItem>(`/documents/${documentId}`, {
      method: "PATCH",
      body: JSON.stringify({ original_filename: originalFilename }),
    }),

  remove: (documentId: string) =>
    apiRequest<void>(`/documents/${documentId}`, {
      method: "DELETE",
    }),

  fetchPdfBytes: async (documentId: string): Promise<Uint8Array> => {
    const res = await apiFetchRaw(`/documents/${documentId}/file`);
    const buffer = await res.arrayBuffer();
    return new Uint8Array(buffer);
  },

  fetchThumbnailUrl: async (
    documentId: string,
    pageNumber: number
  ): Promise<string> => {
    const res = await apiFetchRaw(
      `/documents/${documentId}/pages/${pageNumber}/thumbnail`
    );
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  },
};
