"""GET /api/v1/plan, and the dependency that says what a caller is entitled to."""

from datetime import date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, Request, Response
from pydantic import BaseModel

from ...clients.polar_client import check_license
from ...config import get_billing_settings
from ...services.plans import (
    FEATURES,
    Access,
    Feature,
    allowance,
    find_access,
    next_reset,
    pass_uses,
    period,
)
from ..auth import require_caller
from ..openapi import PLAN_RESPONSES

router = APIRouter()

LICENSE_HEADER = "X-License-Key"
INSTALL_HEADER = "X-Install-Id"


def get_license_check():
    return check_license


def get_access(
    request: Request,
    caller: str = Depends(require_caller),
    ask_license=Depends(get_license_check),
    license_key: Annotated[
        str, Header(alias=LICENSE_HEADER, description="The key of a paid pass")
    ] = "",
    install_id: Annotated[
        str,
        Header(
            alias=INSTALL_HEADER,
            description="A random UUID the client keeps, to count free analyses",
        ),
    ] = "",
) -> Access:
    ip = request.client.host if request.client else "unknown"
    return find_access(ask_license, caller, ip, license_key, install_id)


class Allowance(BaseModel):
    remaining: int
    limit: int
    # a calendar week from Monday, or a calendar month (UTC)
    period: Literal["week", "month"]
    resets_on: date


class PlanResponse(BaseModel):
    plan: Literal["unlimited", "free", "pro"]
    # whether the license key sent with the request is accepted
    license: Literal["none", "valid", "invalid"]
    pass_ends: datetime | None = None
    # uses per period; empty when unlimited
    allowances: dict[Feature, Allowance] = {}
    checkout_url: str | None = None
    price: str | None = None
    # what a pass gives: uses of each feature per month
    pass_uses: dict[Feature, int] = {}


@router.get(
    "/plan",
    response_model=PlanResponse,
    responses=PLAN_RESPONSES,
    summary="What this caller can still use",
    description=(
        "`unlimited` when the server does not charge. Otherwise `free`, or `pro` with "
        f"the key of a paid pass in `{LICENSE_HEADER}`. Send the same `{LICENSE_HEADER}` "
        f"and `{INSTALL_HEADER}` headers here and with the paid requests."
    ),
)
def get_plan(response: Response, access: Access = Depends(get_access)):
    response.headers["Cache-Control"] = "no-store"
    if access.plan == "unlimited":
        return PlanResponse(plan=access.plan, license=access.license)
    settings = get_billing_settings()
    allowances = {}
    for feature in FEATURES:
        remaining, limit = allowance(access, feature)
        allowances[feature] = Allowance(
            remaining=remaining,
            limit=limit,
            period=period(access.plan, feature),
            resets_on=next_reset(access.plan, feature),
        )
    return PlanResponse(
        plan=access.plan,
        license=access.license,
        pass_ends=access.pass_ends,
        allowances=allowances,
        checkout_url=settings.checkout_url,
        price=settings.pro_price or None,
        pass_uses=pass_uses(),
    )
