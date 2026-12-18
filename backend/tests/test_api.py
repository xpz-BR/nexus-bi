"""HTTP contract tests against the FastAPI application."""

from __future__ import annotations

import csv
import io
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

HEADER = [
    "order_id", "order_date", "customer_id", "customer_segment", "region", "channel",
    "product_id", "product_name", "category", "quantity", "unit_price", "discount_pct",
]


def _csv_bytes(rows: list[list[str]], header: list[str] | None = None) -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(header or HEADER)
    writer.writerows(rows)
    return buffer.getvalue().encode("utf-8")


def _small_csv(rows: list[list[str]]) -> bytes:
    return _csv_bytes(rows)


def test_health_and_root(client: TestClient):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json() == {"status": "ok", "dataset_source": "demo", "row_count": 2366}
    root = client.get("/")
    assert root.status_code == 200
    assert root.json()["name"] == "NEXUS API"
    assert "/docs" in root.json()["documentation"]


def test_dataset_meta_for_demo_dataset(client: TestClient):
    meta = client.get("/api/dataset").json()
    assert meta["source"] == "demo"
    assert meta["filename"] == "sales.csv"
    assert meta["row_count"] == 2366
    assert meta["valid_records"] == 2366
    assert meta["quality_score"] == 100.0
    assert meta["date_min"] == "2025-01-01"
    assert meta["date_max"] == "2025-12-31"
    assert len(meta["products"]) == 29
    assert meta["categories"] == ["Accessories", "Audio", "Computers", "Displays", "Home Office", "Software"]
    assert meta["segments"] == ["Consumer", "Enterprise", "Mid-Market", "SMB"]
    assert "Online Store" in meta["channels"]
    assert len(meta["regions"]) == 4


def test_schema_endpoint_documents_expected_columns(client: TestClient):
    payload = client.get("/api/dataset/schema").json()
    assert payload["max_upload_mb"] == 5
    specs = payload["columns"]
    assert [spec["name"] for spec in specs] == HEADER
    assert all(spec["required"] for spec in specs)
    assert {spec["type"] for spec in specs} == {"string", "date", "integer", "number"}


def _expected_from_demo(start: str, end: str, category: str | None = None):
    """Independently recompute revenue/orders/units from the raw demo CSV."""
    revenue = 0.0
    order_ids: set[str] = set()
    units = 0
    with open(Settings().demo_path, newline="", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            if not (start <= row["order_date"] <= end):
                continue
            if category is not None and row["category"] != category:
                continue
            quantity = int(row["quantity"])
            line = round(quantity * float(row["unit_price"]) * (1 - float(row["discount_pct"]) / 100) + 1e-9, 2)
            revenue += line
            order_ids.add(row["order_id"])
            units += quantity
    return round(revenue, 2), len(order_ids), units


def test_overview_kpis_match_independent_csv_computation(client: TestClient):
    start, end = "2025-10-03", "2025-12-31"
    response = client.get("/api/overview", params={"start": start, "end": end})
    assert response.status_code == 200
    payload = response.json()
    revenue, orders, units = _expected_from_demo(start, end)
    kpis = payload["kpis"]
    assert kpis["revenue"]["value"] == revenue
    assert kpis["orders"]["value"] == orders
    assert kpis["units"]["value"] == units
    assert kpis["aov"]["value"] == round(revenue / orders, 2)
    assert payload["period"] == {"start": start, "end": end, "days": 90}
    assert payload["previous_period"] == {"start": "2025-07-05", "end": "2025-10-02", "days": 90}

    prev_revenue, prev_orders, _ = _expected_from_demo("2025-07-05", "2025-10-02")
    assert kpis["revenue"]["previous"] == prev_revenue
    assert kpis["revenue"]["delta"] == round(revenue - prev_revenue, 2)
    assert kpis["revenue"]["delta_pct"] == round((revenue - prev_revenue) / prev_revenue * 100, 1)
    assert kpis["orders"]["previous"] == prev_orders

    # Category shares always add up to ~100% and top products are ranked by revenue.
    categories = payload["revenue_by_category"]
    assert len(categories) == 6
    assert abs(sum(item["share_pct"] for item in categories) - 100.0) <= 0.2
    assert categories == sorted(categories, key=lambda item: -item["revenue"])
    top = payload["top_products"]
    assert len(top) == 5
    assert [item["rank"] for item in top] == [1, 2, 3, 4, 5]
    assert top == sorted(top, key=lambda item: -item["revenue"])
    assert len(payload["recent_transactions"]) == 8
    dates = [item["order_date"] for item in payload["recent_transactions"]]
    assert dates == sorted(dates, reverse=True)
    assert all(item["order_date"] <= end for item in payload["recent_transactions"])
    indicators = {item["key"]: item for item in payload["indicators"]}
    assert indicators["gross_revenue"]["value"] > indicators["discount_impact"]["value"] > 0
    assert indicators["peak_weekday"]["display"] in {"Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"}
    # 90 days -> weekly granularity with aligned previous-period values
    series = payload["series"]
    assert series["granularity"] == "week"
    assert len(series["points"]) == 14
    assert sum(point["revenue"] for point in series["points"]) == pytest.approx(revenue, abs=0.05)
    assert sum(point["previous_revenue"] for point in series["points"]) == pytest.approx(prev_revenue, abs=0.05)


def test_single_day_filter_and_category_filter(client: TestClient):
    day = "2025-06-15"
    payload = client.get("/api/sales", params={"start": day, "end": day}).json()
    revenue, orders, units = _expected_from_demo(day, day)
    assert payload["kpis"]["revenue"]["value"] == revenue
    assert payload["kpis"]["orders"]["value"] == orders
    assert payload["series"]["granularity"] == "day"
    assert len(payload["series"]["points"]) == 1
    assert payload["series"]["points"][0]["orders"] == orders
    assert payload["record_count"] >= orders

    audio_day = "2025-11-20"
    expected_revenue, expected_orders, _ = _expected_from_demo(audio_day, audio_day, category="Audio")
    filtered = client.get(
        "/api/overview", params={"start": audio_day, "end": audio_day, "category": "Audio"}
    ).json()
    assert filtered["kpis"]["revenue"]["value"] == expected_revenue
    assert filtered["kpis"]["orders"]["value"] == expected_orders
    assert [item["category"] for item in filtered["revenue_by_category"]] == ["Audio"]
    # previous equivalent period is the day before
    assert filtered["previous_period"]["start"] == "2025-11-19"
    assert filtered["previous_period"]["end"] == "2025-11-19"


def test_empty_scope_returns_zeroed_payloads(client: TestClient):
    params = {"start": "2024-01-01", "end": "2024-01-31"}
    overview = client.get("/api/overview", params=params)
    assert overview.status_code == 200
    body = overview.json()
    assert body["kpis"]["revenue"]["value"] == 0.0
    assert body["kpis"]["revenue"]["delta_pct"] is None
    assert body["series"]["points"] == []
    assert body["revenue_by_category"] == []
    assert body["top_products"] == []
    assert body["record_count"] == 0

    sales = client.get("/api/sales", params=params).json()
    assert sales["categories"] == []
    assert sales["products"] == []
    assert [bucket["orders"] for bucket in sales["distribution"]] == [0, 0, 0, 0, 0, 0]
    assert sum(item["occurrences"] for item in sales["weekday"]) == 31

    products = client.get("/api/products", params=params).json()
    assert products["rows"] == []
    assert products["totals"] == {
        "revenue": 0.0, "units_sold": 0, "orders": 0, "product_count": 0, "average_selling_price": 0.0,
    }


def test_sales_granularity_month_week_day_and_filters(client: TestClient):
    params = {"start": "2025-01-01", "end": "2025-12-31"}
    auto = client.get("/api/sales", params=params).json()
    assert auto["series"]["granularity"] == "month"
    assert len(auto["series"]["points"]) == 12
    assert [point["label"] for point in auto["series"]["points"]][0] == "Jan 2025"
    # previous period falls entirely before the dataset -> no comparison values are reported
    assert all(point["previous_revenue"] is None for point in auto["series"]["points"])
    assert sum(point["revenue"] for point in auto["series"]["points"]) == pytest.approx(1274816.67, abs=0.05)

    day = client.get("/api/sales", params={**params, "granularity": "day", "category": "Software"}).json()
    assert day["series"]["granularity"] == "day"
    assert len(day["series"]["points"]) == 365
    assert [item["category"] for item in day["categories"]] == ["Software"]
    assert all(item["category"] == "Software" for item in day["products"])

    distribution = auto["distribution"]
    assert len(distribution) == 6
    assert sum(bucket["orders"] for bucket in distribution) == auto["kpis"]["orders"]["value"]
    assert sum(bucket["share_pct"] for bucket in distribution) == pytest.approx(100.0, abs=0.2)

    weekdays = auto["weekday"]
    assert [item["label"] for item in weekdays] == ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    total_occurrences = sum(item["occurrences"] for item in weekdays)
    assert total_occurrences == 365
    assert sum(item["revenue"] for item in weekdays) == pytest.approx(auto["kpis"]["revenue"]["value"], abs=0.05)


def test_products_endpoint_sorting_filtering_and_growth(client: TestClient):
    params = {"start": "2025-10-03", "end": "2025-12-31"}
    default = client.get("/api/products", params=params).json()
    assert default["sort"] == "revenue"
    assert default["order"] == "desc"
    assert len(default["rows"]) == 29
    revenues = [row["revenue"] for row in default["rows"]]
    assert revenues == sorted(revenues, reverse=True)
    assert default["rows"][0]["rank"] == 1
    assert default["totals"]["revenue"] == pytest.approx(sum(revenues), abs=0.05)
    assert default["totals"]["product_count"] == 29

    units = client.get("/api/products", params={**params, "sort": "units", "order": "asc"}).json()
    unit_values = [row["units_sold"] for row in units["rows"]]
    assert unit_values == sorted(unit_values)

    growth = client.get("/api/products", params={**params, "sort": "growth", "order": "desc"}).json()
    growth_values = [row["growth_pct"] for row in growth["rows"]]
    non_null = [value for value in growth_values if value is not None]
    assert non_null == sorted(non_null, reverse=True)
    # products without a prior-period baseline, if any, are always listed last
    nulls = [index for index, value in enumerate(growth_values) if value is None]
    if nulls:
        assert nulls == list(range(nulls[0], len(growth_values)))
    ascending_growth = client.get("/api/products", params={**params, "sort": "growth", "order": "asc"}).json()
    asc_values = [row["growth_pct"] for row in ascending_growth["rows"] if row["growth_pct"] is not None]
    assert asc_values == sorted(asc_values)

    audio = client.get("/api/products", params={**params, "category": "Audio"}).json()
    assert len(audio["rows"]) == 5
    assert {row["category"] for row in audio["rows"]} == {"Audio"}
    assert all(0 < row["revenue_share"] <= 100 for row in audio["rows"])
    names = client.get("/api/products", params={**params, "sort": "name"}).json()
    assert names["order"] == "asc"
    assert [row["product_name"].casefold() for row in names["rows"]] == sorted(
        row["product_name"].casefold() for row in names["rows"]
    )


def test_transactions_endpoint_search_sort_and_pagination(client: TestClient):
    params = {"start": "2025-10-03", "end": "2025-12-31"}
    first = client.get("/api/transactions", params={**params, "page_size": 10}).json()
    assert first["page"] == 1
    assert first["page_size"] == 10
    assert first["sort"] == "order_date" and first["order"] == "desc"
    assert len(first["items"]) == 10
    assert first["total_pages"] > 10
    assert first["total"] == first["scope_total"]
    dates = [item["order_date"] for item in first["items"]]
    assert dates == sorted(dates, reverse=True)

    second = client.get("/api/transactions", params={**params, "page_size": 10, "page": 2}).json()
    assert second["page"] == 2
    assert {item["row"] for item in first["items"]}.isdisjoint({item["row"] for item in second["items"]})

    search = client.get("/api/transactions", params={**params, "search": "slate", "page_size": 100}).json()
    assert search["total"] > 0
    assert all("slate" in item["product_name"].lower() for item in search["items"])
    assert search["scope_total"] == first["total"]

    ordered = client.get("/api/transactions", params={**params, "sort": "revenue", "order": "asc", "page_size": 100}).json()
    values = [item["revenue"] for item in ordered["items"]]
    assert values == sorted(values)

    errors = client.get("/api/transactions", params={**params, "status": "error"}).json()
    assert errors["total"] == 0 and errors["items"] == []

    category = client.get("/api/transactions", params={**params, "category": "Software", "page_size": 100}).json()
    assert category["total"] > 0
    assert {item["category"] for item in category["items"]} == {"Software"}

    clamped = client.get("/api/transactions", params={**params, "page": 99999}).json()
    assert clamped["page"] == clamped["total_pages"]


def test_quality_report_for_clean_demo_dataset(client: TestClient):
    report = client.get("/api/quality").json()
    assert report["total_records"] == 2366
    assert report["valid_records"] == 2366
    assert report["warning_records"] == 0
    assert report["error_records"] == 0
    assert report["issue_count"] == 0
    assert report["quality_score"] == 100.0
    assert report["grade"] == "Excellent"
    assert report["issues"] == []
    assert report["issues_truncated"] is False
    assert len(report["checks"]) == 9
    assert all(check["issues_found"] == 0 for check in report["checks"])
    assert report["excluded_from_analytics"] == 0


def test_insights_endpoint_returns_deterministic_rule_based_findings(client: TestClient):
    params = {"start": "2025-10-03", "end": "2025-12-31"}
    first = client.get("/api/insights", params=params)
    second = client.get("/api/insights", params=params)
    assert first.status_code == 200
    assert first.json() == second.json()
    payload = first.json()
    ids = [insight["id"] for insight in payload["insights"]]
    assert ids[:2] == ["data-quality", "revenue-trend"]
    assert payload["insights"][1]["tone"] == "positive"
    assert "revenue-trend" in ids and "growth-driver" in ids and "category-concentration" in ids
    assert "product-growth" in ids and "product-decline" in ids and "weekday-peak" in ids and "peak-month" in ids
    counts = payload["counts"]
    assert counts["positive"] + counts["negative"] + counts["warning"] + counts["neutral"] == len(payload["insights"])

    empty = client.get("/api/insights", params={"start": "2024-01-01", "end": "2024-01-31"}).json()
    assert [insight["id"] for insight in empty["insights"]] == ["data-quality", "no-data"]
    assert empty["record_count"] == 0


def test_validation_sample_and_reset_flow(client: TestClient):
    loaded = client.post("/api/dataset/sample")
    assert loaded.status_code == 200
    meta = loaded.json()["dataset"]
    assert meta["source"] == "validation_sample"
    assert meta["row_count"] == 155
    assert meta["valid_records"] == 115
    assert meta["warning_records"] == 5
    assert meta["error_records"] == 35
    assert meta["issue_count"] == 40
    assert meta["quality_score"] == 75.8
    assert meta["imported_at"] is not None

    report = client.get("/api/quality").json()
    assert report["grade"] == "Fair"
    checks = {check["code"]: check for check in report["checks"]}
    assert checks["missing_value"]["issues_found"] == 8
    assert checks["duplicate_record"]["issues_found"] == 5
    assert checks["invalid_date"]["issues_found"] == 6
    assert checks["invalid_number"]["issues_found"] == 6
    assert checks["negative_quantity"]["issues_found"] == 5
    assert checks["invalid_price"]["issues_found"] == 3
    assert checks["invalid_discount"]["issues_found"] == 2
    assert checks["inconsistent_category"]["issues_found"] == 5
    assert checks["malformed_row"]["issues_found"] == 0
    assert len(report["issues"]) == 40
    assert all(issue["message"] for issue in report["issues"])
    inconsistent = [issue for issue in report["issues"] if issue["code"] == "inconsistent_category"]
    assert all(issue["severity"] == "warning" for issue in inconsistent)
    assert report["excluded_from_analytics"] == 35

    # Analytics include only eligible rows: 115 valid + 5 warning-only = 120
    overview = client.get("/api/overview", params={"start": "2025-01-01", "end": "2025-01-31"}).json()
    assert overview["record_count"] == 120
    insights = client.get("/api/insights", params={"start": "2025-01-01", "end": "2025-01-31"}).json()
    assert insights["insights"][0]["id"] == "data-quality"
    assert insights["insights"][0]["tone"] == "warning"
    assert insights["insights"][0]["metrics"][0]["value"] == "35"

    # Explorer shows dated error rows too (35 errors minus 7 rows with missing/invalid dates)
    errors = client.get(
        "/api/transactions", params={"start": "2025-01-01", "end": "2025-01-31", "status": "error", "page_size": 100}
    ).json()
    assert errors["total"] == 28
    assert all(item["status"] == "error" and item["issue_count"] >= 1 for item in errors["items"])

    reset = client.post("/api/dataset/reset")
    assert reset.status_code == 200
    assert reset.json()["dataset"]["source"] == "demo"
    assert client.get("/api/quality").json()["quality_score"] == 100.0


def test_error_envelopes_for_invalid_period_and_parameters(client: TestClient):
    inverted = client.get("/api/overview", params={"start": "2025-05-01", "end": "2025-04-01"})
    assert inverted.status_code == 422
    assert inverted.json()["error"]["code"] == "invalid_period"

    bad_date = client.get("/api/overview", params={"start": "not-a-date", "end": "2025-04-01"})
    assert bad_date.status_code == 422
    body = bad_date.json()["error"]
    assert body["code"] == "validation_error"
    assert body["details"][0]["field"] == "start"

    bad_sort = client.get("/api/products", params={"sort": "drop table"})
    assert bad_sort.status_code == 422

    bad_page_size = client.get("/api/transactions", params={"page_size": 1})
    assert bad_page_size.status_code == 422
    assert bad_page_size.json()["error"]["code"] == "validation_error"

    missing = client.get("/api/does-not-exist")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "not_found"


def test_cors_headers_are_attached(client: TestClient):
    response = client.get("/api/health", headers={"Origin": "https://nexus.example.com"})
    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "*"


# ---------------------------------------------------------------------------
# CSV import
# ---------------------------------------------------------------------------

VALID_ROWS = [
    ["ORD-9001", "2025-02-10", "CUST-0100", "SMB", "Europe", "Online Store", "AUD-01", "Studio Headphones", "Audio", "2", "100.00", "10"],
    ["ORD-9002", "2025-02-11", "CUST-0101", "Consumer", "North America", "Marketplace", "DSP-01", "Meridian Monitor", "Displays", "1", "400.00", "0"],
    ["ORD-9003", "2025-02-12", "CUST-0100", "SMB", "Europe", "Direct Sales", "SW-01", "Focus Suite", "Software", "5", "150.00", "20"],
]


def test_import_preview_valid_file(client: TestClient):
    response = client.post("/api/dataset/import/preview", files={"file": ("sales_q1.csv", _small_csv(VALID_ROWS), "text/csv")})
    assert response.status_code == 200
    preview = response.json()
    assert preview["filename"] == "sales_q1.csv"
    assert preview["schema_valid"] is True
    assert preview["can_import"] is True
    assert preview["blocking_errors"] == []
    assert preview["missing_columns"] == [] and preview["extra_columns"] == []
    assert preview["row_count"] == 3
    assert preview["valid_records"] == 3
    assert preview["error_records"] == 0
    assert preview["quality_score"] == 100.0
    assert len(preview["preview_rows"]) == 3
    assert preview["preview_rows"][0]["revenue"] == 180.0
    assert preview["preview_rows"][2]["revenue"] == 600.0
    assert [spec["name"] for spec in preview["expected_columns"]] == HEADER
    # previewing must not touch the active dataset
    assert client.get("/api/dataset").json()["source"] == "demo"


def test_import_preview_reports_missing_and_duplicate_columns(client: TestClient):
    header = ["order_id", "order_date", "product_id", "quantity", "unit_price"]
    content = _csv_bytes([["ORD-1", "2025-01-01", "P1", "1", "10"]], header=header)
    response = client.post("/api/dataset/import/preview", files={"file": ("broken.csv", content, "text/csv")})
    assert response.status_code == 200
    preview = response.json()
    assert preview["schema_valid"] is False
    assert preview["can_import"] is False
    assert preview["row_count"] == 1
    assert set(preview["missing_columns"]) == {
        "customer_id", "customer_segment", "region", "channel", "product_name", "category", "discount_pct",
    }
    assert any("Missing required columns" in message for message in preview["blocking_errors"])
    assert preview["preview_rows"] == []

    duplicate_header = HEADER + ["Quantity"]
    dup = client.post(
        "/api/dataset/import/preview",
        files={"file": ("dup.csv", _csv_bytes([["x"] * 13], header=duplicate_header), "text/csv")},
    ).json()
    assert dup["schema_valid"] is False
    assert dup["missing_columns"] == []
    assert any("Duplicate column headers" in message for message in dup["blocking_errors"])


def test_import_preview_flags_issues_and_handles_extra_columns(client: TestClient):
    rows = [
        VALID_ROWS[0],
        ["ORD-9002X", "2025-13-40", "CUST-0101", "Consumer", "North America", "Marketplace", "DSP-01", "Meridian Monitor", "Displays", "1", "400.00", "0"],
        VALID_ROWS[1],
    ]
    header = HEADER + ["notes"]
    content = _csv_bytes([row + ["imported"] for row in rows], header=header)
    preview = client.post("/api/dataset/import/preview", files={"file": ("mixed.csv", content, "text/csv")}).json()
    assert preview["schema_valid"] is True
    assert preview["extra_columns"] == ["notes"]
    assert preview["can_import"] is True
    assert preview["row_count"] == 3
    assert preview["valid_records"] == 2
    assert preview["error_records"] == 1
    assert preview["quality_score"] == 66.7
    assert preview["preview_rows"][1]["status"] == "error"
    assert preview["preview_issues"][0]["code"] == "invalid_date"
    assert preview["preview_issues"][0]["row"] == 2


def test_import_commit_replaces_dataset_and_reset_restores_demo(client: TestClient):
    rows = [
        VALID_ROWS[0],
        ["ORD-9002", "2025-02-11", "CUST-0101", "Consumer", "North America", "Marketplace", "ACC-02", "Ergonomic Mouse", "Accessories", "-1", "69.00", "0"],
    ]
    committed = client.post("/api/dataset/import", files={"file": ("../../evil_q1.csv", _small_csv(rows), "text/csv")})
    assert committed.status_code == 200
    payload = committed.json()
    assert payload["dataset"]["source"] == "imported"
    assert payload["dataset"]["filename"] == "evil_q1.csv"
    assert payload["imported_rows"] == 1
    assert payload["excluded_rows"] == 1
    assert payload["dataset"]["date_min"] == "2025-02-10"
    assert payload["dataset"]["date_max"] == "2025-02-10"

    overview = client.get("/api/overview").json()
    assert overview["record_count"] == 1
    assert overview["kpis"]["revenue"]["value"] == 180.0
    assert overview["kpis"]["revenue"]["delta_pct"] is None
    assert overview["period"] == {"start": "2025-02-10", "end": "2025-02-10", "days": 1}
    assert overview["previous_period"] == {"start": "2025-02-09", "end": "2025-02-09", "days": 1}

    quality = client.get("/api/quality").json()
    assert quality["total_records"] == 2
    assert quality["error_records"] == 1
    assert quality["quality_score"] == 50.0

    products = client.get("/api/products").json()
    assert [row["product_id"] for row in products["rows"]] == ["AUD-01"]
    assert client.get("/api/dataset").json()["categories"] == ["Audio"]

    reset = client.post("/api/dataset/reset").json()
    assert reset["dataset"]["source"] == "demo"
    assert reset["dataset"]["row_count"] == 2366
    assert client.get("/api/overview").json()["record_count"] == 2366


def test_import_commit_rejections(client: TestClient):
    # missing columns -> 422 invalid_schema with details
    header = ["order_id", "order_date"]
    missing = client.post("/api/dataset/import", files={"file": ("bad.csv", _csv_bytes([["a", "b"]], header=header), "text/csv")})
    assert missing.status_code == 422
    error = missing.json()["error"]
    assert error["code"] == "invalid_schema"
    assert "customer_id" in error["details"]["missing_columns"]

    # no eligible rows -> 422 no_valid_records
    bad_row = list(VALID_ROWS[0])
    bad_row[8] = "Audio"
    bad_row[9] = "-5"
    no_valid = client.post("/api/dataset/import", files={"file": ("bad_rows.csv", _small_csv([bad_row]), "text/csv")})
    assert no_valid.status_code == 422
    assert no_valid.json()["error"]["code"] == "no_valid_records"

    # header only -> 422 empty_dataset
    header_only = client.post("/api/dataset/import", files={"file": ("empty_rows.csv", _csv_bytes([]), "text/csv")})
    assert header_only.status_code == 422
    assert header_only.json()["error"]["code"] == "empty_dataset"

    # empty file -> 422 empty_file
    empty_file = client.post("/api/dataset/import/preview", files={"file": ("empty.csv", b"", "text/csv")})
    assert empty_file.status_code == 422
    assert empty_file.json()["error"]["code"] == "empty_file"

    # non UTF-8 content -> 422 invalid_encoding
    binary = client.post("/api/dataset/import/preview", files={"file": ("bin.csv", b"\xff\xfe\x00\x01", "text/csv")})
    assert binary.status_code == 422
    assert binary.json()["error"]["code"] == "invalid_encoding"

    # whitespace-only file -> 422 empty_file
    blank = client.post("/api/dataset/import/preview", files={"file": ("blank.csv", b"   \n\n", "text/csv")})
    assert blank.status_code == 422
    assert blank.json()["error"]["code"] == "empty_file"

    # failed imports never modify the active dataset
    assert client.get("/api/dataset").json()["source"] == "demo"


def test_import_accepts_semicolon_delimiter_and_messy_headers(client: TestClient):
    header = "Order ID;Order Date;Customer ID;Customer Segment;Region;Channel;Product ID;Product Name;Category;Quantity;Unit Price;Discount Pct"
    rows = [
        "ORD-77;2025/03/04;CUST-1;SMB;Europe;Online Store;AUD-02;Compact Speaker; audio ;2;80.00;5",
        "ORD-78;2025-03-05;CUST-2;Consumer;Europe;Online Store;AUD-02;Compact Speaker;Audio;1;80.00;0",
        "ORD-79;2025-03-06;CUST-3;Consumer;Europe;Online Store;AUD-02;Compact Speaker;Audio;1;80.00;0;EXTRA;CELLS",
    ]
    content = ("\ufeff" + header + "\n" + "\n".join(rows) + "\n").encode("utf-8")
    preview = client.post("/api/dataset/import/preview", files={"file": ("messy.csv", content, "text/csv")}).json()
    assert preview["schema_valid"] is True
    assert preview["row_count"] == 3
    # Row 1 has an uppercase/whitespace category variant -> normalised, not an issue.
    assert preview["preview_rows"][0]["category"] == "Audio"
    assert preview["preview_rows"][0]["order_date"] == "2025-03-04"
    assert preview["preview_rows"][0]["status"] == "valid"
    # Row 3 has surplus cells -> malformed_row error
    assert preview["preview_rows"][2]["status"] == "error"
    assert preview["error_records"] == 1
    assert any(issue["code"] == "malformed_row" for issue in preview["preview_issues"])


def test_upload_size_limit_returns_413(data_dir):
    small_file = _small_csv([VALID_ROWS[0]])
    big_file = _small_csv([VALID_ROWS[0], VALID_ROWS[1], VALID_ROWS[2]])
    app = create_app(Settings(data_dir=data_dir, max_upload_bytes=len(small_file) + 10))
    with TestClient(app) as limited_client:
        response = limited_client.post("/api/dataset/import/preview", files={"file": ("big.csv", big_file, "text/csv")})
        assert response.status_code == 413
        assert response.json()["error"]["code"] == "file_too_large"
        # a small upload still works on the same app
        small = limited_client.post("/api/dataset/import/preview", files={"file": ("small.csv", small_file, "text/csv")})
        assert small.status_code == 200
        assert small.json()["row_count"] == 1


def test_missing_demo_file_reports_service_unavailable(tmp_path):
    app = create_app(Settings(data_dir=tmp_path))
    with TestClient(app) as broken_client:
        response = broken_client.get("/api/overview")
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "dataset_unavailable"
        health = broken_client.get("/api/health")
        assert health.status_code == 503


def test_previous_period_alignment_handles_year_boundary(client: TestClient):
    # 10-day window at the start of 2025 has a previous window entirely in 2024 -> no data
    payload = client.get("/api/overview", params={"start": "2025-01-01", "end": "2025-01-10"}).json()
    assert payload["previous_period"] == {"start": "2024-12-22", "end": "2024-12-31", "days": 10}
    assert payload["kpis"]["revenue"]["previous"] == 0.0
    assert payload["kpis"]["revenue"]["delta_pct"] is None
    # the previous window has no records at all, so no comparison values exist
    assert all(point["previous_revenue"] is None for point in payload["series"]["points"])
    # a window starting Jan 11 has a previous window wholly inside the dataset
    later = client.get("/api/overview", params={"start": "2025-01-11", "end": "2025-01-20"}).json()
    expected_start = (date(2025, 1, 11) - timedelta(days=10)).isoformat()
    assert later["previous_period"]["start"] == expected_start
    assert later["kpis"]["revenue"]["previous"] > 0
    assert later["kpis"]["revenue"]["delta_pct"] is not None
