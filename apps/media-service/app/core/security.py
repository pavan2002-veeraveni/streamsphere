import hmac
from fastapi import Header, HTTPException, status
from app.core.config import get_settings


async def verify_service_token(x_service_token: str | None = Header(default=None)) -> str:
    settings = get_settings()
    if not x_service_token or not hmac.compare_digest(x_service_token, settings.internal_service_token):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_SERVICE_TOKEN", "message": "Missing or invalid X-Service-Token"},
        )
    return x_service_token
