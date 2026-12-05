import os
from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


def _default_storage_root() -> str:
    if os.environ.get("VERCEL") == "1":
        return "/tmp/streamsphere-storage"
    return str(Path(__file__).resolve().parents[4] / "infrastructure" / "storage")


class Settings(BaseSettings):
    app_name: str = "StreamSphere Media & Intelligence Service"
    app_version: str = "1.0.0"
    environment: str = "development"
    internal_service_token: str = "replace_with_32_plus_char_internal_service_token"
    storage_local_root: str = _default_storage_root()
    max_upload_bytes: int = 524_288_000

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


@lru_cache
def get_settings() -> Settings:
    return Settings()
