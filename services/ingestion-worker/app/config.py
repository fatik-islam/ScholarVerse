from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    redis_url: str = "redis://localhost:6379/0"
    queue_name: str = "document_ingestion"
    temp_dir: str = "/tmp/scholarverse-ingestion"
    callback_timeout_seconds: int = 30
    ocr_languages: str = "eng"


settings = Settings()
