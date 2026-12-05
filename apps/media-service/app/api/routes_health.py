import shutil
from fastapi import APIRouter
from app.core.config import get_settings
from app.services.storage_client import LocalStorageClient

router = APIRouter(tags=["Health"])


@router.get("/health")
async def health() -> dict[str, str]:
    settings = get_settings()
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
    }


@router.get("/ready")
async def ready() -> dict[str, object]:
    storage = LocalStorageClient()
    return {
        "status": "ready",
        "storage_root": str(storage.root),
        "storage_writable": storage.root.exists(),
        "ffmpeg_available": shutil.which("ffmpeg") is not None,
        "ffprobe_available": shutil.which("ffprobe") is not None,
    }
