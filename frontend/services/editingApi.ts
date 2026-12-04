import { apiFetchRaw, apiRequest } from "@/services/api";
import { DocumentStructure, EditorElement } from "@/types/editor";

export interface AssetItem {
  id: string;
  document_id: string;
  filename: string;
  mime_type: string;
  file_size: number;
  width: number | null;
  height: number | null;
  created_at: string;
}

export interface OperationPayload {
  operation_type: string;
  element_id?: string | null;
  page_number: number;
  element_type?: string;
  source_type?: string;
  content?: string | null;
  bbox?: [number, number, number, number];
  original_metadata?: Record<string, unknown> | null;
  properties?: Record<string, unknown>;
  z_index?: number;
  is_deleted?: boolean;
  operation_data?: Record<string, unknown>;
}

export const editingApi = {
  patchElement: (
    documentId: string,
    elementId: string,
    payload: {
      content?: string;
      bbox?: [number, number, number, number];
      properties?: Record<string, unknown>;
      z_index?: number;
      is_deleted?: boolean;
    }
  ) =>
    apiRequest<EditorElement>(
      `/documents/${documentId}/elements/${elementId}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    ),

  applyOperations: (documentId: string, operations: OperationPayload[]) =>
    apiRequest<{ applied_count: number; element_ids: string[] }>(
      `/documents/${documentId}/operations`,
      {
        method: "POST",
        body: JSON.stringify({ operations }),
      }
    ),

  managePages: (
    documentId: string,
    payload: {
      action: "add_blank" | "duplicate" | "delete" | "reorder";
      page_number?: number;
      new_order?: number[];
    }
  ) =>
    apiRequest<DocumentStructure>(`/documents/${documentId}/pages/manage`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  uploadAsset: (documentId: string, file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return apiRequest<AssetItem>(`/documents/${documentId}/assets`, {
      method: "POST",
      body: formData,
    });
  },

  listAssets: (documentId: string) =>
    apiRequest<AssetItem[]>(`/documents/${documentId}/assets`),

  fetchAssetObjectUrl: async (
    documentId: string,
    assetId: string
  ): Promise<string> => {
    const res = await apiFetchRaw(`/documents/${documentId}/assets/${assetId}/file`);
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  },

  deleteAsset: (documentId: string, assetId: string) =>
    apiRequest<void>(`/documents/${documentId}/assets/${assetId}`, {
      method: "DELETE",
    }),
};
