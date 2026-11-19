from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

_REPO_ROOT = Path(__file__).resolve().parents[4]


class Settings(BaseSettings):
    database_url: str = "postgresql://smartpantry:smartpantry@localhost:5432/smartpantry"

    model_config = SettingsConfigDict(
        env_file=(str(_REPO_ROOT / ".env"), str(_REPO_ROOT / "apps" / "api" / ".env")),
        extra="ignore",
    )


def get_settings() -> Settings:
    return Settings()
