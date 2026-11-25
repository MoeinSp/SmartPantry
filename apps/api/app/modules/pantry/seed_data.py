from decimal import Decimal

from app.modules.catalog.seed_data import BY_KEY
from app.modules.identity.seed_data import DEMO_USER_ID

# Starting pantry for the demo user. Egg threshold is high enough that one cook can cross it.
_ROWS: tuple[tuple[str, str, str], ...] = (
    ("egg", "6", "4"),
    ("tomato", "4", "1"),
    ("vegetable oil", "200", "20"),
    ("salt", "50", "5"),
    ("rice", "500", "100"),
    ("chicken", "400", "100"),
    ("onion", "3", "1"),
    ("potato", "4", "1"),
    ("yogurt", "500", "100"),
)

DEMO_STOCKS: tuple[tuple[int, int, Decimal, Decimal], ...] = tuple(
    (DEMO_USER_ID, BY_KEY[key].ingredient_id, Decimal(quantity), Decimal(threshold))
    for key, quantity, threshold in _ROWS
)
