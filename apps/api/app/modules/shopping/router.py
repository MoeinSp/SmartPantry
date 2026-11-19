from fastapi import APIRouter

from app.shared.module_routes import attach_boundary

router = APIRouter()
attach_boundary(router, "shopping")
