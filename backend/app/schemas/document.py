from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field


class DocumentPageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    page_number: int
    width: float
    height: float
    rotation: int
    is_scanned: bool
    has_thumbnail: bool = False


class DocumentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    original_filename: str
    status: str
    page_count: int
    file_size: int
    is_encrypted: bool
    has_digital_signature: bool
    ocr_applied: bool
    error_message: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class DocumentDetailRead(DocumentRead):
    pages: List[DocumentPageRead] = []


class DocumentListResponse(BaseModel):
    items: List[DocumentRead]
    total: int
    skip: int
    limit: int


class DocumentRenameRequest(BaseModel):
    original_filename: str = Field(min_length=1, max_length=200)
