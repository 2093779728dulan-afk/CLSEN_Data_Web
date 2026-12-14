"""Explicit append-only cross-system identity evidence; no knowledge writes."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import mysql

revision = "0039"
down_revision = "0038"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bigint = mysql.BIGINT(unsigned=True)
    op.create_table(
        "analytics_knowledge_links",
        sa.Column("id", bigint, primary_key=True, autoincrement=True),
        sa.Column("site_id", bigint, sa.ForeignKey("sites.id"), nullable=False),
        sa.Column(
            "scope_id", bigint, sa.ForeignKey("report_source_scopes.id"), nullable=False
        ),
        sa.Column("sku_id", bigint, sa.ForeignKey("product_skus.id"), nullable=False),
        sa.Column(
            "sku_revision_id",
            bigint,
            sa.ForeignKey("product_sku_revisions.id"),
            nullable=False,
        ),
        sa.Column(
            "catalog_version_id",
            bigint,
            sa.ForeignKey("product_catalog_versions.id"),
            nullable=False,
        ),
        sa.Column("revision", bigint, nullable=False),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("knowledge_base_id", sa.String(128), nullable=False),
        sa.Column("parent_sku", sa.String(128), nullable=False),
        sa.Column("seller_sku", sa.String(128), nullable=False),
        sa.Column("knowledge_revision", sa.String(128), nullable=False),
        sa.Column("knowledge_color", sa.String(128), nullable=False),
        sa.Column("knowledge_size", sa.String(128), nullable=False),
        sa.Column("observed_at", mysql.DATETIME(fsp=6), nullable=False),
        sa.Column("recorded_at", mysql.DATETIME(fsp=6), nullable=False),
        sa.Column("actor_user_id", bigint, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("evidence", sa.String(1000), nullable=False),
        sa.UniqueConstraint(
            "site_id",
            "scope_id",
            "sku_id",
            "revision",
            name="uq_analytics_link_revision",
        ),
        sa.CheckConstraint(
            "state IN ('confirmed','revoked')", name="ck_analytics_link_state"
        ),
        sa.CheckConstraint("revision>=1", name="ck_analytics_link_revision"),
        mysql_engine="InnoDB",
        mysql_charset="utf8mb4",
        mysql_collate="utf8mb4_bin",
    )


def downgrade() -> None:
    raise RuntimeError("Cross-system identity confirmation history must be retained.")
