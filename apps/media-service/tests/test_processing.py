from pathlib import Path
from fastapi.testclient import TestClient
from app.core.config import get_settings
from app.main import app
from app.services.storage_client import LocalStorageClient

client = TestClient(app)


def _service_headers() -> dict[str, str]:
    return {"X-Service-Token": get_settings().internal_service_token}


def _build_valid_mp4() -> bytes:
    ftyp = bytes([
        0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
        0x69, 0x73, 0x6F, 0x6D, 0x00, 0x00, 0x02, 0x00,
        0x69, 0x73, 0x6F, 0x32, 0x6D, 0x70, 0x34, 0x31,
    ])
    return ftyp + b"\x00\x00\x04\x08mdat" + (b"\xAA" * 1024)


def test_health_and_ready():
    r1 = client.get("/health")
    assert r1.status_code == 200
    assert r1.json()["status"] == "ok"

    r2 = client.get("/ready")
    assert r2.status_code == 200
    assert r2.json()["status"] == "ready"


def test_rejects_missing_service_token():
    res = client.post(
        "/api/v1/process/orchestrate",
        json={
            "media_asset_id": "asset-unauth",
            "storage_key": "uploads/none.mp4",
            "mime_type": "video/mp4",
            "original_filename": "none.mp4",
        },
    )
    assert res.status_code == 401


def test_orchestrate_valid_mp4_extracts_metadata_and_thumbnails(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STORAGE_LOCAL_ROOT", str(tmp_path))
    get_settings.cache_clear()
    storage = LocalStorageClient(root=str(tmp_path))
    storage.write_bytes("uploads/test-valid.mp4", _build_valid_mp4())

    res = client.post(
        "/api/v1/process/orchestrate",
        headers=_service_headers(),
        json={
            "media_asset_id": "asset-123",
            "storage_key": "uploads/test-valid.mp4",
            "mime_type": "video/mp4",
            "original_filename": "test-valid.mp4",
            "title": "Test Valid Movie",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "COMPLETED"
    assert body["validation"]["valid"] is True
    assert body["metadata"]["width"] == 1920
    assert len(body["thumbnails"]) == 2
    assert len(body["renditions"]) == 3
    for thumb in body["thumbnails"]:
        assert storage.exists(thumb["storage_key"])
    get_settings.cache_clear()


def test_rejects_corrupt_or_spoofed_file(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STORAGE_LOCAL_ROOT", str(tmp_path))
    get_settings.cache_clear()
    storage = LocalStorageClient(root=str(tmp_path))
    storage.write_bytes("uploads/corrupt.mp4", b"NOT_AN_MP4_FILE_DATA")

    res = client.post(
        "/api/v1/process/orchestrate",
        headers=_service_headers(),
        json={
            "media_asset_id": "asset-corrupt",
            "storage_key": "uploads/corrupt.mp4",
            "mime_type": "video/mp4",
            "original_filename": "corrupt.mp4",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "FAILED"
    assert body["validation"]["valid"] is False
    assert len(body["validation"]["errors"]) >= 1
    get_settings.cache_clear()


def test_rejects_path_traversal():
    res = client.post(
        "/api/v1/process/validate",
        headers=_service_headers(),
        json={
            "media_asset_id": "asset-evil",
            "storage_key": "../../etc/passwd",
            "mime_type": "video/mp4",
            "original_filename": "passwd",
        },
    )
    assert res.status_code == 400


def test_orchestrate_real_h264_sample_mp4(tmp_path: Path, monkeypatch):
    real_sample = Path(__file__).resolve().parents[2] / "backend" / "prisma" / "seed-assets" / "sample-streamsphere-1080p.mp4"
    if not real_sample.exists():
        return
    monkeypatch.setenv("STORAGE_LOCAL_ROOT", str(tmp_path))
    get_settings.cache_clear()
    storage = LocalStorageClient(root=str(tmp_path))
    storage.write_bytes("uploads/real-h264.mp4", real_sample.read_bytes())

    res = client.post(
        "/api/v1/process/orchestrate",
        headers=_service_headers(),
        json={
            "media_asset_id": "asset-real-h264",
            "storage_key": "uploads/real-h264.mp4",
            "mime_type": "video/mp4",
            "original_filename": "real-h264.mp4",
            "title": "Real H264 Sample",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "COMPLETED"
    assert len(body["thumbnails"]) == 2
    assert all(storage.exists(t["storage_key"]) for t in body["thumbnails"])
    get_settings.cache_clear()
