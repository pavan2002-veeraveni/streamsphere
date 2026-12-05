import time
from app.core.config import get_settings
from app.models.schemas import (
    ProcessOrchestrationResponse,
    ProcessRequest,
    RenditionDescriptor,
)
from app.processors.metadata import extract_metadata
from app.processors.thumbnailer import generate_thumbnails
from app.processors.validator import validate_media_file
from app.services.storage_client import LocalStorageClient


def orchestrate_processing(req: ProcessRequest, storage: LocalStorageClient | None = None) -> ProcessOrchestrationResponse:
    started = time.perf_counter()
    settings = get_settings()
    store = storage or LocalStorageClient()

    if req.simulate_failure:
        raise RuntimeError("Simulated transcoding failure triggered for operational testing")

    file_path = store.resolve_key(req.storage_key)
    validation = validate_media_file(file_path, req.mime_type, settings.max_upload_bytes)
    if not validation.valid:
        elapsed = round((time.perf_counter() - started) * 1000, 2)
        return ProcessOrchestrationResponse(
            media_asset_id=req.media_asset_id,
            status="FAILED",
            validation=validation,
            metadata=None,
            thumbnails=[],
            renditions=[],
            processing_ms=elapsed,
        )

    metadata = extract_metadata(file_path, validation.detected_format)
    thumbnails = generate_thumbnails(
        file_path=file_path,
        media_asset_id=req.media_asset_id,
        title=req.title or req.original_filename,
        duration_seconds=metadata.duration_seconds,
        storage=store,
    )

    renditions = [
        RenditionDescriptor(
            quality_label="1080p",
            format="MP4",
            bitrate_kbps=min(5000, metadata.bitrate_kbps),
            width=metadata.width,
            height=metadata.height,
            storage_key=req.storage_key,
        ),
        RenditionDescriptor(
            quality_label="720p",
            format="MP4",
            bitrate_kbps=2500,
            width=1280,
            height=720,
            storage_key=req.storage_key,
        ),
        RenditionDescriptor(
            quality_label="480p",
            format="MP4",
            bitrate_kbps=1200,
            width=854,
            height=480,
            storage_key=req.storage_key,
        ),
    ]

    elapsed = round((time.perf_counter() - started) * 1000, 2)
    return ProcessOrchestrationResponse(
        media_asset_id=req.media_asset_id,
        status="COMPLETED",
        validation=validation,
        metadata=metadata,
        thumbnails=thumbnails,
        renditions=renditions,
        processing_ms=elapsed,
    )
