from fastapi.testclient import TestClient
from app.core.config import get_settings
from app.main import app

client = TestClient(app)


def _headers() -> dict[str, str]:
    return {"X-Service-Token": get_settings().internal_service_token}


def test_analytics_aggregation():
    res = client.post(
        "/api/v1/analytics/aggregate",
        headers=_headers(),
        json={
            "events": [
                {"content_id": "c1", "user_id": "u1", "event_type": "PLAY_START", "position_seconds": 0},
                {"content_id": "c1", "user_id": "u1", "event_type": "COMPLETE", "position_seconds": 3600},
                {"content_id": "c1", "user_id": "u2", "event_type": "PLAY_START", "position_seconds": 0},
                {"content_id": "c2", "user_id": "u2", "event_type": "ERROR", "position_seconds": 120},
            ]
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["total_events"] == 4
    assert body["total_plays"] == 2
    assert body["total_completes"] == 1
    assert body["total_errors"] == 1
    assert body["unique_viewers"] == 2
    assert body["overall_completion_rate"] == 0.5
    assert body["top_content"][0]["content_id"] == "c1"
