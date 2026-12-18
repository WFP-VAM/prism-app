"""AA storm/flood worker logic tests (ported from Node ``alerting`` Jest suites).

No ``PRISM_ALERTS_DATABASE_URL``, network, or Playwright required.
"""

from __future__ import annotations

from typing import Any
from unittest.mock import MagicMock, patch

import httpx
import pytest
from prism_app.alert_workers.aa_flood import DEFAULT_EMAIL_STATUSES
from prism_app.alert_workers.aa_flood import _format_date as flood_format_date
from prism_app.alert_workers.aa_flood import (
    alert_window_end,
    build_flood_payload,
    display_country_name,
    email_status_allow_list,
    fetch_station_summary,
    filter_rising_stations,
    flood_prism_url,
    group_station_alerts,
    is_flood_reminder_due,
    is_flood_risk_rising,
    latest_flood_date,
    resolve_flood_email_copy,
    should_send_flood_email,
    station_lead_days,
    station_summary_url,
    status_phase,
    status_severity,
    transform_last_processed_flood,
    transform_station_name,
)
from prism_app.alert_workers.aa_storm import (
    WindState,
    build_email_payloads,
    build_prism_storm_url,
    filter_out_already_processed,
    get_latest_available_reports,
    has_landfall_occurred,
    should_send_storm_email,
    transform_reports_to_last_processed,
)


def _mock_json_client(payload: Any) -> httpx.Client:
    response = MagicMock()
    response.json.return_value = payload
    response.raise_for_status = MagicMock()
    response.text = ""
    client = MagicMock(spec=httpx.Client)
    client.get.return_value = response
    return client


def _build_landfall_info(
    landfall_time: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "landfall_time": landfall_time
        or ["2025-01-13 06:00:00", "2025-01-13 18:00:00"],
        "landfall_impact_district": "Mogincual",
        "landfall_impact_intensity": [],
        "landfall_leadtime_hours": [0.0, 12.0],
        "is_coastal": True,
    }


def _build_detailed_report(
    *,
    landfall_detected: bool = False,
    status: str = WindState.monitoring.value,
    affected_48kt: list[str] | None = None,
    affected_64kt: list[str] | None = None,
    landfall_info: dict[str, Any] | None = None,
) -> dict[str, Any]:
    return {
        "forecast_details": {
            "cyclone_name": "ELVIS",
            "season": 20242025,
            "reference_time": "2025-01-31T06:00:00Z",
            "basin": "SWI",
        },
        "landfall_detected": landfall_detected,
        "landfall_info": landfall_info if landfall_info is not None else {},
        "ready_set_results": {
            "status": status,
            "exposed_area_48kt": {
                "affected_districts": affected_48kt or [],
                "polygon": {"type": "Polygon", "coordinates": []},
            },
            "exposed_area_64kt": {
                "affected_districts": affected_64kt or [],
                "polygon": {"type": "Polygon", "coordinates": []},
            },
        },
        "uncertainty_cone": {"type": "Polygon", "coordinates": []},
        "time_series": {},
    }


# --- Storm: get_latest_available_reports ---


@pytest.mark.parametrize(
    ("dates_json", "expected"),
    [
        (
            {
                "2025-01-31": {
                    "elvis": [
                        {
                            "ref_time": "2025-01-31T06:00:00Z",
                            "state": "ready",
                            "path": "elvis/2025-01-31T06:00:00Z.json",
                        },
                    ],
                },
            },
            [
                {
                    "ref_time": "2025-01-31T06:00:00Z",
                    "state": "ready",
                    "path": "elvis/2025-01-31T06:00:00Z.json",
                },
            ],
        ),
        (
            {
                "2025-01-31": {
                    "elvis": [
                        {
                            "ref_time": "2025-01-31T06:00:00Z",
                            "state": "ready",
                            "path": "elvis/2025-01-31T06:00:00Z.json",
                        },
                        {
                            "ref_time": "2025-01-31T06:00:00Z",
                            "state": "monitoring",
                            "path": "elvis/2025-01-31T06:00:00Z.json",
                        },
                    ],
                },
            },
            [
                {
                    "ref_time": "2025-01-31T06:00:00Z",
                    "state": "ready",
                    "path": "elvis/2025-01-31T06:00:00Z.json",
                },
            ],
        ),
        (
            {
                "2025-01-31": {
                    "elvis": [
                        {
                            "ref_time": "2025-01-31T06:00:00Z",
                            "state": "monitoring",
                            "path": "elvis/2025-01-31T06:00:00Z.json",
                        },
                    ],
                },
            },
            [],
        ),
        (
            {
                "2025-01-30": {
                    "07-20242025": [
                        {
                            "ref_time": "2025-01-30T06:00:00Z",
                            "state": "activated_48kt",
                            "path": "07-20242025/2025-01-30T06:00:00Z.json",
                        },
                        {
                            "ref_time": "2025-01-30T12:00:00Z",
                            "state": "activated_64kt",
                            "path": "07-20242025/2025-01-30T12:00:00Z.json",
                        },
                    ],
                    "elvis": [
                        {
                            "ref_time": "2025-01-30T06:00:00Z",
                            "state": "activated_48kt",
                            "path": "elvis/2025-01-30T06:00:00Z.json",
                        },
                        {
                            "ref_time": "2025-01-30T18:00:00Z",
                            "state": "activated_64kt",
                            "path": "elvis/2025-01-30T18:00:00Z.json",
                        },
                    ],
                },
            },
            [
                {
                    "ref_time": "2025-01-30T12:00:00Z",
                    "state": "activated_64kt",
                    "path": "07-20242025/2025-01-30T12:00:00Z.json",
                },
                {
                    "ref_time": "2025-01-30T18:00:00Z",
                    "state": "activated_64kt",
                    "path": "elvis/2025-01-30T18:00:00Z.json",
                },
            ],
        ),
    ],
)
def test_get_latest_available_reports(dates_json: dict, expected: list) -> None:
    client = _mock_json_client(dates_json)
    assert get_latest_available_reports(client) == expected


def test_get_latest_available_reports_empty_on_fetch_failure() -> None:
    client = MagicMock(spec=httpx.Client)
    client.get.side_effect = httpx.HTTPError("fail")
    assert get_latest_available_reports(client) == []


# --- Storm: filter_out_already_processed (Node snapshots) ---


@pytest.mark.parametrize(
    ("available", "last_states", "expected"),
    [
        (
            [
                {
                    "ref_time": "2025-02-09T18:00:00Z",
                    "state": "monitoring",
                    "path": "vince/2025-02-09T18:00:00Z.json",
                },
            ],
            {"vince": {"status": "monitoring", "refTime": "2025-02-09T12:00:00Z"}},
            [
                {
                    "ref_time": "2025-02-09T18:00:00Z",
                    "state": "monitoring",
                    "path": "vince/2025-02-09T18:00:00Z.json",
                },
            ],
        ),
        (
            [
                {
                    "ref_time": "2025-02-09T18:00:00Z",
                    "state": "monitoring",
                    "path": "vince/2025-02-09T18:00:00Z.json",
                },
            ],
            {"vince": {"status": "monitoring", "refTime": "2025-02-09T18:00:00Z"}},
            [],
        ),
        (
            [
                {
                    "ref_time": "2025-02-09T18:00:00Z",
                    "state": "monitoring",
                    "path": "vince/2025-02-09T18:00:00Z.json",
                },
            ],
            None,
            [
                {
                    "ref_time": "2025-02-09T18:00:00Z",
                    "state": "monitoring",
                    "path": "vince/2025-02-09T18:00:00Z.json",
                },
            ],
        ),
        (
            [
                {
                    "ref_time": "2025-02-09T18:00:00Z",
                    "state": "monitoring",
                    "path": "vince/2025-02-09T18:00:00Z.json",
                },
                {
                    "ref_time": "2025-02-09T18:00:00Z",
                    "state": "monitoring",
                    "path": "chido/2025-02-09T18:00:00Z.json",
                },
            ],
            {
                "vince": {"status": "monitoring", "refTime": "2025-02-09T12:00:00Z"},
                "chido": {"status": "monitoring", "refTime": "2025-02-09T12:00:00Z"},
            },
            [
                {
                    "ref_time": "2025-02-09T18:00:00Z",
                    "state": "monitoring",
                    "path": "vince/2025-02-09T18:00:00Z.json",
                },
                {
                    "ref_time": "2025-02-09T18:00:00Z",
                    "state": "monitoring",
                    "path": "chido/2025-02-09T18:00:00Z.json",
                },
            ],
        ),
    ],
)
def test_filter_out_already_processed(
    available: list,
    last_states: dict | None,
    expected: list,
) -> None:
    assert filter_out_already_processed(available, last_states) == expected


def test_transform_reports_to_last_processed() -> None:
    reports = [
        {
            "ref_time": "2025-02-09T18:00:00Z",
            "state": "ready",
            "path": "vince/2025-02-09T18:00:00Z.json",
        },
    ]
    assert transform_reports_to_last_processed(reports) == {
        "vince": {"refTime": "2025-02-09T18:00:00Z", "status": "ready"},
    }


@pytest.mark.parametrize(
    ("status", "exposed48", "exposed64", "past_landfall", "expected"),
    [
        (WindState.ready.value, [], ["Namacurra"], False, True),
        (WindState.monitoring.value, [], ["Namacurra"], False, False),
        (WindState.activated_64kt.value, [], [], False, False),
        (WindState.activated_64kt.value, [], ["Namacurra"], True, False),
    ],
)
def test_should_send_storm_email(
    status: str,
    exposed48: list[str],
    exposed64: list[str],
    past_landfall: bool,
    expected: bool,
) -> None:
    assert (
        should_send_storm_email(status, exposed48, exposed64, past_landfall) is expected
    )


def test_has_landfall_occurred_skipped_in_test_mode() -> None:
    report = {"landfall_info": {"landfall_time": ["a", "2020-01-01T00:00:00Z"]}}
    assert has_landfall_occurred(report, is_test=True) is False


def test_has_landfall_occurred_after_second_timestamp() -> None:
    report = {
        "landfall_info": {
            "landfall_time": ["2025-01-13 06:00:00", "2020-01-01 00:00:00"],
        },
    }
    assert has_landfall_occurred(report, is_test=False) is True


def test_build_prism_storm_url() -> None:
    url = build_prism_storm_url(
        "https://prism.wfp.org/",
        "2025-01-31T06:00:00Z",
    )
    assert url == (
        "https://prism.wfp.org/?hazardLayerIds=anticipatory_action_storm&date=2025-01-31"
    )


@patch("prism_app.alert_workers.aa_storm.capture_screenshot_from_url", return_value="")
def test_build_email_payloads_readiness(mock_shot: MagicMock) -> None:
    short = [
        {
            "ref_time": "2025-01-31T06:00:00Z",
            "state": WindState.ready.value,
            "path": "elvis/2025-01-31T06:00:00Z.json",
        },
    ]
    detailed = _build_detailed_report(
        status=WindState.ready.value,
        affected_64kt=["Namacurra"],
    )
    client = _mock_json_client(detailed)
    payloads = build_email_payloads(
        client,
        short,
        "https://prism.wfp.org",
        ["test@test.com"],
        "mozambique",
        is_test=True,
    )
    assert len(payloads) == 1
    assert "Readiness Triggers" in payloads[0]["subject"]
    assert payloads[0]["bcc"] == ["test@test.com"]
    mock_shot.assert_called_once()


@patch("prism_app.alert_workers.aa_storm.capture_screenshot_from_url", return_value="")
def test_build_email_payloads_continues_after_report_failure(
    mock_shot: MagicMock,
) -> None:
    short = [
        {
            "ref_time": "2025-01-31T06:00:00Z",
            "state": WindState.ready.value,
            "path": "bad/2025-01-31T06:00:00Z.json",
        },
        {
            "ref_time": "2025-02-01T06:00:00Z",
            "state": WindState.ready.value,
            "path": "good/2025-02-01T06:00:00Z.json",
        },
    ]
    detailed = _build_detailed_report(
        status=WindState.ready.value,
        affected_64kt=["Namacurra"],
    )
    bad = MagicMock()
    bad.raise_for_status.side_effect = httpx.HTTPStatusError(
        "404",
        request=MagicMock(),
        response=MagicMock(),
    )
    good = MagicMock()
    good.json.return_value = detailed
    good.raise_for_status = MagicMock()
    client = MagicMock(spec=httpx.Client)
    client.get.side_effect = [bad, good]

    payloads = build_email_payloads(
        client,
        short,
        "https://prism.wfp.org",
        ["test@test.com"],
        "mozambique",
        is_test=True,
    )
    assert len(payloads) == 1
    assert "Readiness Triggers" in payloads[0]["subject"]
    mock_shot.assert_called_once()


@patch("prism_app.alert_workers.aa_storm.capture_screenshot_from_url", return_value="")
def test_build_email_payloads_activation64(mock_shot: MagicMock) -> None:
    short = [
        {
            "ref_time": "2025-01-31T06:00:00Z",
            "state": WindState.activated_64kt.value,
            "path": "elvis/2025-01-31T06:00:00Z.json",
        },
    ]
    detailed = _build_detailed_report(
        status=WindState.activated_64kt.value,
        affected_64kt=["Namacurra"],
    )
    client = _mock_json_client(detailed)
    payloads = build_email_payloads(
        client,
        short,
        "https://prism.wfp.org",
        ["test@test.com"],
        "mozambique",
        is_test=True,
    )
    assert len(payloads) == 1
    assert "> 119 km/h" in payloads[0]["subject"]


@patch("prism_app.alert_workers.aa_storm.capture_screenshot_from_url", return_value="")
def test_build_email_payloads_activation48_no_pilot_districts(
    mock_shot: MagicMock,
) -> None:
    short = [
        {
            "ref_time": "2025-01-31T06:00:00Z",
            "state": WindState.activated_48kt.value,
            "path": "elvis/2025-01-31T06:00:00Z.json",
        },
    ]
    detailed = _build_detailed_report(
        status=WindState.activated_48kt.value,
        affected_48kt=["Angoche"],
    )
    client = _mock_json_client(detailed)
    payloads = build_email_payloads(
        client,
        short,
        "https://prism.wfp.org",
        ["test@test.com"],
        "mozambique",
        is_test=True,
    )
    assert payloads == []
    mock_shot.assert_not_called()


@patch("prism_app.alert_workers.aa_storm.capture_screenshot_from_url", return_value="")
def test_build_email_payloads_activation64_no_exposed_districts(
    mock_shot: MagicMock,
) -> None:
    short = [
        {
            "ref_time": "2025-01-31T06:00:00Z",
            "state": WindState.activated_64kt.value,
            "path": "elvis/2025-01-31T06:00:00Z.json",
        },
    ]
    detailed = _build_detailed_report(
        status=WindState.activated_64kt.value,
        affected_64kt=[],
    )
    client = _mock_json_client(detailed)
    assert (
        build_email_payloads(
            client,
            short,
            "https://prism.wfp.org",
            ["test@test.com"],
            "mozambique",
            is_test=True,
        )
        == []
    )


@patch("prism_app.alert_workers.aa_storm.capture_screenshot_from_url", return_value="")
def test_build_email_payloads_skips_after_landfall(mock_shot: MagicMock) -> None:
    short = [
        {
            "ref_time": "2025-01-31T06:00:00Z",
            "state": WindState.activated_64kt.value,
            "path": "elvis/2025-01-31T06:00:00Z.json",
        },
    ]
    detailed = _build_detailed_report(
        status=WindState.activated_64kt.value,
        affected_64kt=["Namacurra"],
        landfall_info=_build_landfall_info(
            landfall_time=["2025-01-13 06:00:00", "2020-01-01 00:00:00"],
        ),
    )
    client = _mock_json_client(detailed)
    assert (
        build_email_payloads(
            client,
            short,
            "https://prism.wfp.org",
            ["test@test.com"],
            "mozambique",
            is_test=False,
        )
        == []
    )


# --- Flood ---


@pytest.mark.parametrize(
    ("trigger", "expected"),
    [
        ("bankfull", False),
        ("moderate", True),
        ("severe", True),
        ("not exceeded", False),
        ("not_exceeded", False),
        ("activation_moderate", True),
        ("readiness_bankfull", False),
        ("activation_bankfull", False),
        (None, False),
        ("", False),
    ],
)
def test_should_send_flood_email(trigger: str | None, expected: bool) -> None:
    assert should_send_flood_email(trigger) is expected


def test_latest_flood_date() -> None:
    dates = {
        "2025-01-10T00:00:00Z": {"trigger_status": "not exceeded"},
        "2025-01-15T00:00:00Z": {"trigger_status": "moderate"},
    }
    assert latest_flood_date(dates) == "2025-01-15T00:00:00Z"


def test_transform_last_flood() -> None:
    assert transform_last_processed_flood(
        "2025-01-15T00:00:00Z",
        "moderate",
        "flood_alert_4",
    ) == {
        "flood_alert_4": {"status": "moderate", "refTime": "2025-01-15T00:00:00Z"},
    }


def test_email_status_allow_list_override() -> None:
    allowed = email_status_allow_list(
        {
            "emailStatuses": [
                "bankfull",
                "activation_bankfull",
                "readiness_bankfull",
                "activation_severe",
            ]
        }
    )
    assert "bankfull" not in allowed
    assert "activation_bankfull" not in allowed
    assert "readiness_bankfull" not in allowed
    assert should_send_flood_email("bankfull", allowed) is False
    assert should_send_flood_email("activation_bankfull", {"bankfull"}) is False
    assert should_send_flood_email("activation_severe", allowed) is True
    assert should_send_flood_email("moderate", allowed) is False


def test_station_summary_url_replaces_dates_json() -> None:
    assert (
        station_summary_url(
            "https://data.example/aa/flood/moz/dates.json",
            "station_summary.csv",
        )
        == "https://data.example/aa/flood/moz/station_summary.csv"
    )


def test_transform_station_name() -> None:
    assert transform_station_name("beira_port") == "Beira Port"
    assert transform_station_name("Limpopo__Combomune") == "Limpopo Combomune"
    assert transform_station_name("gurue") == "Gurue"
    assert transform_station_name("Buzi em Goonda") == "Buzi em Goonda"
    assert transform_station_name("Limpopo em Xai-Xai") == "Limpopo em Xai-Xai"
    assert (
        transform_station_name(" Namaita em Nampula Marrupula EN 232  (Meluli) ")
        == "Namaita em Nampula Marrupula EN 232 (Meluli)"
    )


def test_flood_format_date() -> None:
    assert flood_format_date("2025-03-05T12:00:00Z", "YYYY-MM-DD") == "2025-03-05"
    assert flood_format_date("2025-03-05T12:00:00Z", "DD-Month-YYYY") == "5-March-2025"


def test_fetch_station_summary_keeps_highest_status() -> None:
    csv_text = (
        "station_name,station_id,river_name,phase,severity,status\n"
        "beira_port,1,zambezi,readiness,severe,readiness_severe\n"
        "beira_port,1,zambezi,activation,moderate,activation_moderate\n"
        "gurue,2,licungo,readiness,bankfull,readiness_bankfull\n"
    )
    client = MagicMock(spec=httpx.Client)
    response = MagicMock()
    response.text = csv_text
    response.raise_for_status = MagicMock()
    client.get.return_value = response
    rows = fetch_station_summary(client, "http://example/stations.csv")
    by_name = {row["station_name"]: row["trigger_status"] for row in rows}
    assert by_name == {
        "Beira Port": "activation_moderate",
        "Gurue": "readiness_bankfull",
    }


def test_fetch_station_summary_joins_on_station_id() -> None:
    csv_text = (
        "station_name,station_id,river_name,phase,severity,status\n"
        "Limpopo__Combomune,33,Limpopo,readiness,moderate,activation_severe\n"
        "limpopo_combomune,33,Limpopo,activation,severe,activation_severe\n"
        "goonda,,Buzi,readiness,severe,readiness_severe\n"
    )
    client = MagicMock(spec=httpx.Client)
    response = MagicMock()
    response.text = csv_text
    response.raise_for_status = MagicMock()
    client.get.return_value = response
    rows = fetch_station_summary(client, "http://example/stations.csv")
    by_name = {row["station_name"]: row["trigger_status"] for row in rows}
    assert by_name == {
        "Limpopo Combomune": "activation_severe",
        "Goonda": "readiness_severe",
    }
    assert len(rows) == 2


def test_flood_prism_url() -> None:
    url = flood_prism_url("https://prism.moz.wfp.org/", "2025-03-05")
    assert "hazardLayerIds=anticipatory_action_flood" in url
    assert "date=2025-03-05" in url


def test_fetch_station_summary_parses_csv() -> None:
    csv_text = (
        "station_name,station_id,river_name,trigger_status\n"
        "beira_port,1,zambezi,moderate\n"
    )
    client = MagicMock(spec=httpx.Client)
    response = MagicMock()
    response.text = csv_text
    response.raise_for_status = MagicMock()
    client.get.return_value = response
    rows = fetch_station_summary(client, "http://example/stations.csv")
    assert rows == [
        {
            "station_name": "Beira Port",
            "station_id": "1",
            "river_name": "zambezi",
            "trigger_status": "moderate",
            "window_begin": "",
            "window_end": "",
            "forecast_issue_date": "",
            "probability": None,
        },
    ]


@patch(
    "prism_app.alert_workers.aa_flood.capture_screenshot_from_url",
    return_value="",
)
def test_build_flood_payload_not_exceeded(mock_shot: MagicMock) -> None:
    client = MagicMock(spec=httpx.Client)
    assert (
        build_flood_payload(
            client,
            date_iso="2025-01-15T00:00:00Z",
            trigger_status="not exceeded",
            prism_url="https://prism.moz.wfp.org/",
            emails=["a@x.com"],
            station_summary_url=None,
        )
        is None
    )
    mock_shot.assert_not_called()


@patch(
    "prism_app.alert_workers.aa_flood.capture_screenshot_from_url",
    return_value="",
)
def test_build_flood_payload_test_mode_not_exceeded(mock_shot: MagicMock) -> None:
    client = MagicMock(spec=httpx.Client)
    payload = build_flood_payload(
        client,
        date_iso="2025-01-15T00:00:00Z",
        trigger_status="not exceeded",
        prism_url="https://prism.moz.wfp.org/",
        emails=["a@x.com"],
        station_summary_url=None,
        is_test=True,
    )
    assert payload is not None
    assert payload["bcc"] == ["a@x.com"]
    mock_shot.assert_called_once()


@patch(
    "prism_app.alert_workers.aa_flood.capture_screenshot_from_url",
    return_value="",
)
def test_build_flood_payload_moderate(mock_shot: MagicMock) -> None:
    csv_text = (
        "station_name,station_id,river_name,trigger_status\n"
        "beira_port,1,zambezi,moderate\n"
    )
    client = MagicMock(spec=httpx.Client)
    response = MagicMock()
    response.text = csv_text
    response.raise_for_status = MagicMock()
    client.get.return_value = response

    payload = build_flood_payload(
        client,
        date_iso="2025-01-15T00:00:00Z",
        trigger_status="moderate",
        prism_url="https://prism.moz.wfp.org/",
        emails=["a@x.com"],
        station_summary_url="http://example/stations.csv",
    )
    assert payload is not None
    assert payload["bcc"] == ["a@x.com"]
    assert "moderate" in payload["html"].lower()
    mock_shot.assert_called_once()


def test_station_lead_days() -> None:
    assert station_lead_days(
        {
            "forecast_issue_date": "2026-03-11",
            "window_begin": "2026-03-13",
            "window_end": "2026-03-15",
        },
    ) == (2, 4)
    assert station_lead_days(
        {
            "forecast_issue_date": "2026-03-11T00:00:00Z",
            "window_begin": "2026-03-13",
            "window_end": "2026-03-13",
        },
    ) == (2, 2)
    assert station_lead_days(
        {"window_begin": "2026-03-13", "window_end": "2026-03-15"},
        issue_iso="2026-03-11T00:00:00Z",
    ) == (2, 4)
    assert station_lead_days({"window_begin": "2026-03-13"}) is None
    assert station_lead_days(
        {"station_name": "Buzi", "trigger_status": "severe"},
    ) == (3, 5)


def test_group_station_alerts_by_status_and_lead() -> None:
    def st(name: str, status: str, begin: str, end: str) -> dict:
        return {
            "station_name": name,
            "trigger_status": status,
            "forecast_issue_date": "2026-03-11",
            "window_begin": begin,
            "window_end": end,
        }

    groups = group_station_alerts(
        [
            st("Goonda", "readiness_moderate", "2026-03-15", "2026-03-19"),
            st("Dombe", "activation_severe", "2026-03-13", "2026-03-15"),
            st("Buzi", "readiness_moderate", "2026-03-15", "2026-03-19"),
            st("Other", "readiness_moderate", "2026-03-14", "2026-03-16"),
            st("Bank", "readiness_bankfull", "2026-03-15", "2026-03-19"),
        ],
        set(DEFAULT_EMAIL_STATUSES),
    )
    assert [(g["status_label"], g["stations"], g["lead_days"]) for g in groups] == [
        ("activation severe", ["Dombe"], (2, 4)),
        ("readiness moderate", ["Other"], (3, 5)),
        ("readiness moderate", ["Goonda", "Buzi"], (4, 8)),
    ]


def test_display_country_name_title_cases_each_word() -> None:
    assert display_country_name("mozambique") == "Mozambique"
    assert display_country_name("sri lanka") == "Sri Lanka"
    assert display_country_name("guinea-bissau") == "Guinea-Bissau"
    assert display_country_name("") == "Mozambique"
    copy = resolve_flood_email_copy(country="mozambique", metadata=None)
    assert copy["country_display_name"] == "Mozambique"
    assert copy["map_alt_country"] == "Mozambique"
    custom = resolve_flood_email_copy(
        country="mozambique",
        metadata={"countryDisplayName": "Republic of Mozambique"},
    )
    assert custom["country_display_name"] == "Republic of Mozambique"


def test_status_phase_and_severity() -> None:
    assert status_phase("activation_severe") == "Activation"
    assert status_severity("readiness_bankfull") == "bankfull"
    assert status_phase("moderate") == ""
    assert status_severity("moderate") == "moderate"


@patch(
    "prism_app.alert_workers.aa_flood.capture_screenshot_from_url",
    return_value="",
)
def test_build_flood_payload_headline_uses_highest_allowed_station(
    mock_shot: MagicMock,
) -> None:
    # Overall status is activation_bankfull (filtered by default), but a
    # readiness_moderate station should still produce a Readiness email.
    csv_text = (
        "station_id,station_name,forecast_issue_date,phase,severity,"
        "window_begin,window_end,status\n"
        "246,dombe,2026-03-11,activation,bankfull,2026-03-13,2026-03-15,"
        "activation_bankfull\n"
        "456,goonda,2026-03-11,readiness,moderate,2026-03-15,2026-03-19,"
        "readiness_moderate\n"
    )
    client = MagicMock(spec=httpx.Client)
    response = MagicMock()
    response.text = csv_text
    response.raise_for_status = MagicMock()
    client.get.return_value = response

    payload = build_flood_payload(
        client,
        date_iso="2026-03-11T00:00:00Z",
        trigger_status="activation_bankfull",
        prism_url="https://prism.moz.wfp.org/",
        emails=["a@x.com"],
        station_summary_url="http://example/stations.csv",
    )
    assert payload is not None
    assert payload["subject"].startswith(
        "Flood Anticipatory Actions Readiness Trigger detected",
    )
    assert "Readiness trigger detection: moderate." in payload["text"]
    assert "readiness moderate threshold at Goonda" in payload["text"]
    assert "within the next 4 to 8 days" in payload["text"]
    assert "Dombe" not in payload["text"]


@patch(
    "prism_app.alert_workers.aa_flood.capture_screenshot_from_url",
    return_value="",
)
def test_build_flood_payload_skips_when_only_filtered_stations(
    mock_shot: MagicMock,
) -> None:
    csv_text = (
        "station_id,station_name,phase,severity,window_begin,window_end,status\n"
        "246,dombe,activation,bankfull,2026-03-13,2026-03-15,activation_bankfull\n"
    )
    client = MagicMock(spec=httpx.Client)
    response = MagicMock()
    response.text = csv_text
    response.raise_for_status = MagicMock()
    client.get.return_value = response
    assert (
        build_flood_payload(
            client,
            date_iso="2026-03-11T00:00:00Z",
            trigger_status="activation_bankfull",
            prism_url="https://prism.moz.wfp.org/",
            emails=["a@x.com"],
            station_summary_url="http://example/stations.csv",
        )
        is None
    )
    assert (
        build_flood_payload(
            client,
            date_iso="2026-03-11T00:00:00Z",
            trigger_status="activation_bankfull",
            prism_url="https://prism.moz.wfp.org/",
            emails=["a@x.com"],
            station_summary_url="http://example/stations.csv",
            is_test=True,
            allowed_statuses={"activation_bankfull", "bankfull"},
        )
        is None
    )
    mock_shot.assert_not_called()


LONG_HEADER = (
    "station_id,station_name,forecast_issue_date,phase,severity,"
    "window_begin,window_end,avg_probability,status\n"
)


def _long_row(sid: int, name: str, phase: str, sev: str, prob: float, status: str):
    return (
        f"{sid},{name},2026-03-11,{phase},{sev},2026-03-14,2026-03-16,"
        f"{prob},{status}\n"
    )


def _csv_client(by_url: dict[str, str]) -> MagicMock:
    client = MagicMock(spec=httpx.Client)

    def get(url: str, **_: Any) -> MagicMock:
        response = MagicMock()
        response.text = by_url[url]
        response.raise_for_status = MagicMock()
        return response

    client.get.side_effect = get
    return client


def test_fetch_station_summary_reads_probability_of_status_row() -> None:
    csv_text = (
        LONG_HEADER
        + _long_row(1, "dombe", "readiness", "severe", 0.4, "activation_moderate")
        + _long_row(1, "dombe", "activation", "moderate", 0.72, "activation_moderate")
        + _long_row(2, "gurue", "readiness", "moderate", 0.1, "not_exceeded")
    )
    rows = fetch_station_summary(_csv_client({"u": csv_text}), "u")
    by_name = {row["station_name"]: row["probability"] for row in rows}
    assert by_name == {"Dombe": 0.72, "Gurue": None}


def test_fetch_station_summary_reads_wide_probability() -> None:
    csv_text = (
        "station_name,station_id,trigger_status,avg_moderate_percentage\n"
        "beira_port,1,moderate,0.55\n"
    )
    rows = fetch_station_summary(_csv_client({"u": csv_text}), "u")
    assert rows[0]["probability"] == 0.55


def test_transform_last_flood_keeps_station_alerts() -> None:
    alerts = {"id:1": {"status": "activation_moderate", "probability": 0.5}}
    assert transform_last_processed_flood(
        "2026-03-11", "activation_moderate", "flood_alert_4", alerts
    ) == {
        "flood_alert_4": {
            "status": "activation_moderate",
            "refTime": "2026-03-11",
            "stations": alerts,
        },
    }


@pytest.mark.parametrize(
    "today,last_alert,expected",
    [
        # No earlier alert while above threshold: new alert.
        ({"trigger_status": "activation_moderate", "probability": 0.5}, None, True),
        # Same status: only a higher probability than the last alert sends.
        (
            {"trigger_status": "activation_moderate", "probability": 0.6},
            {"status": "activation_moderate", "probability": 0.5},
            True,
        ),
        (
            {"trigger_status": "activation_moderate", "probability": 0.5},
            {"status": "activation_moderate", "probability": 0.5},
            False,
        ),
        (
            {"trigger_status": "activation_moderate", "probability": 0.4},
            {"status": "activation_moderate", "probability": 0.5},
            False,
        ),
        # Status up or down wins over probability.
        (
            {"trigger_status": "activation_severe", "probability": 0.3},
            {"status": "activation_moderate", "probability": 0.9},
            True,
        ),
        (
            {"trigger_status": "readiness_severe", "probability": 0.9},
            {"status": "activation_moderate", "probability": 0.3},
            False,
        ),
        # Missing probability never hides an alert.
        (
            {"trigger_status": "activation_moderate", "probability": None},
            {"status": "activation_moderate", "probability": 0.5},
            True,
        ),
    ],
)
def test_is_flood_risk_rising(
    today: dict[str, Any],
    last_alert: dict[str, Any] | None,
    expected: bool,
) -> None:
    assert is_flood_risk_rising(today, last_alert) is expected


def _station(sid: str, name: str, status: str, prob: float | None) -> dict:
    return {
        "station_id": sid,
        "station_name": name,
        "trigger_status": status,
        "probability": prob,
    }


def test_filter_rising_stations_compares_with_last_alert_sent() -> None:
    allowed = set(DEFAULT_EMAIL_STATUSES)
    moderate = "activation_moderate"
    # Day 1: both stations alert.
    day1 = [
        _station("1", "Dombe", moderate, 0.6),
        _station("2", "Gurue", moderate, 0.5),
    ]
    kept, state = filter_rising_stations(day1, {}, allowed, "d1")
    assert [s["station_name"] for s in kept] == ["Dombe", "Gurue"]
    # Day 2: Dombe drops (skipped), Gurue falls below threshold (leaves state).
    day2 = [
        _station("1", "Dombe", moderate, 0.55),
        _station("2", "Gurue", "not_exceeded", None),
    ]
    kept, state = filter_rising_stations(day2, state, allowed, "d2")
    assert [s["station_name"] for s in kept] == ["Gurue"]
    assert list(state) == ["id:1"]
    assert state["id:1"]["probability"] == 0.6
    assert state["id:1"]["date"] == "d1"
    # Day 3: Dombe up from day 2 but still below its day 1 alert: skipped.
    # Gurue is back above threshold: new alert.
    day3 = [
        _station("1", "Dombe", moderate, 0.58),
        _station("2", "Gurue", moderate, 0.4),
    ]
    kept, state = filter_rising_stations(day3, state, allowed, "d3")
    assert [s["station_name"] for s in kept] == ["Gurue"]
    # Day 4: Dombe above its last alert: alerts again, state moves on.
    day4 = [
        _station("1", "Dombe", moderate, 0.65),
        _station("2", "Gurue", moderate, 0.4),
    ]
    kept, state = filter_rising_stations(day4, state, allowed, "d4")
    assert [s["station_name"] for s in kept] == ["Dombe"]
    assert state["id:1"]["probability"] == 0.65
    assert state["id:1"]["date"] == "d4"
    assert state["id:2"]["date"] == "d3"


@patch(
    "prism_app.alert_workers.aa_flood.capture_screenshot_from_url",
    return_value="",
)
def test_build_flood_payload_skips_when_risk_decreasing(mock_shot: MagicMock) -> None:
    today = LONG_HEADER + _long_row(
        1, "dombe", "activation", "moderate", 0.6, "activation_moderate"
    )
    last = {"id:1": {"status": "activation_moderate", "probability": 0.7, "date": "d"}}
    out: dict[str, Any] = {}
    assert (
        build_flood_payload(
            _csv_client({"today": today}),
            date_iso="2026-03-11T00:00:00Z",
            trigger_status="activation_moderate",
            prism_url="https://prism.moz.wfp.org/",
            emails=["a@x.com"],
            station_summary_url="today",
            last_station_alerts=last,
            station_alerts_out=out,
        )
        is None
    )
    assert out == last
    mock_shot.assert_not_called()


@patch(
    "prism_app.alert_workers.aa_flood.capture_screenshot_from_url",
    return_value="",
)
def test_build_flood_payload_lists_only_rising_stations(mock_shot: MagicMock) -> None:
    today = (
        LONG_HEADER
        + _long_row(1, "dombe", "activation", "severe", 0.6, "activation_severe")
        + _long_row(2, "goonda", "activation", "moderate", 0.8, "activation_moderate")
    )
    last = {
        "id:1": {"status": "activation_severe", "probability": 0.7, "date": "d"},
        "id:2": {"status": "activation_moderate", "probability": 0.5, "date": "d"},
    }
    out: dict[str, Any] = {}
    payload = build_flood_payload(
        _csv_client({"today": today}),
        date_iso="2026-03-11T00:00:00Z",
        trigger_status="activation_severe",
        prism_url="https://prism.moz.wfp.org/",
        emails=["a@x.com"],
        station_summary_url="today",
        last_station_alerts=last,
        station_alerts_out=out,
    )
    assert payload is not None
    assert "Goonda" in payload["text"]
    assert "Dombe" not in payload["text"]
    assert "Activation trigger detection: moderate." in payload["text"]
    assert out["id:1"] == last["id:1"]
    assert out["id:2"]["probability"] == 0.8


@patch("prism_app.alert_workers.aa_flood.smtp_mailer.send_email")
@patch("prism_app.alert_workers.aa_flood.db.update_aa_alert")
@patch(
    "prism_app.alert_workers.aa_flood.capture_screenshot_from_url",
    return_value="",
)
def test_tick_saves_last_alerts_across_gaps(
    mock_shot: MagicMock,
    mock_update: MagicMock,
    mock_send: MagicMock,
) -> None:
    from datetime import datetime, timezone

    from prism_app.alert_workers.aa_flood import _tick_one_alert

    base = "https://data.example/aa/flood/moz/"
    files = {
        "2026-03-10": 0.7,
        "2026-03-11": 0.6,
        "2026-03-13": 0.5,
        "2026-03-17": 0.5,
    }
    by_url = {
        f"{base}{day}.csv": LONG_HEADER
        + _long_row(1, "dombe", "activation", "moderate", p, "activation_moderate")
        for day, p in files.items()
    }

    def run(day: str, last_states: dict, missing: str | None = None) -> dict:
        dates = {
            d: {
                "trigger_status": "activation_moderate",
                "station_summary_file": f"{d}.csv",
            }
            for d in files
            if d <= day
        }
        client = _csv_client(
            {url: text for url, text in by_url.items() if url != missing}
        )
        dates_response = MagicMock()
        dates_response.json.return_value = dates
        dates_response.raise_for_status = MagicMock()
        csv_get = client.get.side_effect
        client.get.side_effect = lambda url, **kw: (
            dates_response if url.endswith("dates.json") else csv_get(url, **kw)
        )
        mock_update.reset_mock()
        _tick_one_alert(
            client,
            MagicMock(),
            {
                "id": 4,
                "country": "mozambique",
                "emails": ["a@x.com"],
                "prism_url": "https://prism.moz.wfp.org/",
                "last_states": last_states,
                "metadata": {"floodDatesUrl": f"{base}dates.json"},
            },
            override_emails=None,
            now=datetime.now(timezone.utc),
        )
        return mock_update.call_args.kwargs["last_states"]

    state = run("2026-03-10", {})
    assert mock_send.call_count == 1
    assert state["flood_alert_4"]["stations"]["id:1"]["probability"] == 0.7
    # Next day, lower probability: skipped, last alert kept.
    state = run("2026-03-11", state)
    assert mock_send.call_count == 1
    assert state["flood_alert_4"]["stations"]["id:1"]["probability"] == 0.7
    # 2026-03-12 is missing: the last alert still applies, lower is skipped.
    state = run("2026-03-13", state)
    assert mock_send.call_count == 1
    assert state["flood_alert_4"]["refTime"] == "2026-03-13"
    assert state["flood_alert_4"]["stations"]["id:1"]["probability"] == 0.7
    # The summary fails to load: no email, state and refTime kept for a retry.
    failed = run("2026-03-17", state, missing=f"{base}2026-03-17.csv")
    assert mock_send.call_count == 1
    assert failed == state
    # Retry loads it. The 10 Mar alert window ended on 16 Mar: reminder.
    state = run("2026-03-17", failed)
    assert mock_send.call_count == 2
    assert state["flood_alert_4"]["stations"]["id:1"]["probability"] == 0.5
    assert state["flood_alert_4"]["stations"]["id:1"]["date"] == "2026-03-17"


def test_alert_window_end() -> None:
    assert alert_window_end({"window_end": "2026-12-04"}, "2026-12-01") == "2026-12-04"
    # Legacy files have no window: forecast date plus the legacy last lead day.
    assert alert_window_end({}, "2026-12-01T00:00:00Z") == "2026-12-06"


def test_is_flood_reminder_due() -> None:
    last = {"status": "activation_moderate", "window_end": "2026-12-06"}
    assert not is_flood_reminder_due(last, "2026-12-06")
    assert is_flood_reminder_due(last, "2026-12-07T00:00:00Z")
    assert not is_flood_reminder_due(None, "2026-12-07")
    assert not is_flood_reminder_due({"status": "activation_moderate"}, "2026-12-07")


@pytest.mark.parametrize(
    "later_status,later_prob",
    [
        ("activation_severe", 1.0),  # flat
        ("activation_severe", 0.8),  # lower probability
        ("activation_moderate", 1.0),  # lower status, still above threshold
    ],
)
def test_elevated_station_gets_reminder_after_window(
    later_status: str, later_prob: float
) -> None:
    allowed = set(DEFAULT_EMAIL_STATUSES)
    state: dict[str, Any] = {}
    sent = []
    for day in range(1, 14):
        status, prob = (
            ("activation_severe", 1.0) if day == 1 else (later_status, later_prob)
        )
        station = _station("1", "Chibuto", status, prob)
        station["window_begin"] = f"2026-12-{day + 3:02d}"
        station["window_end"] = f"2026-12-{day + 5:02d}"
        kept, state = filter_rising_stations(
            [station], state, allowed, f"2026-12-{day:02d}"
        )
        if kept:
            sent.append(day)
    # First alert covers 4-6 Dec: reminder on 7 Dec, which covers 10-12 Dec.
    assert sent == [1, 7, 13]
