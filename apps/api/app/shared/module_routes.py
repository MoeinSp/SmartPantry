from fastapi import APIRouter

from app.modules.registry import public_boundary


def attach_boundary(router: APIRouter, module_name: str) -> None:
    @router.get("/boundary")
    def show_boundary() -> dict:
        return public_boundary(module_name)
