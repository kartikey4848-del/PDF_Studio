from datetime import datetime
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


class ElementPatchRequest(BaseModel):
    content: Optional[str] = None
    bbox: Optional[List[float]] = Field(default=None, min_length=4, max_length=4)
    properties: Optional[Dict[str, Any]] = None
    z_index: Optional[int] = None
    is_deleted: Optional[bool] = None


class OperationItem(BaseModel):
    operation_type: str = Field(min_length=2, max_length=64)
    element_id: Optional[str] = None
    page_number: int = Field(ge=1)
    element_type: Optional[str] = None
    source_type: Optional[str] = None
    content: Optional[str] = None
    bbox: Optional[List[float]] = Field(default=None, min_length=4, max_length=4)
    original_metadata: Optional[Dict[str, Any]] = None
    properties: Optional[Dict[str, Any]] = None
    z_index: Optional[int] = None
    is_deleted: Optional[bool] = None
    operation_data: Dict[str, Any] = Field(default_factory=dict)


class BatchOperationsRequest(BaseModel):
    operations: List[OperationItem] = Field(min_length=1, max_length=200)


class BatchOperationsResponse(BaseModel):
    applied_count: int
    element_ids: List[str]


class AssetRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    document_id: str
    filename: str
    mime_type: str
    file_size: int
    width: Optional[int] = None
    height: Optional[int] = None
    created_at: datetime


class PageActionRequest(BaseModel):
    action: Literal["add_blank", "duplicate", "delete", "reorder"]
    page_number: Optional[int] = Field(default=None, ge=1)
    new_order: Optional[List[int]] = None
