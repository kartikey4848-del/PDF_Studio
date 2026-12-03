from datetime import datetime
from typing import List

from pydantic import BaseModel, ConfigDict


class ExportRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    document_id: str
    version_number: int
    file_size: int
    status: str
    created_at: datetime
    warnings: List[str] = []
