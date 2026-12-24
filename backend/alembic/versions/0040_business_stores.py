"""Explicit store access and immutable links to report-source identities.

This migration creates structure only. Legacy attribution is a separately
reviewed command; creating a store must never claim existing stock or reports.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import mysql

revision = "0040"
down_revision = "0039"
branch_labels = None
depends_on = None

_OPTIONS = dict(
    mysql_engine="InnoDB", mysql_charset="utf8mb4", mysql_collate="utf8mb4_0900_as_cs"
)


def upgrade() -> None:
    bigint = mysql.BIGINT(unsigned=True)
    # Each seller has its own return publication pointer. Keep existing
    # revisions/snapshots and the site's FK-supported leftmost index intact.
    op.execute(
        sa.text(
            "ALTER TABLE return_dedup_publications "
            "DROP PRIMARY KEY, ADD PRIMARY KEY(site_id,report_source_scope_id)"
        )
    )
    op.create_table(
        "business_stores",
        sa.Column("id", bigint, primary_key=True, autoincrement=True),
        sa.Column("site_id", bigint, sa.ForeignKey("sites.id"), nullable=False),
        sa.Column("code", sa.String(64), nullable=False),
        sa.Column("display_name", sa.String(255), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("revision", bigint, nullable=False, server_default="1"),
        sa.UniqueConstraint("site_id", "code", name="uq_business_store_code"),
        sa.UniqueConstraint("id", "site_id", name="uq_business_store_site"),
        sa.CheckConstraint(
            "status IN ('active','disabled')", name="ck_business_store_status"
        ),
        sa.CheckConstraint("revision >= 1", name="ck_business_store_revision"),
        **_OPTIONS,
    )
    op.create_table(
        "store_user_access",
        sa.Column("site_id", bigint, nullable=False),
        sa.Column("store_id", bigint, nullable=False),
        sa.Column("user_id", bigint, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("revision", bigint, nullable=False, server_default="1"),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.PrimaryKeyConstraint("site_id", "store_id", "user_id"),
        sa.ForeignKeyConstraint(
            ["store_id", "site_id"],
            ["business_stores.id", "business_stores.site_id"],
            name="fk_store_user_store",
        ),
        sa.CheckConstraint("revision >= 1", name="ck_store_user_revision"),
        **_OPTIONS,
    )
    op.create_table(
        "store_report_scopes",
        sa.Column("site_id", bigint, nullable=False),
        sa.Column("store_id", bigint, nullable=False),
        sa.Column("report_source_scope_id", bigint, primary_key=True),
        sa.Column("created_by", bigint, sa.ForeignKey("users.id"), nullable=False),
        sa.Column(
            "created_at",
            mysql.DATETIME(fsp=6),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP(6)"),
        ),
        sa.ForeignKeyConstraint(
            ["store_id", "site_id"],
            ["business_stores.id", "business_stores.site_id"],
            name="fk_store_report_store",
        ),
        sa.ForeignKeyConstraint(
            ["report_source_scope_id", "site_id"],
            ["report_source_scopes.id", "report_source_scopes.site_id"],
            name="fk_store_report_scope",
        ),
        sa.UniqueConstraint("site_id", "store_id", name="uq_store_report_store"),
        **_OPTIONS,
    )
    op.create_table(
        "store_legacy_defaults",
        sa.Column("site_id", bigint, sa.ForeignKey("sites.id"), primary_key=True),
        sa.Column("store_id", bigint, nullable=False),
        sa.Column("created_by", bigint, sa.ForeignKey("users.id"), nullable=False),
        sa.ForeignKeyConstraint(
            ["store_id", "site_id"],
            ["business_stores.id", "business_stores.site_id"],
            name="fk_store_legacy_store",
        ),
        **_OPTIONS,
    )
    for table in ("store_report_scopes", "store_legacy_defaults"):
        for operation in ("UPDATE", "DELETE"):
            op.execute(
                sa.text(f"""
                CREATE TRIGGER trg_{table}_no_{operation.lower()}
                BEFORE {operation} ON {table} FOR EACH ROW
                BEGIN
                    SIGNAL SQLSTATE '45000'
                        SET MESSAGE_TEXT='store identity link is immutable';
                END
            """)
            )
    op.add_column("analytics_mcp_grants", sa.Column("store_id", bigint, nullable=True))
    op.add_column(
        "analytics_mcp_grants",
        sa.Column("report_source_scope_id", bigint, nullable=True),
    )
    op.add_column(
        "analytics_mcp_grants",
        sa.Column("store_bindings", mysql.JSON(), nullable=True),
    )
    op.execute(
        sa.text("""
        UPDATE analytics_mcp_grants g JOIN report_source_scopes s ON s.site_id=g.site_id
        SET g.report_source_scope_id=s.id
    """)
    )
    op.create_foreign_key(
        "fk_analytics_mcp_report_source",
        "analytics_mcp_grants",
        "report_source_scopes",
        ["report_source_scope_id", "site_id"],
        ["id", "site_id"],
    )
    op.create_foreign_key(
        "fk_analytics_mcp_store",
        "analytics_mcp_grants",
        "business_stores",
        ["store_id", "site_id"],
        ["id", "site_id"],
    )
    op.add_column(
        "analytics_mcp_grants",
        sa.Column(
            "store_partition",
            bigint,
            sa.Computed("COALESCE(store_id,0)", persisted=True),
        ),
    )
    op.create_unique_constraint(
        "uq_analytics_mcp_live_subject_store",
        "analytics_mcp_grants",
        ["site_id", "store_partition", "live_user_id"],
    )
    # Keep the site's FK supported while replacing the old subject index.
    op.create_index("ix_analytics_mcp_grant_site", "analytics_mcp_grants", ["site_id"])
    op.drop_constraint(
        "uq_analytics_mcp_live_subject", "analytics_mcp_grants", type_="unique"
    )
    op.drop_constraint(
        "ck_admin_operation_tokens_kind", "admin_operation_tokens", type_="check"
    )
    op.create_check_constraint(
        "ck_admin_operation_tokens_kind",
        "admin_operation_tokens",
        "operation_kind IN ('create_user','update_user','create_site_config_version',"
        "'create_store','update_store','set_store_access','bind_store_scope')",
    )
    op.drop_constraint(
        "ck_admin_operation_tokens_secret", "admin_operation_tokens", type_="check"
    )
    op.create_check_constraint(
        "ck_admin_operation_tokens_secret",
        "admin_operation_tokens",
        "(operation_kind='create_user' AND secret_verifier IS NOT NULL) OR "
        "operation_kind='update_user' OR "
        "(operation_kind NOT IN ('create_user','update_user') "
        "AND secret_verifier IS NULL)",
    )
    op.drop_constraint(
        "ck_admin_operation_results_status", "admin_operation_results", type_="check"
    )
    op.create_check_constraint(
        "ck_admin_operation_results_status",
        "admin_operation_results",
        "(operation_kind IN ('update_user','create_store','update_store',"
        "'set_store_access','bind_store_scope') AND response_status_code=200) OR "
        "(operation_kind IN ('create_user','create_site_config_version') "
        "AND response_status_code=201)",
    )


def downgrade() -> None:
    raise RuntimeError("Store attribution and authorization history must be retained.")
