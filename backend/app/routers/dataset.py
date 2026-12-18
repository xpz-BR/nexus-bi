"""Dataset endpoints: metadata, CSV import, validation sample and reset."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, File, UploadFile

from app.config import Settings
from app.dependencies import get_settings, get_store
from app.errors import ApiError
from app.models.schemas import (
    DatasetActionResponse,
    DatasetMeta,
    ImportCommitResponse,
    ImportPreview,
    SchemaInfo,
)
from app.services.csv_import import preview_import
from app.services.dataset import DatasetStore
from app.services.validation import COLUMN_SPECS

router = APIRouter(prefix="/api/dataset", tags=["dataset"])


def _safe_filename(filename: str | None) -> str:
    name = Path(filename or "upload.csv").name.strip()
    return (name or "upload.csv")[:120]


async def _read_upload(file: UploadFile, settings: Settings) -> bytes:
    if file is None:
        raise ApiError(400, "missing_file", "No file was provided. Attach a CSV file in the 'file' field.")
    content = await file.read(settings.max_upload_bytes + 1)
    await file.close()
    if len(content) > settings.max_upload_bytes:
        limit_mb = settings.max_upload_bytes // (1024 * 1024)
        raise ApiError(413, "file_too_large", f"The file exceeds the {limit_mb} MB upload limit.")
    if not content or not content.strip():
        raise ApiError(422, "empty_file", "The uploaded file is empty.")
    return content


@router.get("", response_model=DatasetMeta)
def dataset_meta(store: DatasetStore = Depends(get_store)) -> DatasetMeta:
    return store.current().meta


@router.get("/schema", response_model=SchemaInfo)
def dataset_schema(settings: Settings = Depends(get_settings)) -> SchemaInfo:
    """The CSV schema and upload limit accepted by the preview and import endpoints."""
    return SchemaInfo(columns=COLUMN_SPECS, max_upload_mb=settings.max_upload_bytes // (1024 * 1024))


@router.post("/import/preview", response_model=ImportPreview)
async def import_preview(
    file: UploadFile = File(..., description="CSV file to validate"),
    settings: Settings = Depends(get_settings),
) -> ImportPreview:
    content = await _read_upload(file, settings)
    return preview_import(content, _safe_filename(file.filename), settings)


@router.post("/import", response_model=ImportCommitResponse)
async def import_commit(
    file: UploadFile = File(..., description="CSV file to import"),
    settings: Settings = Depends(get_settings),
    store: DatasetStore = Depends(get_store),
) -> ImportCommitResponse:
    content = await _read_upload(file, settings)
    filename = _safe_filename(file.filename)
    bundle = store.import_csv(content, filename)
    meta = bundle.meta
    eligible = meta.valid_records + meta.warning_records
    message = (
        f"Imported {eligible:,} eligible records from {filename}."
        if meta.error_records == 0
        else f"Imported {eligible:,} eligible records from {filename}; {meta.error_records:,} records with errors were excluded from analytics."
    )
    return ImportCommitResponse(
        message=message,
        dataset=meta,
        imported_rows=eligible,
        excluded_rows=meta.error_records,
        warning_rows=meta.warning_records,
    )


@router.post("/sample", response_model=DatasetActionResponse)
def load_validation_sample(store: DatasetStore = Depends(get_store)) -> DatasetActionResponse:
    bundle = store.load_validation_sample()
    return DatasetActionResponse(
        message=(
            "Validation sample loaded. It contains deliberate defects so you can see the quality checks in action."
        ),
        dataset=bundle.meta,
    )


@router.post("/reset", response_model=DatasetActionResponse)
def reset_dataset(store: DatasetStore = Depends(get_store)) -> DatasetActionResponse:
    bundle = store.reset()
    return DatasetActionResponse(message="Demo dataset restored.", dataset=bundle.meta)
