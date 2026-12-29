"""The app factory: middleware and router registration."""

import asyncio
import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from . import __version__
from .api.auth import router as session_router
from .api.errors import register_error_handlers
from .api.health import router as health_router
from .api.limits import BodySizeLimitMiddleware
from .api.openapi import (
    ANALYSIS_TAG,
    CV_TAG,
    PLAN_TAG,
    API_DESCRIPTION,
    API_TITLE,
    SERVICE_TAG,
    SESSION_TAG,
    TAGS,
)
from .api.rate_limit import (
    API_V1_PREFIX,
    CV_UPLOAD_PATH,
    JOBS_PREFIX,
    SESSION_PATH,
    RateLimitMiddleware,
)
from .api.request_id import HEADER as REQUEST_ID_HEADER, RequestIdMiddleware
from .api.stats import router as stats_router
from .api.security import SecurityHeadersMiddleware
from .api.v1.analyze import router as analyze_router
from .api.v1.cover_letter import router as cover_letter_router
from .api.v1.job_url import router as job_url_router
from .api.v1.plan import INSTALL_HEADER, LICENSE_HEADER, router as plan_router
from .api.v1.tailor import router as tailor_router
from .api.v1.cv import MAX_UPLOAD_BODY_BYTES, router as cv_router
from .config import get_cors_settings, get_limit_settings, get_log_settings
from .cv_store import cv_store
from .logs import configure_logging
from .startup import active_configuration

logger = logging.getLogger(__name__)

PURGE_SECONDS = 60


async def _purge_cvs() -> None:
    while True:
        await asyncio.sleep(PURGE_SECONDS)
        cv_store.purge()


def create_app() -> FastAPI:

    log_level = get_log_settings().log_level
    configure_logging(log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # here and not in create_app, so that importing needs no API keys
        config = active_configuration()
        logger.info(
            "application started", extra={"log_level": log_level, "config": config}
        )
        purge = asyncio.create_task(_purge_cvs())
        yield
        purge.cancel()
        logger.info("application stopped")

    # /docs stays on everywhere, production included: the source is public in the
    # repository, so hiding the schema would protect nothing (BE-011)
    app = FastAPI(
        title=API_TITLE,
        version=__version__,
        description=API_DESCRIPTION,
        contact={"name": "Job Assistant maintainers"},
        openapi_tags=TAGS,
        lifespan=lifespan,
    )
    app.state.started_at = time.monotonic()

    register_error_handlers(app)

    # added before CORS, so that 413 and 429 responses carry CORS headers
    limits = get_limit_settings()
    app.add_middleware(
        BodySizeLimitMiddleware,
        max_bytes=limits.max_body_bytes,
        path_limits={CV_UPLOAD_PATH: MAX_UPLOAD_BODY_BYTES},
    )
    # added after the size limit, so it runs first: no body is read over the limit
    app.add_middleware(
        RateLimitMiddleware,
        per_minute=limits.rate_limit_per_minute,
        per_day=limits.rate_limit_per_day,
        ip_per_minute=limits.ip_rate_limit_per_minute,
        ip_per_day=limits.ip_rate_limit_per_day,
        session_per_minute=limits.session_rate_limit_per_minute,
        session_per_day=limits.session_rate_limit_per_day,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_cors_settings().allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=[
            "Authorization",
            "Content-Type",
            REQUEST_ID_HEADER,
            LICENSE_HEADER,
            INSTALL_HEADER,
        ],
        expose_headers=["Retry-After", REQUEST_ID_HEADER],
    )

    # added after CORS, so it also covers preflight responses
    app.add_middleware(SecurityHeadersMiddleware)
    # added last, so every response and log line has the request id
    app.add_middleware(RequestIdMiddleware)

    for router in (analyze_router, tailor_router, cover_letter_router):
        app.include_router(
            router, prefix=API_V1_PREFIX + JOBS_PREFIX, tags=[ANALYSIS_TAG]
        )
        # the extension's paths, deprecated but kept for one release
        app.include_router(
            router, prefix=JOBS_PREFIX, tags=[ANALYSIS_TAG], deprecated=True
        )
    app.include_router(cv_router, prefix=CV_UPLOAD_PATH, tags=[CV_TAG])
    app.include_router(job_url_router, prefix=API_V1_PREFIX, tags=[ANALYSIS_TAG])
    app.include_router(plan_router, prefix=API_V1_PREFIX, tags=[PLAN_TAG])
    app.include_router(session_router, prefix=SESSION_PATH, tags=[SESSION_TAG])
    app.include_router(health_router, tags=[SERVICE_TAG])
    app.include_router(stats_router, tags=[SERVICE_TAG])

    return app


app = create_app()
