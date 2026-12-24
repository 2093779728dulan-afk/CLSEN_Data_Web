"""Separate same-date reports and identical uploads by confirmed source scope.

Existing datasets retain all IDs. Attribution uses existing immutable dataset
assignments; batch attribution uses the previously unique site source. No stock
tables, fact rows, publications or raw-file bytes are changed.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import mysql

revision = "0041"
down_revision = "0040"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bigint = mysql.BIGINT(unsigned=True)
    for table in ("daily_datasets", "import_batches"):
        op.add_column(table, sa.Column("report_source_scope_id", bigint, nullable=True))
        op.add_column(
            table,
            sa.Column(
                "report_source_partition",
                bigint,
                sa.Computed("COALESCE(report_source_scope_id,0)", persisted=True),
            ),
        )
    op.execute(
        sa.text("""
        UPDATE daily_datasets d
        JOIN report_dataset_scope_assignments a
          ON a.dataset_id=d.id AND a.site_id=d.site_id
        SET d.report_source_scope_id=a.report_source_scope_id
    """)
    )
    # The old unique(site_id) still exists here. This is the old source identity,
    # not a claim derived from filenames, SKU text or an arbitrary first store.
    op.execute(
        sa.text("""
        UPDATE import_batches b JOIN report_source_scopes s ON s.site_id=b.site_id
        SET b.report_source_scope_id=s.id
    """)
    )
    op.add_column(
        "import_batches",
        sa.Column("source_original_filename", sa.String(255), nullable=True),
    )
    op.execute(
        sa.text("""
        UPDATE import_batches b JOIN raw_files f ON f.id=b.raw_file_id
        SET b.source_original_filename=f.original_filename
    """)
    )
    op.add_column(
        "file_ingest_leases", sa.Column("completed_batch_id", bigint, nullable=True)
    )
    op.execute(
        sa.text("""
        UPDATE file_ingest_leases l JOIN import_batches b ON b.raw_file_id=l.raw_file_id
        SET l.completed_batch_id=b.id WHERE l.status='completed'
    """)
    )
    op.create_foreign_key(
        "fk_ingest_completed_batch",
        "file_ingest_leases",
        "import_batches",
        ["completed_batch_id"],
        ["id"],
    )
    for table, name in (("daily_datasets", "dataset"), ("import_batches", "batch")):
        op.create_foreign_key(
            f"fk_{name}_report_source",
            table,
            "report_source_scopes",
            ["report_source_scope_id", "site_id"],
            ["id", "site_id"],
        )
    op.create_unique_constraint(
        "uq_daily_datasets_source_business",
        "daily_datasets",
        ["site_id", "report_source_partition", "report_date", "report_type"],
    )
    op.drop_constraint("uq_daily_datasets_business", "daily_datasets", type_="unique")
    op.create_unique_constraint(
        "uq_import_batches_source_raw",
        "import_batches",
        ["raw_file_id", "site_id", "report_source_partition"],
    )
    op.create_index("ix_import_batches_raw_file", "import_batches", ["raw_file_id"])
    op.drop_constraint("uq_import_batches_raw_file", "import_batches", type_="unique")
    op.create_unique_constraint(
        "uq_report_source_seller_marketplace",
        "report_source_scopes",
        ["site_id", "seller_account_scope_key", "marketplace_scope_code"],
    )
    op.drop_constraint(
        "uq_report_source_scopes_site", "report_source_scopes", type_="unique"
    )
    op.execute(
        sa.text("""
        CREATE TRIGGER trg_import_batch_report_source_immutable
        BEFORE UPDATE ON import_batches FOR EACH ROW
        BEGIN
            IF NOT (NEW.report_source_scope_id <=> OLD.report_source_scope_id)
               OR NOT (NEW.source_original_filename
                       <=> OLD.source_original_filename) THEN
                SIGNAL SQLSTATE '45000'
                    SET MESSAGE_TEXT='batch report source is immutable';
            END IF;
        END
    """)
    )


def downgrade() -> None:
    raise RuntimeError(
        "Multi-store report identities cannot be collapsed or discarded."
    )
