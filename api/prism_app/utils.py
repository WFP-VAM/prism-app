import logging
import os
from datetime import UTC, datetime
from urllib.parse import parse_qs, urlparse

import requests
from fastapi import HTTPException
from prism_app.allowed_hosts import is_frontend_host, log_untrusted_host
from requests.adapters import Retry

logger = logging.getLogger(__name__)


def utc_now() -> datetime:
    """Single UTC clock for models, API, and workers."""
    return datetime.now(UTC)


def chromium_launch_env() -> dict[str, str]:
    """Environment for Playwright's Chromium subprocess with ``LD_PRELOAD`` removed.

    The ``ghcr.io/osgeo/gdal`` base image sets ``LD_PRELOAD=libtcmalloc_minimal.so.4``
    to speed up GDAL. That system tcmalloc conflicts with Chromium's bundled allocator
    on the image's glibc (2.43), crashing ``headless_shell`` on launch with
    ``tcmalloc.cc: Attempt to free invalid pointer`` (SIGILL). Passing this env to
    ``chromium.launch(env=...)`` strips ``LD_PRELOAD`` from the browser subprocess only,
    so GDAL in the main process keeps its tcmalloc optimization.
    """
    env = dict(os.environ)
    env.pop("LD_PRELOAD", None)
    return env


def forward_http_error(resp: requests.Response, excluded_codes: list[int]) -> None:
    if not resp.status_code > 399:
        return

    if excluded_codes and resp.status_code in excluded_codes:
        raise HTTPException(status_code=500, detail="An internal error occurred.")
    else:
        obj = resp.json()
        detail = obj.get("detail", "Unknown error")
        raise HTTPException(status_code=resp.status_code, detail=detail)


class WarningsFilter(logging.Filter):
    """Custom logging filter for warnings."""

    def __init__(self):
        super().__init__()
        self.max_warnings = 1
        self.warning_count = 0

    def filter(self, record):
        if (
            self.warning_count >= self.max_warnings
            and record.levelno == logging.WARNING
            and "converting a masked element to nan" in record.getMessage()
        ):
            return True
        if (
            record.levelno == logging.WARNING
            and "converting a masked element to nan" in record.getMessage()
        ):
            self.warning_count += 1

        return False


def make_request_with_retries(
    url: str,
    method: str = "get",
    data: dict = None,
    retries: int = 1,
    timeout: int = 10,
) -> dict:
    """Make a request with retries and error handling."""
    retry_strategy = Retry(
        total=retries,
        backoff_factor=0.25,
        status_forcelist=[429, 500, 502, 503, 504],
    )

    with requests.Session() as session:
        adapter = requests.adapters.HTTPAdapter(max_retries=retry_strategy)
        session.mount("https://", adapter)

        try:
            if method.lower() == "post":
                response = session.post(url, json=data, timeout=timeout)
            else:
                response = session.get(url, timeout=timeout)

            response.raise_for_status()
            response_data = response.json()

        except requests.exceptions.RequestException as e:
            logger.warning("Request failed at url %s: %s", url, e)
            raise HTTPException(
                status_code=500, detail=f"Error fetching data from {url}"
            )

        if "error" in response_data:
            logger.error("Error in response: %s", response_data["error"])
            raise HTTPException(
                status_code=500, detail=f"Error fetching data from {url}"
            )

        return response_data


def validate_export_url(url: str) -> None:
    """
    Validation rules:
    - Requires absolute URLs (must have scheme like http:// or https://)
    - Relative URLs are not allowed for security reasons
    - Allows file:// URLs (for local testing)
    - Requires hostname for non-file URLs
    - Allows localhost with any port (localhost, 127.0.0.1, ::1)
    - Hostname must be a PRISM frontend (prism_app/allowed_hosts.py)
    - Requires date parameter (in YYYY-MM-DD format) in the URL

    Args: url: URL to validate (must be absolute URL with scheme and date parameter)
    Raises: ValueError if the URL is from a disallowed domain, is not absolute,
    or does not include a valid date parameter
    """
    parsed = urlparse(url)

    if not parsed.scheme:
        raise ValueError(
            "URL must be absolute (include scheme like http:// or https://). "
            "Relative URLs are not allowed for security reasons."
        )

    query_params = parse_qs(parsed.query, keep_blank_values=True)
    if "date" not in query_params:
        raise ValueError(f"URL missing 'date' parameter: {url}")
    date_value = query_params["date"][0]
    try:
        datetime.strptime(date_value, "%Y-%m-%d")
    except ValueError:
        raise ValueError(f"Date parameter '{date_value}' is not in YYYY-MM-DD format")

    hostname = parsed.hostname

    if parsed.scheme == "file":
        return
    if not hostname:
        raise ValueError("URL must include a hostname.")
    if hostname in ("localhost", "127.0.0.1", "::1"):
        return
    if not is_frontend_host(hostname):
        log_untrusted_host("export", hostname)
        raise ValueError(
            f"Domain '{hostname}' is not allowed. "
            "Add PRISM frontends to prism_app/allowed_hosts.py."
        )


def public_map_upload_path_segments(
    export_url: str, *, country: str | None = None
) -> tuple[str, str]:
    """
    ``(country, layer)`` slug segments for ``public_maps/{country}/{layer}/`` from one export URL.

    **Country must be passed explicitly** (job ``country`` field); it is never inferred from the URL.
    Layer: first entry of ``hazardLayerIds`` query param (comma-separated → first token).
    """
    from prism_app.export_s3 import slug_s3_path_segment

    explicit = (country or "").strip()
    if not explicit:
        raise ValueError(
            "public map upload requires an explicit country field (URL hostname is not used)"
        )

    parsed = urlparse(export_url)
    qs = parse_qs(parsed.query, keep_blank_values=True)
    if "hazardLayerIds" not in qs or not (qs["hazardLayerIds"][0] or "").strip():
        raise ValueError(
            "publicMapUpload requires hazardLayerIds in the export URL for storage path"
        )
    layer_raw = qs["hazardLayerIds"][0].split(",")[0].strip()
    if not layer_raw:
        raise ValueError(
            "publicMapUpload requires a non-empty hazardLayerIds value in the export URL"
        )

    return slug_s3_path_segment(explicit), slug_s3_path_segment(layer_raw)


def extract_dates_from_urls(urls: list[str]) -> list[str]:
    """
    Extract date parameters from a list of URLs.
    Args: urls: List of URLs containing 'date' query parameters
    Returns: List of date strings extracted from the URLs
    """
    dates = []
    for url in urls:
        parsed = urlparse(url)
        query_params = parse_qs(parsed.query, keep_blank_values=True)
        dates.append(query_params["date"][0])
    return dates
