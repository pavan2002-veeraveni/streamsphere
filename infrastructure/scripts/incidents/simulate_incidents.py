"""Executable verification script for Assessment 15 incident simulations (Python Media Service)."""
import sys
import time
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parents[3] / "apps" / "media-service"
sys.path.insert(0, str(SERVICE_DIR))

from fastapi.testclient import TestClient  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.main import app  # noqa: E402
from app.services.storage_client import LocalStorageClient  # noqa: E402

client = TestClient(app)
headers = {"X-Service-Token": get_settings().internal_service_token}


def run():
    print("=== StreamSphere Incident Simulation Runner (Python Media Service) ===")

    # Incident 1: Corrupt Upload / Failed Transcoding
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
    assert res1.status_code == 200 and res1.json()["status"] == "FAILED", res1.text
    print("[PASS] Incident 01 (Failed Transcoding): Corrupt asset rejected ->", res1.json()["validation"]["errors"])

    # Incident 4: Recommendation Latency Benchmark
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
    elapsed_ms = (time.perf_counter() - t0) * 1000
    assert res4.status_code == 200 and elapsed_ms < 250, f"Unexpected latency: {elapsed_ms}ms"
    print(f"[PASS] Incident 04 (Latency Check): Ranked 40 candidates in {elapsed_ms:.2f}ms")


if __name__ == "__main__":
    run()
