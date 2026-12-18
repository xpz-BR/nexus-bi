"""Row-level validation and data-quality scoring.

This module is intentionally free of I/O and FastAPI concerns: it takes
normalised CSV rows (``dict[str, str]`` keyed by canonical column names) and
returns validated records plus a fully computed quality report. That makes the
rules straightforward to unit test and reuse from the import pipeline.
"""

from __future__ import annotations

import math
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date

from app.models.schemas import (
    ColumnSpec,
    ProductOption,
    QualityCheck,
    QualityIssue,
    QualityReport,
)

# ---------------------------------------------------------------------------
# Schema
# ---------------------------------------------------------------------------

EXPECTED_COLUMNS: list[str] = [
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

COLUMN_SPECS: list[ColumnSpec] = [
    ColumnSpec(name="order_id", type="string", required=True, description="Order identifier. Shared by all line items of the same order.", example="ORD-100001"),
    ColumnSpec(name="order_date", type="date", required=True, description="Order date in ISO format (YYYY-MM-DD). YYYY/MM/DD is also accepted.", example="2025-11-14"),
    ColumnSpec(name="customer_id", type="string", required=True, description="Customer identifier. No personal data.", example="CUST-0042"),
    ColumnSpec(name="customer_segment", type="string", required=True, description="Customer segment such as Consumer, SMB, Mid-Market or Enterprise.", example="SMB"),
    ColumnSpec(name="region", type="string", required=True, description="Sales region.", example="Europe"),
    ColumnSpec(name="channel", type="string", required=True, description="Sales channel.", example="Online Store"),
    ColumnSpec(name="product_id", type="string", required=True, description="Product identifier. A product may appear on many orders.", example="ACC-01"),
    ColumnSpec(name="product_name", type="string", required=True, description="Human-readable product name.", example="Mechanical Keyboard K2"),
    ColumnSpec(name="category", type="string", required=True, description="Product category. Each product must map to a single category.", example="Accessories"),
    ColumnSpec(name="quantity", type="integer", required=True, description="Units sold on the line. Whole number from 1 to 10,000.", example="2"),
    ColumnSpec(name="unit_price", type="number", required=True, description="Price per unit before discount. Greater than 0 and at most 100,000.", example="129.00"),
    ColumnSpec(name="discount_pct", type="number", required=True, description="Line discount percentage. Between 0 and 90. Use 0 for no discount.", example="5"),
]

MAX_QUANTITY = 10_000
MAX_UNIT_PRICE = 100_000.0
MAX_DISCOUNT = 90.0
MAX_TEXT_LENGTH = 200

MAX_REPORTED_ISSUES = 500
MAX_PREVIEW_ISSUES = 40

# code -> (label, description, severity)
CHECK_DEFINITIONS: list[tuple[str, str, str, str]] = [
    ("missing_value", "Missing values", "Required fields must be populated. Blank cells are rejected.", "error"),
    ("duplicate_record", "Duplicate records", "The same order line (order_id + product_id) may appear only once.", "error"),
    ("invalid_date", "Invalid dates", "Order dates must be real calendar dates in YYYY-MM-DD or YYYY/MM/DD format.", "error"),
    ("invalid_number", "Invalid numeric values", "Quantity, unit price and discount must parse as numbers; quantity must be a whole number within range.", "error"),
    ("negative_quantity", "Negative quantities", "Quantity must be at least 1. Zero and negative values are rejected.", "error"),
    ("invalid_price", "Invalid prices", "Unit price must be greater than 0 and no more than 100,000.", "error"),
    ("invalid_discount", "Invalid discounts", "Discount percentage must be between 0 and 90.", "error"),
    ("inconsistent_category", "Inconsistent categories", "A product mapped to conflicting categories is flagged and mapped to its majority category.", "warning"),
    ("malformed_row", "Malformed rows", "Rows with extra fields or oversized cell values are rejected.", "error"),
]

SCORE_FORMULA = (
    "score = 100 × (valid records + 0.5 × warning-only records) ÷ total records. "
    "Records with at least one error score 0 and are excluded from analytics."
)

_NUMBER_RE = re.compile(r"^[+-]?(?:\d+\.?\d*|\.\d+)$")
_GROUPED_NUMBER_RE = re.compile(r"^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$")
_DATE_RE = re.compile(r"^(\d{4})[-/](\d{2})[-/](\d{2})$")


def normalize_header(name: str) -> str:
    """Normalise a CSV header cell into a canonical column name."""
    cleaned = name.replace("\ufeff", "").strip().lower()
    cleaned = re.sub(r"[\s\-]+", "_", cleaned)
    cleaned = re.sub(r"[^a-z0-9_]", "", cleaned)
    cleaned = re.sub(r"_+", "_", cleaned).strip("_")
    return cleaned


def clean_text(value: str | None) -> str:
    if value is None:
        return ""
    return " ".join(str(value).split())


def normalize_category(value: str) -> str:
    """Canonical category label: collapsed whitespace and title case."""
    cleaned = clean_text(value)
    if not cleaned:
        return ""
    words = []
    for word in cleaned.split(" "):
        # Keep ampersands and short connectors tidy ("Home & Office").
        words.append(word if word == "&" else word[:1].upper() + word[1:].lower())
    return " ".join(words)


def parse_date_strict(value: str) -> date | None:
    """Parse YYYY-MM-DD (or YYYY/MM/DD). Returns None for anything else."""
    match = _DATE_RE.match(value.strip())
    if not match:
        return None
    try:
        return date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
    except ValueError:
        return None


def parse_number(value: str) -> float | None:
    """Parse a plain decimal number, tolerating a leading $ and grouped commas."""
    text = value.strip()
    if not text:
        return None
    if text.startswith("$"):
        text = text[1:].strip()
    if not (_NUMBER_RE.match(text) or _GROUPED_NUMBER_RE.match(text)):
        return None
    try:
        parsed = float(text.replace(",", ""))
    except ValueError:
        return None
    if not math.isfinite(parsed):
        return None
    return parsed


def _round_money(value: float) -> float:
    return round(value + 1e-9, 2)


@dataclass(frozen=True)
class RowIssue:
    row: int
    field: str
    code: str
    severity: str
    message: str
    order_id: str | None = None

    def to_schema(self) -> QualityIssue:
        return QualityIssue(
            row=self.row,
            order_id=self.order_id,
            field=self.field,
            code=self.code,
            severity=self.severity,  # type: ignore[arg-type]
            message=self.message,
        )


@dataclass
class ValidatedRecord:
    row: int
    order_id: str | None
    order_date: date | None
    customer_id: str | None
    customer_segment: str | None
    region: str | None
    channel: str | None
    product_id: str | None
    product_name: str | None
    category: str | None
    quantity: int | None
    unit_price: float | None
    discount_pct: float | None
    gross_amount: float | None
    revenue: float | None
    status: str = "valid"
    issues: tuple[RowIssue, ...] = field(default_factory=tuple)


@dataclass
class QualitySummary:
    total_records: int
    valid_records: int
    warning_records: int
    error_records: int
    records_with_issues: int
    issue_count: int
    error_issue_count: int
    warning_issue_count: int
    quality_score: float
    grade: str


@dataclass
class ValidationResult:
    records: list[ValidatedRecord]
    issues: list[RowIssue]
    summary: QualitySummary
    checks: list[QualityCheck]
    products: list[ProductOption]


def grade_for_score(score: float) -> str:
    if score >= 95:
        return "Excellent"
    if score >= 85:
        return "Good"
    if score >= 70:
        return "Fair"
    return "Poor"


def compute_quality_score(total: int, valid: int, warning_only: int) -> float:
    """Weighted quality score documented in ``SCORE_FORMULA``."""
    if total <= 0:
        return 0.0
    return round(100.0 * (valid + 0.5 * warning_only) / total, 1)


def _text_or_none(value: str) -> str | None:
    return value if value else None


def validate_rows(
    rows: list[dict[str, str]],
    extra_issues: list[RowIssue] | None = None,
) -> ValidationResult:
    """Validate normalised rows and compute the dataset-level quality report.

    ``rows`` are expected in source order; row numbers in issues and records
    are 1-based data row numbers (the CSV header is not counted).
    """
    extra_by_row: dict[int, list[RowIssue]] = defaultdict(list)
    for issue in extra_issues or []:
        extra_by_row[issue.row].append(issue)

    records: list[ValidatedRecord] = []
    issue_lists: list[list[RowIssue]] = []

    seen_lines: dict[tuple[str, str], int] = {}

    for index, raw_row in enumerate(rows, start=1):
        row_issues: list[RowIssue] = list(extra_by_row.get(index, []))

        def add(field_name: str, code: str, message: str) -> None:
            severity = "warning" if code == "inconsistent_category" else "error"
            row_issues.append(
                RowIssue(
                    row=index,
                    field=field_name,
                    code=code,
                    severity=severity,
                    message=message,
                    order_id=order_id or None,
                )
            )

        text: dict[str, str] = {}
        for column in EXPECTED_COLUMNS:
            cleaned = clean_text(raw_row.get(column, ""))
            if len(cleaned) > MAX_TEXT_LENGTH:
                add(column, "malformed_row", f"Value in '{column}' exceeds the {MAX_TEXT_LENGTH}-character limit")
                cleaned = cleaned[:MAX_TEXT_LENGTH]
            text[column] = cleaned

        order_id = text["order_id"]

        # -- Missing values ---------------------------------------------------
        for column in EXPECTED_COLUMNS:
            if text[column] == "":
                add(column, "missing_value", f"Missing required value in '{column}'")

        # -- Date -------------------------------------------------------------
        order_date: date | None = None
        if text["order_date"]:
            order_date = parse_date_strict(text["order_date"])
            if order_date is None:
                add("order_date", "invalid_date", f"'{text['order_date']}' is not a valid date (expected YYYY-MM-DD)")

        # -- Quantity ---------------------------------------------------------
        quantity: int | None = None
        if text["quantity"]:
            parsed_quantity = parse_number(text["quantity"])
            if parsed_quantity is None:
                add("quantity", "invalid_number", f"Quantity '{text['quantity']}' is not a number")
            elif parsed_quantity != int(parsed_quantity):
                add("quantity", "invalid_number", f"Quantity must be a whole number (got {text['quantity']})")
            else:
                quantity = int(parsed_quantity)
                if quantity <= 0:
                    add("quantity", "negative_quantity", f"Quantity must be at least 1 (got {quantity})")
                elif quantity > MAX_QUANTITY:
                    add("quantity", "invalid_number", f"Quantity must not exceed {MAX_QUANTITY:,} (got {quantity:,})")

        # -- Unit price -------------------------------------------------------
        unit_price: float | None = None
        if text["unit_price"]:
            parsed_price = parse_number(text["unit_price"])
            if parsed_price is None:
                add("unit_price", "invalid_number", f"Unit price '{text['unit_price']}' is not a number")
            else:
                unit_price = round(parsed_price, 2)
                if parsed_price <= 0:
                    add("unit_price", "invalid_price", f"Unit price must be greater than 0 (got {text['unit_price']})")
                elif parsed_price > MAX_UNIT_PRICE:
                    add("unit_price", "invalid_price", f"Unit price exceeds the plausible maximum of $100,000 (got {text['unit_price']})")

        # -- Discount ---------------------------------------------------------
        discount_pct: float | None = None
        if text["discount_pct"]:
            parsed_discount = parse_number(text["discount_pct"])
            if parsed_discount is None:
                add("discount_pct", "invalid_number", f"Discount '{text['discount_pct']}' is not a number")
            else:
                discount_pct = parsed_discount
                if parsed_discount < 0 or parsed_discount > MAX_DISCOUNT:
                    add("discount_pct", "invalid_discount", f"Discount must be between 0% and 90% (got {text['discount_pct']})")

        # -- Duplicate order lines -------------------------------------------
        if order_id and text["product_id"]:
            line_key = (order_id.casefold(), text["product_id"].casefold())
            if line_key in seen_lines:
                add(
                    "order_id",
                    "duplicate_record",
                    f"Duplicate line for order {order_id} and product {text['product_id']} (first seen on row {seen_lines[line_key]})",
                )
            else:
                seen_lines[line_key] = index

        # -- Amounts (computed whenever the numeric core is usable) -----------
        numeric_core_ok = (
            quantity is not None
            and 0 < quantity <= MAX_QUANTITY
            and unit_price is not None
            and 0 < unit_price <= MAX_UNIT_PRICE
            and discount_pct is not None
            and 0 <= discount_pct <= MAX_DISCOUNT
        )
        gross_amount: float | None = None
        revenue: float | None = None
        if numeric_core_ok:
            assert quantity is not None and unit_price is not None and discount_pct is not None
            gross_amount = _round_money(quantity * unit_price)
            revenue = _round_money(quantity * unit_price * (1.0 - discount_pct / 100.0))

        records.append(
            ValidatedRecord(
                row=index,
                order_id=_text_or_none(text["order_id"]),
                order_date=order_date,
                customer_id=_text_or_none(text["customer_id"]),
                customer_segment=_text_or_none(text["customer_segment"]),
                region=_text_or_none(text["region"]),
                channel=_text_or_none(text["channel"]),
                product_id=_text_or_none(text["product_id"]),
                product_name=_text_or_none(text["product_name"]),
                category=normalize_category(text["category"]) or None,
                quantity=quantity,
                unit_price=unit_price,
                discount_pct=discount_pct,
                gross_amount=gross_amount,
                revenue=revenue,
            )
        )
        issue_lists.append(row_issues)

    # -- Inconsistent categories (dataset-level pass) -------------------------
    by_product: dict[str, list[int]] = defaultdict(list)
    for position, record in enumerate(records):
        if record.product_id and record.category:
            by_product[record.product_id].append(position)

    for product_id, positions in by_product.items():
        first_seen: dict[str, int] = {}
        counts: Counter[str] = Counter()
        for position in positions:
            category = records[position].category
            assert category is not None
            counts[category] += 1
            first_seen.setdefault(category, records[position].row)
        if len(counts) <= 1:
            continue
        # Majority category wins; ties resolve to the category seen first.
        majority = sorted(counts.items(), key=lambda item: (-item[1], first_seen[item[0]]))[0][0]
        for position in positions:
            record = records[position]
            if record.category != majority:
                issue_lists[position].append(
                    RowIssue(
                        row=record.row,
                        field="category",
                        code="inconsistent_category",
                        severity="warning",
                        message=(
                            f"Category '{record.category}' conflicts with '{majority}' used for product "
                            f"{product_id} in {counts[majority]} other rows; mapped to '{majority}'"
                        ),
                        order_id=record.order_id,
                    )
                )
                record.category = majority

    # -- Finalise status, issues & catalog ------------------------------------
    final_issues: list[RowIssue] = []
    for record, issue_list in zip(records, issue_lists):
        if any(issue.severity == "error" for issue in issue_list):
            record.status = "error"
        elif issue_list:
            record.status = "warning"
        else:
            record.status = "valid"
        record.issues = tuple(issue_list)
        final_issues.extend(issue_list)

    final_issues.sort(key=lambda issue: (issue.row, 0 if issue.severity == "error" else 1, issue.code))
    summary = summarize(records, final_issues)
    checks = build_checks(final_issues)
    products = build_catalog(records)

    return ValidationResult(records=records, issues=final_issues, summary=summary, checks=checks, products=products)


def summarize(records: list[ValidatedRecord], issues: list[RowIssue]) -> QualitySummary:
    total = len(records)
    valid = sum(1 for record in records if record.status == "valid")
    warning_only = sum(1 for record in records if record.status == "warning")
    error_records = sum(1 for record in records if record.status == "error")
    score = compute_quality_score(total, valid, warning_only)
    return QualitySummary(
        total_records=total,
        valid_records=valid,
        warning_records=warning_only,
        error_records=error_records,
        records_with_issues=warning_only + error_records,
        issue_count=len(issues),
        error_issue_count=sum(1 for issue in issues if issue.severity == "error"),
        warning_issue_count=sum(1 for issue in issues if issue.severity == "warning"),
        quality_score=score,
        grade=grade_for_score(score),
    )


def build_checks(issues: list[RowIssue]) -> list[QualityCheck]:
    issues_found: Counter[str] = Counter()
    rows_affected: dict[str, set[int]] = defaultdict(set)
    for issue in issues:
        issues_found[issue.code] += 1
        rows_affected[issue.code].add(issue.row)
    checks = []
    for code, label, description, severity in CHECK_DEFINITIONS:
        checks.append(
            QualityCheck(
                code=code,
                label=label,
                description=description,
                severity=severity,  # type: ignore[arg-type]
                issues_found=issues_found.get(code, 0),
                records_affected=len(rows_affected.get(code, ())),
            )
        )
    return checks


def build_catalog(records: list[ValidatedRecord]) -> list[ProductOption]:
    """Derive the product catalog from analytics-eligible records."""
    counts: dict[tuple[str, str, str], int] = Counter()
    for record in records:
        if record.status == "error":
            continue
        if record.product_id and record.product_name and record.category:
            counts[(record.product_id, record.product_name, record.category)] += 1
    best: dict[str, tuple[int, ProductOption]] = {}
    for (product_id, product_name, category), count in sorted(
        counts.items(), key=lambda item: (-item[1], item[0][1], item[0][0])
    ):
        if product_id not in best:
            best[product_id] = (
                count,
                ProductOption(product_id=product_id, product_name=product_name, category=category),
            )
    catalog = [option for _, option in best.values()]
    catalog.sort(key=lambda option: (option.product_name.casefold(), option.product_id))
    return catalog


def build_quality_report(
    result: ValidationResult,
    *,
    max_issues: int = MAX_REPORTED_ISSUES,
) -> QualityReport:
    summary = result.summary
    ordered_issues = result.issues
    reported = ordered_issues[:max_issues]
    return QualityReport(
        total_records=summary.total_records,
        valid_records=summary.valid_records,
        warning_records=summary.warning_records,
        error_records=summary.error_records,
        records_with_issues=summary.records_with_issues,
        issue_count=summary.issue_count,
        error_issue_count=summary.error_issue_count,
        warning_issue_count=summary.warning_issue_count,
        quality_score=summary.quality_score,
        grade=summary.grade,
        score_formula=SCORE_FORMULA,
        checks=result.checks,
        issues=[issue.to_schema() for issue in reported],
        issues_truncated=len(ordered_issues) > len(reported),
        total_issues=len(ordered_issues),
        excluded_from_analytics=summary.error_records,
    )
