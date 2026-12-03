export interface DocumentPageInfo {
  id: string;
  page_number: number;
  width: number;
  height: number;
  rotation: number;
  is_scanned: boolean;
  has_thumbnail: boolean;
}

export interface DocumentItem {
  id: string;
  user_id: string;
  original_filename: string;
  status: string;
  page_count: number;
  file_size: number;
  is_encrypted: boolean;
  has_digital_signature: boolean;
  ocr_applied: boolean;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface DocumentDetail extends DocumentItem {
  pages: DocumentPageInfo[];
}

export interface DocumentListResponse {
  items: DocumentItem[];
  total: number;
  skip: number;
  limit: number;
}
