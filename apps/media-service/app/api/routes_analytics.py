from fastapi import APIRouter, Depends
from app.analytics.aggregator import aggregate_viewing_analytics
from app.core.security import verify_service_token
from app.models.schemas import AnalyticsAggregateRequest, AnalyticsAggregateResponse

router = APIRouter(
    prefix="/api/v1/analytics",
    tags=["Analytics"],
    dependencies=[Depends(verify_service_token)],
)


@router.post("/aggregate", response_model=AnalyticsAggregateResponse)
async def aggregate_analytics(req: AnalyticsAggregateRequest) -> AnalyticsAggregateResponse:
    return aggregate_viewing_analytics(req)
