from decimal import Decimal

from app.modules.catalog.seed_data import BY_KEY
from app.modules.shopping.contracts import Store, StorePrice

# Sample toman prices per catalog unit, for exercising the basket query later.
# A missing price means that store does not sell the ingredient.
_STORES: tuple[tuple[int, str, str | None, str, str], ...] = (
    (1, "شهروند ونک", "شهروند", "35.757500", "51.410500"),
    (2, "افق کوروش جردن", "افق کوروش", "35.761000", "51.416000"),
    (3, "سوپرمارکت سعادت‌آباد", None, "35.781000", "51.375000"),
)

_PRICES: dict[str, tuple[str | None, str | None, str | None]] = {
    "egg": ("14000", "15500", "13500"),
    "milk": ("60", "70", "65"),
    "yogurt": ("90", "100", "85"),
    "cheese": ("400", "450", "420"),
    "butter": ("900", "980", "860"),
    "chicken": ("320", "290", "340"),
    "ground beef": ("700", "760", "720"),
    "fish": ("480", "520", "500"),
    "shrimp": ("900", None, "850"),
    "rice": ("210", "250", "230"),
    "pasta": ("140", "150", "145"),
    "bread": ("8000", "9000", "7500"),
    "wheat flour": ("40", "45", "42"),
    "lentil": ("180", "200", "170"),
    "chickpea": ("220", "240", "210"),
    "onion": ("12000", "14000", "11000"),
    "garlic": ("8000", "9000", "7500"),
    "tomato": ("15000", "17000", "14000"),
    "potato": ("18000", "20000", "16000"),
    "vegetable oil": ("160", "190", "170"),
    "salt": ("15", "20", "18"),
    "sugar": ("80", "90", "85"),
    "black tea": ("600", "700", "650"),
    "saffron": ("160000", "190000", None),
}

STORES: tuple[Store, ...] = tuple(
    Store(store_id, name, chain, Decimal(latitude), Decimal(longitude))
    for store_id, name, chain, latitude, longitude in _STORES
)

STORE_PRICES: tuple[StorePrice, ...] = tuple(
    StorePrice(store_id, BY_KEY[key].ingredient_id, Decimal(price))
    for key, prices in _PRICES.items()
    for store_id, price in enumerate(prices, start=1)
    if price is not None
)
