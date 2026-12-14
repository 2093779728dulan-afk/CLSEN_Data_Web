"""Account-bound read-only analytics MCP grants, adapted from product knowledge."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import mysql

revision = "0038"
down_revision = "0037"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bigint = mysql.BIGINT(unsigned=True)
    instant = mysql.DATETIME(fsp=6)
    op.create_table(
        "analytics_mcp_grants",
        sa.Column("grant_id", sa.String(32), primary_key=True),
        sa.Column("site_id", bigint, sa.ForeignKey("sites.id"), nullable=False),
        sa.Column("user_id", bigint, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_by", bigint, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("subject_stamp", mysql.BINARY(32), nullable=False),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("token_sha256", mysql.BINARY(32), nullable=True, unique=True),
        sa.Column("expires_at", instant, nullable=False),
        sa.Column("version", bigint, nullable=False),
        sa.Column("created_at", instant, nullable=False),
        sa.Column("activated_at", instant),
        sa.Column("revoked_at", instant),
        sa.Column(
            "replaces_grant_id",
            sa.String(32),
            sa.ForeignKey("analytics_mcp_grants.grant_id"),
        ),
        sa.Column(
            "live_user_id",
            bigint,
            sa.Computed(
                "CASE WHEN state IN ('pending','active') THEN user_id ELSE NULL END",
                persisted=True,
            ),
        ),
        sa.UniqueConstraint(
            "site_id", "live_user_id", name="uq_analytics_mcp_live_subject"
        ),
        sa.CheckConstraint(
            "state IN ('pending','active','revoked')", name="ck_analytics_mcp_state"
        ),
        sa.CheckConstraint("version >= 1", name="ck_analytics_mcp_version"),
        sa.CheckConstraint(
            "(state='pending' AND token_sha256 IS NULL) OR "
            "(state='active' AND token_sha256 IS NOT NULL) OR state='revoked'",
            name="ck_analytics_mcp_token_state",
        ),
        mysql_engine="InnoDB",
        mysql_charset="utf8mb4",
        mysql_collate="utf8mb4_0900_ai_ci",
    )


def downgrade() -> None:
    raise RuntimeError("MCP authorization and revocation history must be retained.")
