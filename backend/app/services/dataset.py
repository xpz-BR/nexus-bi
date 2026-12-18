"""In-memory dataset store.

The active dataset lives in process memory as an immutable ``DatasetBundle``.
Replacing it is a single atomic reference swap, so concurrent readers always
see a consistent snapshot. The original demo dataset is always recoverable
from disk, which is all the persistence a public demonstration needs.
"""

from __future__ import annotations

import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

from app.config import Settings
from app.errors import ApiError
from app.models.schemas import DatasetMeta, DatasetSource, ProductOption, QualityReport
from app.services.csv_import import parse_csv, schema_blocking_errors
from app.services.serializers import issue_to_schema
from app.services.validation import ValidatedRecord, build_quality_report, validate_rows

ANALYTICS_COLUMNS = [
    "row",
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
    "gross_amount",
    "revenue",
    "status",
    "issue_count",
    "issues",
]

EXPLORER_COLUMNS = ANALYTICS_COLUMNS


@dataclass
class DatasetBundle:
    meta: DatasetMeta
    quality: QualityReport
    records: list[ValidatedRecord]
    analytics_df: pd.DataFrame
    explorer_df: pd.DataFrame
    catalog: list[ProductOption]


def _record_to_row(record: ValidatedRecord) -> dict:
    return {
        "row": record.row,
        "order_id": record.order_id,
        "order_date": record.order_date,
        "customer_id": record.customer_id,
        "customer_segment": record.customer_segment,
        "region": record.region,
        "channel": record.channel,
        "product_id": record.product_id,
        "product_name": record.product_name,
        "category": record.category,
        "quantity": record.quantity,
        "unit_price": record.unit_price,
        "discount_pct": record.discount_pct,
        "gross_amount": record.gross_amount,
        "revenue": record.revenue,
        "status": record.status,
        "issue_count": len(record.issues),
        "issues": [issue_to_schema(issue) for issue in record.issues],
    }


def _empty_frame(columns: list[str]) -> pd.DataFrame:
    frame = pd.DataFrame({column: pd.Series(dtype="object") for column in columns})
    frame["order_date"] = pd.to_datetime(frame["order_date"])
    return frame


def build_bundle(
    records: list[ValidatedRecord],
    *,
    result_quality: QualityReport,
    products: list[ProductOption],
    source: DatasetSource,
    label: str,
    filename: str,
    imported_at: datetime | None,
) -> DatasetBundle:
    analytics_rows = [_record_to_row(record) for record in records if record.status != "error"]
    explorer_rows = [_record_to_row(record) for record in records]

    if analytics_rows:
        analytics_df = pd.DataFrame(analytics_rows)
        analytics_df["order_date"] = pd.to_datetime(analytics_df["order_date"])
        analytics_df["quantity"] = analytics_df["quantity"].astype("int64")
    else:
        analytics_df = _empty_frame(ANALYTICS_COLUMNS)

    if explorer_rows:
        explorer_df = pd.DataFrame(explorer_rows)
        explorer_df["order_date"] = pd.to_datetime(explorer_df["order_date"])
    else:
        explorer_df = _empty_frame(EXPLORER_COLUMNS)

    dated = analytics_df.dropna(subset=["order_date"]) if not analytics_df.empty else analytics_df
    if not dated.empty:
        date_min = dated["order_date"].min().date()
        date_max = dated["order_date"].max().date()
    else:
        date_min = date_max = None

    def unique_sorted(column: str) -> list[str]:
        if analytics_df.empty:
            return []
        values = analytics_df[column].dropna().unique().tolist()
        return sorted(str(value) for value in values)

    quality = result_quality
    meta = DatasetMeta(
        source=source,
        label=label,
        filename=filename,
        row_count=quality.total_records,
        valid_records=quality.valid_records,
        warning_records=quality.warning_records,
        error_records=quality.error_records,
        issue_count=quality.issue_count,
        quality_score=quality.quality_score,
        imported_at=imported_at,
        date_min=date_min,
        date_max=date_max,
        categories=sorted({product.category for product in products}),
        products=products,
        segments=unique_sorted("customer_segment"),
        regions=unique_sorted("region"),
        channels=unique_sorted("channel"),
    )

    return DatasetBundle(
        meta=meta,
        quality=quality,
        records=records,
        analytics_df=analytics_df,
        explorer_df=explorer_df,
        catalog=products,
    )


class DatasetStore:
    """Thread-safe holder of the active dataset."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._lock = threading.RLock()
        self._bundle: DatasetBundle | None = None

    # -- internal helpers ---------------------------------------------------

    def _read_bytes(self, path: Path, label: str) -> bytes:
        try:
            return path.read_bytes()
        except FileNotFoundError as exc:
            raise ApiError(
                503,
                "dataset_unavailable",
                f"The {label} file could not be found on the server.",
            ) from exc
        except OSError as exc:
            raise ApiError(
                503,
                "dataset_unavailable",
                f"The {label} file could not be read on the server.",
            ) from exc

    def _bundle_from_content(
        self,
        content: bytes,
        *,
        source: DatasetSource,
        label: str,
        filename: str,
        imported_at: datetime | None,
    ) -> DatasetBundle:
        parsed = parse_csv(content)
        if not parsed.schema_valid:
            raise ApiError(
                500,
                "dataset_invalid",
                f"{label} does not match the expected schema.",
                details={
                    "missing_columns": parsed.missing_columns,
                    "duplicate_headers": parsed.duplicate_headers,
                },
            )
        result = validate_rows(parsed.rows, parsed.row_issues)
        if result.summary.valid_records + result.summary.warning_records == 0:
            raise ApiError(
                500,
                "dataset_invalid",
                f"{label} does not contain any analytics-eligible records.",
            )
        return build_bundle(
            result.records,
            result_quality=build_quality_report(result),
            products=result.products,
            source=source,
            label=label,
            filename=filename,
            imported_at=imported_at,
        )

    # -- public API ---------------------------------------------------------

    def current(self) -> DatasetBundle:
        with self._lock:
            if self._bundle is None:
                self._bundle = self._load_demo()
            return self._bundle

    def _load_demo(self) -> DatasetBundle:
        settings = self._settings
        content = self._read_bytes(settings.demo_path, "demo dataset")
        return self._bundle_from_content(
            content,
            source="demo",
            label="Demo dataset · FY 2025",
            filename=settings.demo_filename,
            imported_at=None,
        )

    def reset(self) -> DatasetBundle:
        with self._lock:
            self._bundle = self._load_demo()
            return self._bundle

    def load_validation_sample(self) -> DatasetBundle:
        settings = self._settings
        content = self._read_bytes(settings.sample_path, "validation sample")
        with self._lock:
            bundle = self._bundle_from_content(
                content,
                source="validation_sample",
                label="Validation sample · with issues",
                filename=settings.sample_filename,
                imported_at=datetime.now(timezone.utc),
            )
            self._bundle = bundle
            return bundle

    def import_csv(self, content: bytes, filename: str) -> DatasetBundle:
        clean_name = Path(filename).name.strip()[:120] or "upload.csv"
        parsed = parse_csv(content)
        if not parsed.schema_valid:
            raise ApiError(
                422,
                "invalid_schema",
                "The CSV does not match the expected schema.",
                details={
                    "missing_columns": parsed.missing_columns,
                    "extra_columns": parsed.extra_columns,
                    "duplicate_headers": parsed.duplicate_headers,
                    "detected_columns": parsed.detected_columns,
                },
            )
        result = validate_rows(parsed.rows, parsed.row_issues)
        summary = result.summary
        if summary.total_records == 0:
            raise ApiError(422, "empty_dataset", "The file contains a header row but no data rows.")
        if summary.valid_records + summary.warning_records == 0:
            raise ApiError(
                422,
                "no_valid_records",
                "No analytics-eligible records found: every row has at least one error.",
                details={"error_records": summary.error_records, "total_records": summary.total_records},
            )
        bundle = build_bundle(
            result.records,
            result_quality=build_quality_report(result),
            products=result.products,
            source="imported",
            label=clean_name,
            filename=clean_name,
            imported_at=datetime.now(timezone.utc),
        )
        with self._lock:
            self._bundle = bundle
        return bundle

    @staticmethod
    def schema_errors(content: bytes) -> list[str]:
        """Convenience helper used by tests and tooling."""
        return schema_blocking_errors(parse_csv(content))
