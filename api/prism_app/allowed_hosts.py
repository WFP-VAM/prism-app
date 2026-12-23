"""Hosts and origins the API trusts. One place to edit; the API deploys on merge.

- PRISM frontends: allowed to make signed-in (credentialed) browser calls, used
  as post-login redirect and map export targets, and allowed as /stats hosts
  (they serve their own admin boundary files).
- Data servers: other hosts /stats may download rasters, zones, masks and WFS
  responses from.
"""

from __future__ import annotations

import logging
import re
from typing import Final
from urllib.parse import urlparse

logger = logging.getLogger(__name__)

# --- PRISM frontends --------------------------------------------------------

# Any https site on these domains or their subdomains.
FRONTEND_DOMAINS: Final[tuple[str, ...]] = ("wfp.org",)

# Amplify apps, as ``{branch}.{app_id}.amplifyapp.com``. Country keys are labels
# for reviewers. Ids: frontend deploy script (Amit Wadhwa, 2026-11).
AMPLIFY_APPS: Final[dict[str, str]] = {
    "afghanistan": "d3rltpbq0fyljk",
    "bhutan": "dweuw5nfjpcns",
    "cambodia": "d28gdhqlibsl20",
    "colombia": "d7tkjmzt6jq5o",
    "global": "dkst8jmmpydtp",
    "honduras": "d1xqvx8hnyxahr",
    "jordan": "d141seilg28x86",
    "kyrgyzstan": "d7kap759re40a",
    "lka": "d2mmxorgix2pzx",
    "malawi": "d27zw5yecfcw25",
    "mozambique": "dkr9o3t8h8nvn",
    "myanmar": "d9os8651l510p",
    "rbd": "d22me71owg663r",
    "somalia": "d3751kz7vs7gzk",
    "sudan": "dnlzkp6956kr2",
    "tanzania": "d1nngr9o5p27li",
    "zambia": "d373y8evtzjcbf",
    "zimbabwe": "dsqr7eefkaq21",
}

# Hostnames for country sites that are not on Amplify and not under *.wfp.org.
# Matched exactly and as a subdomain suffix.
CUSTOM_COUNTRY_SITES: Final[dict[str, str]] = {
    # "mozambique": "prism-website.example.com",
}

# Firebase Hosting sites of the prism-frontend project. Each also allows its
# preview channels, ``{site}--{channel}.web.app``.
FIREBASE_SITES: Final[tuple[str, ...]] = (
    "prism-frontend",
    "staging-prism-frontend",
    "prism-mng",
    "prism-khm",
)

# Local development origins (exact; http allowed).
LOCAL_DEV_ORIGINS: Final[tuple[str, ...]] = ("http://localhost:3000",)

# --- Data servers (/stats downloads) ----------------------------------------

# Exact hostnames. Frontend hosts above are allowed too.
DATA_HOSTS: Final[tuple[str, ...]] = (
    # WCS/WMS servers referenced by country configs (WFP's own are under wfp.org).
    "hip-service.ovio.org",
    "mng-wfp.ovio.org",
    "kyrgyzstan.sibelius-datacube.org",
    "mongolia.sibelius-datacube.org",
    # PRISM S3 buckets (boundaries, test data, presigned STAC geotiffs).
    "prism-admin-boundaries.s3.us-east-2.amazonaws.com",
    "prism-admin-boundaries.s3.amazonaws.com",
    "prism-wfp.s3.us-east-2.amazonaws.com",
    "prism-wfp.s3.amazonaws.com",
    "prism-stac-geotiff.s3.amazonaws.com",
    "prism-stac-geotiff.s3.us-east-2.amazonaws.com",
    "prism-stac-geotiff.s3.eu-central-1.amazonaws.com",
    # Public FAO AgERA5 rasters (used by the API tests).
    "data.apps.fao.org",
)

# Data servers whose TLS certificate is not verified. Keep empty unless a
# server's certificate chain is broken and can't be fixed on its side.
TLS_INSECURE_HOSTS: Final[tuple[str, ...]] = ()

# S3 prefixes allowed for parquet zones_url. Read by DuckDB with the
# vector-store credentials, which are scoped to these prefixes only.
PARQUET_ZONES_PREFIXES: Final[tuple[str, ...]] = ("s3://prism-vector-storage/",)

# Largest file /stats will download.
MAX_DOWNLOAD_BYTES: Final[int] = 1024 * 1024 * 1024


# --- Logging refusals --------------------------------------------------------

_MAX_LOGGED_HOSTS: Final[int] = 1000
_logged_hosts: set[tuple[str, str]] = set()


def log_untrusted_host(kind: str, host: str | None) -> None:
    """Warn once per kind and host, to spot a PRISM site missing from the lists.

    Pass a hostname, never a URL. It comes from the caller, so anything that
    can't be in a hostname is replaced.
    """
    safe = re.sub(r"[^a-z0-9.:_-]", "_", (host or "unknown").lower())[:253]
    if (kind, safe) in _logged_hosts:
        return
    if len(_logged_hosts) >= _MAX_LOGGED_HOSTS:
        # Start over rather than go silent: junk hosts must not hide real ones.
        _logged_hosts.clear()
    _logged_hosts.add((kind, safe))
    logger.warning("untrusted host refused: kind=%s host=%s", kind, safe)


def _reset_logged_hosts() -> None:
    """For tests."""
    _logged_hosts.clear()


# --- Matching ---------------------------------------------------------------


def _norm(hostname: str) -> str:
    return hostname.strip().rstrip(".").lower()


def _is_on_domain(host: str, domain: str) -> bool:
    return host == domain or host.endswith(f".{domain}")


def _is_firebase_site(host: str) -> bool:
    for suffix in (".web.app", ".firebaseapp.com"):
        if not host.endswith(suffix):
            continue
        label = host[: -len(suffix)]
        if "." in label:
            return False
        return any(
            label == site
            or (label.startswith(f"{site}--") and len(label) > len(site) + 2)
            for site in FIREBASE_SITES
        )
    return False


def _is_amplify_app(host: str) -> bool:
    # Amplify hostnames: {branch}.{app_id}.amplifyapp.com
    parts = host.split(".")
    return (
        len(parts) == 4
        and parts[2:] == ["amplifyapp", "com"]
        and bool(parts[0])
        and parts[1] in AMPLIFY_APPS.values()
    )


def is_frontend_host(hostname: str) -> bool:
    host = _norm(hostname)
    if not host:
        return False
    return (
        any(_is_on_domain(host, d) for d in FRONTEND_DOMAINS)
        or _is_firebase_site(host)
        or _is_amplify_app(host)
        or any(_is_on_domain(host, _norm(d)) for d in CUSTOM_COUNTRY_SITES.values())
    )


def is_trusted_frontend_origin(origin: str | None) -> bool:
    """https origin of a PRISM frontend, or a local dev origin."""
    if not origin:
        return False
    origin = origin.strip().rstrip("/").lower()
    if origin in LOCAL_DEV_ORIGINS:
        return True
    parsed = urlparse(origin)
    if parsed.scheme != "https" or not parsed.hostname:
        return False
    if parsed.path or parsed.query or parsed.fragment or parsed.username:
        return False
    return is_frontend_host(parsed.hostname)


def is_data_host(hostname: str) -> bool:
    """Host /stats may download from: a data server or a PRISM frontend."""
    host = _norm(hostname)
    return host in DATA_HOSTS or is_frontend_host(host)


def tls_verify(hostname: str) -> bool:
    return _norm(hostname) not in TLS_INSECURE_HOSTS
