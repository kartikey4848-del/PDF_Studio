import { apiRequest } from "@/services/api";
import { DocumentStructure, ProcessingStatus } from "@/types/editor";

export const structureApi = {
  analyze: (documentId: string, force = false) =>
    apiRequest<DocumentStructure>(
      `/documents/${documentId}/analyze${force ? "?force=true" : ""}`,
      { method: "POST" }
    ),

  getStructure: (documentId: string) =>
    apiRequest<DocumentStructure>(`/documents/${documentId}/structure`),

  getProcessingStatus: (documentId: string) =>
    apiRequest<ProcessingStatus>(`/documents/${documentId}/processing-status`),

  runOcr: (documentId: string) =>
    apiRequest<DocumentStructure>(`/documents/${documentId}/ocr`, {
      method: "POST",
    }),
};
