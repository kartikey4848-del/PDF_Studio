from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict


class StructureElementRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    page_id: str
    page_number: int
    element_type: str
    source_type: str
    content: Optional[str] = None
    bbox: List[float]
    original_metadata: Optional[Dict[str, Any]] = None
    properties: Dict[str, Any] = {}
    z_index: int = 0
    editable: bool = True


class StructurePageRead(BaseModel):
    id: str
    page_number: int
    width: float
    height: float
    rotation: int
    is_scanned: bool
    elements: List[StructureElementRead] = []


class DocumentStructureRead(BaseModel):
    document_id: str
    version: int = 1
    status: str
    page_count: int
    is_encrypted: bool
    has_digital_signature: bool
    ocr_applied: bool
    pages: List[StructurePageRead] = []


class ProcessingStatusRead(BaseModel):
    document_id: str
    status: str
    page_count: int
    scanned_pages: int
    element_count: int
    ocr_applied: bool
    ocr_available: bool = True
    error_message: Optional[str] = None
