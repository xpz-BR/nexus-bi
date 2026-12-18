"""CSV decoding, parsing, schema checking and import previews."""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass, field

from app.config import Settings
from app.errors import ApiError
from app.models.schemas import ColumnSpec, ImportPreview
from app.services.serializers import record_to_transaction
from app.services.validation import (
    COLUMN_SPECS,
    EXPECTED_COLUMNS,
    MAX_PREVIEW_ISSUES,
    RowIssue,
    normalize_header,
    validate_rows,
)


@dataclass
class ParsedCsv:
    raw_headers: list[str]
    detected_columns: list[str]
    missing_columns: list[str]
    extra_columns: list[str]
    duplicate_headers: list[str]
    rows: list[dict[str, str]] = field(default_factory=list)
    row_issues: list[RowIssue] = field(default_factory=list)

    @property
    def schema_valid(self) -> bool:
        return not self.missing_columns and not self.duplicate_headers


def decode_csv(content: bytes) -> str:
    if not content or not content.strip():
        raise ApiError(422, "empty_file", "The uploaded file is empty.")
    try:
        return content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ApiError(
            422,
            "invalid_encoding",
            "The file is not valid UTF-8 text. Export the CSV with UTF-8 encoding and try again.",
        ) from exc


def detect_delimiter(header_line: str) -> str:
    """Pick the most frequent delimiter among comma, semicolon and tab."""
    counts = {delimiter: header_line.count(delimiter) for delimiter in (",", ";", "\t")}
    best = max(counts, key=lambda key: counts[key])  # type: ignore[arg-type]
    return best if counts[best] > 0 else ","


def parse_csv(content: bytes) -> ParsedCsv:
    """Parse CSV bytes into normalised row dictionaries.

    Format-level problems (not UTF-8, empty, no header) raise ``ApiError``.
    Schema-level problems (missing/duplicate columns) are reported on the
    returned ``ParsedCsv`` so the preview endpoint can show all of them at once.
    """
    text = decode_csv(content)
    first_line = text.splitlines()[0] if text.splitlines() else ""
    delimiter = detect_delimiter(first_line)

    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter)
    try:
        raw_header = next(reader)
    except StopIteration as exc:  # pragma: no cover - guarded by decode_csv
        raise ApiError(422, "empty_file", "The uploaded file is empty.") from exc

    columns_with_index: list[tuple[int, str]] = []
    seen: set[str] = set()
    duplicates: list[str] = []
    for index, cell in enumerate(raw_header):
        normalized = normalize_header(cell)
        if not normalized:
            continue
        if normalized in seen:
            duplicates.append(normalized)
            continue
        seen.add(normalized)
        columns_with_index.append((index, normalized))

    detected = [name for _, name in columns_with_index]
    if not detected:
        raise ApiError(422, "missing_header", "The first row must contain column headers.")

    missing = [column for column in EXPECTED_COLUMNS if column not in seen]
    extra = [name for name in detected if name not in EXPECTED_COLUMNS]

    parsed = ParsedCsv(
        raw_headers=raw_header,
        detected_columns=detected,
        missing_columns=missing,
        extra_columns=extra,
        duplicate_headers=sorted(set(duplicates)),
    )

    if not parsed.schema_valid:
        # Without the required columns row-level validation is meaningless;
        # still count data rows so the preview can report the file size.
        for raw_row in reader:
            if any(cell.strip() for cell in raw_row):
                parsed.rows.append({})
        return parsed

    row_number = 0
    for raw_row in reader:
        if not any(cell.strip() for cell in raw_row):
            continue  # tolerate blank lines
        row_number += 1
        record = {name: (raw_row[index] if index < len(raw_row) else "") for index, name in columns_with_index}
        surplus = raw_row[len(raw_header):] if len(raw_row) > len(raw_header) else []
        if any(cell.strip() for cell in surplus):
            parsed.row_issues.append(
                RowIssue(
                    row=row_number,
                    field="row",
                    code="malformed_row",
                    severity="error",
                    message=(
                        f"Row has {len(raw_row)} fields but the header defines {len(raw_header)}; "
                        "extra values were ignored."
                    ),
                    order_id=(record.get("order_id") or "").strip() or None,
                )
            )
        parsed.rows.append(record)

    return parsed


def schema_blocking_errors(parsed: ParsedCsv) -> list[str]:
    errors: list[str] = []
    if parsed.missing_columns:
        errors.append("Missing required columns: " + ", ".join(parsed.missing_columns))
    if parsed.duplicate_headers:
        errors.append("Duplicate column headers: " + ", ".join(parsed.duplicate_headers))
    return errors


def preview_import(content: bytes, filename: str, settings: Settings) -> ImportPreview:
    """Validate an uploaded CSV and describe exactly what importing it would do."""
    parsed = parse_csv(content)
    expected: list[ColumnSpec] = COLUMN_SPECS
    size_bytes = len(content)

    if not parsed.schema_valid:
        blocking = schema_blocking_errors(parsed)
        if parsed.rows:
            blocking.append(f"The file contains {len(parsed.rows):,} data rows.")
        return ImportPreview(
            filename=filename,
            size_bytes=size_bytes,
            schema_valid=False,
            missing_columns=parsed.missing_columns,
            extra_columns=parsed.extra_columns,
            detected_columns=parsed.detected_columns,
            row_count=len(parsed.rows),
            valid_records=0,
            warning_records=0,
            error_records=0,
            issue_count=0,
            quality_score=0.0,
            can_import=False,
            blocking_errors=blocking,
            preview_rows=[],
            preview_issues=[],
            expected_columns=expected,
        )

    result = validate_rows(parsed.rows, parsed.row_issues)
    summary = result.summary
    blocking = []
    if summary.total_records == 0:
        blocking.append("The file contains a header row but no data rows.")
    elif summary.valid_records + summary.warning_records == 0:
        blocking.append("No analytics-eligible records found: every row has at least one error.")

    preview_rows = [record_to_transaction(record) for record in result.records[: settings.preview_rows]]
    preview_issues = [issue.to_schema() for issue in result.issues[:MAX_PREVIEW_ISSUES]]

    return ImportPreview(
        filename=filename,
        size_bytes=size_bytes,
        schema_valid=True,
        missing_columns=[],
        extra_columns=parsed.extra_columns,
        detected_columns=parsed.detected_columns,
        row_count=summary.total_records,
        valid_records=summary.valid_records,
        warning_records=summary.warning_records,
        error_records=summary.error_records,
        issue_count=summary.issue_count,
        quality_score=summary.quality_score,
        can_import=not blocking,
        blocking_errors=blocking,
        preview_rows=preview_rows,
        preview_issues=preview_issues,
        expected_columns=expected,
    )
