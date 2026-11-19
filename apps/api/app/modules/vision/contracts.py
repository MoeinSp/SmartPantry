from dataclasses import dataclass
from decimal import Decimal
from typing import Literal, Protocol

DetectionKind = Literal["receipt", "product", "scene"]


@dataclass(frozen=True)
class DetectedItem:
    raw_label: str
    ingredient_id: int | None
    quantity: Decimal | None
    unit: str | None
    confidence: float
    kind: DetectionKind


class VisionPipeline(Protocol):
    def inspect(self, *, photo_id: int, kind: DetectionKind) -> list[DetectedItem]:
        """Candidates only. The caller confirms them before any stock change."""
