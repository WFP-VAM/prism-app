"""FastAPI API for geospatial utils."""

import functools
import json
import logging
import os
import re
import secrets
from datetime import date
from typing import Annotated, Any, Optional
from urllib.parse import ParseResult, urlencode, urlparse, urlunparse

import httpx
import rasterio  # type: ignore
from fastapi import (
    BackgroundTasks,
    Depends,
    FastAPI,
    Form,
    HTTPException,
    Path,
    Query,
    Request,
    Response,
)
from fastapi.responses import (
    FileResponse,
    HTMLResponse,
    JSONResponse,
    RedirectResponse,
    StreamingResponse,
)
from prism_app import alert_signup
from prism_app.aa_alerts.latest_sent import DEFAULT_LIMIT as AA_ALERTS_DEFAULT_LIMIT
from prism_app.aa_alerts.latest_sent import MAX_LIMIT as AA_ALERTS_MAX_LIMIT
from prism_app.aa_alerts.latest_sent import SentAAAlert, list_latest_sent_aa_alerts
from prism_app.aa_drought.published_datasets import get_served_aa_drought_csv
from prism_app.admin import register_alerts_admin_views
from prism_app.admin_map_export import PrismAdmin, register_map_export_admin_views
from prism_app.auth import auth_oidc
from prism_app.auth.access_pages import access_not_configured_response
from prism_app.auth.admin_oidc_auth import PrismAdminAuthProvider
from prism_app.auth.admin_settings import get_admin_auth_settings
from prism_app.auth.deps import require_permissions, require_prism_session
from prism_app.auth.origins import CSRFOriginMiddleware, TieredCORSMiddleware
from prism_app.auth.permission_codes import ADMIN_ACCESS
from prism_app.auth.permission_scopes import PermissionScopes, scopes_for_api
from prism_app.auth_legacy import optional_validate_user, validate_user
from prism_app.caching import FilePath, cache_file, cache_geojson
from prism_app.dashboard.published_dashboards import (
    merge_published_dashboard_rows_for_country,
)
from prism_app.database.alert_model import AlchemyEncoder, AlertModel
from prism_app.database.anticipatory_action_alerts_model import (
    AnticipatoryActionAlertType,
)
from prism_app.database.database import DB_URI, AlertsDataBase
from prism_app.database.kobo_user_model import KoboUser
from prism_app.database.user_model import User
from prism_app.export_jobs import router as export_map_jobs_router
from prism_app.export_maps import export_maps
from prism_app.export_schedules import router as export_map_schedules_router
from prism_app.googleflood import (
    get_google_flood_dates,
    get_google_floods_gauge_forecast,
    get_google_floods_gauges,
    get_google_floods_inundations,
)
from prism_app.hdc import get_hdc_stats
from prism_app.kobo import get_form_dates, get_form_responses, parse_datetime_params
from prism_app.models import AcledRequest, MapExportRequestModel, RasterGeotiffModel
from prism_app.report import download_report
from prism_app.timer import timed
from prism_app.utils import extract_dates_from_urls
from prism_app.validation import validate_intersect_parameter
from prism_app.version import build_version
from prism_app.zonal_stats import (
    DEFAULT_STATS,
    GroupBy,
    calculate_stats,
    get_wfs_response,
)
from pydantic import EmailStr, HttpUrl, ValidationError
from requests import get
from sqlalchemy import create_engine
from starlette.background import BackgroundTask
from starlette.middleware.sessions import SessionMiddleware
from starlette_admin.contrib.sqla import Admin

from .geotiff_from_stac_api import get_geotiff
from .models import AlertsModel, StatsModel
from .presigned_cog_url import get_presigned_cog_urls

logging.basicConfig(
    format="%(asctime)s %(levelname)-8s %(message)s",
    level=logging.DEBUG,
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger(__name__)

# silence boto3 logging to avoid spamming the logs
logging.getLogger("botocore").setLevel(logging.WARNING)

app = FastAPI(
    title="PRISM Geospatial API by WFP",
    description="A geospatial API enabling aggregation and intersection calculations "
    "between rasters and polygons.",
)

_admin_session_settings = get_admin_auth_settings()

# Credentialed CORS only for trusted PRISM frontends; anonymous CORS for the rest
# (public endpoints such as /stats). See prism_app/auth/origins.py.
app.add_middleware(
    TieredCORSMiddleware,
    session_cookie_name=_admin_session_settings.session_cookie_name,
)

app.add_middleware(
    SessionMiddleware,
    secret_key=_admin_session_settings.session_secret,
    session_cookie=_admin_session_settings.session_cookie_name,
    max_age=_admin_session_settings.session_ttl_seconds,
    path="/",
    same_site=_admin_session_settings.session_cookie_samesite,  # type: ignore[arg-type]
    https_only=_admin_session_settings.session_cookie_secure,
)
# The session cookie is SameSite=None: refuse cookie-carrying writes from other sites.
app.add_middleware(
    CSRFOriginMiddleware,
    session_cookie_name=_admin_session_settings.session_cookie_name,
)
app.include_router(export_map_jobs_router)
app.include_router(export_map_schedules_router)

admin_engine = create_engine(DB_URI)
app.state.admin_engine = admin_engine

app.include_router(auth_oidc.router)


@app.get("/access-not-configured")
def access_not_configured_page():
    """Allowlisted page for signed-in users with no ``user_permissions`` rows."""
    settings = get_admin_auth_settings()
    return access_not_configured_response(settings.access_support_email)


_AdminSession = Annotated[
    tuple[User, set[str], PermissionScopes],
    Depends(require_permissions(ADMIN_ACCESS)),
]

_AnySession = Annotated[
    tuple[User, set[str], PermissionScopes],
    Depends(require_prism_session),
]


@app.get("/whoami")
def whoami(prism: _AnySession):
    """Return current user identity and permissions (any authenticated user)."""
    user, codes, scopes = prism
    return {
        "user_id": str(user.id),
        "auth_provider": user.auth_provider,
        "ciam_sub": user.ciam_sub,
        "email": user.email,
        "permissions": sorted(codes),
        "permission_scopes": scopes_for_api(scopes),
    }


admin_auth_settings = get_admin_auth_settings()
admin = PrismAdmin(
    admin_engine,
    title="PRISM Admin",
    base_url="/admin",
    auth_provider=PrismAdminAuthProvider(admin_engine, admin_auth_settings),
)
register_alerts_admin_views(admin)
register_map_export_admin_views(admin)
admin.mount_to(app)

alert_db = AlertsDataBase()


@app.get("/")
def healthcheck() -> str:
    """Verify that the server is healthy."""
    return "All good!"


@app.get("/version")
def version() -> dict[str, str | None]:
    """Git SHA baked into the image, plus the branch name when deploy was not detached."""
    return build_version()


@app.get(
    "/dashboards",
    responses={503: {"description": "Dashboard database unavailable"}},
    summary="Published dashboard configs (country-scoped)",
)
def get_published_dashboards(
    country: str = Query(
        ...,
        min_length=1,
        description="Country key (frontend configMap key)",
    ),
    include_staging: bool = Query(
        False,
        description="Include status=staging rows (for staging frontends)",
    ),
) -> list[Any]:
    """Return merged dashboard rows for the served ``dashboard`` rows in this country.

    The response is a single JSON array, the same top-level shape as the static
    ``dashboards.json`` consumed by PRISM. ``published`` rows are always
    included; ``staging`` rows are included only when ``include_staging`` is set.
    Drafts and archived rows are never included.
    """
    if not alert_db.active or alert_db.engine is None:
        raise HTTPException(
            status_code=503, detail="Dashboard data is temporarily unavailable"
        )
    return merge_published_dashboard_rows_for_country(
        alert_db.engine, country, include_staging=include_staging
    )


@app.get(
    "/aa/drought/{country}.csv",
    responses={
        307: {"description": "No DB dataset; redirect to the configured fallback URL"},
        404: {"description": "No served dataset and no fallback provided"},
        503: {"description": "AA drought database unavailable"},
    },
    summary="Served AA drought CSV (country-scoped)",
)
def get_aa_drought_csv(
    country: str = Path(..., min_length=1, description="AA drought country key"),
    include_staging: bool = Query(
        False,
        description="Serve the staging dataset if one exists (for staging frontends)",
    ),
    fallback: Optional[str] = Query(
        None,
        description=(
            "URL to redirect to when no dataset is stored for this country "
            "(typically the country's existing CDN CSV URL)."
        ),
    ),
) -> Response:
    """Return the raw CSV served for ``country`` from Postgres.

    When no served dataset exists, redirect to ``fallback`` if provided (so the
    frontend transparently falls back to the legacy CDN URL), otherwise 404.
    ``published`` is always served; ``staging`` only when ``include_staging``.
    """
    if not alert_db.active or alert_db.engine is None:
        raise HTTPException(
            status_code=503, detail="AA drought data is temporarily unavailable"
        )
    csv_text = get_served_aa_drought_csv(
        alert_db.engine, country, include_staging=include_staging
    )
    if csv_text is None:
        if fallback:
            return RedirectResponse(url=fallback, status_code=307)
        raise HTTPException(
            status_code=404, detail=f"No AA drought dataset for '{country}'"
        )
    return Response(
        content=csv_text,
        media_type="text/csv",
        headers={"Cache-Control": "public, max-age=300"},
    )


@app.get(
    "/aa/alerts/latest",
    response_model=list[SentAAAlert],
    responses={
        401: {"description": "Not authenticated"},
        403: {"description": "Missing prism.admin.access permission"},
        503: {"description": "Alerts database unavailable"},
    },
    summary="Latest sent AA alerts (admin only)",
)
def get_latest_sent_aa_alerts(
    _prism: _AdminSession,
    limit: int = Query(
        AA_ALERTS_DEFAULT_LIMIT,
        ge=1,
        le=AA_ALERTS_MAX_LIMIT,
        description="Maximum number of alerts to return",
    ),
    type: Optional[AnticipatoryActionAlertType] = Query(
        None, description="Only return alerts of this hazard type"
    ),
    country: Optional[str] = Query(
        None, min_length=1, description="Only return alerts for this country"
    ),
) -> list[SentAAAlert]:
    """Return the most recently sent anticipatory action alerts, newest first.

    Each item has the send date, the alert info (country, hazard type, PRISM
    link and last processed states) and the number of contacts it was sent to.
    Recipient email addresses are never returned.
    """
    if not alert_db.active or alert_db.engine is None:
        raise HTTPException(
            status_code=503, detail="Alerts data is temporarily unavailable"
        )
    return list_latest_sent_aa_alerts(
        alert_db.engine, limit=limit, alert_type=type, country=country
    )


@timed
@functools.lru_cache(maxsize=128)
def _calculate_stats(
    zones_filepath: FilePath,
    geotiff: FilePath,
    stats,
    prefix: str,
    group_by: GroupBy,
    geojson_out,
    # passed as hashable frozenset for caching
    wfs_response: Optional[frozenset],
    intersect_comparison,
    mask_geotiff,
    mask_calc_expr: Optional[str] = None,
    filter_by: Optional[tuple[str, str]] = None,
    admin_level: Optional[int] = None,
    simplify_tolerance: Optional[float] = None,
    iso3_filter: Optional[str] = None,
):
    """Calculate stats."""
    return calculate_stats(
        zones_filepath,
        geotiff,
        stats=stats,
        prefix=prefix,
        group_by=group_by,
        geojson_out=geojson_out,
        wfs_response=dict(wfs_response) if wfs_response is not None else None,
        intersect_comparison=intersect_comparison,
        mask_geotiff=mask_geotiff,
        mask_calc_expr=mask_calc_expr,
        filter_by=filter_by,
        admin_level=admin_level,
        simplify_tolerance=simplify_tolerance,
        iso3_filter=iso3_filter,
    )


@timed
@app.post("/stats", responses={500: {"description": "Internal server error"}})
def stats(stats_model: StatsModel) -> list[dict[str, Any]]:
    """Return zonal statistics."""
    # Accept data as json or form.
    logger.debug("New stats request:")
    logger.debug(stats_model)
    geotiff_url = stats_model.geotiff_url
    zones_url = stats_model.zones_url
    zones_geojson = stats_model.zones
    geojson_out = stats_model.geojson_out
    intersect_comparison_string = stats_model.intersect_comparison
    mask_geotiff_url = stats_model.mask_url
    mask_calc_expr = stats_model.mask_calc_expr
    simplify_tolerance = stats_model.simplify_tolerance
    iso3_filter = stats_model.iso3_filter

    filter_by = None
    # Tuple transformation fixes unhashable type error caused by timed decorator.
    if stats_model.filter_by is not None:
        filter_by = (stats_model.filter_by.key, str(stats_model.filter_by.value))

    group_by = stats_model.group_by
    wfs_params = stats_model.wfs_params

    geotiff = cache_file(prefix="raster", url=geotiff_url, extension="tif")
    mask_geotiff: FilePath = None
    if mask_geotiff_url:
        mask_geotiff = cache_file(
            prefix="raster", url=mask_geotiff_url, extension="tif"
        )

    zones: FilePath
    if zones_geojson is not None:
        zones = cache_geojson(prefix="zones_geojson", geojson=zones_geojson)
    elif zones_url.endswith(".parquet"):
        zones = zones_url
    else:
        zones = cache_file(
            prefix="zones",
            url=zones_url,
            extension="json",
        )

    wfs_response = None
    if wfs_params is not None:
        wfs_response = get_wfs_response(wfs_params)

    intersect_comparison_tuple = None
    if intersect_comparison_string is not None:
        intersect_comparison_tuple = validate_intersect_parameter(
            intersect_comparison_string
        )

    features = _calculate_stats(
        zones,
        geotiff,
        stats=" ".join(DEFAULT_STATS),
        prefix="stats_",
        group_by=group_by,
        geojson_out=geojson_out,
        wfs_response=(
            frozenset(wfs_response.items()) if wfs_response is not None else None
        ),
        intersect_comparison=intersect_comparison_tuple,
        mask_geotiff=mask_geotiff,
        mask_calc_expr=mask_calc_expr,
        filter_by=filter_by,
        admin_level=stats_model.admin_level,
        simplify_tolerance=simplify_tolerance,
        iso3_filter=iso3_filter,
    )

    return features


@app.get("/report")
async def get_report(
    url: str, language: str, exposureLayerId: str, country: str
) -> FileResponse:
    tmp_file_path: str = await download_report(url, exposureLayerId, country, language)
    return FileResponse(path=tmp_file_path, filename=os.path.basename(tmp_file_path))


@app.get("/acled")
def get_acled_incidents(
    iso: int,
    limit: int,
    fields: Optional[str] = None,
    event_date: Optional[date] = None,
):
    acled_url = "https://api.acleddata.com/acled/read"

    try:
        params = AcledRequest(
            iso=iso,
            limit=limit,
            fields=fields,
            event_date=event_date,
        )
    except ValidationError as error:
        raise HTTPException(status_code=422, detail=str(error))

    # Make a new request to acled api including the credentials.
    response = get(acled_url, params=params.model_dump(mode="json"))
    response.raise_for_status()

    return Response(content=response.content)


@app.get("/hdc")
def wrap_get_hdc_stats(
    level: str, id_code: str, coverage: str, vam: str, start: str, end: str
):
    return JSONResponse(
        content=get_hdc_stats(
            level=level,
            id_code=id_code,
            coverage=coverage,
            vam=vam,
            start=start,
            end=end,
        )
    )


@app.get("/kobo/dates")
def get_kobo_form_dates(
    response: Response,
    koboUrl: HttpUrl,
    formId: str,
    datetimeField: str,
    filters: Optional[str] = None,
    allDates: bool = Query(
        default=False,
        description="If True, return all dates regardless of user province access",
    ),
    user_info: Annotated[Optional[KoboUser], Depends(optional_validate_user)] = None,
):
    """Get all form response dates. By default, filters by user's province access if available."""
    # Return empty list if no user/auth provided
    if user_info is None:
        logger.warning("No user/auth provided, returning empty list")
        return []

    # cache responses for 24h as they're unlikely to change
    response.headers["Cache-Control"] = "max-age=86400"

    # Extract province access information if user is authenticated and allDates flag is False
    province = None
    access = getattr(user_info, "access", None) if user_info else None
    if not allDates and access and isinstance(access, dict):
        province = access.get("province", None)

    return get_form_dates(koboUrl, formId, datetimeField, filters, province)


@app.get("/kobo/forms")
def get_kobo_forms(
    formId: str,
    datetimeField: str,
    koboUrl: HttpUrl,
    user_info: Annotated[KoboUser, Depends(validate_user)],
    geomField: Optional[str] = None,
    filters: Optional[str] = None,
    beginDateTime=Query(default="2000-01-01"),
    endDateTime: Optional[str] = None,
) -> list[dict]:
    """Get all form responses."""
    begin_datetime, end_datetime = parse_datetime_params(beginDateTime, endDateTime)

    if begin_datetime > end_datetime:
        raise HTTPException(
            status_code=400, detail="beginDateTime value must be lower than endDateTime"
        )

    # Extract province access information
    province = (user_info.access or {}).get("province", None)

    form_responses = get_form_responses(
        begin_datetime,
        end_datetime,
        formId,
        datetimeField,
        geomField,
        filters,
        koboUrl,
        province,
    )

    return form_responses


@app.post("/alerts", status_code=202)
def post_alerts(
    alerts_model: AlertsModel, request: Request, background_tasks: BackgroundTasks
):
    """Request a threshold alert. It starts once the recipient confirms by email."""
    if not alert_db.active:
        raise HTTPException(status_code=503, detail="Alerts are not available.")
    if not alert_signup.ip_limiter.allow(alert_signup.client_ip(request)):
        raise HTTPException(
            status_code=429, detail="Too many alert requests. Try again later."
        )
    email = str(alerts_model.email)
    pending, active = alert_db.count_for_email(
        email, pending_since=alert_signup.pending_since()
    )
    if pending >= alert_signup.MAX_PENDING_PER_EMAIL_PER_DAY:
        raise HTTPException(
            status_code=429,
            detail="Too many unconfirmed alerts for this email. Check your inbox.",
        )
    if active >= alert_signup.MAX_ACTIVE_PER_EMAIL:
        raise HTTPException(
            status_code=429, detail="This email already has the maximum of alerts."
        )

    data = alerts_model.model_dump(mode="json")
    for key in ("min", "max"):
        if data.get(key) is not None:
            data[key] = int(data[key])
    alert = AlertModel(**data, active=False, confirmed_at=None)
    alert_db.write(alert)
    background_tasks.add_task(
        alert_signup.send_confirmation_email, alert.email, alert.token
    )
    return JSONResponse(
        content={
            "status": "pending_confirmation",
            "detail": "Check your email to confirm the alert.",
        },
        status_code=202,
    )


@app.get("/alerts/confirm", response_class=HTMLResponse)
def confirm_alert_page(token: str = ""):
    """Landing page of the confirmation link. Never changes state on GET."""
    alert = alert_db.read_by_token(token) if alert_db.active else None
    if alert is None:
        return alert_signup.invalid_link_page()
    if alert.confirmed_at is not None:
        return alert_signup.message_page(
            "Alert already confirmed", "This alert is already confirmed."
        )
    if alert_signup.is_confirmation_expired(alert.created_at):
        return alert_signup.invalid_link_page()
    return alert_signup.form_page(
        "Confirm your PRISM alert",
        "Press Confirm to start receiving PRISM threshold alert emails at this address.",
        action="/alerts/confirm",
        token=token,
        button="Confirm",
    )


@app.post("/alerts/confirm", response_class=HTMLResponse)
def confirm_alert(token: Annotated[str, Form()] = ""):
    alert = alert_db.read_by_token(token) if alert_db.active else None
    if alert is None:
        return alert_signup.invalid_link_page()
    if alert.confirmed_at is not None:
        return alert_signup.message_page(
            "Alert already confirmed", "This alert is already confirmed."
        )
    if alert_signup.is_confirmation_expired(alert.created_at):
        return alert_signup.invalid_link_page()
    if not alert_db.confirm(alert):
        raise HTTPException(status_code=500, detail="Failed to confirm alert")
    return alert_signup.message_page(
        "Alert confirmed",
        "You will get an email when the data crosses your thresholds. "
        "Each email has a link to unsubscribe.",
    )


@app.get("/alerts/unsubscribe", response_class=HTMLResponse)
def unsubscribe_alert_page(token: str = ""):
    alert = alert_db.read_by_token(token) if alert_db.active else None
    if alert is None:
        return alert_signup.invalid_link_page()
    if not alert.active:
        return alert_signup.message_page(
            "Already unsubscribed", "This alert is not active."
        )
    return alert_signup.form_page(
        "Unsubscribe from this PRISM alert",
        "Press Unsubscribe to stop emails for this alert.",
        action="/alerts/unsubscribe",
        token=token,
        button="Unsubscribe",
    )


@app.post("/alerts/unsubscribe", response_class=HTMLResponse)
def unsubscribe_alert(token: Annotated[str, Form()] = ""):
    alert = alert_db.read_by_token(token) if alert_db.active else None
    if alert is None:
        return alert_signup.invalid_link_page()
    if alert.active and not alert_db.deactivate(alert):
        raise HTTPException(status_code=500, detail="Failed to deactivate alert")
    return alert_signup.message_page(
        "Unsubscribed", "You will not get more emails for this alert."
    )


@app.get(
    "/alerts/{id}",
    responses={
        403: {"description": "Access denied."},
        404: {"description": "No alert was found with the given id"},
    },
)
def alert_by_id(
    id: int = Path(description="The ID of the alert (an integer)"),
    token: Optional[str] = None,
    email: Optional[EmailStr] = None,
    deactivate: Optional[bool] = None,
) -> Response:
    """Read an alert with its token.

    ``?email=…&deactivate=true`` still works so that unsubscribe links in emails
    sent before tokens existed keep working.
    """
    alert = alert_db.readone(id)
    if alert is None:
        raise HTTPException(status_code=404, detail=f"No alert was found with id {id}")

    if token is not None:
        if not secrets.compare_digest(token, alert.token or ""):
            raise HTTPException(status_code=403, detail="Access denied.")
    elif email is not None and deactivate:
        if email.lower() != alert.email.lower():
            raise HTTPException(status_code=403, detail="Access denied.")
    else:
        raise HTTPException(status_code=403, detail="Access denied.")

    if deactivate:
        if not alert_db.deactivate(alert):
            raise HTTPException(status_code=500, detail="Failed to deactivate alert")
        return JSONResponse(content="Alert successfully deactivated.", status_code=200)

    # Encode with AlchemyEncoder, then pass a dict so JSONResponse does not re-encode a string
    # as a top-level JSON string (which would make clients get str instead of object from .json()).
    content = json.loads(json.dumps(alert, cls=AlchemyEncoder))
    content.pop("token", None)
    return JSONResponse(content=content)


@timed
@app.get("/demo", responses={400: {"description": "Invalid intersect_comparison"}})
def stats_demo(
    geojson_out: bool = False,
    group_by: Optional[GroupBy] = None,
    intersect_comparison: Optional[str] = None,
):
    """Return examples of zonal statistics (Mozambique CHIRPS dekad + admin zones)."""
    # The GET endpoint is used for demo purposes only
    geotiff_url = urlunparse(
        ParseResult(
            scheme="https",
            netloc="api.earthobservation.vam.wfp.org",
            path="/ows/wcs",
            params="",
            query=urlencode(
                [
                    ("service", "WCS"),
                    ("version", "2.0.1"),
                    ("request", "GetCoverage"),
                    ("coverageId", "rfh_dekad"),
                    ("format", "image/geotiff"),
                    ("subset", "Long(31,40)"),
                    ("subset", "Lat(-25,-11)"),
                    ("subset", 'time("2020-03-01T00:00:00.000Z")'),
                ]
            ),
            fragment="",
        )
    )

    zones_url = urlunparse(
        ParseResult(
            scheme="https",
            netloc="prism-admin-boundaries.s3.us-east-2.amazonaws.com",
            path="moz_admin_boundaries.json",
            params="",
            query="",
            fragment="",
        )
    )

    geotiff = cache_file(prefix="raster_test", url=geotiff_url, extension="tif")

    zones_filepath = cache_file(prefix="zones_test", url=zones_url)

    intersect_comparison_tuple = None
    if intersect_comparison is not None:
        intersect_comparison_tuple = validate_intersect_parameter(intersect_comparison)

    features = _calculate_stats(
        zones_filepath,
        geotiff,
        stats=" ".join(DEFAULT_STATS),
        prefix="stats_",
        group_by=group_by,
        geojson_out=geojson_out,
        wfs_response=None,
        intersect_comparison=intersect_comparison_tuple,
        mask_geotiff=None,
    )

    # TODO - Properly encode before returning. Non-ASCII admin names may appear as hex.
    return features


@app.post("/raster_geotiff", responses={500: {"description": "Internal server error"}})
def post_raster_geotiff(raster_geotiff: RasterGeotiffModel):
    """Get the geotiff of a raster"""
    collection = raster_geotiff.collection
    bbox = (
        raster_geotiff.long_min,
        raster_geotiff.lat_min,
        raster_geotiff.long_max,
        raster_geotiff.lat_max,
    )
    date_value = raster_geotiff.date
    band = raster_geotiff.band
    presigned_download_url = get_geotiff(
        collection,
        bbox,
        date_value,
        band,
        filename_override=raster_geotiff.filename_override,
    )

    return JSONResponse(
        content={"download_url": presigned_download_url}, status_code=200
    )


# COG POC endpoints (/cog_presigned_url, /cog_proxy; see docs/cog-layers.md).
# Disabled by default: when the flag is unset they 404 before any logic runs and
# are hidden from the schema. Set COG_ENDPOINTS_ENABLED truthy to re-enable.
COG_ENDPOINTS_ENABLED = os.getenv("COG_ENDPOINTS_ENABLED", "").strip().lower() == "true"


def require_cog_poc_enabled() -> None:
    """Gate the COG POC endpoints.

    Raises 404 (matching FastAPI's default "Not Found" response for unknown
    paths) when ``COG_ENDPOINTS_ENABLED`` is unset, so the POC endpoints stay
    disabled in production while the code remains in place. Tests re-enable the
    endpoints via ``app.dependency_overrides``.
    """
    if not COG_ENDPOINTS_ENABLED:
        raise HTTPException(status_code=404, detail="Not Found")


@app.get(
    "/cog_presigned_url",
    dependencies=[Depends(require_cog_poc_enabled)],
    include_in_schema=COG_ENDPOINTS_ENABLED,
    responses={
        404: {"description": "Collection or asset not found in STAC catalog"},
        500: {"description": "Internal server error"},
    },
)
def get_cog_presigned_url(
    collection: str = Query(..., description="STAC collection ID"),
    date: Optional[str] = Query(
        None, description="ISO-8601 date string for temporal filtering"
    ),
    band: Optional[str] = Query(
        None, description="Asset key / band name within the STAC item"
    ),
    bbox: Optional[str] = Query(
        None,
        description=(
            "WGS84 bounding box as comma-separated minLon,minLat,maxLon,maxLat. "
            "Used to spatially filter tiled collections to a deployment region."
        ),
    ),
):
    """Return short-lived pre-signed S3 URLs for COG assets in a collection.

    For tiled collections (e.g. MODIS sinusoidal grid) a single date may
    return many items, one per spatial tile.  Each matching item gets its
    own presigned URL.

    The URLs are valid for 5 minutes and support HTTP byte-range requests,
    enabling efficient browser-side COG streaming without downloading full
    files.
    """
    bbox_tuple = None
    if bbox:
        try:
            parts = [float(x.strip()) for x in bbox.split(",")]
            if len(parts) != 4:
                raise ValueError("bbox must have exactly 4 values")
            bbox_tuple = tuple(parts)
        except (ValueError, TypeError) as e:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid bbox parameter: {e}",
            )
    urls = get_presigned_cog_urls(collection, date, band, bbox_tuple)
    return JSONResponse(content={"urls": urls}, status_code=200)


# TODO(cog-cors): POC-only. Remove /cog_proxy once HDC/STAC S3 buckets allow
# browser GET + Range from PRISM origins (see docs/cog-layers.md).

# Allowlist of S3 hostname patterns that the proxy is permitted to fetch.
# Presigned S3 URLs use virtual-hosted style: <bucket>.s3[.<region>].amazonaws.com
_S3_HOST_RE = re.compile(
    r"^[a-z0-9._-]+\.s3(?:\.[a-z0-9-]+)?\.amazonaws\.com$", re.IGNORECASE
)

# Headers forwarded from S3 to the client.
_FORWARD_HEADERS = {
    "Content-Type",
    "Content-Length",
    "Content-Range",
    "Accept-Ranges",
    "ETag",
    "Last-Modified",
}


@app.get(
    "/cog_proxy",
    dependencies=[Depends(require_cog_poc_enabled)],
    include_in_schema=COG_ENDPOINTS_ENABLED,
    responses={
        400: {"description": "URL is missing or not an allowed S3 host"},
        502: {"description": "Upstream S3 request failed"},
    },
)
async def cog_proxy(
    url: str = Query(..., description="Presigned S3 URL to proxy"),
    request: Request = None,
):
    """Proxy byte-range requests for COG assets to S3.

    The S3 buckets hosting WFP COG files do not include CORS headers, so the
    browser cannot fetch them directly.  This endpoint forwards the request
    (including any Range header) to S3 server-side and streams the response
    back with CORS headers added by FastAPI's CORSMiddleware.
    """
    parsed = urlparse(url)
    if parsed.scheme != "https" or not _S3_HOST_RE.match(parsed.netloc):
        raise HTTPException(
            status_code=400,
            detail=f"URL '{url}' is not an allowed https S3 endpoint.",
        )

    # Forward the Range header if present (COG tile readers use byte-ranges).
    upstream_headers = {}
    if request and "range" in request.headers:
        upstream_headers["Range"] = request.headers["range"]

    # follow_redirects=False so a 3xx from S3 cannot escape the allowlisted host
    # checked above.  send(stream=True) returns after the headers are read but
    # before the body is pulled, so large COGs are streamed rather than buffered.
    client = httpx.AsyncClient(follow_redirects=False, timeout=60.0)
    try:
        req = client.build_request("GET", url, headers=upstream_headers)
        upstream = await client.send(req, stream=True)
    except httpx.RequestError as exc:
        await client.aclose()
        logger.error("COG proxy upstream error: %s", exc)
        raise HTTPException(
            status_code=502, detail=f"Upstream S3 request failed: {exc}"
        ) from exc

    if upstream.status_code not in (200, 206):
        status_code = upstream.status_code
        await upstream.aclose()
        await client.aclose()
        raise HTTPException(
            status_code=502,
            detail=f"S3 returned {status_code}",
        )

    response_headers = {
        k: v for k, v in upstream.headers.items() if k.title() in _FORWARD_HEADERS
    }

    async def _close_upstream() -> None:
        await upstream.aclose()
        await client.aclose()

    return StreamingResponse(
        upstream.aiter_bytes(chunk_size=65536),
        status_code=upstream.status_code,
        headers=response_headers,
        media_type=upstream.headers.get("content-type", "image/tiff"),
        background=BackgroundTask(_close_upstream),
    )


@app.get("/google-floods/gauges/")
def get_google_floods_gauges_api(
    region_codes: list[str] = Query(...), run_sequentially: bool = Query(default=False)
):
    """
    Get the Google Floods gauges for a list of regions.

    Args:
        region_codes: List of region codes to fetch gauges for
        run_sequentially: If True, requests will be made one at a time. This is helpful
            for debugging but less performant than concurrent requests. Not recommended
            for production use.
    """
    if not region_codes:
        raise HTTPException(
            status_code=400,
            detail="At least one region code must be provided.",
        )
    for region_code in region_codes:
        if len(region_code) != 2:
            raise HTTPException(
                status_code=400,
                detail=f"Region code '{region_code}' must be exactly two characters (iso2).",
            )

    iso2_codes = [region_code.upper() for region_code in region_codes]
    return get_google_floods_gauges(iso2_codes, True, run_sequentially)


@app.get("/google-floods/dates/")
def get_google_floods_dates_api(
    region_codes: list[str] = Query(...), run_sequentially: bool = Query(default=False)
):
    """
    Get the Google Floods dates for a list of regions.

    Args:
        region_codes: List of region codes to fetch dates for
        run_sequentially: If True, requests will be made one at a time. This is helpful
            for debugging but less performant than concurrent requests. Not recommended
            for production use.
    """
    if not region_codes:
        raise HTTPException(
            status_code=400,
            detail="At least one region code must be provided.",
        )

    for region_code in region_codes:
        if len(region_code) != 2:
            raise HTTPException(
                status_code=400,
                detail=f"Region code '{region_code}' must be exactly two characters (iso2).",
            )

    iso2_codes = [region_code.upper() for region_code in region_codes]
    return get_google_flood_dates(iso2_codes, run_sequentially)


@app.get("/google-floods/gauges/forecasts")
def get_google_floods_gauge_forecast_api(
    gauge_ids: str = Query(..., description="Comma-separated list of gauge IDs"),
):
    """Get forecast data for a gauge or multiple gauges"""
    gauge_id_list = [id.strip() for id in gauge_ids.split(",")]
    if not gauge_id_list:
        raise HTTPException(
            status_code=400,
            detail="gauge_ids must be provided and contain at least one value.",
        )
    return get_google_floods_gauge_forecast(gauge_id_list)


@app.get("/google-floods/inundations")
def get_google_floods_inundations_api(
    region_codes: list[str] = Query(...), run_sequentially: bool = Query(default=False)
):
    """Get charts data

    Args:
        region_codes: List of region codes to fetch inundation data for
        run_sequentially: If True, requests will be made one at a time. This is helpful
            for debugging but less performant than concurrent requests. Not recommended
            for production use.
    """
    if not region_codes:
        raise HTTPException(
            status_code=400,
            detail="At least one region code must be provided.",
        )
    for region_code in region_codes:
        if len(region_code) != 2:
            raise HTTPException(
                status_code=400,
                detail=f"Region code '{region_code}' must be exactly two characters (iso2).",
            )

    iso2_codes = [region_code.upper() for region_code in region_codes]

    return get_google_floods_inundations(iso2_codes, run_sequentially)


@timed
@app.post(
    "/export-map",
    responses={
        400: {
            "description": "Bad request - malformed request body or invalid parameters"
        },
        500: {"description": "Internal server error"},
    },
)
async def export_maps_endpoint(export_request: MapExportRequestModel) -> Response:
    """
    Export maps for multiple dates using server-side rendering.

    Accepts a URL with map parameters and a list of dates, renders maps using
    Playwright, and returns either a merged PDF or ZIP archive of PNGs.
    """
    try:
        dates = extract_dates_from_urls(export_request.urls)
        file_bytes, content_type = await export_maps(
            urls=export_request.urls,
            viewport_width=export_request.viewportWidth,
            viewport_height=export_request.viewportHeight,
            format_type=export_request.format,
        )

        # Generate filename based on format and date range
        # TODO: get dates from URLs
        if export_request.format == "pdf":
            filename = f"maps_{dates[0]}_to_{dates[-1]}.pdf"
        else:
            filename = f"maps_{dates[0]}_to_{dates[-1]}.zip"

        return Response(
            content=file_bytes,
            media_type=content_type,
            headers={
                "Content-Disposition": f'attachment; filename="{filename}"',
            },
        )

    except ValueError as e:
        logger.error(f"Invalid export request: {e}")
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Error during map export: {e}", exc_info=True)
        raise HTTPException(
            status_code=500, detail="Internal server error during map export"
        )
