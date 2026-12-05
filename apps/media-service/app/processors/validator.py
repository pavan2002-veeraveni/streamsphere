import hashlib
from pathlib import Path
from app.models.schemas import ValidationResult

ALLOWED_VIDEO_MIMES = {
    "video/mp4",
    "video/webm",
    "video/quicktime",
    "video/x-matroska",
    "application/x-mpegURL",
}


def detect_container_format(header: bytes) -> str | None:
    if len(header) >= 12 and header[4:8] == b"ftyp":
        return "mp4"
    if len(header) >= 4 and header[:4] == b"\x1a\x45\xdf\xa3":
        return "webm_mkv"
    if header.startswith(b"#EXTM3U"):
        return "hls_m3u8"
    if len(header) >= 3 and header[:3] == b"FLV":
        return "flv"
    return None


def validate_media_file(file_path: Path, mime_type: str, max_bytes: int) -> ValidationResult:
    errors: list[str] = []
    if not file_path.exists() or not file_path.is_file():
        return ValidationResult(
            valid=False,
            detected_format="missing",
            mime_type=mime_type,
            file_size_bytes=0,
            checksum_sha256="",
            errors=["Media file does not exist in object storage"],
        )

    size_bytes = file_path.stat().st_size
    if size_bytes == 0:
        errors.append("Media file is empty (0 bytes)")
    if size_bytes > max_bytes:
        errors.append(f"Media file exceeds max limit of {max_bytes} bytes")
    if mime_type not in ALLOWED_VIDEO_MIMES:
        errors.append(f"Unsupported MIME type: {mime_type}")

    data = file_path.read_bytes()
    checksum = hashlib.sha256(data).hexdigest()
    detected = detect_container_format(data[:64])

    if not detected:
        errors.append("Unrecognized or corrupt media container signature (magic bytes mismatch)")

    return ValidationResult(
        valid=len(errors) == 0,
        detected_format=detected or "unknown",
        mime_type=mime_type,
        file_size_bytes=size_bytes,
        checksum_sha256=checksum,
        errors=errors,
    )
