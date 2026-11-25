"""Unit conversion: how many of an ingredient's base unit one other unit holds.

Mass and volume units convert among themselves without any data. Crossing
between them (a cup of rice in grams) or into pieces needs a per-ingredient
row in the conversion table.
"""

from decimal import Decimal

_MASS = {"g": Decimal("1"), "kg": Decimal("1000")}
_VOLUME = {
    "ml": Decimal("1"),
    "l": Decimal("1000"),
    "cup": Decimal("240"),
    "tbsp": Decimal("15"),
    "tsp": Decimal("5"),
}


def built_in_factor(base: str, unit: str) -> Decimal | None:
    """Base units in one `unit`, from physics alone, or None when unknown."""
    if unit == base:
        return Decimal("1")
    for table in (_MASS, _VOLUME):
        if base in table and unit in table:
            return table[unit] / table[base]
    return None


def factors(base: str, stored: dict[str, Decimal]) -> dict[str, Decimal]:
    """Every unit this ingredient can be measured in, with its factor. Stored rows win."""
    found: dict[str, Decimal] = {}
    for unit in ("g", "kg", "ml", "l", "pcs", "cup", "tbsp", "tsp"):
        factor = built_in_factor(base, unit)
        if factor is not None:
            found[unit] = factor
    found.update(stored)
    return found


def to_base(qty: Decimal, unit: str, base: str, stored: dict[str, Decimal]) -> Decimal | None:
    factor = factors(base, stored).get(unit)
    if factor is None:
        return None
    return (qty * factor).quantize(Decimal("0.001"))
