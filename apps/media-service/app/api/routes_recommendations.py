from fastapi import APIRouter, Depends
from app.core.security import verify_service_token
from app.models.schemas import RecommendationRequest, RecommendationResponse, SimilarContentRequest
from app.recommendations.engine import find_similar_content, rank_recommendations

router = APIRouter(
    prefix="/api/v1/recommendations",
    tags=["Recommendations"],
    dependencies=[Depends(verify_service_token)],
)


@router.post("/rank", response_model=RecommendationResponse)
async def recommend_for_user(req: RecommendationRequest) -> RecommendationResponse:
    return rank_recommendations(req)


@router.post("/similar", response_model=RecommendationResponse)
async def recommend_similar(req: SimilarContentRequest) -> RecommendationResponse:
    return find_similar_content(req)
