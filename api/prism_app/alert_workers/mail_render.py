"""Jinja2 email bodies (replaces ``alerting`` EJS)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from jinja2 import Environment, FileSystemLoader

_TPL = Path(__file__).resolve().parent / "templates"
_env = Environment(
    loader=FileSystemLoader(str(_TPL)),
    # Escape HTML/XML only; plain-text bodies must keep raw "&" in URLs.
    autoescape=lambda name: bool(name) and name.endswith((".html.j2", ".xml.j2")),
)


def render_flood_mail(
    *,
    title: str,
    trigger_phase: str,
    trigger_severity: str,
    station_groups: list[dict[str, Any]],
    redirect_url: str,
    country_display_name: str = "Mozambique",
    forecast_attribution_line: str = ("forecast by GloFAS with data processing by WFP"),
    disclaimer_authority_html: str = (
        "<strong>INGD (Instituto Nacional de Gestão e Redução do Risco de Desastres)</strong>"
    ),
    disclaimer_authority_plain: str = (
        "INGD (Instituto Nacional de Gestão e Redução do Risco de Desastres)"
    ),
    map_alt_country: str = "Mozambique",
) -> tuple[str, str]:
    ctx = {
        "title": title,
        "trigger_phase": trigger_phase,
        "trigger_severity": trigger_severity,
        "station_groups": station_groups,
        "redirect_url": redirect_url,
        "country_display_name": country_display_name,
        "forecast_attribution_line": forecast_attribution_line,
        "disclaimer_authority_html": disclaimer_authority_html,
        "disclaimer_authority_plain": disclaimer_authority_plain,
        "map_alt_country": map_alt_country,
    }
    html = _env.get_template("flood_alert.html.j2").render(**ctx)
    text = _env.get_template("flood_alert.txt.j2").render(**ctx)
    return html, text


def render_storm_mail(
    *,
    alert_title: str,
    cyclone_name: str,
    cyclone_time: str,
    readiness: bool,
    activated_triggers: dict[str, str] | None,
    redirect_url: str,
) -> tuple[str, str]:
    ctx = {
        "alert_title": alert_title,
        "cyclone_name": cyclone_name,
        "cyclone_time": cyclone_time,
        "readiness": readiness,
        "activated_triggers": activated_triggers,
        "redirect_url": redirect_url,
    }
    html = _env.get_template("storm_alert.html.j2").render(**ctx)
    text = _env.get_template("storm_alert.txt.j2").render(**ctx)
    return html, text


def render_threshold_mail(
    *,
    heading_title: str,
    alert_name: str | None,
    layer_title: str,
    layer_server_name: str,
    trigger_date: str,
    stats_message: str,
    prism_url: str,
    deactivate_url: str,
) -> tuple[str, str]:
    ctx = {
        "heading_title": heading_title,
        "alert_name": alert_name,
        "layer_title": layer_title,
        "layer_server_name": layer_server_name,
        "trigger_date": trigger_date,
        "stats_message": stats_message,
        "prism_url": prism_url,
        "deactivate_url": deactivate_url,
    }
    html = _env.get_template("threshold_alert.html.j2").render(**ctx)
    text = _env.get_template("threshold_alert.txt.j2").render(**ctx)
    return html, text


def render_alert_confirmation_mail(
    *, confirm_url: str, expiry_days: int
) -> tuple[str, str]:
    """Double opt-in email. Contains no text supplied by whoever made the request."""
    ctx = {"confirm_url": confirm_url, "expiry_days": expiry_days}
    html = _env.get_template("alert_confirm.html.j2").render(**ctx)
    text = _env.get_template("alert_confirm.txt.j2").render(**ctx)
    return html, text


def render_schedule_export_mail(
    *,
    heading_title: str,
    schedule_name: str,
    layer_title: str,
    layer_id: str,
    country: str,
    map_date: str | None,
    format_label: str,
    download_url: str,
    admin_schedules_url: str,
    prism_url: str | None = None,
) -> tuple[str, str]:
    ctx = {
        "heading_title": heading_title,
        "schedule_name": schedule_name,
        "layer_title": layer_title,
        "layer_id": layer_id,
        "country": country,
        "map_date": map_date,
        "format_label": format_label,
        "download_url": download_url,
        "admin_schedules_url": admin_schedules_url,
        "prism_url": prism_url,
    }
    html = _env.get_template("schedule_export.html.j2").render(**ctx)
    text = _env.get_template("schedule_export.txt.j2").render(**ctx)
    return html, text
