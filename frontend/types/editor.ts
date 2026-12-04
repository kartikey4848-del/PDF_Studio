export type ElementType = "text" | "image" | "shape" | "line" | "rect" | "signature";
export type SourceType = "original" | "ocr" | "uploaded" | "user_created";

export interface TextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  font_family?: string;
  font_size?: number;
}

export interface ElementProperties {
  font_family?: string;
  original_font?: string;
  font_size?: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  align?: "left" | "center" | "right" | "justify";
  line_spacing?: number;
  measured_height?: number;
  runs?: TextRun[];
  replacement_mode?: "redact_and_insert" | "overlay_cover";
  background_color?: string;
  font_warning?: string | null;
  confidence?: number;
  asset_id?: string;
  replaced_by_asset_id?: string | null;
  opacity?: number;
  rotation?: number;
  fill?: string;
  stroke?: string;
  stroke_width?: number;
  shape_kind?: "rect" | "circle" | "line" | "border";
  merged_into?: string;
}

export interface EditorElement {
  id: string;
  page_id: string;
  page_number: number;
  element_type: ElementType;
  source_type: SourceType;
  content: string | null;
  bbox: [number, number, number, number];
  original_metadata: Record<string, unknown> | null;
  properties: ElementProperties;
  z_index: number;
  editable: boolean;
  is_deleted?: boolean;
}

export interface StructurePage {
  id: string;
  page_number: number;
  width: number;
  height: number;
  rotation: number;
  is_scanned: boolean;
  elements: EditorElement[];
}

export interface DocumentStructure {
  document_id: string;
  version: number;
  status: string;
  page_count: number;
  is_encrypted: boolean;
  has_digital_signature: boolean;
  ocr_applied: boolean;
  pages: StructurePage[];
}

export interface ProcessingStatus {
  document_id: string;
  status: string;
  page_count: number;
  scanned_pages: number;
  element_count: number;
  ocr_applied: boolean;
  ocr_available?: boolean;
  error_message: string | null;
}

export type EditorCommandType =
  | "ADD_TEXT"
  | "UPDATE_TEXT"
  | "REPLACE_TEXT"
  | "DELETE_ELEMENT"
  | "ADD_IMAGE"
  | "UPDATE_IMAGE"
  | "REPLACE_IMAGE"
  | "ADD_SHAPE"
  | "UPDATE_SHAPE"
  | "MOVE_ELEMENT"
  | "RESIZE_ELEMENT"
  | "ROTATE_ELEMENT";

export interface EditorCommand {
  id: string;
  type: EditorCommandType;
  elementId: string;
  pageNumber: number;
  before: EditorElement | null;
  after: EditorElement | null;
  timestamp: number;
}
