"""List the most recently sent anticipatory action alerts.

Recipient addresses never leave Postgres: the query only selects
``cardinality(emails)``, so the API can report how many contacts an alert went
to without ever loading the addresses themselves.
"""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any, Optional

from prism_app.database.anticipatory_action_alerts_model import (
    AnticipatoryActionAlertType,
)
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.engine import Engine

DEFAULT_LIMIT = 20
MAX_LIMIT = 200

_LATEST_SENT_SQL = text(
    """
    SELECT id,
           country,
           type::text AS type,
           prism_url,
           last_triggered_at,
           last_ran_at,
           last_states,
           COALESCE(cardinality(emails), 0) AS recipient_count
    FROM anticipatory_action_alerts
    WHERE last_triggered_at IS NOT NULL
      AND (CAST(:atype AS text) IS NULL OR type::text = CAST(:atype AS text))
      AND (CAST(:country AS text) IS NULL OR country ILIKE CAST(:country AS text))
    ORDER BY last_triggered_at DESC, id DESC
    LIMIT :limit
    """,
)


class SentAAAlert(BaseModel):
    """One sent AA alert. Deliberately has no field for recipient addresses."""

    id: int
    country: str
    type: AnticipatoryActionAlertType
    sent_at: datetime
    last_ran_at: Optional[datetime] = None
    prism_url: str
    recipient_count: int
    last_states: Optional[dict[str, Any]] = None


def _row_to_sent_alert(row: dict[str, Any]) -> SentAAAlert:
    last_states = row.get("last_states")
    if isinstance(last_states, str):
        last_states = json.loads(last_states)
    return SentAAAlert(
        id=row["id"],
        country=row["country"],
        type=row["type"],
        sent_at=row["last_triggered_at"],
        last_ran_at=row.get("last_ran_at"),
        prism_url=row["prism_url"],
        recipient_count=row["recipient_count"],
        last_states=last_states,
    )


def list_latest_sent_aa_alerts(
    engine: Engine,
    *,
    limit: int = DEFAULT_LIMIT,
    alert_type: Optional[AnticipatoryActionAlertType] = None,
    country: Optional[str] = None,
) -> list[SentAAAlert]:
    """Return AA alerts that have been sent, most recent first."""
    params = {
        "limit": limit,
        "atype": alert_type.value if alert_type else None,
        "country": country,
    }
    with engine.connect() as conn:
        rows = conn.execute(_LATEST_SENT_SQL, params).mappings().all()
    return [_row_to_sent_alert(dict(r)) for r in rows]
