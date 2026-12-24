"""Explicit exclusive product ownership; never infer or rewrite legacy stock."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import mysql

revision = "0043"
down_revision = "0042"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bigint = mysql.BIGINT(unsigned=True)
    op.create_table(
        "product_style_ownership",
        sa.Column("site_id", bigint, nullable=False),
        sa.Column("style_id", bigint, nullable=False),
        sa.Column("store_id", bigint, nullable=True),
        sa.Column("attribution", sa.String(16), nullable=False),
        sa.Column("revision", bigint, nullable=False, server_default="1"),
        sa.Column("confirmed_by", bigint, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("source_import_id", bigint, nullable=True),
        sa.Column("reason", sa.String(500), nullable=False),
        sa.PrimaryKeyConstraint("site_id", "style_id"),
        sa.ForeignKeyConstraint(
            ["style_id", "site_id"], ["product_styles.id", "product_styles.site_id"]
        ),
        sa.ForeignKeyConstraint(
            ["store_id", "site_id"], ["business_stores.id", "business_stores.site_id"]
        ),
        sa.CheckConstraint(
            "(attribution='BOUND' AND store_id IS NOT NULL) OR "
            "(attribution='UNASSIGNED' AND store_id IS NULL)",
            name="ck_product_owner_state",
        ),
        sa.CheckConstraint("revision >= 1", name="ck_product_owner_revision"),
        mysql_engine="InnoDB",
        mysql_charset="utf8mb4",
        mysql_collate="utf8mb4_0900_as_cs",
    )


def downgrade() -> None:
    raise RuntimeError("Product ownership decisions and history must be retained.")
