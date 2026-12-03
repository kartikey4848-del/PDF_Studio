from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from app.services.storage.base import StorageBackend


class LocalStorageBackend(StorageBackend):
    def __init__(self, root_path: str):
        self.root = Path(root_path).resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def _resolve_key(self, key: str) -> Path:
        clean_key = key.lstrip("/\\")
        target = (self.root / clean_key).resolve()
        if not str(target).startswith(str(self.root)):
            raise ValueError("Invalid storage key path traversal detected")
        return target

    def save_bytes(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        target = self._resolve_key(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return key

    def read_bytes(self, key: str) -> bytes:
        target = self._resolve_key(key)
        if not target.exists():
            raise FileNotFoundError(f"Storage object not found: {key}")
        return target.read_bytes()

    def delete_object(self, key: str) -> None:
        if not key:
            return
        target = self._resolve_key(key)
        if target.exists() and target.is_file():
            target.unlink()

    def exists(self, key: str) -> bool:
        target = self._resolve_key(key)
        return target.exists() and target.is_file()

    @contextmanager
    def local_file_path(self, key: str, suffix: str = "") -> Iterator[Path]:
        target = self._resolve_key(key)
        if not target.exists():
            raise FileNotFoundError(f"Storage object not found: {key}")
        yield target
