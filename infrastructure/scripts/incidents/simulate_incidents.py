"""Comprehensive Incident Simulation Runner covering all 5 Assessment 15 incidents."""
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parents[3] / "apps" / "media-service"
sys.path.insert(0, str(SERVICE_DIR))

from fastapi.testclient import TestClient  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.main import app  # noqa: E402
from app.services.storage_client import LocalStorageClient  # noqa: E402

client = TestClient(app)
headers = {"X-Service-Token": get_settings().internal_service_token}
LIVE_URL = os.environ.get("STREAMSPHERE_AUDIT_URL", "https://streamsphere-three.vercel.app").rstrip("/")


def http_req(path: str, method: str = "GET", body: dict | None = None, token: str | None = None):
    req_headers = {"Content-Type": "application/json"}
    if token:
        req_headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(f"{LIVE_URL}{path}", data=data, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8")
        try:
            return err.code, json.loads(raw)
        except Exception:
            return err.code, {"raw": raw}


def run():
    print("=== StreamSphere Incident Simulation Runner (All 5 Incidents) ===")

    # Incident 01: Failed Transcoding (Corrupt asset + simulated failure)
    storage = LocalStorageClient()
    storage.write_bytes("uploads/incident-corrupt.mp4", b"CORRUPT_HEADER")
    res1 = client.post(
        "/api/v1/process/orchestrate",
        headers=headers,
        json={
            "media_asset_id": "inc-01",
            "storage_key": "uploads/incident-corrupt.mp4",
            "mime_type": "video/mp4",
            "original_filename": "incident-corrupt.mp4",
        },
    )
    assert res1.status_code == 200 and res1.json()["status"] == "FAILED"
    print("[PASS] Incident 01 (Failed Transcoding): Corrupt asset rejected ->", res1.json()["validation"]["errors"])

    # Incident 02 & 03: Playback Interruption / Token Revocation & Entitlement Mismatch against live API
    st_cat, cat_j = http_req("/api/v1/catalog")
    assert st_cat == 200
    pro_content = next(c for c in cat_j["data"] if c["requiredTier"] == "PRO")

    _, pro_login = http_req("/api/v1/auth/login", "POST", {"email": "viewer.pro@streamsphere.local", "password": "StreamSphere123!"})
    pro_tok = pro_login["data"]["accessToken"]
    st_sess, sess_j = http_req("/api/v1/playback/sessions", "POST", {"contentId": pro_content["id"]}, token=pro_tok)
    assert st_sess == 201
    sid = sess_j["data"]["sessionId"]
    stream_url = sess_j["data"]["streamUrl"]

    st_rev, _ = http_req(f"/api/v1/playback/sessions/{sid}/revoke", "POST", {}, token=pro_tok)
    assert st_rev == 200
    st_replay, replay_j = http_req(stream_url)
    assert st_replay == 403
    print("[PASS] Incident 02 (Playback Interruption / Replay): Revoked session rejected ->", replay_j.get("error", {}).get("code"))

    _, exp_login = http_req("/api/v1/auth/login", "POST", {"email": "viewer.expired@streamsphere.local", "password": "StreamSphere123!"})
    exp_tok = exp_login["data"]["accessToken"]
    st_ent, ent_j = http_req("/api/v1/playback/sessions", "POST", {"contentId": pro_content["id"]}, token=exp_tok)
    assert st_ent == 403 and ent_j["error"]["code"] == "SUBSCRIPTION_EXPIRED"
    print("[PASS] Incident 03 (Entitlement Mismatch): Expired subscriber denied ->", ent_j["error"]["code"])

    # Incident 04: Recommendation Latency p95 Benchmark (20 iterations)
    latencies = []
    for _ in range(20):
        t0 = time.perf_counter()
        res4 = client.post(
            "/api/v1/recommendations/rank",
            headers=headers,
            json={
                "candidates": [
                    {
                        "content_id": f"c-{i}",
                        "title": f"Title {i}",
                        "categories": ["sci-fi"],
                        "genres": ["cyberpunk"],
                        "release_year": 2026,
                        "popularity_score": float(100 - i),
                        "is_featured": i == 0,
                    }
                    for i in range(40)
                ],
                "watch_history": [],
                "limit": 10,
            },
        )
        assert res4.status_code == 200
        latencies.append((time.perf_counter() - t0) * 1000)
    p95 = sorted(latencies)[int(len(latencies) * 0.95) - 1]
    assert p95 < 250
    print(f"[PASS] Incident 04 (High Latency Check): 20x40-candidate ranking p95={p95:.2f}ms")

    # Incident 05: Storage Path Traversal / Missing Object Rejection
    res5 = client.post(
        "/api/v1/process/validate",
        headers=headers,
        json={
            "media_asset_id": "inc-05",
            "storage_key": "uploads/non-existent-outage-file.mp4",
            "mime_type": "video/mp4",
            "original_filename": "missing.mp4",
        },
    )
    assert res5.status_code == 200 and res5.json()["valid"] is False
    print("[PASS] Incident 05 (Media Storage Missing/Outage): Gracefully flagged invalid ->", res5.json()["errors"])


if __name__ == "__main__":
    run()
