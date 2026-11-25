"""Activity feed and the live-sync bus.

Every successful change to shared data is recorded under the household's data
owner. Clients read the feed, or keep an SSE stream open and get each change
as it happens. The feed lives in this process and keeps the latest rows per
household: it is a sync signal, not a history of record (the ledgers are).
"""

import threading
from collections import deque
from dataclasses import dataclass
from datetime import datetime


@dataclass(frozen=True)
class Activity:
    seq: int
    owner: int
    actor_id: int
    actor_name: str
    area: str
    action: str
    text: str
    at: datetime


class ActivityFeed:
    def __init__(self, keep: int = 200) -> None:
        self._cond = threading.Condition(threading.Lock())
        self._rows: dict[int, deque[Activity]] = {}
        self._seq = 0
        self._keep = keep

    def publish(
        self, owner: int, actor_id: int, actor_name: str, area: str, action: str, text: str, at: datetime
    ) -> Activity:
        with self._cond:
            self._seq += 1
            row = Activity(self._seq, owner, actor_id, actor_name, area, action, text, at)
            self._rows.setdefault(owner, deque(maxlen=self._keep)).append(row)
            self._cond.notify_all()
            return row

    def since(self, owner: int, seq: int, limit: int) -> list[Activity]:
        with self._cond:
            return self._after(owner, seq)[:limit]

    def latest(self, owner: int, limit: int) -> list[Activity]:
        with self._cond:
            return list(reversed(self._rows.get(owner, ())))[:limit]

    def wait(self, owner: int, seq: int, timeout: float) -> list[Activity]:
        """Rows after ``seq``, waiting up to ``timeout`` seconds for the first one."""
        with self._cond:
            self._cond.wait_for(lambda: bool(self._after(owner, seq)), timeout)
            return self._after(owner, seq)

    def _after(self, owner: int, seq: int) -> list[Activity]:
        return [row for row in self._rows.get(owner, ()) if row.seq > seq]
