"""On-hand stock and the inventory ledger."""

from app.modules.pantry.contracts import LowStockSink, StockReader
from app.modules.pantry.router import router

__all__ = ["LowStockSink", "StockReader", "router"]
