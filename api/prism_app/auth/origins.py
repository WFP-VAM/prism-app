"""Credentialed CORS and a CSRF origin check, using the PRISM frontend list.

The session cookie is ``SameSite=None`` (the SPA runs on another site), so the
browser sends it on every cross-site request. Two layers keep other sites from
acting as the signed-in user:

- CORS: only PRISM frontends (prism_app/allowed_hosts.py) get
  ``Access-Control-Allow-Credentials``. Any other origin still gets
  non-credentialed CORS, so public anonymous calls such as ``/stats`` keep
  working from anywhere.
- CSRF: a state-changing request (POST, PUT, PATCH, DELETE) that carries the
  session cookie is refused unless its Origin (or Referer) is a PRISM frontend
  or the API itself. CORS alone doesn't stop a cross-site form post.
"""

from __future__ import annotations

from typing import Final
from urllib.parse import urlparse

from prism_app.allowed_hosts import is_trusted_frontend_origin as is_trusted_origin
from prism_app.allowed_hosts import log_untrusted_host
from starlette.datastructures import Headers
from starlette.middleware.cors import CORSMiddleware
from starlette.responses import PlainTextResponse
from starlette.types import ASGIApp, Receive, Scope, Send

EXPOSE_HEADERS: Final[list[str]] = ["Content-Range", "Accept-Ranges", "Content-Length"]
UNSAFE_METHODS: Final[frozenset[str]] = frozenset({"POST", "PUT", "PATCH", "DELETE"})

__all__ = [
    "CSRFOriginMiddleware",
    "TieredCORSMiddleware",
    "host_of",
    "is_trusted_origin",
]


def _has_cookie(headers: Headers, cookie_name: str) -> bool:
    for cookie_header in headers.getlist("cookie"):
        for part in cookie_header.split(";"):
            if part.split("=", 1)[0].strip() == cookie_name:
                return True
    return False


def host_of(url: str | None) -> str | None:
    try:
        return urlparse(url or "").hostname
    except ValueError:
        return None


def _is_same_origin(origin: str, headers: Headers) -> bool:
    host = headers.get("host")
    return bool(host) and urlparse(origin).netloc.lower() == host.lower()


class TieredCORSMiddleware:
    """Credentialed CORS for trusted origins, anonymous CORS for everyone else."""

    def __init__(self, app: ASGIApp, session_cookie_name: str) -> None:
        self.app = app
        self.session_cookie_name = session_cookie_name
        self.credentialed = CORSMiddleware(
            app,
            # Only reached for origins that is_trusted_origin accepted.
            allow_origin_regex=r".*",
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
            expose_headers=EXPOSE_HEADERS,
        )
        self.anonymous = CORSMiddleware(
            app,
            allow_origins=["*"],
            allow_credentials=False,
            allow_methods=["*"],
            allow_headers=["*"],
            expose_headers=EXPOSE_HEADERS,
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = Headers(scope=scope)
        origin = headers.get("origin")
        trusted = is_trusted_origin(origin)
        if (
            origin
            and not trusted
            and _has_cookie(headers, self.session_cookie_name)
            and not _is_same_origin(origin, headers)
        ):
            # The browser hides this response from the calling site.
            log_untrusted_host("cors-credentials", host_of(origin))
        handler = self.credentialed if trusted else self.anonymous
        await handler(scope, receive, send)


def _origin_of(url: str) -> str | None:
    parsed = urlparse(url)
    if not parsed.scheme or not parsed.netloc:
        return None
    return f"{parsed.scheme}://{parsed.netloc}"


class CSRFOriginMiddleware:
    """Refuse cookie-authenticated unsafe requests from untrusted origins."""

    def __init__(self, app: ASGIApp, session_cookie_name: str) -> None:
        self.app = app
        self.session_cookie_name = session_cookie_name

    def _allowed(self, headers: Headers) -> bool:
        origin = headers.get("origin")
        if origin is None:
            referer = headers.get("referer")
            if referer is None:
                # Not a browser cross-site request (browsers send Origin on
                # cross-site POST/PUT/PATCH/DELETE).
                return True
            origin = _origin_of(referer)
        if not origin or origin == "null":
            return False
        if is_trusted_origin(origin):
            return True
        # Same origin as the API (admin panel, sign-out form).
        return _is_same_origin(origin, headers)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["method"] in UNSAFE_METHODS:
            headers = Headers(scope=scope)
            if _has_cookie(headers, self.session_cookie_name) and not self._allowed(
                headers
            ):
                log_untrusted_host(
                    "csrf", host_of(headers.get("origin") or headers.get("referer"))
                )
                response = PlainTextResponse(
                    "Cross-site request refused.", status_code=403
                )
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)
