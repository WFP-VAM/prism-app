"""Tests for GET /aa/alerts/latest (admin-only list of sent AA alerts)."""

from __future__ import annotations

import os
from collections.abc import Generator
from datetime import datetime, timezone
from unittest.mock import patch
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from prism_app.aa_alerts.latest_sent import SentAAAlert, list_latest_sent_aa_alerts
from prism_app.auth.deps import require_prism_session
from prism_app.auth.permission_codes import ADMIN_ACCESS, MAP_EXPORTS_MANAGE
from prism_app.database.anticipatory_action_alerts_model import (
    AnticipatoryActionAlertType,
)
from prism_app.database.user_model import User
from prism_app.main import app
from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError

_USER = User.model_construct(
    id=UUID("00000000-0000-4000-8000-000000000321"),
    ciam_sub="ciam-sub-admin",
    email="admin@example.org",
    name="Admin User",
)


def _client_with_codes(codes: set[str]) -> Generator[TestClient, None, None]:
    def override_prism_session():
        return _USER, codes, {code: None for code in codes}

    app.dependency_overrides[require_prism_session] = override_prism_session
    with TestClient(app) as client:
        yield client
    app.dependency_overrides.clear()


@pytest.fixture
def admin_client() -> Generator[TestClient, None, None]:
    yield from _client_with_codes({ADMIN_ACCESS})


@pytest.fixture
def non_admin_client() -> Generator[TestClient, None, None]:
    yield from _client_with_codes({MAP_EXPORTS_MANAGE})


def _sample_alert() -> SentAAAlert:
    return SentAAAlert(
        id=7,
        country="mozambique",
        type=AnticipatoryActionAlertType.storm,
        sent_at=datetime(2026, 11, 30, 6, 0, tzinfo=timezone.utc),
        last_ran_at=datetime(2026, 11, 30, 6, 5, tzinfo=timezone.utc),
        prism_url="https://prism.moz.wfp.org",
        recipient_count=3,
        last_states={"07-20262027": {"status": "ready", "refTime": "2026-11-30"}},
    )


def test_requires_admin_permission(non_admin_client: TestClient) -> None:
    r = non_admin_client.get("/aa/alerts/latest")
    assert r.status_code == 403


def test_503_when_db_inactive(admin_client: TestClient) -> None:
    with patch("prism_app.main.alert_db") as mock_db:
        mock_db.active = False
        r = admin_client.get("/aa/alerts/latest")
    assert r.status_code == 503


def test_returns_alerts_without_emails(admin_client: TestClient) -> None:
    with patch("prism_app.main.alert_db") as mock_db:
        mock_db.active = True
        mock_db.engine = object()
        with patch(
            "prism_app.main.list_latest_sent_aa_alerts",
            return_value=[_sample_alert()],
        ) as m:
            r = admin_client.get("/aa/alerts/latest")
    assert r.status_code == 200, r.text
    payload = r.json()
    assert len(payload) == 1
    item = payload[0]
    assert item["recipient_count"] == 3
    assert item["sent_at"].startswith("2026-11-30T06:00:00")
    assert item["type"] == "storm"
    assert "emails" not in item
    assert "@" not in r.text
    m.assert_called_once_with(mock_db.engine, limit=20, alert_type=None, country=None)


def test_forwards_filters(admin_client: TestClient) -> None:
    with patch("prism_app.main.alert_db") as mock_db:
        mock_db.active = True
        mock_db.engine = object()
        with patch("prism_app.main.list_latest_sent_aa_alerts", return_value=[]) as m:
            r = admin_client.get(
                "/aa/alerts/latest",
                params={"limit": 5, "type": "flood", "country": "mozambique"},
            )
    assert r.status_code == 200
    m.assert_called_once_with(
        mock_db.engine,
        limit=5,
        alert_type=AnticipatoryActionAlertType.flood,
        country="mozambique",
    )


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 201}, {"type": "x"}])
def test_rejects_invalid_params(admin_client: TestClient, params) -> None:
    r = admin_client.get("/aa/alerts/latest", params=params)
    assert r.status_code == 422


@pytest.fixture
def pg_engine():
    url = os.getenv("PRISM_ALERTS_DATABASE_URL")
    if not url:
        pytest.skip("PRISM_ALERTS_DATABASE_URL not set")
    engine = create_engine(url, connect_args={"connect_timeout": 3})
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        pytest.skip(f"Alerts database unreachable: {exc}")
    yield engine
    engine.dispose()


def test_query_against_postgres(pg_engine) -> None:
    """Only triggered rows, newest first, with a count instead of addresses."""
    insert = text("""
        INSERT INTO anticipatory_action_alerts
            (country, type, emails, prism_url, last_triggered_at, last_states)
        VALUES (:country, CAST(:type AS anticipatory_action_alerts_type_enum),
                :emails, 'https://prism.test', :ts, CAST(:states AS jsonb))
        RETURNING id
        """)
    conn = pg_engine.connect()
    trans = conn.begin()
    try:
        rows = [
            (
                "zz-test-old",
                "storm",
                ["a@x.org"],
                datetime(2026, 1, 1, tzinfo=timezone.utc),
            ),
            (
                "zz-test-new",
                "flood",
                ["a@x.org", "b@x.org"],
                datetime(2026, 2, 1, tzinfo=timezone.utc),
            ),
            ("zz-test-never", "storm", ["c@x.org"], None),
        ]
        for country, atype, emails, ts in rows:
            conn.execute(
                insert,
                {
                    "country": country,
                    "type": atype,
                    "emails": emails,
                    "ts": ts,
                    "states": '{"k": {"status": "ready", "refTime": "2026-02-01"}}',
                },
            )

        class _ConnEngine:
            """Run the query inside this test's transaction."""

            def connect(self):
                class _Ctx:
                    def __enter__(self_inner):
                        return conn

                    def __exit__(self_inner, *exc):
                        return False

                return _Ctx()

        result = [
            a
            for a in list_latest_sent_aa_alerts(_ConnEngine(), limit=200)  # type: ignore[arg-type]
            if a.country.startswith("zz-test-")
        ]
        assert [a.country for a in result] == ["zz-test-new", "zz-test-old"]
        assert [a.recipient_count for a in result] == [2, 1]
        assert result[0].last_states == {
            "k": {"status": "ready", "refTime": "2026-02-01"}
        }
        assert "@" not in "".join(a.model_dump_json() for a in result)

        flood_only = list_latest_sent_aa_alerts(
            _ConnEngine(),  # type: ignore[arg-type]
            alert_type=AnticipatoryActionAlertType.flood,
            country="ZZ-TEST-NEW",
        )
        assert [a.country for a in flood_only] == ["zz-test-new"]
    finally:
        trans.rollback()
        conn.close()
