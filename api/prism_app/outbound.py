"""Checks for URLs the API downloads from.

``/stats`` is public: the frontend calls it anonymously with raster, zone, mask
and WFS URLs built from layer configs. Every URL goes through these checks:

- scheme is http or https, with no embedded credentials;
- hostname is a known data server or PRISM frontend (prism_app/allowed_hosts.py);
- every address the hostname resolves to is a public (global) address;
- redirects are followed manually and each hop is checked again;
- TLS certificates are verified (except hosts in TLS_INSECURE_HOSTS);
- downloads are streamed with a size cap and timeouts.
"""

from __future__ import annotations

import ipaddress
import logging
import os
import re
import socket
import tempfile
from typing import Final
from urllib.parse import urljoin, urlparse

import requests
from prism_app.allowed_hosts import (
    MAX_DOWNLOAD_BYTES,
    PARQUET_ZONES_PREFIXES,
    is_data_host,
    log_untrusted_host,
    tls_verify,
)

logger = logging.getLogger(__name__)

MAX_REDIRECTS: Final[int] = 3
CONNECT_TIMEOUT_SECONDS: Final[float] = 10.0
READ_TIMEOUT_SECONDS: Final[float] = 120.0


class UnsafeURLError(ValueError):
    """The URL is not allowed as a server-side fetch target."""


def validate_outbound_url(url: str) -> str:
    """Check scheme, credentials and host without network access. Returns the hostname."""
    if not isinstance(url, str) or not url:
        raise UnsafeURLError("URL is required.")
    if any(ch in url for ch in ("\x00", "\r", "\n", "\\")):
        raise UnsafeURLError("URL contains forbidden characters.")
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise UnsafeURLError("Only http and https URLs are allowed.")
    if parsed.username is not None or parsed.password is not None:
        raise UnsafeURLError("URLs with credentials are not allowed.")
    hostname = parsed.hostname
    if not hostname:
        raise UnsafeURLError("URL must include a hostname.")
    try:
        parsed.port  # noqa: B018 - raises ValueError on an invalid port
    except ValueError as e:
        raise UnsafeURLError("URL has an invalid port.") from e
    if not is_data_host(hostname):
        log_untrusted_host("stats-host", hostname)
        raise UnsafeURLError(f"Host '{hostname}' is not an allowed data source.")
    return hostname


def _is_public_address(address: str) -> bool:
    ip = ipaddress.ip_address(address.split("%", 1)[0])
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def resolve_public_addresses(hostname: str, port: int) -> list[str]:
    """Resolve hostname and require every address to be public."""
    try:
        infos = socket.getaddrinfo(hostname, port, proto=socket.IPPROTO_TCP)
    except socket.gaierror as e:
        raise UnsafeURLError(f"Host '{hostname}' could not be resolved.") from e
    addresses = sorted({str(info[4][0]) for info in infos})
    if not addresses:
        raise UnsafeURLError(f"Host '{hostname}' could not be resolved.")
    for address in addresses:
        if not _is_public_address(address):
            log_untrusted_host("stats-private-ip", hostname)
            raise UnsafeURLError(f"Host '{hostname}' resolves to a non-public address.")
    return addresses


def check_outbound_url(url: str) -> None:
    """Full check, including DNS resolution."""
    hostname = validate_outbound_url(url)
    parsed = urlparse(url)
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    resolve_public_addresses(hostname, port)


class DownloadTooLargeError(Exception):
    """The response exceeded the configured size cap."""


def safe_download(url: str, destination: str) -> None:
    """Download url to destination after URL checks on every hop.

    Raises UnsafeURLError for a forbidden target (including a redirect to one),
    requests.HTTPError for a non-2xx answer, DownloadTooLargeError past the cap.
    The destination is written atomically, so a failed download leaves no file.
    """
    limit = MAX_DOWNLOAD_BYTES
    current = url
    with requests.Session() as session:
        for _ in range(MAX_REDIRECTS + 1):
            check_outbound_url(current)
            hostname = urlparse(current).hostname or ""
            response = session.get(
                current,
                stream=True,
                allow_redirects=False,
                verify=tls_verify(hostname),
                timeout=(CONNECT_TIMEOUT_SECONDS, READ_TIMEOUT_SECONDS),
            )
            try:
                if response.is_redirect:
                    location = response.headers.get("location")
                    if not location:
                        raise UnsafeURLError("Redirect without a location.")
                    current = urljoin(current, location)
                    continue
                response.raise_for_status()
                declared = response.headers.get("content-length")
                if declared and declared.isdigit() and int(declared) > limit:
                    raise DownloadTooLargeError(url)
                _stream_to_file(response, destination, limit, url)
                return
            finally:
                response.close()
    raise UnsafeURLError("Too many redirects.")


def _stream_to_file(
    response: requests.Response, destination: str, limit: int, url: str
) -> None:
    directory = os.path.dirname(destination) or "."
    fd, tmp_path = tempfile.mkstemp(dir=directory, prefix=".download-")
    try:
        written = 0
        with os.fdopen(fd, "wb") as f:
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                written += len(chunk)
                if written > limit:
                    raise DownloadTooLargeError(url)
                f.write(chunk)
        os.replace(tmp_path, destination)
    except BaseException:
        try:
            os.remove(tmp_path)
        except FileNotFoundError:
            pass
        raise


_PARQUET_PATH_RE = re.compile(r"s3://[a-z0-9][a-z0-9.\-]*/[A-Za-z0-9_\-./=]+\.parquet")


def validate_parquet_zones_path(path: str) -> str:
    """Allow only s3:// parquet paths under a configured prefix, with safe characters."""
    if not isinstance(path, str) or not _PARQUET_PATH_RE.fullmatch(path):
        raise UnsafeURLError("Invalid parquet zones path.")
    key = path[len("s3://") :]
    if any(part in ("", ".", "..") for part in key.split("/")):
        raise UnsafeURLError("Invalid parquet zones path.")
    if not any(path.startswith(prefix) for prefix in PARQUET_ZONES_PREFIXES):
        raise UnsafeURLError("Parquet zones path is not in an allowed location.")
    return path
