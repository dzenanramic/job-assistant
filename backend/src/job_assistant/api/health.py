"""GET /health: liveness and configuration status, without calling any provider."""

import time
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict

from .. import __version__
from ..config import get_configured_providers

router = APIRouter()


class Dependencies(BaseModel):
    deepseek: bool
    typesafe: bool


class HealthResponse(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "status": "ok",
                    "version": __version__,
                    "uptime_seconds": 3600,
                    "configured": {"deepseek": True, "typesafe": True},
                }
            ]
        }
    )

    status: Literal["ok", "degraded"]
    version: str
    uptime_seconds: int
    configured: Dependencies


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Check that the server is up",
    description=(
        "Always answers 200 while the server runs. `status` is `degraded` when a "
        "provider API key is missing. `configured` says only that a key is set, not "
        "that it works: no provider is called, so the check costs nothing."
    ),
)
def get_health(request: Request):
    configured = get_configured_providers()
    return HealthResponse(
        status="ok" if all(configured.values()) else "degraded",
        version=__version__,
        uptime_seconds=int(time.monotonic() - request.app.state.started_at),
        configured=Dependencies(**configured),
    )
