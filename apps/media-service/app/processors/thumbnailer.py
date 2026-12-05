import io
import shutil
import subprocess
from pathlib import Path
from PIL import Image, ImageDraw
from app.models.schemas import ThumbnailResult
from app.services.storage_client import LocalStorageClient


def _resolve_ffmpeg() -> str | None:
    system_ffmpeg = shutil.which("ffmpeg")
    if system_ffmpeg:
        return system_ffmpeg
    try:
        import imageio_ffmpeg  # type: ignore[import-not-found]
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def generate_thumbnails(
    file_path: Path,
    media_asset_id: str,
    title: str,
    duration_seconds: int,
    storage: LocalStorageClient,
) -> list[ThumbnailResult]:
    timestamps = [max(1, min(duration_seconds // 4, 15)), max(2, duration_seconds // 2)]
    results: list[ThumbnailResult] = []
    ffmpeg_bin = _resolve_ffmpeg()

    for idx, ts in enumerate(timestamps):
        thumb_key = f"thumbnails/{media_asset_id}_t{idx + 1}.jpg"
        target_path = storage.resolve_key(thumb_key)
        target_path.parent.mkdir(parents=True, exist_ok=True)
        generated_with_ffmpeg = False

        if ffmpeg_bin:
            try:
                proc = subprocess.run(
                    [
                        ffmpeg_bin,
                        "-y",
                        "-ss",
                        str(ts),
                        "-i",
                        str(file_path),
                        "-vframes",
                        "1",
                        "-vf",
                        "scale=640:360",
                        str(target_path),
                    ],
                    capture_output=True,
                    timeout=15,
                    check=False,
                )
                if proc.returncode == 0 and target_path.exists() and target_path.stat().st_size > 0:
                    generated_with_ffmpeg = True
            except Exception:
                generated_with_ffmpeg = False

        if not generated_with_ffmpeg:
            # Documented Pillow fallback synthesizer generating real JPEG thumbnails
            img = Image.new("RGB", (640, 360), color=(15, 23, 42) if idx == 0 else (24, 24, 27))
            draw = ImageDraw.Draw(img)
            draw.rectangle([(0, 0), (640, 8)], fill=(220, 38, 38))
            draw.rectangle([(24, 24), (616, 336)], outline=(63, 63, 70), width=2)
            label = (title or media_asset_id)[:42]
            draw.text((40, 140), "STREAMSPHERE MEDIA ASSET", fill=(248, 113, 113))
            draw.text((40, 175), label, fill=(255, 255, 255))
            draw.text((40, 215), f"Frame @ {ts}s | 640x360", fill=(161, 161, 170))
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=88)
            storage.write_bytes(thumb_key, buf.getvalue())

        results.append(
            ThumbnailResult(
                storage_key=thumb_key,
                width=640,
                height=360,
                timestamp_seconds=ts,
                generator="ffmpeg" if generated_with_ffmpeg else "pillow_fallback",
                size_bytes=target_path.stat().st_size,
            )
        )

    return results
