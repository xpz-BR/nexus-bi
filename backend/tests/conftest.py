"""Shared pytest fixtures and builders for the NEXUS backend test-suite."""

from __future__ import annotations

import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.services.dataset import DatasetBundle, build_bundle
from app.services.validation import build_quality_report, validate_rows

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = REPO_ROOT / "data"

BASE_ROW: dict[str, str] = {
    "order_id": "ORD-1",
    "order_date": "2025-03-10",
    "customer_id": "CUST-0001",
    "customer_segment": "SMB",
    "region": "Europe",
    "channel": "Online Store",
    "product_id": "AUD-01",
    "product_name": "Studio Wireless Headphones",
    "category": "Audio",
    "quantity": "2",
    "unit_price": "100.00",
    "discount_pct": "10",
}


def make_row(**overrides: str) -> dict[str, str]:
    row = dict(BASE_ROW)
    row.update(overrides)
    return row


def make_rows(count: int, **overrides: str) -> list[dict[str, str]]:
    """Create ``count`` distinct valid rows (one per day starting 2025-01-01)."""
    rows = []
    for index in range(count):
        day = 1 + (index % 28)
        month = 1 + (index // 28) % 12
        rows.append(
            make_row(
                order_id=f"ORD-{index + 1:04d}",
                order_date=f"2025-{month:02d}-{day:02d}",
                **overrides,
            )
        )
    return rows


def make_bundle(rows: list[dict[str, str]]) -> DatasetBundle:
    result = validate_rows(rows)
    return build_bundle(
        result.records,
        result_quality=build_quality_report(result),
        products=result.products,
        source="demo",
        label="Test dataset",
        filename="test.csv",
        imported_at=None,
    )


@pytest.fixture()
def demo_csv() -> bytes:
    return (DATA_DIR / "sales.csv").read_bytes()


@pytest.fixture()
def sample_csv() -> bytes:
    return (DATA_DIR / "sales_problematic.csv").read_bytes()


@pytest.fixture()
def data_dir(tmp_path: Path) -> Path:
    shutil.copy(DATA_DIR / "sales.csv", tmp_path / "sales.csv")
    shutil.copy(DATA_DIR / "sales_problematic.csv", tmp_path / "sales_problematic.csv")
    return tmp_path


@pytest.fixture()
def app(data_dir: Path):
    return create_app(Settings(data_dir=data_dir))


@pytest.fixture()
def client(app):
    with TestClient(app) as test_client:
        yield test_client
