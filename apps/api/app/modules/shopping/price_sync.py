"""Store prices that keep themselves current.

Two sources, run together once a day (and on demand from the admin panel):

- **Purchases.** When people record a purchase at a store with what they paid,
  the median of the last 45 days becomes that store's price. One odd receipt
  cannot move a price to a third or three times what it was.
- **Price-list links.** A store can have a link to a CSV in the admin panel's
  own format (``ingredient_id,name,per,price``, price per kilo / litre /
  piece), fetched and applied every run.

Admin edits stay the fallback: a price nobody has paid or published keeps its
admin value.
"""

import csv
import io
import logging
import statistics
import threading
import time
import urllib.request
from collections.abc import Callable
from contextlib import AbstractContextManager
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal, InvalidOperation

import psycopg

from app.shared.db import connect

logger = logging.getLogger(__name__)

WINDOW_DAYS = 45
# With fewer receipts than this, a price outside [old / 3, old * 3] is ignored.
TRUSTED_COUNT = 3
FEED_MAX_BYTES = 2 * 1024 * 1024
STALE_DAYS = 30
_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")

Fetch = Callable[[str], str]


@dataclass(frozen=True)
class Observed:
    store_id: int
    ingredient_id: int
    prices: tuple[Decimal, ...]


@dataclass(frozen=True)
class Feed:
    store_id: int
    url: str
    enabled: bool
    last_run_at: datetime | None = None
    last_status: str | None = None
    last_count: int = 0


@dataclass(frozen=True)
class Run:
    ran_at: datetime
    trigger: str
    from_purchases: int
    from_feeds: int
    note: str | None


# ---- storage --------------------------------------------------------------------


class PostgresPriceSync:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def observed(self, since: date) -> list[Observed]:
        query = """
            SELECT p.store_id, i.ingredient_id, array_agg(i.unit_price ORDER BY i.unit_price) AS prices
            FROM shopping.purchase_items i
            JOIN shopping.purchases p USING (purchase_id)
            JOIN shopping.stores s ON s.store_id = p.store_id
            JOIN catalog.ingredients c ON c.ingredient_id = i.ingredient_id AND c.owner_id IS NULL
            WHERE p.store_id IS NOT NULL AND i.unit_price IS NOT NULL AND i.unit_price > 0
              AND p.purchased_on >= %(since)s
            GROUP BY p.store_id, i.ingredient_id
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"since": since}).fetchall()
        return [Observed(row["store_id"], row["ingredient_id"], tuple(row["prices"])) for row in rows]

    def current(self) -> dict[tuple[int, int], Decimal]:
        with self._connect() as conn:
            rows = conn.execute("SELECT store_id, ingredient_id, unit_price FROM shopping.store_prices").fetchall()
        return {(row["store_id"], row["ingredient_id"]): row["unit_price"] for row in rows}

    def apply(self, prices: dict[tuple[int, int], Decimal], source: str) -> int:
        if not prices:
            return 0
        query = """
            INSERT INTO shopping.store_prices (store_id, ingredient_id, unit_price, source)
            VALUES (%(store_id)s, %(ingredient_id)s, %(price)s, %(source)s)
            ON CONFLICT (store_id, ingredient_id) DO UPDATE
                SET unit_price = EXCLUDED.unit_price, source = EXCLUDED.source, updated_at = CURRENT_TIMESTAMP
        """
        with self._connect() as conn:
            for (store_id, ingredient_id), price in prices.items():
                conn.execute(query, {"store_id": store_id, "ingredient_id": ingredient_id, "price": price, "source": source})
        return len(prices)

    def feeds(self) -> list[Feed]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT store_id, url, enabled, last_run_at, last_status, last_count FROM shopping.price_feeds ORDER BY store_id"
            ).fetchall()
        return [Feed(**row) for row in rows]

    def set_feed(self, store_id: int, url: str, enabled: bool) -> Feed:
        query = """
            INSERT INTO shopping.price_feeds (store_id, url, enabled) VALUES (%(store_id)s, %(url)s, %(enabled)s)
            ON CONFLICT (store_id) DO UPDATE SET url = EXCLUDED.url, enabled = EXCLUDED.enabled
            RETURNING store_id, url, enabled, last_run_at, last_status, last_count
        """
        with self._connect() as conn:
            return Feed(**conn.execute(query, {"store_id": store_id, "url": url, "enabled": enabled}).fetchone())

    def delete_feed(self, store_id: int) -> bool:
        with self._connect() as conn:
            row = conn.execute(
                "DELETE FROM shopping.price_feeds WHERE store_id = %(id)s RETURNING store_id", {"id": store_id}
            ).fetchone()
        return row is not None

    def feed_result(self, store_id: int, status: str, count: int) -> None:
        with self._connect() as conn:
            conn.execute(
                """UPDATE shopping.price_feeds SET last_run_at = now(), last_status = %(status)s, last_count = %(count)s
                   WHERE store_id = %(id)s""",
                {"id": store_id, "status": status, "count": count},
            )

    def log(self, trigger: str, from_purchases: int, from_feeds: int, note: str | None) -> None:
        with self._connect() as conn:
            conn.execute(
                """INSERT INTO shopping.price_runs (trigger, from_purchases, from_feeds, note)
                   VALUES (%(trigger)s, %(p)s, %(f)s, %(note)s)""",
                {"trigger": trigger, "p": from_purchases, "f": from_feeds, "note": note},
            )

    def runs(self, limit: int) -> list[Run]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT ran_at, trigger, from_purchases, from_feeds, note FROM shopping.price_runs ORDER BY run_id DESC LIMIT %(n)s",
                {"n": limit},
            ).fetchall()
        return [Run(**row) for row in rows]

    def freshness(self) -> tuple[int, int, dict[str, int]]:
        """Prices on file, those older than STALE_DAYS, and how many came from each source."""
        query = """
            SELECT count(*) AS total,
                   count(*) FILTER (WHERE updated_at < now() - make_interval(days => %(days)s)) AS stale,
                   count(*) FILTER (WHERE source = 'admin') AS admin,
                   count(*) FILTER (WHERE source = 'purchases') AS purchases,
                   count(*) FILTER (WHERE source = 'feed') AS feed
            FROM shopping.store_prices
        """
        with self._connect() as conn:
            row = conn.execute(query, {"days": STALE_DAYS}).fetchone()
        return row["total"], row["stale"], {key: row[key] for key in ("admin", "purchases", "feed")}

    def try_lock(self) -> AbstractContextManager[bool]:
        return _AdvisoryLock(self._database_url)

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)


class _AdvisoryLock:
    """One run at a time across processes (a session-level Postgres advisory lock)."""

    _KEY = 7_204_311

    def __init__(self, database_url: str) -> None:
        self._database_url = database_url
        self._cm = None
        self._conn = None
        self._held = False

    def __enter__(self) -> bool:
        self._cm = connect(self._database_url)
        self._conn = self._cm.__enter__()
        self._held = bool(self._conn.execute("SELECT pg_try_advisory_lock(%(k)s) AS ok", {"k": self._KEY}).fetchone()["ok"])
        return self._held

    def __exit__(self, *exc) -> None:
        try:
            if self._held and self._conn is not None:
                self._conn.execute("SELECT pg_advisory_unlock(%(k)s)", {"k": self._KEY})
        finally:
            if self._cm is not None:
                self._cm.__exit__(*exc)


class MemoryPriceSync:
    """The in-memory setup: reads the memory store and purchase repositories directly."""

    def __init__(self, stores, lines) -> None:
        self._stores = stores
        self._lines = lines
        self._lock = threading.Lock()
        self._feeds: dict[int, Feed] = {}
        self._runs: list[Run] = []
        self._sources: dict[tuple[int, int], str] = {}

    def observed(self, since: date) -> list[Observed]:
        found: dict[tuple[int, int], list[Decimal]] = {}
        for purchase in list(self._lines._purchases):
            if purchase.store_id is None or purchase.purchased_on < since:
                continue
            for item in purchase.items:
                if item.unit_price is not None and item.unit_price > 0:
                    found.setdefault((purchase.store_id, item.ingredient_id), []).append(item.unit_price)
        return [Observed(store, ingredient, tuple(sorted(prices))) for (store, ingredient), prices in found.items()]

    def current(self) -> dict[tuple[int, int], Decimal]:
        return dict(self._stores._prices)

    def apply(self, prices: dict[tuple[int, int], Decimal], source: str) -> int:
        for (store_id, ingredient_id), price in prices.items():
            self._stores.set_price(store_id, ingredient_id, price)
            self._sources[(store_id, ingredient_id)] = source
        return len(prices)

    def feeds(self) -> list[Feed]:
        with self._lock:
            return sorted(self._feeds.values(), key=lambda feed: feed.store_id)

    def set_feed(self, store_id: int, url: str, enabled: bool) -> Feed:
        with self._lock:
            old = self._feeds.get(store_id)
            feed = Feed(store_id, url, enabled, old.last_run_at if old else None, old.last_status if old else None, old.last_count if old else 0)
            self._feeds[store_id] = feed
            return feed

    def delete_feed(self, store_id: int) -> bool:
        with self._lock:
            return self._feeds.pop(store_id, None) is not None

    def feed_result(self, store_id: int, status: str, count: int) -> None:
        with self._lock:
            old = self._feeds.get(store_id)
            if old is not None:
                self._feeds[store_id] = Feed(store_id, old.url, old.enabled, datetime.now(UTC), status, count)

    def log(self, trigger: str, from_purchases: int, from_feeds: int, note: str | None) -> None:
        with self._lock:
            self._runs.append(Run(datetime.now(UTC), trigger, from_purchases, from_feeds, note))

    def runs(self, limit: int) -> list[Run]:
        with self._lock:
            return list(reversed(self._runs))[:limit]

    def freshness(self) -> tuple[int, int, dict[str, int]]:
        prices = self.current()
        sources = {"admin": 0, "purchases": 0, "feed": 0}
        for key in prices:
            sources[self._sources.get(key, "admin")] += 1
        return len(prices), 0, sources

    def try_lock(self) -> AbstractContextManager[bool]:
        return _AlwaysFree()


class _AlwaysFree:
    def __enter__(self) -> bool:
        return True

    def __exit__(self, *exc) -> None:
        return None


# ---- the rules ------------------------------------------------------------------


@dataclass(frozen=True)
class RunResult:
    ran: bool
    from_purchases: int
    from_feeds: int
    notes: tuple[str, ...]


class PriceSync:
    def __init__(self, store, units: Callable[[], dict[int, str]], fetch: Fetch | None = None, clock=lambda: date.today()) -> None:
        """units: catalog unit of every shared ingredient (to read per-kilo prices)."""
        self._store = store
        self._units = units
        self._fetch = fetch or _fetch_text
        self._clock = clock

    def run(self, trigger: str = "schedule") -> RunResult:
        with self._store.try_lock() as free:
            if not free:
                return RunResult(False, 0, 0, ("یک به‌روزرسانی دیگر در حال اجراست",))
            current = self._store.current()
            from_purchases = self._from_purchases(current)
            from_feeds, notes = self._from_feeds()
            note = "؛ ".join(notes) or None
            self._store.log(trigger, from_purchases, from_feeds, note)
            logger.info("prices refreshed", extra={"from_purchases": from_purchases, "from_feeds": from_feeds})
            return RunResult(True, from_purchases, from_feeds, tuple(notes))

    def _from_purchases(self, current: dict[tuple[int, int], Decimal]) -> int:
        since = self._clock() - timedelta(days=WINDOW_DAYS)
        changes: dict[tuple[int, int], Decimal] = {}
        for seen in self._store.observed(since):
            median = Decimal(str(statistics.median(seen.prices))).quantize(Decimal("0.01"))
            key = (seen.store_id, seen.ingredient_id)
            old = current.get(key)
            if old is not None and old > 0 and len(seen.prices) < TRUSTED_COUNT:
                if median > old * 3 or median * 3 < old:
                    continue
            if old is None or abs(median - old) > max(old * Decimal("0.005"), Decimal("0.01")):
                changes[key] = median
        return self._store.apply(changes, "purchases")

    def _from_feeds(self) -> tuple[int, list[str]]:
        total = 0
        notes: list[str] = []
        units = None
        for feed in self._store.feeds():
            if not feed.enabled:
                continue
            units = units if units is not None else self._units()
            try:
                prices, skipped = read_price_csv(self._fetch(feed.url), units)
            except Exception as exc:  # noqa: BLE001 - one bad link must not stop the others
                status = f"خطا: {_reason(exc)}"
                self._store.feed_result(feed.store_id, status, 0)
                notes.append(f"فروشگاه {feed.store_id}: {status}")
                continue
            applied = self._store.apply({(feed.store_id, ingredient): price for ingredient, price in prices.items()}, "feed")
            status = "ok" if not skipped else f"ok؛ {skipped} ردیف نامعتبر رد شد"
            self._store.feed_result(feed.store_id, status, applied)
            total += applied
        return total, notes


def read_price_csv(text: str, units: dict[int, str]) -> tuple[dict[int, Decimal], int]:
    """ingredient_id,name,per,price rows (price per kg / l / pcs) as prices per catalog unit.

    Rows for unknown ingredients, a mismatched 'per' or a bad price are skipped
    and counted."""
    prices: dict[int, Decimal] = {}
    skipped = 0
    for row in csv.reader(io.StringIO(text.lstrip("\ufeff"))):
        if not row or not row[0].strip() or row[0].strip().lower() == "ingredient_id":
            continue
        try:
            ingredient_id = int(row[0].strip().translate(_DIGITS))
            per = row[2].strip().lower() if len(row) > 2 else ""
            raw = (row[3] if len(row) > 3 else "").strip().translate(_DIGITS).replace("٬", "").replace(",", "").replace(" ", "")
            if raw == "":
                continue
            price = Decimal(raw)
        except (ValueError, InvalidOperation, IndexError):
            skipped += 1
            continue
        unit = units.get(ingredient_id)
        if unit is None or price < 0 or per not in ("", _shown_unit(unit)):
            skipped += 1
            continue
        factor = Decimal(1000) if unit in ("g", "ml") else Decimal(1)
        prices[ingredient_id] = (price / factor).quantize(Decimal("0.01"))
    return prices, skipped


def _shown_unit(unit: str) -> str:
    if unit in ("g", "kg"):
        return "kg"
    if unit in ("ml", "l"):
        return "l"
    return "pcs"


def _fetch_text(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": "SmartPantry price sync (+https://smartpantry.ir)"})
    with urllib.request.urlopen(request, timeout=20) as response:  # noqa: S310 - an admin-set http(s) link
        data = response.read(FEED_MAX_BYTES + 1)
    if len(data) > FEED_MAX_BYTES:
        raise ValueError("فایل بزرگ‌تر از ۲ مگابایت است")
    return data.decode("utf-8-sig")


def _reason(exc: Exception) -> str:
    code = getattr(exc, "code", None)
    if isinstance(code, int):
        return f"پاسخ {code}"
    if isinstance(exc, UnicodeDecodeError):
        return "فایل UTF-8 نیست"
    return (str(getattr(exc, "reason", "")) or str(exc) or type(exc).__name__)[:120]


# ---- once a day -------------------------------------------------------------------


class PriceScheduler:
    """Runs the sync a few minutes after start, then every `hours` hours, in a daemon thread."""

    def __init__(self, sync: PriceSync, hours: float, first_delay: float = 300) -> None:
        self._sync = sync
        self._every = hours * 3600
        self._first = first_delay
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._every <= 0 or self._thread is not None:
            return
        self._thread = threading.Thread(target=self._loop, name="price-sync", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def _loop(self) -> None:
        wait = self._first
        while not self._stop.wait(wait):
            started = time.monotonic()
            try:
                self._sync.run("schedule")
            except Exception:  # noqa: BLE001 - try again next time
                logger.exception("price sync failed")
            wait = max(60.0, self._every - (time.monotonic() - started))
