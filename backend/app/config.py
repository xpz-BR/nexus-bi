"""Runtime configuration for the NEXUS API.

All settings are environment-driven so the same code runs locally, in CI and
on Render without modification. No secrets are stored in the repository.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
DEFAULT_DATA_DIR = REPO_ROOT / "data"


def _parse_origins(raw: str | None) -> list[str]:
    if not raw or not raw.strip():
        return ["*"]
    origins = [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
    return origins or ["*"]


def _parse_int(raw: str | None, default: int, minimum: int = 1) -> int:
    if raw is None or not raw.strip():
        return default
    try:
        value = int(raw)
    except ValueError:
        return default
    return max(minimum, value)


@dataclass(frozen=True)
class Settings:
    """Application settings resolved from environment variables."""

    data_dir: Path = field(default_factory=lambda: Path(os.getenv("NEXUS_DATA_DIR", str(DEFAULT_DATA_DIR))))
    cors_origins: list[str] = field(default_factory=lambda: _parse_origins(os.getenv("NEXUS_CORS_ORIGINS")))
    max_upload_bytes: int = field(
        default_factory=lambda: _parse_int(os.getenv("NEXUS_MAX_UPLOAD_MB"), 5) * 1024 * 1024
    )
    preview_rows: int = field(default_factory=lambda: _parse_int(os.getenv("NEXUS_PREVIEW_ROWS"), 12, minimum=1))
    demo_filename: str = "sales.csv"
    sample_filename: str = "sales_problematic.csv"

    @property
    def demo_path(self) -> Path:
        return self.data_dir / self.demo_filename

    @property
    def sample_path(self) -> Path:
        return self.data_dir / self.sample_filename
