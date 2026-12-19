from contextlib import asynccontextmanager
import hmac
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse

from app.composition import build_services
from app.live_sync import install_live_sync
from app.modules.admin import router as admin_router
from app.modules.assistant import router as assistant_router
from app.modules.catalog import router as catalog_router
from app.modules.household import router as household_router
from app.modules.identity import router as identity_router
from app.modules.media import router as media_router
from app.modules.pantry import router as pantry_router
from app.modules.planner import router as planner_router
from app.modules.recipes import admin_router as recipes_admin_router
from app.modules.recipes import router as recipes_router
from app.modules.registry import MODULES
from app.modules.shopping import admin_router as price_sync_router
from app.modules.shopping import router as shopping_router
from app.modules.shopping.price_sync import PriceScheduler
from app.modules.vision import router as vision_router
from app.modules.vision.providers import build_reader
from app.shared.db import close_pools
from app.shared.config import APP_VERSION, get_settings
from app.shared.error_handlers import install_error_handlers
from app.shared.error_reporting import configure_error_reporting
from app.shared.observability import REQUEST_ID_HEADER, RequestContextMiddleware, configure_logging, metrics
from app.shared.pagination import TOTAL_COUNT_HEADER
from app.shared.security import LoginLimiter, SecurityHeadersMiddleware

_ROUTERS = {
    "identity": identity_router,
    "household": household_router,
    "catalog": catalog_router,
    "media": media_router,
    "vision": vision_router,
    "pantry": pantry_router,
    "recipes": recipes_router,
    "shopping": shopping_router,
    "planner": planner_router,
    "assistant": assistant_router,
    "admin": admin_router,
}


@asynccontextmanager
async def _lifespan(app: FastAPI):
    scheduler = getattr(app.state, "price_scheduler", None)
    if scheduler is not None:
        scheduler.start()
    yield
    if scheduler is not None:
        scheduler.stop()
    # Pooled Postgres connections close with the app instead of being dropped.
    close_pools()


def create_app(repository: Literal["memory", "postgres"] | None = None) -> FastAPI:
    settings = get_settings()
    configure_logging(settings.log_level, settings.log_json)
    configure_error_reporting(settings)
    kind = repository or settings.repository
    services = build_services(
        kind,
        settings.database_url,
        settings.media_dir,
        build_reader(
            settings.ocr_provider,
            tesseract_languages=settings.ocr_languages,
            llm_base_url=settings.llm_base_url,
            llm_api_key=settings.llm_api_key,
            llm_model=settings.llm_model,
        ),
    )
    app = FastAPI(title="SmartPantry", version=APP_VERSION, lifespan=_lifespan)
    app.state.repository = kind
    app.state.database_url = settings.database_url
    app.state.catalog = services.catalog
    app.state.recipes = services.recipes
    app.state.shopping = services.shopping
    app.state.pantry = services.pantry
    app.state.media = services.media
    app.state.vision = services.vision
    app.state.accounts = services.accounts
    app.state.planner = services.planner
    app.state.assistant = services.assistant
    app.state.household = services.household
    app.state.activity = services.activity
    app.state.prefs = services.prefs
    app.state.admin = services.admin
    app.state.price_sync = services.price_sync
    # Only the real database gets the daily run; tests and demos run it by hand.
    if kind == "postgres" and services.price_sync is not None:
        app.state.price_scheduler = PriceScheduler(services.price_sync, settings.price_sync_hours)
    app.state.login_limiter = LoginLimiter(settings.login_max_failures, settings.login_window_seconds)
    app.state.sms_limiter = LoginLimiter(settings.sms_max_sends, settings.sms_window_seconds)

    install_error_handlers(app)
    install_live_sync(app, services.activity)
    # Added last so it runs first: CORS headers must wrap every response,
    # and the request id must exist before any handler logs.
    app.add_middleware(SecurityHeadersMiddleware, hsts=settings.environment == "production")
    app.add_middleware(RequestContextMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=[REQUEST_ID_HEADER, TOTAL_COUNT_HEADER],
    )

    for module in MODULES:
        app.include_router(_ROUTERS[module.name], prefix=f"/api/{module.name}", tags=[module.name])
    app.include_router(recipes_admin_router, prefix="/api/admin/recipes", tags=["admin"])
    app.include_router(price_sync_router, prefix="/api/admin/price-sync", tags=["admin"])

    @app.get("/health")
    def health() -> JSONResponse:
        checks = {"database": _database_check(kind, settings.database_url)}
        healthy = all(value in ("ok", "skipped") for value in checks.values())
        return JSONResponse(
            status_code=200 if healthy else 503,
            content={"status": "ok" if healthy else "degraded", "checks": checks},
        )

    @app.get("/version")
    def version() -> dict:
        return {"version": APP_VERSION, "environment": settings.environment, "repository": kind}

    @app.get("/metrics", include_in_schema=False)
    def prometheus_metrics(request: Request) -> PlainTextResponse:
        token = settings.metrics_token
        if token is None and settings.environment == "production":
            return PlainTextResponse("not found\n", status_code=404)
        if token is not None:
            sent = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
            if not hmac.compare_digest(sent.encode(), token.encode()):
                return PlainTextResponse("unauthorized\n", status_code=401)
        return PlainTextResponse(metrics.render(), media_type="text/plain; version=0.0.4")

    @app.get("/architecture")
    def architecture() -> dict:
        return {
            "style": "modular-monolith",
            "client": "react-capacitor",
            "modules": [module.as_dict() for module in MODULES],
        }

    return app


def _database_check(kind: str, database_url: str) -> str:
    if kind != "postgres":
        return "skipped"
    try:
        import psycopg

        with psycopg.connect(database_url, connect_timeout=2) as conn:
            conn.execute("SELECT 1")
        return "ok"
    except Exception:  # noqa: BLE001 - any failure means the dependency is down
        return "error"


app = create_app()
