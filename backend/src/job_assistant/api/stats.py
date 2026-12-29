"""GET /stats: today's requests, tokens and estimated cost. Needs STATS_TOKEN."""

import secrets

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel

from ..budget import budget
from ..config import get_limit_settings

router = APIRouter()


class StatsResponse(BaseModel):
    date: str
    requests: int
    errors: int
    error_rate: float
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    estimated_cost_usd: float
    daily_token_budget: int


@router.get(
    "/stats",
    response_model=StatsResponse,
    summary="Usage of the current UTC day",
    description=(
        "Needs `Authorization: Bearer <STATS_TOKEN>`; answers 404 while no token "
        "is configured. `requests` and `errors` count `POST /jobs/`, `POST /jobs/tailor` "
        "and `POST /jobs/cover-letter`. The cost is an "
        "estimate from the configured prices. The counts are held in memory by one "
        "process: they are lost on restart and reset at midnight UTC."
    ),
)
def get_stats(authorization: str = Header(default="")):
    settings = get_limit_settings()
    token = settings.stats_token.get_secret_value() if settings.stats_token else ""
    if not token:
        raise HTTPException(404, "Not Found")
    scheme, _, given = authorization.partition(" ")
    # compared as bytes: compare_digest refuses non-ASCII strings
    if scheme.lower() != "bearer" or not secrets.compare_digest(
        given.encode(), token.encode()
    ):
        raise HTTPException(401, "Unauthorized", {"WWW-Authenticate": "Bearer"})

    today = budget.snapshot()
    cost = (
        today["prompt_tokens"] * settings.deepseek_input_price_per_million
        + today["completion_tokens"] * settings.deepseek_output_price_per_million
    ) / 1_000_000
    return StatsResponse(
        **today,
        error_rate=today["errors"] / today["requests"] if today["requests"] else 0,
        estimated_cost_usd=round(cost, 6),
        daily_token_budget=settings.daily_token_budget,
    )
