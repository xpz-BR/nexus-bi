"""Deterministic synthetic sales dataset generator for NEXUS.

Produces two version-controlled CSV files in /data:

* ``sales.csv``             - clean FY 2025 demo dataset (1,000+ line items).
* ``sales_problematic.csv`` - small slice of the demo data with deliberate
  integrity defects, used to exercise the Data Quality detectors.

Run from the ``backend`` directory::

    python scripts/generate_dataset.py

The generator uses a fixed seed and Python's standard library only, so the
output is byte-for-byte reproducible.
"""

from __future__ import annotations

import csv
import random
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path

SEED = 42
PROBLEMATIC_SEED = 7

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = ROOT / "data"

COLUMNS = [
    "order_id",
    "order_date",
    "customer_id",
    "customer_segment",
    "region",
    "channel",
    "product_id",
    "product_name",
    "category",
    "quantity",
    "unit_price",
    "discount_pct",
]

START_DATE = date(2025, 1, 1)
END_DATE = date(2025, 12, 31)

MONTH_FACTOR = {
    1: 0.88,
    2: 0.86,
    3: 0.96,
    4: 0.95,
    5: 0.98,
    6: 0.94,
    7: 0.92,
    8: 0.95,
    9: 1.00,
    10: 1.03,
    11: 1.22,
    12: 1.28,
}

# Monday=0 ... Sunday=6. Weekdays outperform weekends.
WEEKDAY_FACTOR = [1.05, 1.08, 1.06, 1.04, 0.98, 0.82, 0.78]

SEGMENTS = ["Consumer", "SMB", "Mid-Market", "Enterprise"]
SEGMENT_WEIGHTS = [0.44, 0.30, 0.16, 0.10]

REGIONS = ["North America", "Europe", "Asia-Pacific", "Latin America"]
REGION_WEIGHTS = [0.46, 0.28, 0.17, 0.09]

CHANNELS_BY_SEGMENT = {
    "Consumer": (["Online Store", "Marketplace", "Retail Partners"], [0.62, 0.30, 0.08]),
    "SMB": (["Online Store", "Marketplace", "Retail Partners", "Direct Sales"], [0.50, 0.20, 0.12, 0.18]),
    "Mid-Market": (["Online Store", "Retail Partners", "Direct Sales"], [0.34, 0.14, 0.52]),
    "Enterprise": (["Online Store", "Direct Sales"], [0.22, 0.78]),
}

# Discount ranges (inclusive) by segment, as (low, high) integer percentages.
DISCOUNT_RANGE = {
    "Consumer": (0, 10),
    "SMB": (0, 16),
    "Mid-Market": (4, 20),
    "Enterprise": (8, 26),
}
CHANNEL_DISCOUNT_SHIFT = {
    "Online Store": 0,
    "Marketplace": -2,
    "Retail Partners": 0,
    "Direct Sales": 3,
}

QUANTITY_CHOICES = [1, 2, 3, 4, 5, 6]
QUANTITY_WEIGHTS = [0.52, 0.26, 0.12, 0.06, 0.03, 0.01]

ITEMS_PER_ORDER = [1, 2, 3]
ITEMS_PER_ORDER_WEIGHTS = [0.56, 0.32, 0.12]

CUSTOMER_COUNT = 540
BASE_DAILY_ORDERS = 4.0
GLOBAL_GROWTH = 0.16  # +16% demand over the year


@dataclass(frozen=True)
class Product:
    product_id: str
    name: str
    category: str
    price: float
    demand: float
    trend: float  # relative change from Jan 1 to Dec 31 (+0.4 == +40%)
    launch: date | None = None


PRODUCTS: list[Product] = [
    # Audio
    Product("AUD-01", "Studio Wireless Headphones", "Audio", 249.00, 1.00, 0.05),
    Product("AUD-02", "Compact Bluetooth Speaker", "Audio", 79.00, 1.15, 0.00),
    Product("AUD-03", "Reference Earbuds Pro", "Audio", 179.00, 0.85, 0.42),
    Product("AUD-04", "Podcast Microphone", "Audio", 129.00, 0.65, 0.12),
    Product("AUD-05", "Soundbar Mini", "Audio", 319.00, 0.50, -0.38),
    # Computers
    Product("CMP-01", "Slate 14 Laptop", "Computers", 1299.00, 0.52, 0.04),
    Product("CMP-02", "Slate 16 Creator", "Computers", 2199.00, 0.30, 0.48),
    Product("CMP-03", "Ridge Mini Desktop", "Computers", 749.00, 0.55, -0.42),
    Product("CMP-04", "Aurora 2-in-1", "Computers", 1099.00, 0.34, 0.02),
    Product("CMP-05", "Core Workstation", "Computers", 2499.00, 0.16, 0.60, date(2025, 7, 1)),
    # Displays
    Product("DSP-01", "Meridian 27 Monitor", "Displays", 399.00, 0.72, 0.00),
    Product("DSP-02", "Meridian 32 4K", "Displays", 649.00, 0.42, 0.18),
    Product("DSP-03", "Ultrawide 34 Display", "Displays", 899.00, 0.28, 0.08),
    Product("DSP-04", "Portable 15 Monitor", "Displays", 279.00, 0.58, -0.36),
    # Accessories
    Product("ACC-01", "Mechanical Keyboard K2", "Accessories", 129.00, 1.05, 0.06),
    Product("ACC-02", "Ergonomic Mouse M4", "Accessories", 69.00, 1.25, 0.00),
    Product("ACC-03", "USB-C Dock Pro", "Accessories", 219.00, 0.60, 0.22),
    Product("ACC-04", "Laptop Stand Air", "Accessories", 49.00, 0.95, -0.05),
    Product("ACC-05", "Travel Charger 65W", "Accessories", 39.00, 1.35, 0.02),
    Product("ACC-06", "Webcam Studio", "Accessories", 149.00, 0.48, 0.30),
    # Home Office
    Product("HOF-01", "Standing Desk Flex", "Home Office", 599.00, 0.38, 0.40),
    Product("HOF-02", "Task Chair Ergo", "Home Office", 449.00, 0.44, 0.06),
    Product("HOF-03", "Desk Lamp Arc", "Home Office", 89.00, 0.66, 0.00),
    Product("HOF-04", "Acoustic Panel Set", "Home Office", 119.00, 0.38, 0.14),
    Product("HOF-05", "Monitor Arm Dual", "Home Office", 139.00, 0.54, 0.02),
    # Software
    Product("SW-01", "Focus Suite Annual", "Software", 149.00, 0.86, 0.26),
    Product("SW-02", "Vault Backup Annual", "Software", 99.00, 0.78, 0.08),
    Product("SW-03", "Signal Analytics Annual", "Software", 299.00, 0.44, 0.50),
    Product("SW-04", "Canvas Design Annual", "Software", 249.00, 0.48, 0.02),
]

HOLIDAY_CATEGORIES = {"Audio", "Computers", "Displays", "Accessories", "Home Office"}


def poisson(lam: float, rng: random.Random) -> int:
    """Knuth's algorithm; lambdas here are small so this is fast and exact."""
    limit = pow(2.718281828459045, -lam)
    k = 0
    p = 1.0
    while True:
        k += 1
        p *= rng.random()
        if p <= limit:
            return k - 1


def weighted_sample_without_replacement(
    items: list, weights: list[float], k: int, rng: random.Random
) -> list:
    pool_items = list(items)
    pool_weights = list(weights)
    chosen = []
    for _ in range(min(k, len(pool_items))):
        total = sum(pool_weights)
        r = rng.random() * total
        acc = 0.0
        for idx, w in enumerate(pool_weights):
            acc += w
            if r <= acc:
                chosen.append(pool_items.pop(idx))
                pool_weights.pop(idx)
                break
    return chosen


def build_customers(rng: random.Random) -> list[dict]:
    customers = []
    for i in range(CUSTOMER_COUNT):
        segment = rng.choices(SEGMENTS, weights=SEGMENT_WEIGHTS, k=1)[0]
        region = rng.choices(REGIONS, weights=REGION_WEIGHTS, k=1)[0]
        channels, channel_weights = CHANNELS_BY_SEGMENT[segment]
        # Channel affinity per customer keeps the data internally consistent.
        primary_channel = rng.choices(channels, weights=channel_weights, k=1)[0]
        customers.append(
            {
                "customer_id": f"CUST-{i + 1:04d}",
                "segment": segment,
                "region": region,
                "primary_channel": primary_channel,
                "channels": channels,
                "channel_weights": channel_weights,
            }
        )
    return customers


def product_weight(product: Product, day: date) -> float:
    if product.launch is not None and day < product.launch:
        return 0.0
    day_of_year = (day - START_DATE).days / 364.0
    trend_factor = max(0.05, 1.0 + product.trend * day_of_year)
    ramp = 1.0
    if product.launch is not None:
        days_since_launch = (day - product.launch).days
        ramp = min(1.0, 0.25 + days_since_launch / 60.0)
    month_factor = 1.0
    if day.month in (11, 12) and product.category in HOLIDAY_CATEGORIES:
        month_factor = 1.22
    return product.demand * trend_factor * ramp * month_factor


def generate_sales() -> list[dict]:
    rng = random.Random(SEED)
    customers = build_customers(rng)
    customer_pool_weights = [1.0 / (rank**0.55) for rank in range(1, CUSTOMER_COUNT + 1)]

    rows: list[dict] = []
    order_seq = 0
    current = START_DATE
    while current <= END_DATE:
        progress = (current - START_DATE).days / 364.0
        lam = (
            BASE_DAILY_ORDERS
            * MONTH_FACTOR[current.month]
            * WEEKDAY_FACTOR[current.weekday()]
            * (1.0 + GLOBAL_GROWTH * progress)
        )
        for _ in range(poisson(lam, rng)):
            order_seq += 1
            order_id = f"ORD-{100000 + order_seq}"
            customer = rng.choices(customers, weights=customer_pool_weights, k=1)[0]
            channel = rng.choices(
                customer["channels"], weights=customer["channel_weights"], k=1
            )[0]
            item_count = rng.choices(ITEMS_PER_ORDER, weights=ITEMS_PER_ORDER_WEIGHTS, k=1)[0]
            weights = [product_weight(p, current) for p in PRODUCTS]
            chosen = weighted_sample_without_replacement(PRODUCTS, weights, item_count, rng)

            for product in chosen:
                quantity = rng.choices(QUANTITY_CHOICES, weights=QUANTITY_WEIGHTS, k=1)[0]
                low, high = DISCOUNT_RANGE[customer["segment"]]
                discount = rng.randint(low, high) + CHANNEL_DISCOUNT_SHIFT[channel]
                if quantity >= 3:
                    discount += 2
                discount = max(0, min(30, discount))
                rows.append(
                    {
                        "order_id": order_id,
                        "order_date": current.isoformat(),
                        "customer_id": customer["customer_id"],
                        "customer_segment": customer["segment"],
                        "region": customer["region"],
                        "channel": channel,
                        "product_id": product.product_id,
                        "product_name": product.name,
                        "category": product.category,
                        "quantity": str(quantity),
                        "unit_price": f"{product.price:.2f}",
                        "discount_pct": str(discount),
                    }
                )
        current += timedelta(days=1)

    # Keep line items of an order contiguous and ordered by product id.
    rows.sort(key=lambda r: (r["order_date"], r["order_id"], r["product_id"]))
    return rows


def write_csv(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=COLUMNS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def generate_problematic(clean_rows: list[dict]) -> tuple[list[dict], dict[str, int]]:
    """Derive a small fixture with one or more defects of every supported kind."""
    # Take the first ~150 line items of the year so the slice spans several weeks.
    rows = [dict(r) for r in clean_rows[:150]]
    injected: dict[str, int] = {}
    touched: set[int] = set()

    def bump(code: str, n: int = 1) -> None:
        injected[code] = injected.get(code, 0) + n

    def pick(start: int, *, product_id: str | None = None, category: str | None = None) -> int:
        """Return the first untouched row index at/after ``start`` matching filters."""
        idx = start
        while idx < len(rows):
            row = rows[idx]
            if idx not in touched:
                if product_id is not None and row["product_id"] != product_id:
                    idx += 1
                    continue
                if category is not None and row["category"] != category:
                    idx += 1
                    continue
                touched.add(idx)
                return idx
            idx += 1
        raise RuntimeError("Not enough rows in the slice to place all defects")

    # 1. Missing values ------------------------------------------------------
    for offset, field in enumerate(
        ["product_name", "region", "unit_price", "customer_id", "category", "channel", "order_date", "product_id"]
    ):
        rows[pick(4 + offset * 14)][field] = ""
        bump("missing_value")

    # 2. Invalid dates -------------------------------------------------------
    for offset, value in enumerate(["2025-13-04", "04/15/2025", "2025-02-30", "not-a-date", "2025-00-10", "2025-06-31"]):
        rows[pick(2 + offset * 13)]["order_date"] = value
        bump("invalid_date")

    # 3. Invalid numeric values (non-numeric text) ----------------------------
    for offset, (field, value) in enumerate(
        [("quantity", "two"), ("unit_price", "N/A"), ("discount_pct", "ten"),
         ("quantity", "1.5"), ("unit_price", "--"), ("discount_pct", "5%")]
    ):
        rows[pick(9 + offset * 12)][field] = value
        bump("invalid_number")

    # 4. Negative / zero quantities ------------------------------------------
    for offset, value in enumerate(["-2", "0", "-1", "0", "-4"]):
        rows[pick(6 + offset * 16)]["quantity"] = value
        bump("negative_quantity")

    # 5. Invalid prices and discounts ----------------------------------------
    for offset, (field, value) in enumerate(
        [("unit_price", "-49.00"), ("unit_price", "0"), ("discount_pct", "120"),
         ("unit_price", "150000.00"), ("discount_pct", "-5")]
    ):
        rows[pick(11 + offset * 15)][field] = value
        bump("invalid_price" if field == "unit_price" else "invalid_discount")

    # 6. Inconsistent categories ---------------------------------------------
    # Same product, different category labels across rows. Only a minority of a
    # product's rows are relabelled so the majority category stays canonical.
    def relabel(product_id: str, canonical: str, alias: str, start: int = 0) -> None:
        available = sum(1 for r in rows if r["product_id"] == product_id and r["category"] == canonical)
        wanted = min(4, max(1, (available - 1) // 2))
        for _ in range(wanted):
            rows[pick(start, product_id=product_id, category=canonical)]["category"] = alias
            bump("inconsistent_category")

    relabel("ACC-02", "Accessories", "Peripherals")
    relabel("HOF-03", "Home Office", "Home-office")

    # 7. Formatting variants that must be normalised silently ------------------
    for offset, value in enumerate(["  AUDIO ", "AUDIO"]):
        rows[pick(5 + offset, product_id="AUD-01", category="Audio")]["category"] = value
    for offset, value in enumerate(["software", " SOFTWARE"]):
        rows[pick(5 + offset, product_id="SW-02", category="Software")]["category"] = value

    # 8. Duplicate records (exact copies of untouched rows) -------------------
    duplicate_indexes = [pick(18 + offset * 20) for offset in range(5)]
    duplicates = [(idx, dict(rows[idx])) for idx in duplicate_indexes]
    # One copy differs only by letter case in an identifier-like text field; the
    # duplicate check is case-insensitive and trims whitespace before comparing.
    first_idx = duplicate_indexes[0]
    rows[first_idx]["product_name"] = rows[first_idx]["product_name"].upper()
    duplicates[0] = (first_idx, dict(rows[first_idx]))
    bump("duplicate_record", len(duplicates))
    # Insert from the highest index down so earlier indexes stay valid.
    for idx, copy in sorted(duplicates, key=lambda pair: pair[0], reverse=True):
        rows.insert(idx + 1, copy)

    return rows, injected


def main() -> None:
    clean_rows = generate_sales()
    write_csv(DATA_DIR / "sales.csv", clean_rows)

    problematic_rows, injected = generate_problematic(clean_rows)
    write_csv(DATA_DIR / "sales_problematic.csv", problematic_rows)

    order_ids = {r["order_id"] for r in clean_rows}
    dates = sorted({r["order_date"] for r in clean_rows})
    gross = sum(
        int(r["quantity"]) * float(r["unit_price"]) * (1 - int(r["discount_pct"]) / 100)
        for r in clean_rows
    )
    print(f"sales.csv: {len(clean_rows)} line items, {len(order_ids)} orders, {dates[0]} -> {dates[-1]}")
    print(f"  estimated net revenue: ${gross:,.2f}")
    print(f"sales_problematic.csv: {len(problematic_rows)} rows, injected: {injected}")


if __name__ == "__main__":
    main()
