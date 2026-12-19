"""Prices that keep themselves current, and supermarkets around the user."""

from decimal import Decimal

from app.modules.catalog.seed_data import BY_KEY
from app.modules.shopping.nearby import NearbyShops, distance_m, fold, match_store
from app.modules.shopping.price_sync import read_price_csv
from app.shared.users import DEMO_USER_ID
from tests.support import signed_in_client

EGG = BY_KEY["egg"].ingredient_id  # pcs; 14,000 at Shahrvand (store 1) in the seed
RICE = BY_KEY["rice"].ingredient_id  # g


def _admin():
    client = signed_in_client()
    client.app.state.admin._accounts.set_admin(DEMO_USER_ID, True)
    return client


def _egg_price(client, store_id: int) -> str:
    rows = client.get(f"/api/shopping/stores/{store_id}/prices").json()
    return next(row["unit_price"] for row in rows if row["ingredient_id"] == EGG)


def _buy(client, store_id: int, price: str) -> None:
    response = client.post(
        "/api/shopping/purchases",
        json={"store_id": store_id, "items": [{"ingredient_id": EGG, "qty": "1", "unit_price": price, "to_pantry": False}]},
    )
    assert response.status_code == 201, response.text


# ---- prices ------------------------------------------------------------------


def test_prices_follow_what_people_paid() -> None:
    client = _admin()
    for price in ("16000", "16500", "17000"):
        _buy(client, 1, price)
    result = client.post("/api/admin/price-sync/run").json()
    assert result["ran"] is True and result["from_purchases"] == 1
    assert Decimal(_egg_price(client, 1)) == Decimal("16500")
    status = client.get("/api/admin/price-sync").json()
    assert status["from_purchases"] == 1 and status["runs"][0]["trigger"] == "admin"


def test_one_odd_receipt_does_not_move_a_price() -> None:
    client = _admin()
    _buy(client, 1, "140")  # a typo: a hundred times too cheap
    client.post("/api/admin/price-sync/run")
    assert Decimal(_egg_price(client, 1)) == Decimal("14000")


def test_price_list_link_is_fetched_and_applied() -> None:
    client = _admin()
    pages = {
        "https://prices.example/shahrvand.csv": f"ingredient_id,name,per,price\n{EGG},تخم مرغ,pcs,۱۵٬۰۰۰\n{RICE},برنج,kg,240000\n999999,?,kg,1\n",
    }
    client.app.state.price_sync._fetch = lambda url: pages[url]
    saved = client.put("/api/admin/price-sync/feeds/1", json={"url": "https://prices.example/shahrvand.csv"})
    assert saved.status_code == 200, saved.text
    result = client.post("/api/admin/price-sync/run").json()
    assert result["from_feeds"] == 2
    assert Decimal(_egg_price(client, 1)) == Decimal("15000")
    feed = client.get("/api/admin/price-sync").json()["feeds"][0]
    assert feed["last_count"] == 2 and "1" in feed["last_status"]  # one bad row skipped


def test_a_broken_link_is_reported_not_fatal() -> None:
    client = _admin()

    def broken(url: str) -> str:
        raise OSError("timed out")

    client.app.state.price_sync._fetch = broken
    client.put("/api/admin/price-sync/feeds/2", json={"url": "https://down.example/p.csv"})
    result = client.post("/api/admin/price-sync/run").json()
    assert result["ran"] is True and result["from_feeds"] == 0 and result["notes"]
    assert client.get("/api/admin/price-sync").json()["feeds"][0]["last_status"].startswith("خطا")
    assert client.delete("/api/admin/price-sync/feeds/2").json()["feeds"] == []


def test_price_sync_is_admin_only() -> None:
    client = signed_in_client()
    assert client.get("/api/admin/price-sync").status_code == 403
    assert client.post("/api/admin/price-sync/run").status_code == 403


def test_price_csv_reads_kilo_prices_and_persian_digits() -> None:
    prices, skipped = read_price_csv(f"\ufeff{RICE},برنج,kg,۲۴۰۰۰۰\n{EGG},x,kg,5\n", {RICE: "g", EGG: "pcs"})
    assert prices == {RICE: Decimal("240.00")} and skipped == 1


# ---- nearby supermarkets --------------------------------------------------------

HOME = (35.7219, 51.3347)


class _FakeMaps:
    def __init__(self, routing_works: bool = True) -> None:
        self.calls: list[str] = []
        self.routing_works = routing_works

    def __call__(self, url: str):
        self.calls.append(url)
        if "nominatim" in url:
            return [
                {"lat": "35.7250", "lon": "51.3300", "name": "فروشگاه شهروند", "type": "supermarket", "osm_type": "node", "osm_id": 1},
                {"lat": "35.7150", "lon": "51.3400", "name": "سوپر ماركت كوروش", "type": "supermarket", "osm_type": "node", "osm_id": 2},
                {"lat": "35.9000", "lon": "51.6000", "name": "دور", "type": "supermarket", "osm_type": "node", "osm_id": 3},
                {"lat": "35.7220", "lon": "51.3350", "name": "پت شاپ", "type": "pet", "osm_type": "node", "osm_id": 4},
                # Tagged as a supermarket on the map, but plainly not one.
                {"lat": "35.7221", "lon": "51.3349", "name": "بوتیک زنانه رسپینا", "type": "supermarket", "osm_type": "node", "osm_id": 5},
            ]
        if not self.routing_works:
            raise OSError("routing down")
        return {"code": "Ok", "distances": [[0, 2100.0, 900.0]], "durations": [[0, 420.0, 180.0]]}


def test_nearby_lists_shops_by_road_with_the_basket_cost() -> None:
    client = signed_in_client()
    maps = _FakeMaps()
    client.app.state.shopping._nearby = NearbyShops(fetch=maps)
    default = next(row for row in client.get("/api/shopping/lists").json() if row["is_default"])
    client.post(f"/api/shopping/lists/{default['list_id']}/items", json={"ingredient_id": EGG, "qty": "10"})

    response = client.get("/api/shopping/nearby", params={"lat": HOME[0], "lon": HOME[1]})
    assert response.status_code == 200, response.text
    shops = response.json()
    assert [shop["name"] for shop in shops] == ["سوپر ماركت كوروش", "فروشگاه شهروند"]  # nearest by road first
    assert shops[0]["road_m"] == 900 and shops[0]["minutes"] == 3
    shahrvand = shops[1]
    assert shahrvand["store_id"] == 1 and shahrvand["basket_total"] == "140000"
    # The search saw a rounded position only.
    assert "51.3347" not in maps.calls[0] and "35.7219" not in maps.calls[0]


def test_nearby_falls_back_to_straight_lines_and_caches() -> None:
    maps = _FakeMaps(routing_works=False)
    finder = NearbyShops(fetch=maps)
    first = finder.find(*HOME)
    assert all(shop.road_m is None for shop in first) and first[0].straight_m < first[1].straight_m
    searches = sum("nominatim" in url for url in maps.calls)
    finder.find(HOME[0] + 0.001, HOME[1])  # same 1 km square: no new search
    assert sum("nominatim" in url for url in maps.calls) == searches


def test_nearby_rejects_bad_positions() -> None:
    client = signed_in_client()
    assert client.get("/api/shopping/nearby", params={"lat": 120, "lon": 51}).status_code == 422


def test_store_matching_and_distance() -> None:
    class S:
        def __init__(self, store_id, name, chain_brand):
            self.store_id, self.name, self.chain_brand = store_id, name, chain_brand

    stores = [S(1, "شهروند ونک", "شهروند"), S(2, "افق کوروش جردن", "افق کوروش")]
    assert match_store("فروشگاه شهروند", stores) == 1
    assert match_store("افق‌كوروش", stores) == 2
    assert match_store("جانبو", stores) is None
    assert fold("سوپر ماركت") == fold("سوپرمارکت")
    assert 540 < distance_m(35.7219, 51.3347, 35.7250, 51.3300) < 560
