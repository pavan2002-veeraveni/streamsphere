from typing import Any, Literal
from pydantic import BaseModel, Field


class ProcessRequest(BaseModel):
    media_asset_id: str = Field(..., min_length=1)
    storage_key: str = Field(..., min_length=1)
    mime_type: str = Field(..., min_length=3)
    original_filename: str = Field(..., min_length=1)
    title: str | None = None
    simulate_failure: bool = False


class ValidationResult(BaseModel):
    valid: bool
    detected_format: str
    mime_type: str
    file_size_bytes: int
    checksum_sha256: str
    errors: list[str] = Field(default_factory=list)


class MetadataResult(BaseModel):
    duration_seconds: int
    width: int
    height: int
    codec: str
    bitrate_kbps: int
    extractor: Literal["ffprobe", "python_bmff_fallback"]


class ThumbnailResult(BaseModel):
    storage_key: str
    width: int
    height: int
    timestamp_seconds: int
    generator: Literal["ffmpeg", "pillow_fallback"]
    size_bytes: int


class RenditionDescriptor(BaseModel):
    quality_label: str
    format: str
    bitrate_kbps: int
    width: int
    height: int
    storage_key: str


class ProcessOrchestrationResponse(BaseModel):
    media_asset_id: str
    status: Literal["COMPLETED", "FAILED"]
    validation: ValidationResult
    metadata: MetadataResult | None = None
    thumbnails: list[ThumbnailResult] = Field(default_factory=list)
    renditions: list[RenditionDescriptor] = Field(default_factory=list)
    processing_ms: float


class CatalogCandidate(BaseModel):
    content_id: str
    title: str
    categories: list[str] = Field(default_factory=list)
    genres: list[str] = Field(default_factory=list)
    release_year: int = 2025
    popularity_score: float = Field(default=0.0, ge=0.0)
    is_featured: bool = False
    required_tier: str = "FREE"


class WatchHistorySignal(BaseModel):
    content_id: str
    categories: list[str] = Field(default_factory=list)
    genres: list[str] = Field(default_factory=list)
    completion_ratio: float = Field(default=0.0, ge=0.0, le=1.0)
    watched_seconds: int = Field(default=0, ge=0)


class RecommendationRequest(BaseModel):
    user_id: str | None = None
    preferred_genres: list[str] = Field(default_factory=list)
    preferred_categories: list[str] = Field(default_factory=list)
    watch_history: list[WatchHistorySignal] = Field(default_factory=list)
    candidates: list[CatalogCandidate] = Field(default_factory=list)
    limit: int = Field(default=10, ge=1, le=50)


class RankedRecommendation(BaseModel):
    content_id: str
    title: str
    score: float
    is_cold_start: bool
    reasons: list[str]
    score_breakdown: dict[str, float]


class RecommendationResponse(BaseModel):
    algorithm: str
    is_cold_start: bool
    recommendations: list[RankedRecommendation]


class SimilarContentRequest(BaseModel):
    source: CatalogCandidate
    candidates: list[CatalogCandidate]
    limit: int = Field(default=6, ge=1, le=24)


class ViewingEventInput(BaseModel):
    content_id: str
    user_id: str | None = None
    event_type: Literal["PLAY_START", "HEARTBEAT", "PAUSE", "SEEK", "COMPLETE", "ERROR"]
    position_seconds: int = Field(default=0, ge=0)
    duration_seconds: int = Field(default=0, ge=0)


class AnalyticsAggregateRequest(BaseModel):
    events: list[ViewingEventInput]


class ContentPerformanceItem(BaseModel):
    content_id: str
    plays: int
    completes: int
    errors: int
    unique_viewers: int
    completion_rate: float


class AnalyticsAggregateResponse(BaseModel):
    total_events: int
    total_plays: int
    total_completes: int
    total_errors: int
    unique_viewers: int
    overall_completion_rate: float
    error_rate: float
    top_content: list[ContentPerformanceItem]
    metadata: dict[str, Any] = Field(default_factory=dict)
