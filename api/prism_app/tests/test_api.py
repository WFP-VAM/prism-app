import hashlib
import os
import tempfile
import uuid
from unittest.mock import MagicMock, patch

import pytest
import rasterio
from fastapi.testclient import TestClient
from prism_app import alert_signup
from prism_app.database.alert_model import AlertModel
from prism_app.database.database import AlertsDataBase, AuthDataBase
from prism_app.database.kobo_user_model import KoboUser
from prism_app.main import app
from prism_app.scripts.add_users import add_users
from sqlalchemy import text
from sqlalchemy.orm import Session


@pytest.fixture(scope="session", autouse=True)
def migrate_test_db():
    alerts_db = AlertsDataBase()
    if alerts_db.engine is None:
        pytest.skip(
            "Alerts database unavailable (PRISM_ALERTS_DATABASE_URL / Postgres)"
        )
    # TODO: find a better way to do this, instead of copying them from
    # the js migration files
    q1 = """CREATE TABLE IF NOT EXISTS "alert" (
          "id" SERIAL NOT NULL,
          "email" character varying NOT NULL,
          "prism_url" character varying NOT NULL,
          "active" boolean NOT NULL DEFAULT true,
          "alert_name" character varying,
          "alert_config" jsonb NOT NULL,
          "min" integer,
          "max" integer,
          "zones" jsonb,
          "created_at" TIMESTAMP NOT NULL DEFAULT now(),
          "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
          "last_triggered" TIMESTAMP,
          "token" character varying NOT NULL UNIQUE,
          "confirmed_at" TIMESTAMP,
          CONSTRAINT "PK_ad91cad659a3536465d564a4b2f" PRIMARY KEY ("id")
        )"""
    q2 = """CREATE TABLE IF NOT EXISTS "kobo_users" (
          "id" SERIAL NOT NULL,
          "username" character varying PRIMARY KEY,
          "password" character varying NOT NULL,
          "salt" character varying,
          "access" jsonb,
          "deployment" character varying,
          "organization" character varying,
          "email" character varying,
          "details" character varying,
          "created_at" TIMESTAMP NOT NULL DEFAULT now()
        )"""
    with Session(bind=alerts_db.engine) as session:
        session.execute(text(q1))
        # Older scratch databases: add the double opt-in columns.
        session.execute(
            text('ALTER TABLE "alert" ADD COLUMN IF NOT EXISTS "token" varchar')
        )
        session.execute(
            text(
                'ALTER TABLE "alert" ADD COLUMN IF NOT EXISTS "confirmed_at" timestamp'
            )
        )
        session.execute(text(q2))
        session.commit()


@pytest.fixture(scope="session", autouse=True)
def add_test_users(migrate_test_db):  # noqa: F811
    add_users()


client = TestClient(app)


@pytest.fixture(autouse=True)
def _no_alert_emails():
    """Capture confirmation emails instead of sending them; reset the IP limit."""
    alert_signup.ip_limiter.reset()
    with patch("prism_app.alert_signup.smtp_mailer.send_email") as send:
        yield send
    alert_signup.ip_limiter.reset()


def _minimal_alert_payload(email: str, alert_name: str) -> dict:
    """Valid body for POST /alerts (Pydantic AlertsModel + DB integer min/max)."""
    return {
        "email": email,
        "prism_url": "https://prism.wfp.org/?country=moz",
        "alert_name": alert_name,
        "alert_config": {
            "id": "test-layer",
            "type": "wms",
            "title": "Test",
            "serverLayerName": "layer",
            "baseUrl": "https://api.earthobservation.vam.wfp.org/ows/",
            "wcsConfig": {},
        },
        "zones": {
            "type": "FeatureCollection",
            "name": "zones",
            "features": [],
        },
        "min": 1.9,
        "max": 10.2,
    }


def _create(email: str, name: str = "n") -> AlertModel:
    r = client.post("/alerts", json=_minimal_alert_payload(email, name))
    assert r.status_code == 202, r.text
    rows = AlertsDataBase().read(AlertModel.email == email)
    return sorted(rows, key=lambda a: a.id)[-1]


def _email(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}@example.com"


def test_post_alerts_persists_inactive_and_coerces_bounds(
    migrate_test_db, _no_alert_emails
):
    """SQLModel insert via API; float bounds become integers in DB."""
    email = _email("alerts-api-test")
    row = _create(email, "pytest_alert")
    assert row.alert_name == "pytest_alert"
    assert row.min == 1
    assert row.max == 10
    assert row.active is False
    assert row.confirmed_at is None
    assert row.token and len(row.token) >= 32
    assert row.zones is not None
    assert row.alert_config["id"] == "test-layer"

    # One confirmation email, to the given address, with the token link and no
    # text from the request.
    assert _no_alert_emails.call_count == 1
    kwargs = _no_alert_emails.call_args.kwargs
    assert kwargs["to_addrs"] == email
    assert f"/alerts/confirm?token={row.token}" in kwargs["text_body"]
    assert "pytest_alert" not in kwargs["text_body"]
    assert "pytest_alert" not in kwargs["html_body"]


def test_post_alerts_validation_requires_min_or_max(migrate_test_db):
    payload = _minimal_alert_payload("x@example.com", "n")
    payload.pop("min")
    payload.pop("max")
    response = client.post("/alerts", json=payload)
    assert response.status_code == 422


@pytest.mark.parametrize(
    "field,value",
    [
        ("prism_url", "https://attacker.example/login"),
        ("prism_url", "http://prism.wfp.org/"),
        ("baseUrl", "https://attacker.example/wms"),
        ("baseUrl", "http://169.254.169.254/latest/"),
        ("alert_name", "x" * 201),
    ],
)
def test_post_alerts_rejects_untrusted_links(migrate_test_db, field, value):
    email = _email("alerts-reject")
    payload = _minimal_alert_payload(email, "n")
    if field == "baseUrl":
        payload["alert_config"]["baseUrl"] = value
    else:
        payload[field] = value
    assert client.post("/alerts", json=payload).status_code == 422
    assert AlertsDataBase().read(AlertModel.email == email) == []


def test_confirm_flow(migrate_test_db):
    row = _create(_email("alerts-confirm"))

    # GET shows a form and changes nothing (mail scanners prefetch links).
    page = client.get("/alerts/confirm", params={"token": row.token})
    assert page.status_code == 200
    assert 'method="post"' in page.text
    assert AlertsDataBase().readone(row.id).active is False

    r = client.post("/alerts/confirm", data={"token": row.token})
    assert r.status_code == 200
    assert "Alert confirmed" in r.text
    confirmed = AlertsDataBase().readone(row.id)
    assert confirmed.active is True
    assert confirmed.confirmed_at is not None

    again = client.post("/alerts/confirm", data={"token": row.token})
    assert "already confirmed" in again.text


def test_confirm_rejects_bad_or_expired_token(migrate_test_db):
    assert client.get("/alerts/confirm", params={"token": "nope"}).status_code == 404
    assert client.post("/alerts/confirm", data={"token": ""}).status_code == 404

    row = _create(_email("alerts-expired"))
    with patch("prism_app.alert_signup.is_confirmation_expired", return_value=True):
        r = client.post("/alerts/confirm", data={"token": row.token})
    assert r.status_code == 404
    assert AlertsDataBase().readone(row.id).active is False


def test_confirm_page_escapes_token(migrate_test_db):
    r = client.get("/alerts/confirm", params={"token": '"><script>x</script>'})
    assert "<script>" not in r.text


def test_unsubscribe_flow(migrate_test_db):
    row = _create(_email("alerts-unsub"))
    client.post("/alerts/confirm", data={"token": row.token})

    page = client.get("/alerts/unsubscribe", params={"token": row.token})
    assert page.status_code == 200
    assert AlertsDataBase().readone(row.id).active is True

    r = client.post("/alerts/unsubscribe", data={"token": row.token})
    assert r.status_code == 200
    assert AlertsDataBase().readone(row.id).active is False


def test_pending_limit_per_email(migrate_test_db):
    email = _email("alerts-pending")
    for _ in range(alert_signup.MAX_PENDING_PER_EMAIL_PER_DAY):
        _create(email)
    r = client.post("/alerts", json=_minimal_alert_payload(email, "n"))
    assert r.status_code == 429
    # Case changes don't get around it.
    r = client.post("/alerts", json=_minimal_alert_payload(email.upper(), "n"))
    assert r.status_code == 429


def test_ip_limit(migrate_test_db):
    for i in range(alert_signup.MAX_SIGNUPS_PER_IP_PER_HOUR):
        _create(_email(f"alerts-ip{i}"))
    r = client.post("/alerts", json=_minimal_alert_payload(_email("ip-x"), "n"))
    assert r.status_code == 429


def test_get_alert_by_id_with_token(migrate_test_db):
    email = _email("alerts-get")
    row = _create(email, "pytest_get")

    r = client.get(f"/alerts/{row.id}", params={"token": row.token})
    assert r.status_code == 200
    body = r.json()
    assert body["email"] == email
    assert body["alert_name"] == "pytest_get"
    assert "token" not in body


def test_get_alert_by_id_email_no_longer_reads(migrate_test_db):
    email = _email("alerts-owner")
    row = _create(email)
    assert client.get(f"/alerts/{row.id}", params={"email": email}).status_code == 403
    assert client.get(f"/alerts/{row.id}", params={"token": "wrong"}).status_code == 403


def test_get_alert_by_id_not_found(migrate_test_db):
    r = client.get("/alerts/999999999", params={"token": "x"})
    assert r.status_code == 404


def test_legacy_email_deactivate_link_still_works(migrate_test_db):
    email = _email("alerts-deact")
    row = _create(email)
    client.post("/alerts/confirm", data={"token": row.token})

    r = client.get(
        f"/alerts/{row.id}", params={"email": "other@example.com", "deactivate": True}
    )
    assert r.status_code == 403
    r = client.get(f"/alerts/{row.id}", params={"email": email, "deactivate": True})
    assert r.status_code == 200
    assert AlertsDataBase().readone(row.id).active is False


def test_auth_database_read_returns_users(migrate_test_db):
    """Regression: read() must query kobo_users (not alert)."""
    auth = AuthDataBase()
    if auth.engine is None:
        pytest.skip("Auth database unavailable")
    rows = auth.read(KoboUser.username == "admin_01")
    assert len(rows) >= 1
    assert rows[0].username == "admin_01"
    assert isinstance(rows[0].access, (dict, type(None)))


def test_stats_endpoint1():
    """
    Call /stats with known-good parameters.
    This endpoint can be slow (>1 min) so this test is deactivated by default.
    """

    response = client.post(
        "/stats",
        headers={"Accept": "application/json"},
        json={
            "geotiff_url": "https://prism-wfp.s3.us-east-2.amazonaws.com/api-test/myanmar_rainfall_dekad.tif",
            "zones_url": "https://prism-wfp.s3.us-east-2.amazonaws.com/api-test/mmr_admin_boundaries.json",
            "group_by": "TS_PCODE",
            # TODO - re-add once geonode is back online.
            # "wfs_params": {
            #     "url": "https://geonode.wfp.org/geoserver/ows",
            #     "layer_name": "mmr_gdacs_buffers",
            #     "time": "2022-10-24",
            #     "key": "label",
            # },
            "geojson_out": True,
        },
    )
    assert response.status_code == 200

    # # TODO - re-add once geonode is back online.
    # # Test rasterstats without geojson wfs response or empty array.
    # response = client.post(
    #     "/stats",
    #     headers={"Accept": "application/json"},
    #     json={
    #         "geotiff_url": "https://data.apps.fao.org/static/data/c3s/MAPSET/AGERA5-ET0-D/C3S.AGERA5-ET0-D.2026-01-D2.tif",
    #         "zones_url": "https://prism-wfp.s3.us-east-2.amazonaws.com/api-test/mmr_admin_boundaries.json",
    #         "group_by": "TS_PCODE",
    #         "wfs_params": {
    #             "url": "https://geonode.wfp.org/geoserver/ows",
    #             "layer_name": "mmr_gdacs_buffers",
    #             "time": "2022-10-11",
    #             "key": "label",
    #         },
    #         "geojson_out": True,
    #     },
    # )

    # assert response.status_code == 200
    # assert response.json() == []


def test_stats_endpoint2():
    """
    Call /stats with known-good parameters.
    """

    response = client.post(
        "/stats",
        headers={"Accept": "application/json"},
        json={
            "geotiff_url": "https://data.apps.fao.org/static/data/c3s/MAPSET/AGERA5-ET0-D/C3S.AGERA5-ET0-D.2026-01-D2.tif",
            "zones_url": "https://prism-wfp.s3.us-east-2.amazonaws.com/api-test/mmr_admin_boundaries.json",
            "group_by": "TS",
            "geojson_out": False,
        },
    )
    assert response.status_code == 200


@pytest.mark.skipif(
    os.getenv("SKIP_GDAL_MASK_STATS_TEST") == "1",
    reason="Full GDAL stack not available; unmasked stats + Docker api-test still cover /stats",
)
def test_stats_endpoint_masked():
    """
    Call /stats with known-good parameters with a geotiff mask.
    """
    response = client.post(
        "/stats",
        headers={"Accept": "application/json"},
        json={
            "geotiff_url": "https://prism-wfp.s3.us-east-2.amazonaws.com/api-test/myanmar_rainfall_dekad.tif",
            "zones_url": "https://prism-wfp.s3.us-east-2.amazonaws.com/api-test/mmr_admin_boundaries.json",
            "mask_url": "https://data.apps.fao.org/static/data/c3s/MAPSET/AGERA5-ET0-D/C3S.AGERA5-ET0-D.2026-01-D2.tif",
            "group_by": "TS_PCODE",
            "geojson_out": True,
        },
    )
    assert response.status_code == 200


@pytest.mark.skip(reason="credentials required on the first 2 lines of this test")
def test_kobo_forms_endpoint(monkeypatch):
    """This test requires credentials for the kobo API."""
    # use with the following call
    # KOBO_USERNAME=xxx KOBO_PASSWORD=xxx make api-test
    monkeypatch.setenv("KOBO_USERNAME", "")
    monkeypatch.setenv("KOBO_PASSWORD", "")
    # auth_token is username:password base64 encoded
    auth_token = ""
    response = client.get(
        "/kobo/forms?beginDateTime=2022-08-18&endDateTime=2022-08-18&formId=1.%20%E1%9E%91%E1%9E%98%E1%9F%92%E1%9E%9A%E1%9E%84%E1%9F%8B%E1%9E%82%E1%9F%92%E1%9E%9A%E1%9F%84%E1%9F%87%E1%9E%91%E1%9E%B9%E1%9E%80%E1%9E%87%E1%9F%86%E1%9E%93%E1%9E%93%E1%9F%8B&datetimeField=Date_Dis&measureField=NumPeoAff&koboUrl=https://eu.kobotoolbox.org/api/v2/assets.json",
        headers={"authorization": f"Basic {auth_token}"},
    )
    assert response.status_code == 200


@patch("prism_app.main.get_geotiff")
def test_raster_geotiff_endpoint(get_geotiff_mock):
    """
    Call /raster_geotiff with known-good parameters.
    """
    test_url = "test.url"
    get_geotiff_mock.return_value = test_url
    response = client.post(
        "/raster_geotiff",
        headers={"Accept": "application/json"},
        json={
            "lat_min": -20,
            "long_min": -71,
            "lat_max": 21,
            "long_max": 71.1,
            "date": "2020-09-01",
            "collection": "r3h_dekad",
        },
    )

    assert response.status_code == 200
    assert response.json() == {"download_url": test_url}


@patch("boto3.client")
@patch("prism_app.geotiff_from_stac_api.upload_to_s3")
@patch("prism_app.geotiff_from_stac_api.generate_geotiff_from_stac_api")
def test_raster_geotiff_endpoint_non_4326(
    mock_generate_geotiff_from_stac,
    mock_upload_to_s3,
    mock_boto3_client,
):
    """
    Call /raster_geotiff with a non-4326 CRS projection.

    Live STAC (api.earthobservation.vam.wfp.org) sits behind CloudFront; CI runners
    often get 403. Stub STAC/load; still run reproject-to-4326 and S3/presign mocks.
    """
    # Construct the path to the sample GeoTIFF file
    current_dir = os.path.dirname(os.path.abspath(__file__))
    sample_tiff_path = os.path.join(
        current_dir, "raster_sample_not-norm_projection.tif"
    )

    # Create a temporary file to simulate the COG uploaded to S3
    with tempfile.NamedTemporaryFile(suffix=".tif", delete=False) as temp_file:
        temp_filename = temp_file.name

    def copy_geotiff(src_path, dst_path):
        with rasterio.open(src_path) as src:
            profile = src.profile
            profile.update(driver="GTiff")
            with rasterio.open(dst_path, "w", **profile) as dst:
                dst.write(src.read())

    # Mock the S3 client to return the temporary file path
    mock_s3_client = MagicMock()
    mock_s3_client.generate_presigned_url.return_value = temp_filename
    mock_boto3_client.return_value = mock_s3_client

    # Mock the upload_to_s3 function to copy the sample GeoTIFF to the temporary file
    def fake_upload_to_s3(file_path):
        copy_geotiff(file_path, temp_filename)

    mock_upload_to_s3.side_effect = lambda file_path: fake_upload_to_s3(file_path)

    def stub_generate_geotiff_from_stac_api(
        collection: str,
        bbox: tuple[float, float, float, float],
        date=None,
        band=None,
    ):
        from prism_app.geotiff_from_stac_api import CRS_EPSG_4326
        from prism_app.raster_utils import get_raster_crs, reproject_raster

        bbox_hash = hashlib.sha256(str(bbox).encode()).hexdigest()[:8]
        file_path = f"{collection}_{bbox_hash}_{date or 'no_date'}.tif"
        copy_geotiff(sample_tiff_path, file_path)
        if get_raster_crs(file_path) != CRS_EPSG_4326:
            reproject_raster(file_path, CRS_EPSG_4326, file_path)
        return file_path

    mock_generate_geotiff_from_stac.side_effect = stub_generate_geotiff_from_stac_api

    response = client.post(
        "/raster_geotiff",
        headers={"Accept": "application/json"},
        json={
            "lat_min": -20,
            "long_min": -71,
            "lat_max": 21,
            "long_max": 71.1,
            "date": "2020-09-01",
            "collection": "mxd13a2_vim_dekad",
        },
    )

    assert response.status_code == 200
    stored_file = response.json()["download_url"]
    local_path = stored_file.replace("file://", "")

    # Verify that the file exists and has the correct CRS
    assert os.path.exists(local_path)
    with rasterio.open(local_path) as src:
        assert src.crs == rasterio.crs.CRS.from_epsg(4326)

    os.unlink(local_path)
