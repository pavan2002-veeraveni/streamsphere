from collections import Counter
from datetime import datetime, timezone
from app.models.schemas import (
    RankedRecommendation,
    RecommendationRequest,
    RecommendationResponse,
    SimilarContentRequest,
)


def rank_recommendations(req: RecommendationRequest) -> RecommendationResponse:
    """Deterministic, explainable multi-factor content ranking engine (rule-based weighted scoring)."""
    is_cold_start = len(req.watch_history) == 0 and len(req.preferred_genres) == 0 and len(req.preferred_categories) == 0
    if not req.candidates:
        return RecommendationResponse(
            algorithm="rule_based_weighted_multi_signal_v1",
            is_cold_start=is_cold_start,
            recommendations=[],
        )

    genre_weights: Counter[str] = Counter()
    category_weights: Counter[str] = Counter()
    completed_ids: set[str] = set()

    for pref_g in req.preferred_genres:
        genre_weights[pref_g.lower()] += 1.0
    for pref_c in req.preferred_categories:
        category_weights[pref_c.lower()] += 1.0

    for item in req.watch_history:
        engagement = max(0.2, item.completion_ratio)
        for g in item.genres:
            genre_weights[g.lower()] += engagement
        for c in item.categories:
            category_weights[c.lower()] += engagement
        if item.completion_ratio >= 0.85:
            completed_ids.add(item.content_id)

    max_genre_w = max(genre_weights.values(), default=1.0)
    max_cat_w = max(category_weights.values(), default=1.0)
    max_pop = max((c.popularity_score for c in req.candidates), default=100.0) or 100.0
    current_year = datetime.now(timezone.utc).year

    ranked: list[RankedRecommendation] = []
    for cand in req.candidates:
        pop_norm = round(min(1.0, cand.popularity_score / max_pop), 4)
        age = max(0, current_year - cand.release_year)
        recency_score = round(max(0.0, 1.0 - (age * 0.12)), 4)
        featured_boost = 0.15 if cand.is_featured else 0.0

        reasons: list[str] = []
        if is_cold_start:
            total = round((pop_norm * 0.60) + (recency_score * 0.25) + featured_boost, 4)
            reasons.append("Popular across StreamSphere viewers")
            if cand.is_featured:
                reasons.append("Editorial featured spotlight")
            if recency_score >= 0.85:
                reasons.append("Recent release")
            breakdown = {
                "popularity": round(pop_norm * 0.60, 4),
                "recency": round(recency_score * 0.25, 4),
                "featured_boost": featured_boost,
            }
        else:
            cand_genres = [g.lower() for g in cand.genres]
            cand_cats = [c.lower() for c in cand.categories]
            g_overlap = sum(genre_weights.get(g, 0.0) for g in cand_genres) / (max_genre_w * max(1, len(cand_genres)))
            c_overlap = sum(category_weights.get(c, 0.0) for c in cand_cats) / (max_cat_w * max(1, len(cand_cats)))
            g_score = round(min(1.0, g_overlap) * 0.40, 4)
            c_score = round(min(1.0, c_overlap) * 0.25, 4)
            p_score = round(pop_norm * 0.20, 4)
            r_score = round(recency_score * 0.15, 4)
            penalty = -0.35 if cand.content_id in completed_ids else 0.0

            total = round(max(0.0, g_score + c_score + p_score + r_score + featured_boost + penalty), 4)
            if g_score > 0.08:
                reasons.append(f"Matches your preferred genres ({', '.join(cand.genres[:2])})")
            if c_score > 0.05:
                reasons.append(f"Matches categories you watch ({', '.join(cand.categories[:2])})")
            if pop_norm >= 0.75:
                reasons.append("Trending with viewers")
            if cand.content_id in completed_ids:
                reasons.append("Already completed (deprioritized for discovery)")
            if not reasons:
                reasons.append("Recommended for catalog discovery")

            breakdown = {
                "genre_affinity": g_score,
                "category_affinity": c_score,
                "popularity": p_score,
                "recency": r_score,
                "featured_boost": featured_boost,
                "already_completed_penalty": penalty,
            }

        ranked.append(
            RankedRecommendation(
                content_id=cand.content_id,
                title=cand.title,
                score=total,
                is_cold_start=is_cold_start,
                reasons=reasons,
                score_breakdown=breakdown,
            )
        )

    ranked.sort(key=lambda r: (-r.score, r.title))
    return RecommendationResponse(
        algorithm="rule_based_weighted_multi_signal_v1",
        is_cold_start=is_cold_start,
        recommendations=ranked[: req.limit],
    )


def find_similar_content(req: SimilarContentRequest) -> RecommendationResponse:
    src_genres = {g.lower() for g in req.source.genres}
    src_cats = {c.lower() for c in req.source.categories}
    ranked: list[RankedRecommendation] = []

    for cand in req.candidates:
        if cand.content_id == req.source.content_id:
            continue
        c_genres = {g.lower() for g in cand.genres}
        c_cats = {c.lower() for c in cand.categories}
        g_jaccard = len(src_genres & c_genres) / max(1, len(src_genres | c_genres))
        c_jaccard = len(src_cats & c_cats) / max(1, len(src_cats | c_cats))
        year_prox = max(0.0, 1.0 - abs(req.source.release_year - cand.release_year) * 0.1)
        score = round((g_jaccard * 0.55) + (c_jaccard * 0.30) + (year_prox * 0.15), 4)
        reasons = []
        if src_genres & c_genres:
            reasons.append(f"Shared genres: {', '.join(sorted(src_genres & c_genres))}")
        if src_cats & c_cats:
            reasons.append(f"Shared categories: {', '.join(sorted(src_cats & c_cats))}")
        if not reasons:
            reasons.append("Similar release era and catalog profile")
        ranked.append(
            RankedRecommendation(
                content_id=cand.content_id,
                title=cand.title,
                score=score,
                is_cold_start=False,
                reasons=reasons,
                score_breakdown={
                    "genre_jaccard": round(g_jaccard * 0.55, 4),
                    "category_jaccard": round(c_jaccard * 0.30, 4),
                    "year_proximity": round(year_prox * 0.15, 4),
                },
            )
        )

    ranked.sort(key=lambda r: (-r.score, r.title))
    return RecommendationResponse(
        algorithm="jaccard_metadata_similarity_v1",
        is_cold_start=False,
        recommendations=ranked[: req.limit],
    )
