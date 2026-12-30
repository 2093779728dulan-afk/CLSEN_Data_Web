"""Source-bound non-receipt decisions; no inventory posting."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import mysql

revision = "0045"
down_revision = "0044"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bigint = mysql.BIGINT(unsigned=True)
    op.create_table(
        "fba_return_reviews",
        sa.Column("id", bigint, primary_key=True, autoincrement=True),
        sa.Column("site_id", bigint, sa.ForeignKey("sites.id"), nullable=False),
        sa.Column("scope_id", bigint, nullable=False),
        sa.Column(
            "version_id", bigint, sa.ForeignKey("dataset_versions.id"), nullable=False
        ),
        sa.Column("source_row", bigint, nullable=False),
        sa.Column("source_fingerprint", sa.String(64), nullable=False),
        sa.Column("decision", sa.String(16), nullable=False),
        sa.Column("revision", bigint, nullable=False),
        sa.Column("reason", sa.String(2000), nullable=False),
        sa.Column("actor_id", bigint, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("operation_token", sa.String(36), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("created_at", mysql.DATETIME(fsp=6), nullable=False),
        sa.CheckConstraint(
            "decision IN ('NOT_RECEIVED','REOPEN') AND revision>0",
            name="ck_fba_return_review_decision",
        ),
        sa.UniqueConstraint(
            "site_id",
            "actor_id",
            "operation_token",
            name="uq_fba_return_review_operation",
        ),
        sa.UniqueConstraint(
            "site_id",
            "scope_id",
            "version_id",
            "source_row",
            "revision",
            name="uq_fba_return_review_revision",
        ),
        mysql_engine="InnoDB",
        mysql_charset="utf8mb4",
        mysql_collate="utf8mb4_0900_as_cs",
    )


def downgrade() -> None:
    op.drop_table("fba_return_reviews")
