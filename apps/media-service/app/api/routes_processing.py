from fastapi import APIRouter, Depends, HTTPException, status
from app.core.config import get_settings
from app.core.security import verify_service_token
from app.models.schemas import ProcessOrchestrationResponse, ProcessRequest, ValidationResult
from app.processors.orchestrator import orchestrate_processing
from app.processors.validator import validate_media_file
from app.services.storage_client import LocalStorageClient

router = APIRouter(prefix="/api/v1/process", tags=["Media Processing"], dependencies=[Depends(verify_service_token)])


@router.post("/validate", response_model=ValidationResult)
async def validate_media(req: ProcessRequest) -> ValidationResult:
    settings = get_settings()
    storage = LocalStorageClient()
    try:
        file_path = storage.resolve_key(req.storage_key)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return validate_media_file(file_path, req.mime_type, settings.max_upload_bytes)


@router.post("/orchestrate", response_model=ProcessOrchestrationResponse)
async def process_media(req: ProcessRequest) -> ProcessOrchestrationResponse:
    try:
        return orchestrate_processing(req)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(exc)) from exc
