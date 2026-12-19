"""Supermarkets near the user, with road distance and time.

Places come from OpenStreetMap's search (Nominatim), road distances from
OSRM; both answer from the Iranian server. To respect their fair-use rules and
the user's privacy:

- the search only ever sees the user's position rounded to about 1 km, and
  its answers are cached for 12 hours per 1 km square;
- searches are spaced at least a second apart;
- the routing service sees the start rounded to about 100 m.

When routing fails the list still comes back, with straight-line distances.
"""

import json
import logging
import math
import re
import threading
import time
import urllib.parse
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass, replace

logger = logging.getLogger(__name__)

SEARCH_URL = "https://nominatim.openstreetmap.org/search"
ROUTE_URL = "https://routing.openstreetmap.de/{profile}/table/v1/driving/"
USER_AGENT = "SmartPantry/1.0 (+https://smartpantry.ir)"
RADIUS_KM = 3.0
CACHE_SECONDS = 12 * 3600
ROUTED = 12  # nearest shops that get a road distance

FetchJson = Callable[[str], object]


@dataclass(frozen=True)
class Shop:
    name: str
    latitude: float
    longitude: float
    kind: str
    straight_m: int
    road_m: int | None = None
    minutes: int | None = None
    osm_id: str | None = None


def _fetch_json(url: str) -> object:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept-Language": "fa,en"})
    with urllib.request.urlopen(request, timeout=12) as response:  # noqa: S310 - fixed https hosts
        return json.loads(response.read(2_000_000).decode("utf-8"))


def distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> int:
    radius = 6_371_000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return int(round(2 * radius * math.asin(math.sqrt(a))))


class NearbyShops:
    def __init__(self, fetch: FetchJson | None = None, clock=time.monotonic) -> None:
        self._fetch = fetch or _fetch_json
        self._clock = clock
        self._lock = threading.Lock()
        self._cache: dict[tuple[float, float], tuple[float, list[Shop]]] = {}
        self._last_search = 0.0

    def find(self, latitude: float, longitude: float, mode: str = "car") -> list[Shop]:
        if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
            raise ValueError("bad coordinates")
        places = self._places(round(latitude, 2), round(longitude, 2))
        shops = [
            replace(place, straight_m=distance_m(latitude, longitude, place.latitude, place.longitude))
            for place in places
        ]
        shops = [shop for shop in shops if shop.straight_m <= RADIUS_KM * 1000]
        shops.sort(key=lambda shop: shop.straight_m)
        return self._route(round(latitude, 3), round(longitude, 3), shops, mode)

    def _places(self, lat: float, lon: float) -> list[Shop]:
        key = (lat, lon)
        with self._lock:
            cached = self._cache.get(key)
            if cached and self._clock() - cached[0] < CACHE_SECONDS:
                return cached[1]
            # Nominatim asks for at most one request a second.
            wait = 1.1 - (self._clock() - self._last_search)
            if wait > 0:
                time.sleep(wait)
            self._last_search = self._clock()
        span = RADIUS_KM / 111.0 + 0.01
        lon_span = span / max(math.cos(math.radians(lat)), 0.2)
        found: dict[str, Shop] = {}
        for word, kind in (("supermarket", "supermarket"), ("سوپرمارکت", "supermarket")):
            params = {
                "q": word,
                "format": "jsonv2",
                "limit": "40",
                "bounded": "1",
                "viewbox": f"{lon - lon_span},{lat + span},{lon + lon_span},{lat - span}",
            }
            try:
                rows = self._fetch(f"{SEARCH_URL}?{urllib.parse.urlencode(params)}")
            except Exception:  # noqa: BLE001 - a second word may still answer
                logger.warning("nearby search failed", exc_info=True)
                continue
            for row in rows if isinstance(rows, list) else []:
                shop = _shop(row, kind)
                if shop is not None and shop.osm_id not in found:
                    found[shop.osm_id or shop.name] = shop
            if len(found) >= 25:
                break
        shops = list(found.values())
        with self._lock:
            self._cache[key] = (self._clock(), shops)
            if len(self._cache) > 2000:
                oldest = sorted(self._cache.items(), key=lambda item: item[1][0])[:500]
                for stale, _ in oldest:
                    self._cache.pop(stale, None)
        return shops

    def _route(self, lat: float, lon: float, shops: list[Shop], mode: str) -> list[Shop]:
        near = shops[:ROUTED]
        if not near:
            return shops
        profile = "routed-foot" if mode == "foot" else "routed-car"
        points = ";".join([f"{lon},{lat}", *(f"{shop.longitude:.6f},{shop.latitude:.6f}" for shop in near)])
        url = ROUTE_URL.format(profile=profile) + points + "?sources=0&annotations=distance,duration"
        try:
            answer = self._fetch(url)
            distances = answer["distances"][0][1:]  # type: ignore[index]
            durations = answer["durations"][0][1:]  # type: ignore[index]
        except Exception:  # noqa: BLE001 - straight-line distances still help
            logger.warning("routing failed", exc_info=True)
            return shops
        routed = [
            replace(
                shop,
                road_m=None if meters is None else int(round(meters)),
                minutes=None if seconds is None else max(1, int(round(seconds / 60))),
            )
            for shop, meters, seconds in zip(near, distances, durations, strict=False)
        ]
        routed.sort(key=lambda shop: shop.road_m if shop.road_m is not None else shop.straight_m * 1.4)
        return routed + shops[ROUTED:]


# Places tagged as a supermarket on the map whose name says otherwise (mis-tagged in OSM).
_NOT_FOOD = (
    "بوتیک", "پوشاک", "لباس", "کفش", "دفتر", "خدمات", "مهندسی", "چینی", "موسیقی", "لوازم", "آرایشی",
    "موبایل", "کامپیوتر", "املاک", "آموزشگاه", "کلینیک", "داروخانه", "پت شاپ", "عینک", "طلا", "مبل",
)
_NOT_FOOD_KEYS = tuple(re.sub(r"\s+", "", word.translate(str.maketrans({"ي": "ی", "ك": "ک", "\u200c": " "}))) for word in _NOT_FOOD)


def _shop(row: object, kind: str) -> Shop | None:
    if not isinstance(row, dict):
        return None
    try:
        lat, lon = float(row["lat"]), float(row["lon"])
    except (KeyError, TypeError, ValueError):
        return None
    name = str(row.get("name") or "").strip()
    if not name:
        display = str(row.get("display_name") or "")
        name = display.split(",")[0].strip()
    if not name or row.get("type") not in (None, "supermarket", "convenience", "greengrocer", "department_store", "mall"):
        return None
    if any(word in fold(name) for word in _NOT_FOOD_KEYS):
        return None
    osm = f"{row.get('osm_type', '')}{row.get('osm_id', '')}" or None
    return Shop(name=name, latitude=lat, longitude=lon, kind=str(row.get("type") or kind), straight_m=0, osm_id=osm)


_FOLD = str.maketrans({"ي": "ی", "ك": "ک", "ى": "ی", "ة": "ه", "\u200c": " ", "ـ": ""})


def fold(text: str) -> str:
    """Persian names compared loosely: Arabic letter forms, ZWNJ and spacing ignored."""
    return re.sub(r"\s+", "", text.translate(_FOLD)).lower()


def match_store(shop_name: str, stores: list) -> int | None:
    """The known store (by chain or name) that a map shop belongs to, if any."""
    name = fold(shop_name)
    best: tuple[int, int] | None = None
    for store in stores:
        for label in (store.chain_brand, store.name):
            key = fold(label or "")
            if len(key) >= 3 and key in name and (best is None or len(key) > best[0]):
                best = (len(key), store.store_id)
    return None if best is None else best[1]
