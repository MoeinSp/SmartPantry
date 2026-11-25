"""Standard list parameters: ?limit=&offset=&sort=&order=.

Routers take `page: PageParams = Depends()` and call `page.apply(rows, sort_keys)`.
The total count goes in the X-Total-Count header so list endpoints keep
returning a plain JSON array and existing clients keep working.
"""

from collections.abc import Callable, Sequence
from typing import Literal, TypeVar

from fastapi import HTTPException, Query, Response

T = TypeVar("T")

TOTAL_COUNT_HEADER = "X-Total-Count"
MAX_LIMIT = 200


class PageParams:
    def __init__(
        self,
        limit: int = Query(default=MAX_LIMIT, ge=1, le=MAX_LIMIT),
        offset: int = Query(default=0, ge=0),
        sort: str | None = Query(default=None, max_length=40),
        order: Literal["asc", "desc"] = Query(default="asc"),
    ) -> None:
        self.limit = limit
        self.offset = offset
        self.sort = sort
        self.order = order

    def apply(
        self,
        rows: Sequence[T],
        response: Response,
        sort_keys: dict[str, Callable[[T], object]] | None = None,
    ) -> list[T]:
        items = list(rows)
        if self.sort is not None:
            keys = sort_keys or {}
            if self.sort not in keys:
                allowed = "، ".join(sorted(keys)) or "هیچ"
                raise HTTPException(status_code=422, detail=f"مرتب‌سازی نامعتبر. مجاز: {allowed}")
            items.sort(key=keys[self.sort], reverse=self.order == "desc")
        response.headers[TOTAL_COUNT_HEADER] = str(len(items))
        return items[self.offset : self.offset + self.limit]
