"""Tests: allowed origins and hosts, alert confirmation, /stats URL checks, DuckDB zones."""

import os
import socket
from unittest.mock import MagicMock, patch

import duckdb
import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from prism_app import alert_signup, allowed_hosts, outbound
from prism_app.alert_workers.threshold_worker import is_safe_alert_row
from prism_app.auth.origins import is_trusted_origin
from prism_app.caching import _get_cached_filepath, cache_file
from prism_app.main import app
from prism_app.models import StatsModel, WfsParamsModel
from prism_app.outbound import (
    UnsafeURLError,
    check_outbound_url,
    safe_download,
    validate_outbound_url,
    validate_parquet_zones_path,
)
from prism_app.zonal_stats import _read_zones, build_parquet_zones_query
from pydantic import ValidationError

client = TestClient(app)

ALLOWED_TIF = "https://prism-wfp.s3.us-east-2.amazonaws.com/api-test/a.tif"
ALLOWED_ZONES = "https://prism-wfp.s3.us-east-2.amazonaws.com/api-test/zones.json"
ALLOWED_PARQUET = (
    "s3://prism-vector-storage/universal_admin_boundaries/"
    "admin_level=2/admin_boundaries.parquet"
)
EVIL_ORIGIN = "https://evil.example"


def _fake_dns(*addresses):
    def _getaddrinfo(host, port, *args, **kwargs):
        return [
            (socket.AF_INET6 if ":" in a else socket.AF_INET, 1, 6, "", (a, port))
            for a in addresses
        ]

    return _getaddrinfo


@pytest.fixture(autouse=True)
def _fresh_refusal_log():
    allowed_hosts._reset_logged_hosts()
    yield
    allowed_hosts._reset_logged_hosts()


# --- CORS -----------------------------------------------------------------


@pytest.mark.parametrize(
    "origin",
    [
        "https://prism.wfp.org",
        "https://prism.moz.wfp.org",
        "http://localhost:3000",
        "https://prism-frontend--prism-master-mozambique-ab12cd.web.app",
        "https://staging-prism-frontend--2110-xyz.web.app",
        "https://training.dsqr7eefkaq21.amplifyapp.com",
        "https://staging.dkr9o3t8h8nvn.amplifyapp.com",
    ],
)
def test_trusted_origins(origin):
    assert is_trusted_origin(origin)


@pytest.mark.parametrize(
    "origin",
    [
        EVIL_ORIGIN,
        "null",
        "",
        None,
        "http://prism.wfp.org",  # https only
        "https://wfp.org.evil.example",
        "https://evilwfp.org",
        "https://evilprism-frontend--x.web.app",
        "https://prism-frontend.evil.web.app",
        "https://staging.d1abc.amplifyapp.com",  # unknown Amplify app id
        "https://dsqr7eefkaq21.amplifyapp.com.evil.example",
        "http://localhost:8080",
    ],
)
def test_untrusted_origins(origin):
    assert not is_trusted_origin(origin)


def test_custom_country_site_trusted(monkeypatch):
    monkeypatch.setitem(
        allowed_hosts.CUSTOM_COUNTRY_SITES, "testland", "prism.example.gov"
    )
    assert is_trusted_origin("https://prism.example.gov")
    assert is_trusted_origin("https://staging.prism.example.gov")
    validate_outbound_url("https://prism.example.gov/data/adm1.json")
    assert not is_trusted_origin("https://prism.example.gov.evil.example")


def test_export_and_login_use_same_frontend_list():
    from prism_app.auth.auth_oidc import _is_allowed_frontend_redirect_origin
    from prism_app.utils import validate_export_url

    good = "https://staging.dkr9o3t8h8nvn.amplifyapp.com"
    bad = "https://evilprism-frontend--x.web.app"
    assert _is_allowed_frontend_redirect_origin(good)
    assert not _is_allowed_frontend_redirect_origin(bad)
    validate_export_url(f"{good}/?date=2026-01-01")
    with pytest.raises(ValueError):
        validate_export_url(f"{bad}/?date=2026-01-01")


def test_cors_untrusted_origin_gets_no_credentials():
    r = client.get(
        "/version", headers={"Origin": EVIL_ORIGIN, "Cookie": "prism_session=x"}
    )
    assert r.headers.get("access-control-allow-credentials") is None

    pre = client.options(
        "/whoami",
        headers={
            "Origin": EVIL_ORIGIN,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert pre.headers.get("access-control-allow-origin") == "*"
    assert pre.headers.get("access-control-allow-credentials") is None


def test_cors_trusted_origin_gets_credentials():
    origin = "https://prism.wfp.org"
    r = client.get("/version", headers={"Origin": origin})
    assert r.headers.get("access-control-allow-origin") == origin
    assert r.headers.get("access-control-allow-credentials") == "true"

    pre = client.options(
        "/whoami",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert pre.status_code == 200
    assert pre.headers.get("access-control-allow-origin") == origin
    assert pre.headers.get("access-control-allow-credentials") == "true"


def test_cors_anonymous_stats_still_allowed_from_any_origin():
    r = client.options(
        "/stats",
        headers={
            "Origin": "https://some-prism-deployment.example",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert r.status_code == 200
    assert r.headers.get("access-control-allow-origin") == "*"


# --- CSRF origin check ------------------------------------------------------


def test_csrf_cross_site_write_with_session_cookie_refused():
    r = client.post(
        "/export-map/jobs",
        json={},
        headers={"Origin": EVIL_ORIGIN, "Cookie": "prism_session=abc"},
    )
    assert r.status_code == 403
    assert r.text == "Cross-site request refused."


@pytest.mark.parametrize("method", ["put", "patch", "delete"])
def test_csrf_other_unsafe_methods_refused(method):
    r = getattr(client, method)(
        "/export-map/jobs/1",
        headers={"Origin": EVIL_ORIGIN, "Cookie": "prism_session=abc"},
    )
    assert r.status_code == 403


def test_csrf_null_origin_and_foreign_referer_refused():
    r = client.post(
        "/stats", json={}, headers={"Origin": "null", "Cookie": "prism_session=a"}
    )
    assert r.status_code == 403
    r = client.post(
        "/stats",
        json={},
        headers={"Referer": f"{EVIL_ORIGIN}/page", "Cookie": "prism_session=a"},
    )
    assert r.status_code == 403


def test_csrf_allows_trusted_same_origin_and_cookieless_requests():
    # Trusted frontend: reaches the handler (422 = body validation).
    r = client.post(
        "/stats",
        json={},
        headers={"Origin": "https://prism.wfp.org", "Cookie": "prism_session=a"},
    )
    assert r.status_code == 422
    # Same origin as the API (admin panel): TestClient host is "testserver".
    r = client.post(
        "/stats",
        json={},
        headers={"Origin": "http://testserver", "Cookie": "prism_session=a"},
    )
    assert r.status_code == 422
    # No session cookie: anonymous /stats keeps working.
    r = client.post("/stats", json={}, headers={"Origin": EVIL_ORIGIN})
    assert r.status_code == 422


# --- POST /alerts -----------------------------------------------------------


def _alert_payload():
    return {
        "email": "victim@example.com",
        "prism_url": "https://attacker.example/login",
        "alert_name": "Urgent",
        "alert_config": {
            "id": "x",
            "title": "Flood warning",
            "type": "wms",
            "baseUrl": "https://attacker.example/wms",
            "serverLayerName": "x",
        },
        "zones": {"type": "FeatureCollection", "name": "z", "features": []},
        "min": 0,
    }


def test_post_alerts_attacker_payload_rejected_without_db_write():
    with patch("prism_app.main.alert_db") as alert_db, patch(
        "prism_app.alert_signup.smtp_mailer.send_email"
    ) as send:
        alert_db.active = True
        r = client.post("/alerts", json=_alert_payload())
    assert r.status_code == 422
    alert_db.write.assert_not_called()
    send.assert_not_called()


def test_post_alerts_creates_inactive_and_emails_only_confirmation():
    payload = _alert_payload()
    payload["prism_url"] = "https://prism.wfp.org/"
    payload["alert_config"]["baseUrl"] = "https://api.earthobservation.vam.wfp.org/ows/"
    alert_signup.ip_limiter.reset()
    with patch("prism_app.main.alert_db") as alert_db, patch(
        "prism_app.alert_signup.smtp_mailer.send_email"
    ) as send:
        alert_db.active = True
        alert_db.count_for_email.return_value = (0, 0)
        r = client.post("/alerts", json=payload)
    assert r.status_code == 202
    written = alert_db.write.call_args.args[0]
    assert written.active is False and written.confirmed_at is None
    assert send.call_count == 1
    body = send.call_args.kwargs["text_body"]
    assert written.token in body
    assert "Urgent" not in body and "Flood warning" not in body


def test_threshold_worker_skips_unconfirmed_rows():
    from prism_app.alert_workers import db as worker_db

    sql = str(worker_db._ALERT_SELECT)
    assert "confirmed_at IS NOT NULL" in sql


def test_threshold_worker_skips_untrusted_rows():
    with patch("socket.getaddrinfo", _fake_dns("93.184.216.34")):
        good = {
            "alert_config": {
                "baseUrl": "https://api.earthobservation.vam.wfp.org/ows/"
            },
            "prism_url": "https://prism.wfp.org/",
        }
        assert is_safe_alert_row(good)
        assert not is_safe_alert_row(
            {**good, "prism_url": "https://attacker.example/login"}
        )
        assert not is_safe_alert_row(
            {**good, "alert_config": {"baseUrl": "https://attacker.example/wms"}}
        )
    with patch("socket.getaddrinfo", _fake_dns("169.254.169.254")):
        assert not is_safe_alert_row(good)


# --- Outbound URL checks -----------------------------------------------------


@pytest.mark.parametrize(
    "url",
    [
        "https://api.earthobservation.vam.wfp.org/ows/wcs?x=1",
        "https://prism.wfp.org/data/boundaries.json",
        "https://prism-admin-boundaries.s3.us-east-2.amazonaws.com/mng.json",
        "https://kyrgyzstan.sibelius-datacube.org:5000/wcs",
        "https://prism-frontend--prism-master-kgz-a1b2.web.app/data/k.json",
        "https://main.dkr9o3t8h8nvn.amplifyapp.com/data/mozambique/adm2.json",
    ],
)
def test_allowed_urls(url):
    validate_outbound_url(url)


@pytest.mark.parametrize(
    "url",
    [
        "http://169.254.169.254/latest/meta-data/",
        "http://127.0.0.1:8000/admin",
        "http://localhost/",
        "http://db:5432/",
        "https://attacker.example/x.tif",
        "https://evilwfp.org/x.tif",
        "https://staging.d1abc.amplifyapp.com/zones.json",
        "https://wfp.org.attacker.example/x.tif",
        "https://user:pass@prism.wfp.org/x.tif",
        "file:///etc/passwd",
        "ftp://prism.wfp.org/x",
        "gopher://prism.wfp.org/x",
        "https://prism.wfp.org\\@attacker.example/x",
        "/etc/passwd",
        "",
    ],
)
def test_rejected_urls(url):
    with pytest.raises(UnsafeURLError):
        validate_outbound_url(url)


def test_data_hosts_list(monkeypatch):
    with pytest.raises(UnsafeURLError):
        validate_outbound_url("https://data.example.org/x.tif")
    monkeypatch.setattr(
        allowed_hosts, "DATA_HOSTS", (*allowed_hosts.DATA_HOSTS, "data.example.org")
    )
    validate_outbound_url("https://data.example.org/x.tif")
    with pytest.raises(UnsafeURLError):
        validate_outbound_url("https://sub.data.example.org/x.tif")


@pytest.mark.parametrize(
    "address",
    [
        "127.0.0.1",
        "10.0.0.5",
        "172.17.0.2",
        "192.168.1.1",
        "169.254.169.254",
        "100.64.0.1",
        "0.0.0.0",
        "::1",
        "fd00::1",
        "fe80::1",
        "::ffff:127.0.0.1",
        "224.0.0.1",
    ],
)
def test_allowed_host_resolving_to_internal_address_rejected(address):
    with patch("socket.getaddrinfo", _fake_dns(address)):
        with pytest.raises(UnsafeURLError):
            check_outbound_url(ALLOWED_TIF)


def test_any_internal_address_in_resolution_rejected():
    with patch("socket.getaddrinfo", _fake_dns("52.0.0.1", "10.0.0.1")):
        with pytest.raises(UnsafeURLError):
            check_outbound_url(ALLOWED_TIF)


def _response(status=200, headers=None, chunks=(b"data",)):
    r = MagicMock()
    r.status_code = status
    r.headers = headers or {}
    r.is_redirect = status in (301, 302, 303, 307, 308)
    r.iter_content.return_value = list(chunks)
    if status >= 400:
        import requests

        r.raise_for_status.side_effect = requests.HTTPError(str(status))
    return r


def test_safe_download_verifies_tls_and_disables_auto_redirects(tmp_path):
    dest = str(tmp_path / "out.tif")
    with patch("socket.getaddrinfo", _fake_dns("52.0.0.1")), patch(
        "requests.Session.get", return_value=_response()
    ) as get:
        safe_download(ALLOWED_TIF, dest)
    kwargs = get.call_args.kwargs
    assert kwargs["verify"] is True
    assert kwargs["allow_redirects"] is False
    assert kwargs["stream"] is True
    assert kwargs["timeout"]
    assert open(dest, "rb").read() == b"data"


def test_safe_download_rechecks_redirect_target(tmp_path):
    dest = str(tmp_path / "out.tif")
    redirect = _response(
        302, {"location": "http://169.254.169.254/latest/meta-data/"}, ()
    )
    with patch("socket.getaddrinfo", _fake_dns("52.0.0.1")), patch(
        "requests.Session.get", return_value=redirect
    ) as get:
        with pytest.raises(UnsafeURLError):
            safe_download(ALLOWED_TIF, dest)
    assert get.call_count == 1
    assert not os.path.exists(dest)


def test_safe_download_size_cap(tmp_path, monkeypatch):
    monkeypatch.setattr(outbound, "MAX_DOWNLOAD_BYTES", 10)
    dest = str(tmp_path / "out.tif")
    with patch("socket.getaddrinfo", _fake_dns("52.0.0.1")), patch(
        "requests.Session.get", return_value=_response(chunks=(b"x" * 8, b"x" * 8))
    ):
        with pytest.raises(outbound.DownloadTooLargeError):
            safe_download(ALLOWED_TIF, dest)
    assert not os.path.exists(dest)
    assert os.listdir(tmp_path) == []


def test_tls_insecure_hosts_opt_in(tmp_path, monkeypatch):
    monkeypatch.setattr(
        allowed_hosts, "TLS_INSECURE_HOSTS", ("prism-wfp.s3.us-east-2.amazonaws.com",)
    )
    with patch("socket.getaddrinfo", _fake_dns("52.0.0.1")), patch(
        "requests.Session.get", return_value=_response()
    ) as get:
        safe_download(ALLOWED_TIF, str(tmp_path / "out.tif"))
    assert get.call_args.kwargs["verify"] is False


def test_cache_file_rejects_disallowed_url_even_when_cached():
    evil = "http://169.254.169.254/latest/meta-data/iam"
    cached = _get_cached_filepath(prefix="raster", cache_lookup=evil, extension="tif")
    with open(cached, "w") as f:
        f.write("stale")
    try:
        with pytest.raises(HTTPException) as exc:
            cache_file(prefix="raster", url=evil, extension="tif")
        assert exc.value.status_code == 400
    finally:
        os.remove(cached)


# --- /stats request model -----------------------------------------------------


def _stats(**overrides):
    payload = {"geotiff_url": ALLOWED_TIF, "zones_url": ALLOWED_ZONES}
    payload.update(overrides)
    return StatsModel(**payload)


def test_stats_model_accepts_frontend_shapes():
    _stats()
    _stats(zones_url=ALLOWED_PARQUET, iso3_filter="moz", admin_level=2)
    _stats(mask_url="https://api.earthobservation.vam.wfp.org/ows/wcs?x=1")
    WfsParamsModel(
        key="label",
        layer_name="l",
        time="2022-05-11",
        url="https://geonode.wfp.org/geoserver/ows",
    )


@pytest.mark.parametrize(
    "overrides",
    [
        {"geotiff_url": "http://169.254.169.254/latest/meta-data/"},
        {"geotiff_url": "https://attacker.example/x.tif"},
        {"mask_url": "http://127.0.0.1:8000/x.tif"},
        {"zones_url": "http://localhost/zones.json"},
        {"zones_url": "file:///etc/passwd"},
        {"zones_url": "/etc/passwd"},
        {"zones_url": "/cache/zones.parquet"},
        {"zones_url": "s3://another-bucket/zones.parquet"},
        {"zones_url": "https://attacker.example/zones.parquet"},
        {"zones_url": "s3://prism-vector-storage/../secret/x.parquet"},
        {"zones_url": "s3://prism-vector-storage//x.parquet"},
        {"zones_url": "s3://prism-vector-storage/x', hive_partitioning=1) --.parquet"},
        {"zones_url": "s3://prism-vector-storage/x.parquet?.parquet"},
        {"iso3_filter": "MOZ' OR 1=1 --"},
        {"iso3_filter": "../../etc"},
    ],
)
def test_stats_model_rejects(overrides):
    with pytest.raises(ValidationError):
        _stats(**overrides)


def test_wfs_url_rejected():
    with pytest.raises(ValidationError):
        WfsParamsModel(
            key="label", layer_name="l", time="2022-05-11", url="http://10.0.0.1/ows"
        )


def test_stats_endpoint_rejects_ssrf_before_fetching():
    with patch("prism_app.outbound.safe_download") as download:
        r = client.post(
            "/stats",
            json={
                "geotiff_url": "http://169.254.169.254/latest/meta-data/",
                "zones_url": ALLOWED_ZONES,
            },
        )
        assert r.status_code == 422
        r = client.post(
            "/stats",
            json={
                "geotiff_url": ALLOWED_TIF,
                "zones_url": "s3://another-bucket/zones.parquet",
            },
        )
        assert r.status_code == 422
    download.assert_not_called()


# --- DuckDB zones query --------------------------------------------------------


def test_parquet_prefix_configurable(monkeypatch):
    with pytest.raises(UnsafeURLError):
        validate_parquet_zones_path("s3://staging-vector/Boundaries/x.parquet")
    monkeypatch.setattr(
        outbound, "PARQUET_ZONES_PREFIXES", ("s3://staging-vector/Boundaries/",)
    )
    validate_parquet_zones_path("s3://staging-vector/Boundaries/x.parquet")


def test_parquet_query_text_never_contains_caller_values():
    hostile = "MOZ' OR 1=1 --"
    sql, params = build_parquet_zones_query(
        admin_level=2,
        bbox=(1.0, 2.0, 3.0, 4.0),
        simplify_tolerance=0.01,
        iso3_filter=hostile,
    )
    assert hostile not in sql
    assert "'" not in sql
    assert params["iso3"] == hostile
    assert params["admin_level"] == 2
    assert "$zones_path" in sql


def test_parquet_query_treats_hostile_values_as_data(tmp_path):
    path = str(tmp_path / "zones.parquet")
    pq.write_table(
        pa.table({"admin_level": [1, 2, 2], "iso3": ["MOZ", "MOZ", "KEN"]}), path
    )
    con = duckdb.connect()
    sql, params = build_parquet_zones_query(admin_level=2, iso3_filter="MOZ")
    con.execute(sql, {**params, "zones_path": path})
    assert con.sql("select iso3 from filtered_zones").fetchall() == [("MOZ",)]

    con = duckdb.connect()
    sql, params = build_parquet_zones_query(iso3_filter="MOZ' OR '1'='1")
    con.execute(sql, {**params, "zones_path": path})
    assert con.sql("select count(*) from filtered_zones").fetchone() == (0,)


def test_read_zones_rejects_unlisted_parquet_before_connecting():
    with patch("prism_app.zonal_stats.setup_duckdb_connection") as setup:
        for bad in (
            "/etc/x.parquet",
            "s3://another-bucket/x.parquet",
            "s3://prism-vector-storage/x'.parquet",
        ):
            with pytest.raises(UnsafeURLError):
                _read_zones(bad)
    setup.assert_not_called()


# --- Refusal logging --------------------------------------------------------


def _refusals(caplog):
    return [
        r.getMessage()
        for r in caplog.records
        if r.getMessage().startswith("untrusted host refused")
    ]


def _swallow(func, *args):
    with pytest.raises(ValueError):
        func(*args)


def _refuse_private_ip():
    with patch("socket.getaddrinfo", _fake_dns("10.0.0.5")):
        outbound.resolve_public_addresses("internal.example", 443)


def _refuse_alert_link():
    from prism_app.models import AlertsModel
    from prism_app.sample_requests import alert_data

    AlertsModel(
        **{**alert_data, "prism_url": "https://me:pw@bad.example/?email=a@b.org"}
    )


@pytest.mark.parametrize(
    "refuse, expected",
    [
        (
            lambda: validate_outbound_url("https://bad.example/a.tif?token=s3cret"),
            "kind=stats-host host=bad.example",
        ),
        (_refuse_private_ip, "kind=stats-private-ip host=internal.example"),
        (_refuse_alert_link, "kind=alert-link host=bad.example"),
    ],
)
def test_refused_host_logged_once(caplog, refuse, expected):
    _swallow(refuse)
    _swallow(refuse)
    assert _refusals(caplog) == [f"untrusted host refused: {expected}"]


def test_refused_export_login_and_worker_hosts_logged_once(caplog):
    from prism_app.auth.auth_oidc import _is_allowed_frontend_redirect_origin
    from prism_app.utils import validate_export_url

    for _ in range(2):
        _swallow(validate_export_url, "https://bad.example/?date=2026-01-01&t=a@b.org")
        assert not _is_allowed_frontend_redirect_origin("https://bad.example")
        assert not is_safe_alert_row(
            {"alert_config": {"baseUrl": "https://bad.example/wcs?key=1"}}
        )
    messages = _refusals(caplog)
    assert sorted(m.split("kind=")[1] for m in messages) == [
        "alert-worker host=bad.example",
        "export host=bad.example",
        "login-redirect host=bad.example",
        "stats-host host=bad.example",
    ]
    assert not any("?" in m or "@" in m for m in messages)


def test_refused_signed_in_calls_logged_once(caplog):
    cookie = {"Cookie": "prism_session=cookie-value"}
    for _ in range(2):
        client.get("/version", headers={"Origin": EVIL_ORIGIN, **cookie})
        r = client.post("/version", headers={"Origin": EVIL_ORIGIN, **cookie})
        assert r.status_code == 403
    assert _refusals(caplog) == [
        "untrusted host refused: kind=cors-credentials host=evil.example",
        "untrusted host refused: kind=csrf host=evil.example",
    ]
    assert "cookie-value" not in caplog.text


def test_accepted_or_anonymous_calls_not_logged(caplog):
    cookie = {"Cookie": "prism_session=x"}
    client.get("/version", headers={"Origin": EVIL_ORIGIN})
    client.get("/version", headers={"Origin": "https://prism.wfp.org", **cookie})
    client.get("/version", headers={"Origin": "http://testserver", **cookie})
    client.get("/version", headers={"Referer": EVIL_ORIGIN + "/login", **cookie})
    assert _refusals(caplog) == []


def test_refusal_log_is_sanitized_and_bounded(caplog):
    allowed_hosts.log_untrusted_host("export", "a@b.example?x=1\nFAKE line")
    assert _refusals(caplog) == [
        "untrusted host refused: kind=export host=a_b.example_x_1_fake_line"
    ]
    for i in range(allowed_hosts._MAX_LOGGED_HOSTS + 5):
        allowed_hosts.log_untrusted_host("export", f"h{i}.example")
    assert len(allowed_hosts._logged_hosts) <= allowed_hosts._MAX_LOGGED_HOSTS


def test_lapsed_mongolia_domain_not_trusted():
    assert not allowed_hosts.is_data_host("prism-mongolia.org")
    assert not is_trusted_origin("https://prism-mongolia.org")


def test_sample_alert_request_is_accepted():
    from prism_app.models import AlertsModel
    from prism_app.sample_requests import alert_data

    AlertsModel(**alert_data, min=1)
