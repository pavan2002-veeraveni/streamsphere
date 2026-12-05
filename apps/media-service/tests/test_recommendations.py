from fastapi.testclient import TestClient
from app.core.config import get_settings
from app.main import app

client = TestClient(app)


def _headers() -> dict[str, str]:
    return {"X-Service-Token": get_settings().internal_service_token}


CANDIDATES = [
    {
        "content_id": "c1",
        "title": "Neon Horizon",
        "categories": ["sci-fi-cyberpunk"],
        "genres": ["cyberpunk", "thriller"],
        "release_year": 2026,
        "popularity_score": 95.0,
        "is_featured": True,
    },
    {
        "content_id": "c2",
        "title": "Deep Ocean",
        "categories": ["documentaries"],
        "genres": ["nature"],
        "release_year": 2026,
        "popularity_score": 88.0,
        "is_featured": False,
    },
    {
        "content_id": "c3",
        "title": "Orbital Silence",
        "categories": ["sci-fi-cyberpunk"],
        "genres": ["space", "cyberpunk"],
        "release_year": 2025,
        "popularity_score": 80.0,
        "is_featured": False,
    },
]


def test_cold_start_recommendations():
    res = client.post(
        "/api/v1/recommendations/rank",
        headers=_headers(),
        json={"candidates": CANDIDATES, "watch_history": [], "limit": 3},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_cold_start"] is True
    assert len(data["recommendations"]) == 3
    assert data["recommendations"][0]["content_id"] == "c1"


def test_personalized_ranking_boosts_matching_genres_and_deprioritizes_completed():
    res = client.post(
        "/api/v1/recommendations/rank",
        headers=_headers(),
        json={
            "user_id": "u1",
            "watch_history": [
                {
                    "content_id": "c1",
                    "categories": ["sci-fi-cyberpunk"],
                    "genres": ["cyberpunk"],
                    "completion_ratio": 0.95,
                    "watched_seconds": 6800,
                }
            ],
            "candidates": CANDIDATES,
            "limit": 3,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_cold_start"] is False
    # c3 matches cyberpunk and is not completed; c1 was already completed so penalized
    assert data["recommendations"][0]["content_id"] == "c3"


def test_similar_content_excludes_source():
    res = client.post(
        "/api/v1/recommendations/similar",
        headers=_headers(),
        json={"source": CANDIDATES[0], "candidates": CANDIDATES, "limit": 2},
    )
    assert res.status_code == 200
    ids = [r["content_id"] for r in res.json()["recommendations"]]
    assert "c1" not in ids
    assert ids[0] == "c3"


def test_invalid_recommendation_limit_returns_422():
    res = client.post(
        "/api/v1/recommendations/rank",
        headers=_headers(),
        json={"candidates": CANDIDATES, "limit": 999},
    )
    assert res.status_code == 422


def test_recommendation_precision_at_k_across_synthetic_cohorts():
    cohorts = [
        {
            "name": "cyberpunk_fan",
            "watch_history": [
                {"content_id": "seed-1", "categories": ["sci-fi-cyberpunk"], "genres": ["cyberpunk"], "completion_ratio": 0.9, "watched_seconds": 3000}
            ],
            "expected_top_ids": {"c1", "c3"},
        },
        {
            "name": "nature_doc_fan",
            "watch_history": [
                {"content_id": "seed-2", "categories": ["documentaries"], "genres": ["nature"], "completion_ratio": 0.95, "watched_seconds": 2500}
            ],
            "expected_top_ids": {"c2"},
        },
    ]
    for cohort in cohorts:
        res = client.post(
            "/api/v1/recommendations/rank",
            headers=_headers(),
            json={"candidates": CANDIDATES, "watch_history": cohort["watch_history"], "limit": 2},
        )
        assert res.status_code == 200
        top_ids = {r["content_id"] for r in res.json()["recommendations"]}
        assert len(top_ids & cohort["expected_top_ids"]) >= 1, f"Failed precision@2 for {cohort['name']}"

