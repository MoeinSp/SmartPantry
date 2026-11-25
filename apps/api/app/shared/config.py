from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

def _env_files() -> tuple[str, ...]:
    here = Path(__file__).resolve()
    files = [str(here.parents[2] / ".env")]
    if len(here.parents) > 4:
        root = here.parents[4]
        files = [str(root / ".env"), str(root / "apps" / "api" / ".env"), *files]
    return tuple(files)


class Settings(BaseSettings):
    database_url: str = "postgresql://smartpantry:smartpantry@localhost:5432/smartpantry"
    repository: Literal["memory", "postgres"] = "memory"
    auth_secret: str = "smartpantry-dev-secret"

    model_config = SettingsConfigDict(
        env_file=_env_files(),
        extra="ignore",
    )


def get_settings() -> Settings:
    return Settings()
