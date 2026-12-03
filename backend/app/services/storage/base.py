from abc import ABC, abstractmethod
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator


class StorageBackend(ABC):
    @abstractmethod
    def save_bytes(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        """Persist bytes under storage key and return the key."""

    @abstractmethod
    def read_bytes(self, key: str) -> bytes:
        """Load full object bytes for storage key."""

    @abstractmethod
    def delete_object(self, key: str) -> None:
        """Delete object if it exists."""

    @abstractmethod
    def exists(self, key: str) -> bool:
        """Check whether an object exists."""

    @abstractmethod
    @contextmanager
    def local_file_path(self, key: str, suffix: str = "") -> Iterator[Path]:
        """Yield a local filesystem path for reading the stored object."""
