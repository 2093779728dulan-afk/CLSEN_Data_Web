"""SKU ownership, versioned store style details and explicit first activation."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import mysql

revision = "0044"
down_revision = "0043"
branch_labels = None
depends_on = None

_OPTIONS = dict(
    mysql_engine="InnoDB", mysql_charset="utf8mb4", mysql_collate="utf8mb4_0900_as_cs"
)


def upgrade() -> None:
    bigint = mysql.BIGINT(unsigned=True)
    op.create_table(
        "store_activation",
        sa.Column("site_id", bigint, sa.ForeignKey("sites.id"), primary_key=True),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("revision", bigint, nullable=False, server_default="1"),
        sa.CheckConstraint(
            "enabled IN (0,1) AND revision>=1", name="ck_store_activation_state"
        ),
        **_OPTIONS,
    )
    op.drop_constraint(
        "ck_admin_operation_tokens_kind", "admin_operation_tokens", type_="check"
    )
    op.create_check_constraint(
        "ck_admin_operation_tokens_kind",
        "admin_operation_tokens",
        "operation_kind IN ('create_user','update_user',"
        "'create_site_config_version','create_store','update_store',"
        "'set_store_access','bind_store_scope','activate_stores')",
    )
    op.drop_constraint(
        "ck_admin_operation_results_status", "admin_operation_results", type_="check"
    )
    op.create_check_constraint(
        "ck_admin_operation_results_status",
        "admin_operation_results",
        "(operation_kind IN ('update_user','create_store','update_store',"
        "'set_store_access','bind_store_scope','activate_stores') "
        "AND response_status_code=200) OR "
        "(operation_kind IN ('create_user','create_site_config_version') "
        "AND response_status_code=201)",
    )
    # Preserve installations that already explicitly use stores. Empty sites
    # stay in legacy mode while administrators prepare all required settings.
    op.execute(
        "INSERT INTO store_activation(site_id,enabled) SELECT "
        "id,EXISTS(SELECT 1 FROM business_stores s WHERE s.site_id=sites.id) "
        "FROM sites"
    )
    # MySQL 8.4 requires the complete referenced tuple to be unique.
    op.create_unique_constraint(
        "uq_product_skus_id_site", "product_skus", ["id", "site_id"]
    )
    op.create_table(
        "product_sku_ownership",
        sa.Column("site_id", bigint, nullable=False),
        sa.Column("sku_id", bigint, nullable=False),
        sa.Column("store_id", bigint, nullable=True),
        sa.Column("attribution", sa.String(16), nullable=False),
        sa.Column("revision", bigint, nullable=False, server_default="1"),
        sa.Column("confirmed_by", bigint, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("source_import_id", bigint, nullable=True),
        sa.Column("reason", sa.String(500), nullable=False),
        sa.PrimaryKeyConstraint("site_id", "sku_id"),
        sa.ForeignKeyConstraint(
            ["sku_id", "site_id"], ["product_skus.id", "product_skus.site_id"]
        ),
        sa.ForeignKeyConstraint(
            ["store_id", "site_id"], ["business_stores.id", "business_stores.site_id"]
        ),
        sa.CheckConstraint(
            (
                "(attribution='BOUND' AND store_id IS NOT NULL) OR "
                "(attribution='UNASSIGNED' AND store_id IS NULL)"
            ),
            name="ck_sku_owner_state",
        ),
        sa.CheckConstraint("revision >= 1", name="ck_sku_owner_revision"),
        sa.Index("ix_sku_owner_store", "site_id", "store_id", "attribution"),
        **_OPTIONS,
    )
    # Only copy previous explicit decisions; absence remains unknown.
    op.execute(
        "INSERT INTO "
        "product_sku_ownership(site_id,sku_id,store_id,attribution,revision,confirmed_by,source_import_id,reason)"
        " SELECT "
        "o.site_id,k.id,o.store_id,o.attribution,o.revision,o.confirmed_by,o.source_import_id,o.reason"
        " FROM product_style_ownership o JOIN product_skus k ON "
        "k.site_id=o.site_id AND k.style_id=o.style_id"
    )
    op.create_table(
        "product_catalog_store_styles",
        sa.Column("catalog_version_id", bigint, nullable=False),
        sa.Column("site_id", bigint, nullable=False),
        sa.Column("store_key", bigint, nullable=False),  # 0 = explicitly unassigned
        sa.Column("style_id", bigint, nullable=False),
        sa.Column(
            "style_revision_id",
            bigint,
            sa.ForeignKey("product_style_revisions.id"),
            nullable=False,
        ),
        sa.Column("category_id", bigint, nullable=True),
        sa.Column("category_code_snapshot", sa.String(64), nullable=True),
        sa.Column("category_name_snapshot", sa.String(255), nullable=True),
        sa.Column("category_parent_snapshot", mysql.JSON(), nullable=True),
        sa.Column("category_snapshot_recorded", sa.Boolean(), nullable=False),
        sa.PrimaryKeyConstraint(
            "catalog_version_id", "site_id", "store_key", "style_id"
        ),
        sa.ForeignKeyConstraint(
            ["catalog_version_id", "site_id"],
            ["product_catalog_versions.id", "product_catalog_versions.site_id"],
        ),
        sa.ForeignKeyConstraint(
            ["style_id", "site_id"], ["product_styles.id", "product_styles.site_id"]
        ),
        **_OPTIONS,
    )
    op.add_column(
        "catalog_style_change_drafts",
        sa.Column("business_store_id", bigint, nullable=True),
    )
    op.add_column(
        "catalog_style_change_drafts",
        sa.Column(
            "unassigned", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
    )


def downgrade() -> None:
    raise RuntimeError("SKU ownership and store activation history must be retained.")
