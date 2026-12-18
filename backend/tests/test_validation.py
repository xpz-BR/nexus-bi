"""Validation rules, category reconciliation and quality scoring."""

from __future__ import annotations

import pytest

from app.services.validation import (
    build_quality_report,
    clean_text,
    compute_quality_score,
    grade_for_score,
    normalize_category,
    normalize_header,
    parse_date_strict,
    parse_number,
    validate_rows,
)
from tests.conftest import make_row, make_rows


# ---------------------------------------------------------------------------
# Parsing helpers
# ---------------------------------------------------------------------------


def test_normalize_header_handles_case_spaces_and_bom():
    assert normalize_header("\ufeffOrder ID") == "order_id"
    assert normalize_header("  Unit-Price ") == "unit_price"
    assert normalize_header("Discount PCT") == "discount_pct"
    assert normalize_header("customer__segment") == "customer_segment"


def test_parse_date_accepts_iso_and_slash_and_rejects_impossible_dates():
    assert parse_date_strict("2025-12-31").isoformat() == "2025-12-31"
    assert parse_date_strict("2025/01/05").isoformat() == "2025-01-05"
    for bad in ["2025-02-30", "2025-13-01", "04/15/2025", "2025-1-5", "not-a-date", ""]:
        assert parse_date_strict(bad) is None


def test_parse_number_accepts_plain_grouped_and_currency_values():
    assert parse_number("129.00") == 129.0
    assert parse_number("-2") == -2.0
    assert parse_number("$1,299.50") == 1299.5
    assert parse_number(" 42 ") == 42.0
    for bad in ["", "N/A", "5%", "two", "1,2", "NaN", "inf", "--"]:
        assert parse_number(bad) is None


def test_normalize_category_collapses_whitespace_and_case():
    assert normalize_category("  AUDIO ") == "Audio"
    assert normalize_category("home   office") == "Home Office"
    assert normalize_category("software") == "Software"
    assert normalize_category("   ") == ""
    assert clean_text("  a   b  ") == "a b"


# ---------------------------------------------------------------------------
# Scoring
# ---------------------------------------------------------------------------


def test_quality_score_formula_and_grades():
    assert compute_quality_score(0, 0, 0) == 0.0
    assert compute_quality_score(100, 100, 0) == 100.0
    assert compute_quality_score(100, 90, 10) == 95.0
    assert compute_quality_score(10, 8, 1) == 85.0  # 8 valid + 0.5 warning, 1 error
    assert compute_quality_score(3, 2, 0) == 66.7
    assert grade_for_score(100) == "Excellent"
    assert grade_for_score(95) == "Excellent"
    assert grade_for_score(94.9) == "Good"
    assert grade_for_score(85) == "Good"
    assert grade_for_score(70) == "Fair"
    assert grade_for_score(69.9) == "Poor"


# ---------------------------------------------------------------------------
# Row-level detectors
# ---------------------------------------------------------------------------


def test_valid_row_has_no_issues_and_correct_amounts():
    result = validate_rows([make_row()])
    record = result.records[0]
    assert record.status == "valid"
    assert record.quantity == 2
    assert record.gross_amount == 200.0
    assert record.revenue == 180.0
    assert result.summary.valid_records == 1
    assert result.summary.quality_score == 100.0
    assert result.summary.issue_count == 0


@pytest.mark.parametrize(
    "field",
    [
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
    ],
)
def test_missing_required_values_are_detected(field: str):
    result = validate_rows([make_row(**{field: ""})])
    record = result.records[0]
    assert record.status == "error"
    codes = [(issue.code, issue.field) for issue in record.issues]
    assert ("missing_value", field) in codes
    assert result.summary.valid_records == 0
    if field in {"quantity", "unit_price", "discount_pct"}:
        assert record.revenue is None
    else:
        # Line amounts stay computable for display in the explorer, but the
        # record is still excluded from every analytical calculation.
        assert record.revenue == 180.0


@pytest.mark.parametrize("bad_date", ["2025-02-30", "2025-13-04", "04/15/2025", "tomorrow"])
def test_invalid_dates_are_detected(bad_date: str):
    result = validate_rows([make_row(order_date=bad_date)])
    record = result.records[0]
    assert record.status == "error"
    assert record.order_date is None
    assert [issue.code for issue in record.issues] == ["invalid_date"]


def test_non_numeric_values_are_detected_as_invalid_numbers():
    rows = [
        make_row(order_id="ORD-1", quantity="two"),
        make_row(order_id="ORD-2", quantity="1.5"),
        make_row(order_id="ORD-3", unit_price="N/A"),
        make_row(order_id="ORD-4", discount_pct="ten"),
        make_row(order_id="ORD-5", quantity="10001"),
    ]
    result = validate_rows(rows)
    for record in result.records:
        assert record.status == "error"
        assert [issue.code for issue in record.issues] == ["invalid_number"]
        assert record.revenue is None


@pytest.mark.parametrize("bad_quantity", ["-2", "0"])
def test_zero_or_negative_quantity_is_detected(bad_quantity: str):
    result = validate_rows([make_row(quantity=bad_quantity)])
    record = result.records[0]
    assert record.status == "error"
    assert [issue.code for issue in record.issues] == ["negative_quantity"]
    assert record.quantity == int(bad_quantity)  # raw parsed value stays visible in the explorer
    assert record.revenue is None


@pytest.mark.parametrize("bad_price", ["0", "-49.00", "150000.00"])
def test_invalid_prices_are_detected(bad_price: str):
    result = validate_rows([make_row(unit_price=bad_price)])
    record = result.records[0]
    assert record.status == "error"
    assert [issue.code for issue in record.issues] == ["invalid_price"]
    assert record.revenue is None


@pytest.mark.parametrize("bad_discount", ["-5", "120"])
def test_invalid_discounts_are_detected(bad_discount: str):
    result = validate_rows([make_row(discount_pct=bad_discount)])
    record = result.records[0]
    assert record.status == "error"
    assert [issue.code for issue in record.issues] == ["invalid_discount"]
    assert record.revenue is None


def test_duplicate_order_lines_are_detected_case_insensitively():
    rows = [
        make_row(order_id="ORD-1", product_id="AUD-01"),
        make_row(order_id="ORD-2", product_id="AUD-01"),
        make_row(order_id=" ord-1 ", product_id="aud-01"),  # duplicate of row 1
    ]
    result = validate_rows(rows)
    statuses = [record.status for record in result.records]
    assert statuses == ["valid", "valid", "error"]
    duplicate = result.records[2].issues[0]
    assert duplicate.code == "duplicate_record"
    assert "row 1" in duplicate.message


def test_same_order_with_different_products_is_not_a_duplicate():
    rows = [
        make_row(order_id="ORD-1", product_id="AUD-01"),
        make_row(order_id="ORD-1", product_id="AUD-02"),
    ]
    result = validate_rows(rows)
    assert [record.status for record in result.records] == ["valid", "valid"]
    assert result.summary.issue_count == 0


def test_inconsistent_categories_are_flagged_and_mapped_to_majority():
    rows = [
        make_row(order_id="ORD-1", product_id="ACC-02", category="Accessories"),
        make_row(order_id="ORD-2", product_id="ACC-02", category="Accessories"),
        make_row(order_id="ORD-3", product_id="ACC-02", category="Peripherals"),
        make_row(order_id="ORD-4", product_id="ACC-02", category="accessories"),  # formatting variant, not flagged
    ]
    result = validate_rows(rows)
    assert [record.status for record in result.records] == ["valid", "valid", "warning", "valid"]
    flagged = result.records[2]
    assert flagged.category == "Accessories"  # mapped to majority category
    assert flagged.issues[0].code == "inconsistent_category"
    assert flagged.issues[0].severity == "warning"
    assert result.records[3].category == "Accessories"
    assert result.summary.warning_records == 1
    assert result.summary.error_records == 0
    assert result.summary.valid_records == 3
    # 3 valid + 0.5 warning out of 4 records -> 87.5
    assert result.summary.quality_score == 87.5


def test_malformed_extra_issue_is_attached_to_the_right_row():
    from app.services.validation import RowIssue

    rows = make_rows(2)
    extra = [RowIssue(row=2, field="row", code="malformed_row", severity="error", message="too many fields")]
    result = validate_rows(rows, extra_issues=extra)
    assert [record.status for record in result.records] == ["valid", "error"]
    assert result.records[1].issues[0].code == "malformed_row"


def test_dataset_level_summary_tracks_issue_severities():
    rows = [
        make_row(order_id="ORD-1"),
        make_row(order_id="ORD-2", quantity="-1"),
        make_row(order_id="ORD-3", product_id="ACC-02", category="Accessories"),
        make_row(order_id="ORD-4", product_id="ACC-02", category="Peripherals"),
        make_row(order_id="ORD-5", product_id="ACC-02", category="Accessories"),
    ]
    result = validate_rows(rows)
    summary = result.summary
    assert summary.total_records == 5
    assert summary.valid_records == 3
    assert summary.warning_records == 1
    assert summary.error_records == 1
    assert summary.records_with_issues == 2
    assert summary.error_issue_count == 1
    assert summary.warning_issue_count == 1
    assert summary.quality_score == 70.0  # (3 + 0.5) / 5 * 100

    checks = {check.code: check for check in result.checks}
    assert checks["negative_quantity"].issues_found == 1
    assert checks["inconsistent_category"].issues_found == 1
    assert checks["duplicate_record"].issues_found == 0
    assert len(result.checks) == 9


def test_catalog_is_built_only_from_eligible_records():
    rows = [
        make_row(order_id="ORD-1", product_id="AUD-01", product_name="Headphones", category="Audio"),
        make_row(order_id="ORD-2", product_id="BROKEN-1", product_name="Ghost", category="Audio", unit_price="-1"),
    ]
    result = validate_rows(rows)
    assert [product.product_id for product in result.products] == ["AUD-01"]


def test_quality_report_truncates_long_issue_lists():
    rows = make_rows(3, unit_price="-5")
    result = validate_rows(rows)
    report = build_quality_report(result)
    assert report.total_issues == 3
    assert report.issues_truncated is False
    small = build_quality_report(result, max_issues=2)
    assert len(small.issues) == 2
    assert small.issues_truncated is True
    assert small.score_formula.startswith("score = 100")


def test_rows_missing_everything_report_one_issue_per_column():
    result = validate_rows([{column: "" for column in make_row()}])
    record = result.records[0]
    assert record.status == "error"
    assert len(record.issues) == 12
    assert {issue.code for issue in record.issues} == {"missing_value"}
    assert result.summary.error_issue_count == 12
