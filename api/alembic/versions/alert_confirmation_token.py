"""Add confirmation token to threshold alerts (double opt-in).

New alerts start inactive with ``confirmed_at`` NULL and become active when the
recipient opens the confirmation link. ``token`` also replaces the email
address in manage/unsubscribe links. Existing rows get a token; rows that are
active today are marked confirmed so they keep running.

Revision ID: alert_confirmation_token
Revises: aa_alerts_metadata_001
"""

import sqlalchemy as sa
from alembic import op

revision = "alert_confirmation_token"
down_revision = "aa_alerts_metadata_001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("alert", sa.Column("token", sa.String(), nullable=True))
    op.add_column(
        "alert", sa.Column("confirmed_at", sa.TIMESTAMP(timezone=False), nullable=True)
    )
    # gen_random_uuid() is built in since Postgres 13.
    op.execute(
        "UPDATE alert SET token = replace(gen_random_uuid()::text || "
        "gen_random_uuid()::text, '-', '') WHERE token IS NULL"
    )
    op.execute("UPDATE alert SET confirmed_at = created_at WHERE active = true")
    op.alter_column("alert", "token", nullable=False)
    op.create_index("ix_alert_token", "alert", ["token"], unique=True)
    op.create_index("ix_alert_email_lower", "alert", [sa.text("lower(email)")])


def downgrade() -> None:
    op.drop_index("ix_alert_email_lower", table_name="alert")
    op.drop_index("ix_alert_token", table_name="alert")
    op.drop_column("alert", "confirmed_at")
    op.drop_column("alert", "token")
