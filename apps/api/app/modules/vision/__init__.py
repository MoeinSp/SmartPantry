"""Receipt and product photo inspection. This module writes no stock."""

from app.modules.vision.contracts import DetectedItem, DetectionKind, VisionPipeline
from app.modules.vision.router import router

__all__ = ["DetectedItem", "DetectionKind", "VisionPipeline", "router"]
