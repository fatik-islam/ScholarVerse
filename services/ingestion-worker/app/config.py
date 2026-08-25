from pydantic import HttpUrl
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    redis_url: str = "redis://localhost:6379/0"
    queue_name: str = "document_ingestion"
    temp_dir: str = "/tmp/scholarverse-ingestion"
    callback_timeout_seconds: int = 30
    ocr_languages: str = "eng"
    service_token: str = ""
    callback_url: HttpUrl | None = None
    callback_token: str = ""
    max_file_bytes: int = 60 * 1024 * 1024
    rate_limit: int = 12
    rate_window_seconds: int = 15 * 60
    malware_scan_required: bool = True
    clamav_host: str = "localhost"
    clamav_port: int = 3310
    temp_retention_seconds: int = 24 * 60 * 60
    run_embedded_worker: bool = True


settings = Settings()
