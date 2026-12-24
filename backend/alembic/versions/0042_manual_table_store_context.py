"""Freeze preparation ownership; do not change source bytes or business facts."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import mysql

revision = "0042"
down_revision = "0041"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table in ("manual_table_batches", "manual_table_profiles"):
        op.add_column(
            table, sa.Column("store_id", mysql.BIGINT(unsigned=True), nullable=True)
        )
        op.create_foreign_key(
            "fk_" + table + "_store",
            table,
            "business_stores",
            ["store_id", "site_id"],
            ["id", "site_id"],
        )
    op.add_column(
        "manual_table_batches",
        sa.Column(
            "store_partition",
            mysql.BIGINT(unsigned=True),
            sa.Computed("COALESCE(store_id,0)", persisted=True),
        ),
    )
    op.create_index("ix_manual_batch_site", "manual_table_batches", ["site_id"])
    op.create_unique_constraint(
        "uq_manual_source_store",
        "manual_table_batches",
        ["site_id", "store_partition", "owner_id", "kind", "source_digest"],
    )
    op.drop_constraint("uq_manual_source", "manual_table_batches", type_="unique")
    op.add_column(
        "production_inventory_reviews",
        sa.Column("store_id", mysql.BIGINT(unsigned=True), nullable=True),
    )
    op.add_column(
        "production_inventory_reviews",
        sa.Column(
            "store_partition",
            mysql.BIGINT(unsigned=True),
            sa.Computed("COALESCE(store_id,0)", persisted=True),
        ),
    )
    op.create_foreign_key(
        "fk_inventory_review_store",
        "production_inventory_reviews",
        "business_stores",
        ["store_id", "site_id"],
        ["id", "site_id"],
    )
    op.create_unique_constraint(
        "uq_inventory_review_store_source",
        "production_inventory_reviews",
        ["site_id", "store_partition", "source_identity"],
    )
    op.drop_constraint(
        "uq_inventory_review_source", "production_inventory_reviews", type_="unique"
    )
    op.execute(
        sa.text(
            "CREATE TRIGGER inventory_review_store_immutable BEFORE UPDATE "
            "ON production_inventory_reviews "
            "FOR EACH ROW BEGIN IF NOT (OLD.store_id <=> NEW.store_id) THEN "
            "SIGNAL SQLSTATE '45000' "
            "SET MESSAGE_TEXT='inventory review store is immutable'; END IF; END"
        )
    )


def downgrade() -> None:
    raise RuntimeError(
        "Manual source ownership and preparation history must be retained."
    )
