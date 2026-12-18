"""Formatting helpers shared by insights and performance indicators."""

from __future__ import annotations

from datetime import date

MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
]
MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def money(value: float, decimals: int = 0) -> str:
    sign = "-" if value < 0 else ""
    return f"{sign}${abs(value):,.{decimals}f}"


def money_exact(value: float) -> str:
    return money(value, 2)


def signed_money(value: float) -> str:
    sign = "+" if value >= 0 else "−"
    return f"{sign}${abs(value):,.0f}"


def number(value: float, decimals: int = 0) -> str:
    return f"{value:,.{decimals}f}"


def percent(value: float, decimals: int = 1, signed: bool = False) -> str:
    if signed:
        sign = "+" if value >= 0 else "−"
        return f"{sign}{abs(value):.{decimals}f}%"
    return f"{value:.{decimals}f}%"


def short_date(value: date) -> str:
    return f"{MONTH_ABBR[value.month - 1]} {value.day}, {value.year}"


def short_date_no_year(value: date) -> str:
    return f"{MONTH_ABBR[value.month - 1]} {value.day}"


def month_label(value: date) -> str:
    return f"{MONTH_NAMES[value.month - 1]} {value.year}"


def month_short(value: date) -> str:
    return f"{MONTH_ABBR[value.month - 1]} {value.year}"
