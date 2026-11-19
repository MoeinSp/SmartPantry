from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.modules.catalog import router as catalog_router
from app.modules.identity import router as identity_router
from app.modules.media import router as media_router
from app.modules.pantry import router as pantry_router
from app.modules.recipes import router as recipes_router
from app.modules.registry import MODULES
from app.modules.shopping import router as shopping_router
from app.modules.vision import router as vision_router
from app.shared.config import get_settings

_ROUTERS = {
    "identity": identity_router,
    "catalog": catalog_router,
    "media": media_router,
    "vision": vision_router,
    "pantry": pantry_router,
    "recipes": recipes_router,
    "shopping": shopping_router,
}


def create_app() -> FastAPI:
    get_settings()
    app = FastAPI(title="SmartPantry", version="0.1.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://localhost",
            "https://localhost",
            "capacitor://localhost",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    for module in MODULES:
        app.include_router(_ROUTERS[module.name], prefix=f"/api/{module.name}", tags=[module.name])

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok"}

    @app.get("/architecture")
    def architecture() -> dict:
        return {
            "style": "modular-monolith",
            "client": "react-capacitor",
            "modules": [module.as_dict() for module in MODULES],
        }

    return app


app = create_app()
