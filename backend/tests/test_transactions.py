"""Data Explorer query behaviour: search, filters, sorting, pagination."""

from __future__ import annotations

from datetime import date

from app.services.analytics import Filters
from app.services.transactions import build_transactions
from tests.conftest import make_bundle, make_row


def _explorer_bundle():
    rows = [
        make_row(order_id="ORD-100", order_date="2025-03-01", product_id="AUD-01", product_name="Studio Headphones",
                 category="Audio", quantity="2", unit_price="100.00", discount_pct="0", region="Europe",
                 channel="Online Store", customer_id="CUST-0001"),
        make_row(order_id="ORD-101", order_date="2025-03-02", product_id="AUD-02", product_name="Bluetooth Speaker",
                 category="Audio", quantity="1", unit_price="50.00", discount_pct="10", region="Asia-Pacific",
                 channel="Marketplace", customer_id="CUST-0002"),
        make_row(order_id="ORD-102", order_date="2025-03-03", product_id="DSP-01", product_name="Meridian Monitor",
                 category="Displays", quantity="1", unit_price="300.00", discount_pct="0", region="Europe",
                 channel="Online Store", customer_id="CUST-0003"),
        make_row(order_id="ORD-103", order_date="2025-03-04", product_id="ACC-02", product_name="Ergonomic Mouse",
                 category="Accessories", quantity="1", unit_price="69.00", discount_pct="0", region="North America",
                 customer_id="CUST-0004"),
        make_row(order_id="ORD-103", order_date="2025-03-04", product_id="ACC-02", product_name="Ergonomic Mouse",
                 category="Accessories", quantity="1", unit_price="69.00", discount_pct="0", region="North America",
                 customer_id="CUST-0004"),  # duplicate line -> error
        make_row(order_id="ORD-104", order_date="2025-03-05", product_id="ACC-02", product_name="Ergonomic Mouse",
                 category="Peripherals", quantity="1", unit_price="69.00", discount_pct="0", region="North America",
                 customer_id="CUST-0005"),  # inconsistent category -> warning, mapped to Accessories
        make_row(order_id="ORD-105", order_date="2025-03-06", product_id="AUD-03", product_name="Reference Earbuds",
                 category="Audio", quantity="-2", unit_price="179.00", discount_pct="0", region="Europe",
                 customer_id="CUST-0006"),  # negative quantity -> error
        make_row(order_id="ORD-106", order_date="not-a-date", product_id="AUD-04", product_name="Podcast Mic",
                 category="Audio", quantity="1", unit_price="129.00", discount_pct="0", region="Asia-Pacific",
                 customer_id="CUST-0007"),  # invalid date -> not part of any date range
    ]
    return make_bundle(rows)


MARCH = Filters(start=date(2025, 3, 1), end=date(2025, 3, 31))


def test_explorer_default_sort_is_latest_first_with_errors_visible():
    bundle = _explorer_bundle()
    response = build_transactions(bundle, MARCH)
    assert response.total == 7  # invalid-date row is outside every date range
    assert response.scope_total == 7
    assert [item.order_id for item in response.items] == [
        "ORD-105", "ORD-104", "ORD-103", "ORD-103", "ORD-102", "ORD-101", "ORD-100",
    ]
    latest = response.items[0]
    assert latest.status == "error"
    assert latest.issue_count == 1
    assert latest.quantity == -2
    assert latest.revenue is None
    assert latest.unit_price == 179.0
    warning = response.items[1]
    assert warning.status == "warning"
    assert warning.category == "Accessories"  # reconciled to the majority category
    assert response.items[2].status == "valid"  # earlier source row wins the tie-break
    duplicate = response.items[3]
    assert duplicate.status == "error"
    assert duplicate.revenue == 69.0  # amount stays visible for display


def test_explorer_status_filter():
    bundle = _explorer_bundle()
    assert [item.order_id for item in build_transactions(bundle, MARCH, status="valid").items] == [
        "ORD-103", "ORD-102", "ORD-101", "ORD-100",
    ]
    assert [item.order_id for item in build_transactions(bundle, MARCH, status="warning").items] == ["ORD-104"]
    assert [item.order_id for item in build_transactions(bundle, MARCH, status="error").items] == ["ORD-105", "ORD-103"]
    assert build_transactions(bundle, MARCH, status="error").total == 2


def test_explorer_search_is_case_insensitive_across_fields():
    bundle = _explorer_bundle()
    monitor = build_transactions(bundle, MARCH, search="MONITOR")
    assert [item.order_id for item in monitor.items] == ["ORD-102"]
    assert monitor.total == 1
    assert monitor.scope_total == 7  # scope total ignores search

    europe = build_transactions(bundle, MARCH, search="europe")
    assert [item.order_id for item in europe.items] == ["ORD-105", "ORD-102", "ORD-100"]

    by_product_id = build_transactions(bundle, MARCH, search="aud-02")
    assert [item.order_id for item in by_product_id.items] == ["ORD-101"]

    by_customer = build_transactions(bundle, MARCH, search="cust-0004")
    assert [item.order_id for item in by_customer.items] == ["ORD-103", "ORD-103"]

    empty = build_transactions(bundle, MARCH, search="no-such-thing")
    assert empty.total == 0
    assert empty.items == []
    assert empty.total_pages == 0
    assert empty.page == 1


def test_explorer_sorting_places_null_revenue_last_in_both_directions():
    bundle = _explorer_bundle()
    asc = build_transactions(bundle, MARCH, sort="revenue", order="asc")
    assert [item.revenue for item in asc.items] == [45.0, 69.0, 69.0, 69.0, 200.0, 300.0, None]
    assert asc.order == "asc"
    desc = build_transactions(bundle, MARCH, sort="revenue", order="desc")
    assert [item.revenue for item in desc.items] == [300.0, 200.0, 69.0, 69.0, 69.0, 45.0, None]
    assert desc.order == "desc"
    # default order for text fields is ascending
    by_name = build_transactions(bundle, MARCH, sort="product_name")
    names = [item.product_name for item in by_name.items]
    assert names == sorted(names, key=str.casefold)
    assert by_name.order == "asc"


def test_explorer_pagination_and_clamping():
    bundle = _explorer_bundle()
    first = build_transactions(bundle, MARCH, page_size=3, page=1)
    assert first.total == 7
    assert first.total_pages == 3
    assert len(first.items) == 3
    assert [item.order_id for item in first.items] == ["ORD-105", "ORD-104", "ORD-103"]

    second = build_transactions(bundle, MARCH, page_size=3, page=2)
    assert [item.order_id for item in second.items] == ["ORD-103", "ORD-102", "ORD-101"]

    last = build_transactions(bundle, MARCH, page_size=3, page=3)
    assert [item.order_id for item in last.items] == ["ORD-100"]

    clamped = build_transactions(bundle, MARCH, page_size=3, page=99)
    assert clamped.page == 3
    assert [item.order_id for item in clamped.items] == ["ORD-100"]

    below = build_transactions(bundle, MARCH, page_size=3, page=0)
    assert below.page == 1


def test_explorer_date_and_dimension_filters():
    bundle = _explorer_bundle()
    narrow = build_transactions(bundle, Filters(start=date(2025, 3, 1), end=date(2025, 3, 2)))
    assert [item.order_id for item in narrow.items] == ["ORD-101", "ORD-100"]
    assert narrow.scope_total == 2

    april = build_transactions(bundle, Filters(start=date(2025, 4, 1), end=date(2025, 4, 30)))
    assert april.total == 0
    assert april.scope_total == 0
    assert april.total_pages == 0

    audio = build_transactions(bundle, Filters(start=date(2025, 3, 1), end=date(2025, 3, 31), category="Audio"))
    assert [item.order_id for item in audio.items] == ["ORD-105", "ORD-101", "ORD-100"]

    online = build_transactions(bundle, MARCH, search="", status="valid")
    assert online.total == 4
    channel = build_transactions(bundle, Filters(start=date(2025, 3, 1), end=date(2025, 3, 31), channel="Marketplace"))
    assert [item.order_id for item in channel.items] == ["ORD-101"]
    region = build_transactions(bundle, Filters(start=date(2025, 3, 1), end=date(2025, 3, 31), region="North America"))
    assert [item.order_id for item in region.items] == ["ORD-104", "ORD-103", "ORD-103"]
    segment = build_transactions(bundle, Filters(start=date(2025, 3, 1), end=date(2025, 3, 31), segment="Enterprise"))
    assert segment.total == 0
    product = build_transactions(bundle, Filters(start=date(2025, 3, 1), end=date(2025, 3, 31), product="DSP-01"))
    assert [item.order_id for item in product.items] == ["ORD-102"]
