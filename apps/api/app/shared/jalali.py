"""Solar Hijri (Shamsi) calendar helpers, used to group spending by Persian month.

The arithmetic follows the well-known jalaali algorithm (33-year cycles) and is
exact for the years the app can meet (1300–1500 SH).
"""

from datetime import date

_GREGORIAN_DAYS_BEFORE = (0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334)


def to_jalali(day: date) -> tuple[int, int, int]:
    gy, gm, gd = day.year, day.month, day.day
    gy2 = gy + 1 if gm > 2 else gy
    days = (
        355666
        + 365 * gy
        + (gy2 + 3) // 4
        - (gy2 + 99) // 100
        + (gy2 + 399) // 400
        + gd
        + _GREGORIAN_DAYS_BEFORE[gm - 1]
    )
    jy = -1595 + 33 * (days // 12053)
    days %= 12053
    jy += 4 * (days // 1461)
    days %= 1461
    if days > 365:
        jy += (days - 1) // 365
        days = (days - 1) % 365
    if days < 186:
        return jy, 1 + days // 31, 1 + days % 31
    return jy, 7 + (days - 186) // 30, 1 + (days - 186) % 30


def to_gregorian(jy: int, jm: int, jd: int) -> date:
    jy += 1595
    days = (
        -355668
        + 365 * jy
        + (jy // 33) * 8
        + ((jy % 33) + 3) // 4
        + jd
        + ((jm - 1) * 31 if jm < 7 else (jm - 7) * 30 + 186)
    )
    gy = 400 * (days // 146097)
    days %= 146097
    if days > 36524:
        days -= 1
        gy += 100 * (days // 36524)
        days %= 36524
        if days >= 365:
            days += 1
    gy += 4 * (days // 1461)
    days %= 1461
    if days > 365:
        gy += (days - 1) // 365
        days = (days - 1) % 365
    gd = days + 1
    leap = (gy % 4 == 0 and gy % 100 != 0) or gy % 400 == 0
    lengths = (31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)
    gm = 1
    for length in lengths:
        if gd <= length:
            break
        gd -= length
        gm += 1
    return date(gy, gm, gd)


def month_key(day: date) -> str:
    """'1405-09' for any day of Azar 1405."""
    jy, jm, _ = to_jalali(day)
    return f"{jy:04d}-{jm:02d}"


def month_start(key: str) -> date:
    jy, jm = (int(part) for part in key.split("-"))
    return to_gregorian(jy, jm, 1)


def previous_month(key: str) -> str:
    jy, jm = (int(part) for part in key.split("-"))
    if jm == 1:
        return f"{jy - 1:04d}-12"
    return f"{jy:04d}-{jm - 1:02d}"


def last_months(today: date, count: int) -> list[str]:
    """The last `count` month keys, oldest first, ending with this month."""
    keys = [month_key(today)]
    while len(keys) < count:
        keys.append(previous_month(keys[-1]))
    return list(reversed(keys))
