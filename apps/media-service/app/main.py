from fastapi import FastAPI
from app.api.routes_analytics import router as analytics_router
from app.api.routes_health import router as health_router
from app.api.routes_processing import router as processing_router
from app.api.routes_recommendations import router as recommendations_router
from app.core.config import get_settings

settings = get_settings()

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    docs_url="/docs",
    openapi_url="/openapi.json",
)

app.include_router(health_router)
app.include_router(processing_router)
app.include_router(recommendations_router)
app.include_router(analytics_router)
