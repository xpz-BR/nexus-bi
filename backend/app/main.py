"""NEXUS API application factory."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import Settings
from app.dependencies import get_store
from app.errors import ApiError
from app.models.schemas import HealthResponse
from app.routers import analytics, dataset, quality
from app.services.dataset import DatasetStore

logger = logging.getLogger("nexus.api")

API_DESCRIPTION = """
NEXUS is a sales business-intelligence API. It validates a sales ledger, computes
every metric used by the interface and reports data-quality findings.

* **Overview / Sales / Products** — aggregated with shared period and dimension filters.
* **Data Quality** — dataset-level integrity report computed from row-level validation.
* **Insights** — deterministic, rule-based findings with the metric behind each one.
* **Transactions** — paginated, searchable and sortable line-item explorer.
* **Dataset** — CSV import (preview then commit), validation sample and demo reset.
""".strip()


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # Warm the demo dataset so the first request is fast. If the files are
        # missing the API stays up and reports the problem per request.
        try:
            app.state.store.current()
        except ApiError as exc:  # pragma: no cover - configuration failure path
            logger.warning("Demo dataset could not be loaded at startup: %s", exc.message)
        yield

    app = FastAPI(
        title="NEXUS API",
        version="1.0.0",
        description=API_DESCRIPTION,
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url=None,
    )
    app.state.settings = settings
    app.state.store = DatasetStore(settings)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
        max_age=600,
    )

    # -- exception handlers -------------------------------------------------
    @app.exception_handler(ApiError)
    async def handle_api_error(_: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content=exc.to_payload())

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        details = []
        for error in exc.errors():
            location = [str(part) for part in error.get("loc", []) if part not in ("query", "body", "path")]
            details.append(
                {
                    "field": ".".join(location) or "request",
                    "message": error.get("msg", "Invalid value"),
                }
            )
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "validation_error",
                    "message": "One or more request parameters are invalid.",
                    "details": details,
                }
            },
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        codes = {400: "bad_request", 404: "not_found", 405: "method_not_allowed", 413: "file_too_large"}
        message = str(exc.detail) if exc.detail else "Request failed."
        if exc.status_code == 404:
            message = "The requested resource does not exist."
        data: dict = {"error": {"code": codes.get(exc.status_code, "http_error"), "message": message}}
        return JSONResponse(status_code=exc.status_code, content=data, headers=getattr(exc, "headers", None))

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:  # pragma: no cover
        logger.exception("Unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "internal_error",
                    "message": "An unexpected server error occurred. Please try again.",
                }
            },
        )

    # -- routes -------------------------------------------------------------
    app.include_router(analytics.router)
    app.include_router(quality.router)
    app.include_router(dataset.router)

    @app.get("/", include_in_schema=False)
    def root() -> dict:
        return {
            "name": "NEXUS API",
            "version": app.version,
            "documentation": "/docs",
            "health": "/api/health",
        }

    @app.get("/api/health", response_model=HealthResponse, tags=["system"])
    def health(request: Request) -> HealthResponse:
        store: DatasetStore = get_store(request)
        bundle = store.current()
        return HealthResponse(status="ok", dataset_source=bundle.meta.source, row_count=bundle.meta.row_count)

    return app


app = create_app()
