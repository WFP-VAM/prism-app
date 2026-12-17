"""Anticipatory Action flood worker (``aa-flood-alert``)."""

from __future__ import annotations

import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import httpx
from prism_app.alert_workers import db, settings, smtp_mailer
from prism_app.alert_workers.browser_shot import Crop, capture_screenshot_from_url
from prism_app.alert_workers.mail_render import render_flood_mail

logger = logging.getLogger(__name__)

DEFAULT_MOZ_DATES_URL = (
    "https://data.earthobservation.vam.wfp.org/public-share/aa/flood/moz/dates.json"
)
DEFAULT_FORECAST_ATTRIBUTION = "forecast by GloFAS with data processing by WFP"
DEFAULT_DISCLAIMER_AUTHORITY_HTML = "<strong>INGD (Instituto Nacional de Gestão e Redução do Risco de Desastres)</strong>"
DEFAULT_DISCLAIMER_AUTHORITY_PLAIN = (
    "INGD (Instituto Nacional de Gestão e Redução do Risco de Desastres)"
)
# Bankfull emails stay off for now, including when metadata.emailStatuses
# lists them. Severe and moderate still send.
DEFAULT_EMAIL_STATUSES = frozenset(
    {
        "activation_severe",
        "activation_moderate",
        "readiness_severe",
        "readiness_moderate",
        "severe",
        "moderate",
    }
)
BANKFULL_EMAIL_STATUSES = frozenset(
    {
        "bankfull",
        "activation_bankfull",
        "readiness_bankfull",
    }
)
# Highest first. Legacy severity-only values rank with readiness of that severity.
STATUS_RANK = {
    "activation_severe": 7,
    "activation_moderate": 6,
    "activation_bankfull": 5,
    "readiness_severe": 4,
    "severe": 4,
    "readiness_moderate": 3,
    "moderate": 3,
    "readiness_bankfull": 2,
    "bankfull": 2,
    "not_exceeded": 1,
}


def normalize_flood_status(raw: str | None) -> str:
    if raw is None:
        return ""
    compact = "_".join(str(raw).strip().lower().replace("-", " ").split())
    compact = compact.replace("bank_full", "bankfull")
    if compact == "notexceeded":
        compact = "not_exceeded"
    if compact in STATUS_RANK:
        return compact
    return ""


def flood_status_rank(raw: str | None) -> int:
    return STATUS_RANK.get(normalize_flood_status(raw), 0)


def email_status_label(raw: str | None) -> str:
    status = normalize_flood_status(raw)
    if not status:
        return ""
    if status == "not_exceeded":
        return "not exceeded"
    if "_" in status and status.split("_", 1)[0] in ("activation", "readiness"):
        phase, severity = status.split("_", 1)
        return f"{phase} {severity}"
    return status


def flood_prism_url(basic_prism_url: str, date_yyyy_mm_dd: str) -> str:
    p = urlparse(basic_prism_url)
    q = dict(parse_qsl(p.query, keep_blank_values=True))
    q["hazardLayerIds"] = "anticipatory_action_flood"
    q["date"] = date_yyyy_mm_dd
    return urlunparse((p.scheme, p.netloc, p.path, p.params, urlencode(q), p.fragment))


def _format_date(iso: str, fmt: str) -> str:
    d = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    months = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ]
    if fmt == "YYYY-MM-DD":
        return d.strftime("%Y-%m-%d")
    if fmt == "DD-Month-YYYY":
        return f"{d.day}-{months[d.month - 1]}-{d.year}"
    raise ValueError(fmt)


def fetch_flood_dates_json(
    client: httpx.Client,
    url: str = DEFAULT_MOZ_DATES_URL,
) -> dict[str, Any]:
    try:
        r = client.get(url, timeout=120.0)
        r.raise_for_status()
        return r.json()
    except Exception as exc:
        logger.error("flood dates.json: %s", exc)
        return {}


def latest_flood_date(dates: dict[str, Any]) -> str | None:
    if not dates:
        return None
    return max(dates, key=lambda k: datetime.fromisoformat(k.replace("Z", "+00:00")))


def transform_station_name(name: str) -> str:
    """Title-case legacy snake_case or single-word names.

    Names that already contain spaces (e.g. "Limpopo em Xai-Xai") are kept as
    written, only collapsing extra whitespace.
    """
    text = (name or "").strip()
    if "_" in text or not any(c.isspace() for c in text):
        return " ".join(w.capitalize() for w in text.split("_") if w)
    return " ".join(text.split())


def station_join_key(station_id: Any, station_name: str) -> str:
    """Positive station_id wins. Missing ids fall back to the display name."""
    text = str(station_id or "").strip()
    if re.fullmatch(r"\d+\.0+", text):
        text = str(int(float(text)))
    if text.isdigit() and int(text) > 0:
        return f"id:{text}"
    return f"name:{transform_station_name(station_name)}"


class StationSummaryUnavailable(Exception):
    """The station summary of a forecast day could not be loaded."""


def fetch_station_summary(
    client: httpx.Client, url: str
) -> list[dict[str, Any]] | None:
    """Stations in a summary CSV, or ``None`` when it could not be loaded."""
    try:
        r = client.get(url, timeout=120.0)
        r.raise_for_status()
        lines = r.text.strip().split("\n")
        if not lines:
            return []
        headers = [h.strip() for h in lines[0].split(",")]
        out: list[dict[str, Any]] = []
        for line in lines[1:]:
            vals = [v.strip() for v in line.split(",")]
            row = {
                headers[i]: vals[i] if i < len(vals) else ""
                for i in range(len(headers))
            }
            if (
                not row.get("station_name")
                and not str(row.get("station_id") or "").strip()
            ):
                continue
            name = transform_station_name(row.get("station_name") or "")
            raw_status = row.get("status") or row.get("trigger_status") or ""
            status = normalize_flood_status(raw_status)
            if not status:
                status = str(raw_status).strip().lower()
            window = _window_for_status(row, status)
            probability = _probability_for_status(row, status)
            join_key = station_join_key(row.get("station_id"), name)
            candidate = {
                "station_name": name,
                "station_id": row.get("station_id", ""),
                "river_name": row.get("river_name"),
                "trigger_status": status,
                "window_begin": window[0] if window else "",
                "window_end": window[1] if window else "",
                "forecast_issue_date": str(
                    row.get("forecast_issue_date") or ""
                ).strip(),
                "probability": probability,
                "_join_key": join_key,
            }
            prev = next((item for item in out if item["_join_key"] == join_key), None)
            if prev is None:
                out.append(candidate)
            elif flood_status_rank(status) > flood_status_rank(prev["trigger_status"]):
                prev.update(candidate)
            elif prev.get("trigger_status") == status:
                if window:
                    prev["window_begin"], prev["window_end"] = window
                if probability is not None:
                    prev["probability"] = probability
        for item in out:
            item.pop("_join_key", None)
        return out
    except Exception as exc:
        logger.error("station summary: %s", exc)
        return None


def email_status_allow_list(metadata: dict[str, Any] | None) -> set[str]:
    raw = (metadata or {}).get("emailStatuses")
    if isinstance(raw, list) and raw:
        allowed = {normalize_flood_status(str(item)) for item in raw}
        return {
            status
            for status in allowed
            if status
            and status not in BANKFULL_EMAIL_STATUSES
            and status != "not_exceeded"
        }
    return set(DEFAULT_EMAIL_STATUSES)


def should_send_flood_email(
    trigger: str | None,
    allowed: set[str] | None = None,
) -> bool:
    status = normalize_flood_status(trigger)
    if not status or status == "not_exceeded" or status in BANKFULL_EMAIL_STATUSES:
        return False
    allow = allowed if allowed is not None else set(DEFAULT_EMAIL_STATUSES)
    return status in allow


def flood_last_state_key(alert_id: int) -> str:
    return f"flood_alert_{alert_id}"


def strip_legacy_moz_flood_key(
    prev: dict[str, Any] | None,
) -> dict[str, Any]:
    if not prev:
        return {}
    rest = dict(prev)
    rest.pop("moz_flood", None)
    return rest


def _strip_html_tags(html: str) -> str:
    return re.sub(r"<[^>]*>", "", html).strip()


def display_country_name(country: str | None) -> str:
    """Title-case a country key. ``mozambique`` and ``sri lanka`` both display properly."""
    text = " ".join(str(country or "").split())
    return text.title() if text else "Mozambique"


def resolve_flood_email_copy(
    *,
    country: str,
    metadata: dict[str, Any] | None,
) -> dict[str, str]:
    meta = metadata or {}
    # countryDisplayName is an explicit label. The country column is a key.
    country_display = meta.get("countryDisplayName") or display_country_name(country)
    disclaimer_html = (
        meta.get("disclaimerAuthorityHtml") or DEFAULT_DISCLAIMER_AUTHORITY_HTML
    )
    disclaimer_plain = meta.get("disclaimerAuthorityPlain") or _strip_html_tags(
        str(disclaimer_html),
    )
    if not disclaimer_plain:
        disclaimer_plain = DEFAULT_DISCLAIMER_AUTHORITY_PLAIN
    return {
        "country_display_name": str(country_display),
        "forecast_attribution_line": str(
            meta.get("forecastAttributionLine") or DEFAULT_FORECAST_ATTRIBUTION,
        ),
        "disclaimer_authority_html": str(disclaimer_html),
        "disclaimer_authority_plain": str(disclaimer_plain),
        "map_alt_country": str(meta.get("mapAltCountry") or country_display),
    }


def transform_last_processed_flood(
    date: str,
    trigger: str,
    last_state_key: str,
    station_alerts: dict[str, dict[str, Any]] | None = None,
) -> dict[str, dict[str, Any]]:
    state: dict[str, Any] = {"status": trigger, "refTime": date}
    if station_alerts:
        state["stations"] = station_alerts
    return {last_state_key: state}


def station_summary_url(dates_url: str, station_file: str | None) -> str | None:
    if not station_file:
        return None
    base_path = dates_url.split("?")[0]
    base_dir = re.sub(r"dates\.json$", "", base_path, flags=re.IGNORECASE)
    return f"{base_dir}{station_file}"


def _window_for_status(row: dict[str, Any], status: str) -> tuple[str, str] | None:
    begin = str(row.get("window_begin") or "").strip()
    end = str(row.get("window_end") or "").strip()
    if not begin or not end:
        return None
    phase = str(row.get("phase") or "").strip().lower()
    severity = str(row.get("severity") or "").strip().lower()
    if phase and severity and f"{phase}_{severity}" != status:
        return None
    return begin, end


def _parse_fraction(value: Any) -> float | None:
    text = str(value if value is not None else "").strip()
    if not text:
        return None
    try:
        return float(text)
    except ValueError:
        return None


def _probability_for_status(row: dict[str, Any], status: str) -> float | None:
    """Window-average probability (0-1) behind ``status`` for one CSV row.

    Long files have one row per phase/severity with ``avg_probability``.
    Only the row matching the station status counts. Wide legacy files
    have ``avg_<severity>_percentage`` columns instead.
    """
    severity = status_severity(status)
    if not severity:
        return None
    phase = str(row.get("phase") or "").strip().lower()
    row_severity = str(row.get("severity") or "").strip().lower()
    if phase or row_severity:
        if f"{phase}_{row_severity}" != status and row_severity != status:
            return None
        return _parse_fraction(row.get("avg_probability"))
    return _parse_fraction(row.get(f"avg_{severity}_percentage"))


def _calendar_date(value: str):
    text = str(value or "").strip()
    if not text:
        return None
    try:
        # Date-only values are naive; timestamps may be UTC. Compare calendars.
        return datetime.fromisoformat(text.replace("Z", "+00:00")).date()
    except ValueError:
        return None


# Wide legacy summaries have no window columns. The chart uses the same
# Mozambique forecast window, days 3 to 5.
LEGACY_LEAD_DAYS = (3, 5)


def station_lead_days(
    station: dict[str, Any],
    *,
    issue_iso: str = "",
) -> tuple[int, int] | None:
    """Days from forecast issue date to the window bounds, e.g. (2, 4)."""
    issued = str(station.get("forecast_issue_date") or issue_iso or "").strip()
    begin = str(station.get("window_begin") or "").strip()
    end = str(station.get("window_end") or "").strip()
    if not begin and not end:
        return LEGACY_LEAD_DAYS
    base = _calendar_date(issued)
    start = _calendar_date(begin)
    stop = _calendar_date(end)
    if base is None or start is None or stop is None:
        return None
    lead = ((start - base).days, (stop - base).days)
    if lead[0] < 0 or lead[1] < lead[0]:
        return None
    return lead


def status_phase(raw: str | None) -> str:
    """``Readiness`` / ``Activation``. Legacy severity-only values return ``""``."""
    status = normalize_flood_status(raw)
    if "_" in status and status.split("_", 1)[0] in ("activation", "readiness"):
        return status.split("_", 1)[0].capitalize()
    return ""


def status_severity(raw: str | None) -> str:
    status = normalize_flood_status(raw)
    if not status or status == "not_exceeded":
        return ""
    if status_phase(status):
        return status.split("_", 1)[1]
    return status


def group_station_alerts(
    stations: list[dict[str, Any]],
    allowed: set[str],
    *,
    issue_iso: str = "",
) -> list[dict[str, Any]]:
    """One entry per (status, lead window), highest status first."""
    groups: dict[tuple[str, tuple[int, int] | None], dict[str, Any]] = {}
    for s in stations:
        st = normalize_flood_status(s.get("trigger_status"))
        if not should_send_flood_email(st, allowed):
            continue
        lead = station_lead_days(s, issue_iso=issue_iso)
        group = groups.setdefault(
            (st, lead),
            {
                "status": st,
                "status_label": email_status_label(st),
                "lead_days": lead,
                "stations": [],
            },
        )
        group["stations"].append(s.get("station_name") or "")
    return sorted(
        groups.values(),
        key=lambda g: (-flood_status_rank(g["status"]), g["lead_days"] or ()),
    )


def is_flood_risk_rising(
    today: dict[str, Any],
    last_alert: dict[str, Any] | None,
) -> bool:
    """Whether a station alerting today should be emailed again.

    ``last_alert`` is the status and probability in the last email that
    listed the station, while it has stayed above threshold. Without one,
    the station is new and sends. Otherwise it sends only when its status
    went up or, at the same status, its probability is higher than in that
    email. A drop or an equal probability is skipped. A missing probability
    sends, so bad data never hides an alert.
    """
    if not last_alert:
        return True
    today_rank = flood_status_rank(today.get("trigger_status"))
    last_rank = flood_status_rank(last_alert.get("status"))
    if today_rank != last_rank:
        return today_rank > last_rank
    today_prob = today.get("probability")
    last_prob = last_alert.get("probability")
    if today_prob is None or last_prob is None:
        return True
    return float(today_prob) > float(last_prob)


def alert_window_end(station: dict[str, Any], date_iso: str) -> str:
    """Last day of the forecast window an alert covers, as ``YYYY-MM-DD``.

    Wide legacy summaries have no window columns, so they use the legacy
    lead days counted from the forecast date.
    """
    end = _calendar_date(str(station.get("window_end") or ""))
    if end is None:
        issued = _calendar_date(date_iso)
        if issued is None:
            return ""
        end = issued + timedelta(days=LEGACY_LEAD_DAYS[1])
    return end.isoformat()


def is_flood_reminder_due(last_alert: dict[str, Any] | None, date_iso: str) -> bool:
    """Whether the forecast window of a station's last alert has ended.

    From the day after, that alert no longer covers the coming days, so a
    station still above threshold is emailed again, even at a lower level.
    """
    window_end = _calendar_date(str((last_alert or {}).get("window_end") or ""))
    today = _calendar_date(date_iso)
    return window_end is not None and today is not None and today > window_end


def filter_rising_stations(
    stations: list[dict[str, Any]],
    last_alerts: dict[str, dict[str, Any]],
    allowed: set[str],
    date_iso: str,
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    """Drop alerting stations whose risk is not rising since their last alert.

    A station still above threshold after the window of its last alert has
    ended is kept as a reminder, which then counts as its last alert.

    Returns the stations to keep and the per-station state to save: the last
    alert sent for every station still above threshold. Stations below
    threshold leave the state, so their next alert counts as new.
    """
    kept: list[dict[str, Any]] = []
    next_alerts: dict[str, dict[str, Any]] = {}
    for station in stations:
        status = normalize_flood_status(station.get("trigger_status"))
        if not should_send_flood_email(status, allowed):
            kept.append(station)
            continue
        key = station_join_key(
            station.get("station_id"),
            station.get("station_name") or "",
        )
        last_alert = last_alerts.get(key)
        if is_flood_risk_rising(station, last_alert) or is_flood_reminder_due(
            last_alert, date_iso
        ):
            kept.append(station)
            next_alerts[key] = {
                "status": status,
                "probability": station.get("probability"),
                "date": date_iso,
                "window_end": alert_window_end(station, date_iso),
            }
        else:
            next_alerts[key] = dict(last_alert or {})
            logger.info(
                "Flood alert skipped for %s: %s at %s, last alert %s at %s on %s",
                station.get("station_name"),
                status,
                station.get("probability"),
                (last_alert or {}).get("status"),
                (last_alert or {}).get("probability"),
                (last_alert or {}).get("date"),
            )
    return kept, next_alerts


def build_flood_payload(
    client: httpx.Client,
    *,
    date_iso: str,
    trigger_status: str,
    prism_url: str,
    emails: list[str],
    station_summary_url: str | None,
    is_test: bool = False,
    email_copy: dict[str, str] | None = None,
    allowed_statuses: set[str] | None = None,
    last_station_alerts: dict[str, dict[str, Any]] | None = None,
    station_alerts_out: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any] | None:
    """Email payload, or ``None`` when nothing should be sent.

    With ``last_station_alerts`` (the per-station last alerts saved so far),
    stations whose risk is not rising are left out, and the state to save is
    written into ``station_alerts_out``. If the station summary cannot be
    loaded then, ``StationSummaryUnavailable`` is raised so that the day is
    retried on the next run instead of resetting that state.
    """
    allowed = (
        allowed_statuses
        if allowed_statuses is not None
        else set(DEFAULT_EMAIL_STATUSES)
    )
    # dates.json trigger_status may be a filtered-out status (e.g. bankfull)
    # that hides allowed stations, so prefer the highest allowed station status.
    station_groups: list[dict[str, Any]] = []
    if station_summary_url and flood_status_rank(trigger_status) > 1:
        loaded = fetch_station_summary(client, station_summary_url)
        if loaded is None and last_station_alerts is not None:
            raise StationSummaryUnavailable(station_summary_url)
        stations = loaded or []
        if last_station_alerts is not None:
            alerting_before = group_station_alerts(stations, allowed)
            stations, next_alerts = filter_rising_stations(
                stations,
                last_station_alerts,
                allowed,
                date_iso,
            )
            if station_alerts_out is not None:
                station_alerts_out.update(next_alerts)
            # Every alerting station is steady or decreasing: no email.
            if alerting_before and not group_station_alerts(stations, allowed):
                logger.info("Flood risk not rising at any station, no email")
                return None
        station_groups = group_station_alerts(
            stations,
            allowed,
            issue_iso=date_iso,
        )
    effective_status = station_groups[0]["status"] if station_groups else trigger_status
    # Bankfull-only days do not send, including test sends.
    if normalize_flood_status(effective_status) in BANKFULL_EMAIL_STATUSES:
        return None
    if not is_test and not should_send_flood_email(effective_status, allowed):
        return None
    if is_test and not should_send_flood_email(effective_status, allowed):
        logger.info(
            "Test email: sending despite trigger_status=%r (no live alert)",
            trigger_status,
        )
    copy = email_copy or resolve_flood_email_copy(country="Mozambique", metadata=None)
    redirect = flood_prism_url(prism_url, _format_date(date_iso, "YYYY-MM-DD"))
    b64 = capture_screenshot_from_url(
        redirect,
        elements_to_hide=[".MuiDrawer-root", ".MuiList-root", ".MuiGrid-root"],
        crop=Crop(900, 50, 1000, 950),
    )
    title_date = _format_date(date_iso, "DD-Month-YYYY")
    country = copy["country_display_name"]
    phase = status_phase(effective_status)
    phase_prefix = f"{phase} " if phase else ""
    title = (
        f"Flood Anticipatory Actions {phase_prefix}Trigger detected in "
        f"{country} ({title_date})"
    )

    html, text = render_flood_mail(
        title=title,
        trigger_phase=phase,
        trigger_severity=status_severity(effective_status) or effective_status,
        station_groups=station_groups,
        redirect_url=redirect,
        country_display_name=copy["country_display_name"],
        forecast_attribution_line=copy["forecast_attribution_line"],
        disclaimer_authority_html=copy["disclaimer_authority_html"],
        disclaimer_authority_plain=copy["disclaimer_authority_plain"],
        map_alt_country=copy["map_alt_country"],
    )
    asset_dir = __import__("pathlib").Path(__file__).resolve().parent / "assets"
    import base64

    return {
        "html": html,
        "text": text,
        "subject": title,
        "bcc": emails,
        "attachments": [
            {
                "filename": "map-icon.png",
                "path": asset_dir / "mapIcon.png",
                "cid": "map-icon",
            },
            {
                "filename": "arrow-forward-icon.png",
                "path": asset_dir / "arrowForwardIcon.png",
                "cid": "arrow-forward-icon",
            },
            {
                "filename": "flood-map.jpg",
                "content": base64.b64decode(b64),
                "cid": "flood-image-cid",
                "subtype": "jpeg",
            },
        ],
    }


def _tick_one_alert(
    client: httpx.Client,
    conn: Any,
    alert: dict[str, Any],
    *,
    override_emails: list[str] | None,
    now: datetime,
) -> None:
    meta = alert.get("metadata") or {}
    if not isinstance(meta, dict):
        meta = {}
    dates_url = meta.get("floodDatesUrl")
    if not isinstance(dates_url, str) or not dates_url:
        logger.error(
            "Skipping flood alert id=%s: metadata.floodDatesUrl missing or invalid",
            alert.get("id"),
        )
        return

    emails = override_emails or list(alert["emails"])
    dates = fetch_flood_dates_json(client, dates_url)
    latest = latest_flood_date(dates)
    last_states = alert.get("last_states") or {}
    if not isinstance(last_states, dict):
        last_states = {}

    def touch_ran_only(next_states: dict[str, Any]) -> None:
        if override_emails:
            return
        db.update_aa_alert(
            conn,
            alert_id=alert["id"],
            last_states=next_states,
            last_ran_at=now,
            last_triggered_at=None,
        )

    if not latest:
        logger.error("No flood dates for alert id=%s", alert.get("id"))
        touch_ran_only(strip_legacy_moz_flood_key(last_states))
        return

    last_state_key = flood_last_state_key(int(alert["id"]))
    legacy = last_states.get("moz_flood")
    stored = last_states.get(last_state_key) or {}
    last_ref = (
        None
        if override_emails
        else (
            (stored.get("refTime") if isinstance(stored, dict) else None)
            or (legacy.get("refTime") if isinstance(legacy, dict) else None)
        )
    )
    is_new = not last_ref or datetime.fromisoformat(
        latest.replace("Z", "+00:00"),
    ) > datetime.fromisoformat(str(last_ref).replace("Z", "+00:00"))

    if not is_new:
        touch_ran_only(strip_legacy_moz_flood_key(last_states))
        return

    entry = dates[latest]
    trigger_status = str(entry.get("trigger_status") or "not exceeded")
    summary_url = station_summary_url(dates_url, entry.get("station_summary_file"))
    # Per-station last alerts carry over gaps in dates.json or missed runs:
    # each one records its own window end, and the reminder re-sends once
    # that window is over.
    stored_alerts = stored.get("stations") if isinstance(stored, dict) else None
    last_station_alerts: dict[str, dict[str, Any]] | None = None
    if not override_emails:
        last_station_alerts = (
            dict(stored_alerts) if isinstance(stored_alerts, dict) else {}
        )
    station_alerts: dict[str, dict[str, Any]] = {}
    email_copy = resolve_flood_email_copy(
        country=str(alert.get("country") or ""),
        metadata=meta,
    )
    allowed = email_status_allow_list(meta)
    try:
        payload = build_flood_payload(
            client,
            date_iso=latest,
            trigger_status=trigger_status,
            prism_url=str(alert["prism_url"]),
            emails=emails,
            station_summary_url=summary_url,
            is_test=bool(override_emails),
            email_copy=email_copy,
            allowed_statuses=allowed,
            last_station_alerts=last_station_alerts,
            station_alerts_out=station_alerts,
        )
    except StationSummaryUnavailable:
        # Keep the saved state and leave the day unprocessed: the next
        # hourly run tries again.
        logger.error(
            "Flood alert id=%s: station summary for %s unavailable, retrying later",
            alert.get("id"),
            latest,
        )
        touch_ran_only(strip_legacy_moz_flood_key(last_states))
        return
    updated_last_states = {
        **strip_legacy_moz_flood_key(last_states),
        **transform_last_processed_flood(
            latest,
            trigger_status,
            last_state_key,
            station_alerts,
        ),
    }

    if payload:
        smtp_mailer.send_email(
            from_addr="wfp.prism@wfp.org",
            to_addrs="",
            bcc=payload["bcc"],
            subject=payload["subject"],
            text_body=payload["text"],
            html_body=payload["html"],
            attachments=payload["attachments"],
        )
    elif override_emails:
        logger.error("Could not build flood test email payload")
    else:
        logger.info("No flood alert to send (trigger_status=%r)", trigger_status)

    if not override_emails:
        db.update_aa_alert(
            conn,
            alert_id=alert["id"],
            last_states=updated_last_states,
            last_ran_at=now,
            last_triggered_at=now if payload else None,
        )


def run_flood_worker(override_emails: list[str] | None = None) -> None:
    now = datetime.now(timezone.utc)
    with httpx.Client(verify=settings.http_verify_ssl(), timeout=120.0) as client:
        with db.alerts_session() as conn:
            if override_emails:
                alerts = [
                    {
                        "id": 1,
                        "country": "Mozambique",
                        "emails": override_emails,
                        "prism_url": "https://prism.moz.wfp.org/",
                        "last_states": None,
                        "metadata": {"floodDatesUrl": DEFAULT_MOZ_DATES_URL},
                    },
                ]
            else:
                alerts = db.fetch_all_aa_alerts_by_type(conn, "flood")
            if not alerts:
                logger.error("No flood alert rows in anticipatory_action_alerts")
                return
            for alert in alerts:
                try:
                    _tick_one_alert(
                        client,
                        conn,
                        alert,
                        override_emails=override_emails,
                        now=now,
                    )
                except Exception:
                    logger.exception(
                        "Error processing flood AA alert %s",
                        alert.get("id"),
                    )
