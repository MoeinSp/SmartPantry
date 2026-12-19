from functools import cached_property
from pathlib import Path
from typing import Literal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

APP_VERSION = "0.2.0"

_DEV_SECRET = "smartpantry-dev-secret"
_DEFAULT_ORIGINS = ",".join(
    [
        "http://localhost:5173",
        "http://localhost",
        "https://localhost",
        "capacitor://localhost",
        "https://smartpantry.ir",
        "https://www.smartpantry.ir",
        "https://test1.spayerx.ir",
        "http://test1.spayerx.ir",
    ]
)
_API_ROOT = Path(__file__).resolve().parents[2]


def _env_files() -> tuple[str, ...]:
    here = Path(__file__).resolve()
    files = [str(here.parents[2] / ".env")]
    if len(here.parents) > 4:
        root = here.parents[4]
        files = [str(root / ".env"), str(root / "apps" / "api" / ".env"), *files]
    return tuple(files)


class Settings(BaseSettings):
    environment: Literal["development", "test", "production"] = "development"
    database_url: str = "postgresql://smartpantry:smartpantry@localhost:5432/smartpantry"
    repository: Literal["memory", "postgres"] = "memory"
    auth_secret: str = _DEV_SECRET
    # Comma-separated so it stays readable in .env files and compose.
    cors_origins: str = _DEFAULT_ORIGINS
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    log_json: bool = True
    media_dir: Path = _API_ROOT / "data" / "photos"
    # OCR: auto | tesseract | llm | winrt | none. Docker uses tesseract (fas+eng).
    ocr_provider: Literal["auto", "tesseract", "llm", "winrt", "none"] = "auto"
    ocr_languages: str = "fas+eng"
    # OpenAI-compatible endpoint for the llm OCR provider and the assistant.
    llm_base_url: str | None = None
    llm_api_key: str | None = None
    llm_model: str = "gpt-4o-mini"
    # Failed sign-ins allowed per client and email inside the window.
    login_max_failures: int = 5
    login_window_seconds: float = 300.0
    # Short-lived access tokens; the app trades its refresh token for a new pair.
    access_token_minutes: int = 15
    refresh_token_days: int = 30
    # Hours between automatic store-price updates (purchases + price-list links). 0 turns it off.
    price_sync_hours: float = 24.0
    # Bearer token Prometheus must send to scrape /metrics. Unset: open outside
    # production, disabled (404) in production.
    metrics_token: str | None = None
    # Sign-in by SMS code through SMS.ir (verify API with an approved template
    # whose one parameter is the code). Without a key, development logs the
    # code for the in-memory setup; with a database, SMS sign-in is off.
    sms_ir_api_key: str | None = None
    sms_ir_template_id: int | None = None
    sms_ir_code_parameter: str = "CODE"
    # Codes a client (and a number) may ask for inside the window.
    sms_max_sends: int = 5
    sms_window_seconds: float = 900.0
    # Sentry: off unless a DSN is set.
    sentry_dsn: str | None = None
    sentry_traces_sample_rate: float = 0.0

    model_config = SettingsConfigDict(
        env_file=_env_files(),
        extra="ignore",
    )

    @model_validator(mode="after")
    def _production_needs_real_secret(self) -> "Settings":
        # A shared default secret would let anyone mint tokens for any user.
        if self.environment == "production" and (self.auth_secret == _DEV_SECRET or len(self.auth_secret) < 32):
            raise ValueError("AUTH_SECRET must be set to at least 32 characters in production")
        return self

    @cached_property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


def get_settings() -> Settings:
    return Settings()
