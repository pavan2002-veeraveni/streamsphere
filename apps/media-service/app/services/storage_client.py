from pathlib import Path
from app.core.config import get_settings


class LocalStorageClient:
    """Safe path-traversal-proof adapter for StreamSphere local sandbox object storage."""

    def __init__(self, root: str | None = None) -> None:
        settings = get_settings()
        self.root = Path(root or settings.storage_local_root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def resolve_key(self, storage_key: str) -> Path:
        cleaned = storage_key.lstrip("/\\")
        target = (self.root / cleaned).resolve()
        if self.root not in target.parents and target != self.root:
            raise ValueError(f"Illegal storage key outside storage root: {storage_key}")
        return target

    def exists(self, storage_key: str) -> bool:
        try:
            return self.resolve_key(storage_key).is_file()
        except ValueError:
            return False

    def write_bytes(self, storage_key: str, data: bytes) -> Path:
        target = self.resolve_key(storage_key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return target
