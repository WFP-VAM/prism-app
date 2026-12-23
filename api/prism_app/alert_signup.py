"""Public threshold-alert sign-up with email confirmation (double opt-in).

Anyone can ask for alerts, but PRISM only emails people who asked for it:

1. ``POST /alerts`` stores the alert inactive and emails one confirmation link
   to the given address. The email has no text from the requester.
2. The recipient opens ``GET /alerts/confirm?token=…`` and presses Confirm,
   which posts to ``POST /alerts/confirm`` and activates the alert. (A GET never
   changes state, so mail scanners that prefetch links can't confirm.)
3. Each alert email carries ``/alerts/unsubscribe?token=…`` the same way.

Limits keep the confirmation email from being used to flood inboxes: per
client IP, per email address (pending and active alerts), and on zones size.
"""

from __future__ import annotations

import datetime
import html
import logging
import threading
import time
from collections import defaultdict, deque
from typing import Final

from prism_app.alert_workers import mail_render, settings, smtp_mailer
from starlette.requests import Request
from starlette.responses import HTMLResponse

logger = logging.getLogger(__name__)

CONFIRMATION_EXPIRY_DAYS: Final[int] = 7
# Per email address.
MAX_PENDING_PER_EMAIL_PER_DAY: Final[int] = 3
MAX_ACTIVE_PER_EMAIL: Final[int] = 20
# Per client IP (in-process window; add a Traefik rate limit for multi-worker).
MAX_SIGNUPS_PER_IP_PER_HOUR: Final[int] = 10
MAX_ZONES_JSON_BYTES: Final[int] = 2 * 1024 * 1024
ALERT_FROM_ADDRESS: Final[str] = "wfp.prism@wfp.org"


class SlidingWindowLimiter:
    """Allow ``limit`` events per key within ``window_seconds`` (per process)."""

    def __init__(self, limit: int, window_seconds: float) -> None:
        self.limit = limit
        self.window = window_seconds
        self._events: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            events = self._events[key]
            while events and now - events[0] > self.window:
                events.popleft()
            if len(events) >= self.limit:
                return False
            events.append(now)
            if len(self._events) > 10_000:  # drop idle keys
                for k in [k for k, v in self._events.items() if not v]:
                    del self._events[k]
            return True

    def reset(self) -> None:
        with self._lock:
            self._events.clear()


ip_limiter = SlidingWindowLimiter(MAX_SIGNUPS_PER_IP_PER_HOUR, 3600)


def client_ip(request: Request) -> str:
    # uvicorn --proxy-headers already resolves the Traefik X-Forwarded-For.
    return request.client.host if request.client else "unknown"


def pending_since() -> datetime.datetime:
    return datetime.datetime.now() - datetime.timedelta(days=1)


def is_confirmation_expired(created_at: datetime.datetime) -> bool:
    age = datetime.datetime.now() - created_at
    return age > datetime.timedelta(days=CONFIRMATION_EXPIRY_DAYS)


def confirm_url(token: str) -> str:
    return f"{settings.api_base_url()}/alerts/confirm?token={token}"


def unsubscribe_url(token: str) -> str:
    return f"{settings.api_base_url()}/alerts/unsubscribe?token={token}"


def send_confirmation_email(email: str, token: str) -> None:
    url = confirm_url(token)
    html_body, text_body = mail_render.render_alert_confirmation_mail(
        confirm_url=url, expiry_days=CONFIRMATION_EXPIRY_DAYS
    )
    try:
        smtp_mailer.send_email(
            from_addr=ALERT_FROM_ADDRESS,
            to_addrs=email,
            subject="Confirm your PRISM alert",
            text_body=text_body,
            html_body=html_body,
        )
    except Exception:
        logger.exception("Failed to send alert confirmation email")
        return
    if not settings.is_production():
        logger.info("Alert confirmation link (dev only): %s", url)


# --- Pages for the confirm / unsubscribe links ---------------------------------


def _page(title: str, body_html: str, status_code: int = 200) -> HTMLResponse:
    return HTMLResponse(
        f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>{html.escape(title)}</title></head>
<body style="font-family: Arial, sans-serif; max-width: 560px; margin: 40px auto; padding: 0 16px;">
<p style="font-size: 20px;">PRISM</p>
<h1 style="font-size: 22px;">{html.escape(title)}</h1>
{body_html}
</body></html>""",
        status_code=status_code,
        headers={"Cache-Control": "no-store"},
    )


def form_page(title: str, text: str, action: str, token: str, button: str):
    return _page(
        title,
        f"""<p>{html.escape(text)}</p>
<form method="post" action="{html.escape(action)}">
<input type="hidden" name="token" value="{html.escape(token)}">
<button type="submit" style="padding: 10px 18px; font-weight: 600;">{html.escape(button)}</button>
</form>""",
    )


def message_page(title: str, text: str, status_code: int = 200) -> HTMLResponse:
    return _page(title, f"<p>{html.escape(text)}</p>", status_code)


def invalid_link_page() -> HTMLResponse:
    return message_page(
        "Link not valid",
        "This link is not valid or has expired. Create the alert again in PRISM.",
        status_code=404,
    )
