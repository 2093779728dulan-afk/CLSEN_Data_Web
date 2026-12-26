"""Immutable, catalog-versioned store details over stable shared style IDs.

A style code groups SKUs; editable details belong to the selected store. A
publication freezes other stores' existing details before replacing its own.
"""

from typing import Any

import sqlalchemy as sa
from sqlalchemy.engine import Connection

_DETAILS = (
    "style_revision_id,category_id,category_code_snapshot,"
    "category_name_snapshot,category_parent_snapshot,category_snapshot_recorded"
)


def scoped_catalog_sql(sql: str) -> str:
    """Project the two catalog member tables for a frozen report selection.

    Only constant internal table names are substituted; values remain bound.
    Unconfigured installations and old unbound report sources retain their DTO.
    """
    import re

    details = ",".join(
        f"COALESCE(profile.{field},base.{field}) AS {field}"
        if field == "style_revision_id"
        else (
            f"CASE WHEN profile.style_id IS NULL THEN base.{field} "
            f"ELSE profile.{field} END AS {field}"
        )
        for field in _DETAILS.split(",")
    )
    styles = (
        "(SELECT base.catalog_version_id,base.site_id,base.style_id,"
        + details
        + " FROM product_catalog_style_members base "
        "LEFT JOIN store_report_scopes binding "
        "ON binding.site_id=base.site_id AND "
        "binding.report_source_scope_id=:report_source_scope_id "
        "LEFT JOIN product_catalog_store_styles profile "
        "ON profile.site_id=base.site_id "
        "AND profile.catalog_version_id=base.catalog_version_id AND "
        "profile.style_id=base.style_id AND "
        "profile.store_key=binding.store_id)"
    )
    skus = (
        "(SELECT base.* FROM product_catalog_sku_members base WHERE "
        "NOT EXISTS(SELECT 1 FROM store_activation activation JOIN "
        "store_report_scopes binding ON "
        "binding.site_id=activation.site_id WHERE "
        "activation.site_id=base.site_id AND activation.enabled=1 AND"
        " binding.report_source_scope_id=:report_source_scope_id) OR "
        "EXISTS(SELECT 1 FROM product_sku_ownership owner JOIN "
        "store_report_scopes binding ON binding.site_id=owner.site_id"
        " AND binding.store_id=owner.store_id WHERE "
        "owner.site_id=base.site_id AND owner.sku_id=base.sku_id AND "
        "owner.attribution='BOUND' AND "
        "binding.report_source_scope_id=:report_source_scope_id))"
    )
    # One substitution pass prevents substitution inside the derived tables.
    return re.sub(
        r"\bproduct_catalog_(style|sku)_members\b",
        lambda match: styles if match[1] == "style" else skus,
        sql,
    )


def store_style_rows(
    connection: Connection, site: int, version: int, store: int
) -> dict[int, dict[str, Any]]:
    rows = connection.execute(
        sa.text(
            "SELECT "
            "m.*,r.revision,r.style_code,r.standard_name,r.status,"
            "r.style_key_sha256,r.style_key_bytes"
            " "
            "FROM product_catalog_store_styles m JOIN product_style_revisions r "
            "ON r.id=m.style_revision_id AND r.site_id=m.site_id "
            "WHERE m.site_id=:site AND m.catalog_version_id=:version "
            "AND m.store_key=:store"
        ),
        {"site": site, "version": version, "store": store},
    ).mappings()
    return {int(row["style_id"]): dict(row) for row in rows}


def apply_store_styles(
    connection: Connection, site: int, version: int, store: int, rows: Any
) -> list[dict[str, Any]]:
    overrides = store_style_rows(connection, site, version, store)
    return [
        dict(row)
        | {
            key: value
            for key, value in overrides.get(int(row["style_id"]), {}).items()
            if key not in {"site_id", "catalog_version_id", "store_key"}
        }
        for row in rows
    ]


def copy_store_styles(
    connection: Connection, site: int, base: int | None, version: int, store: int | None
) -> None:
    params = {"site": site, "base": base, "version": version, "store": store}
    if base is not None:
        connection.execute(
            sa.text(
                f"INSERT INTO product_catalog_store_styles(catalog_version_id,site_id,"
                f"store_key,style_id,{_DETAILS}) "
                f"SELECT :version,site_id,store_key,style_id,{_DETAILS} "
                "FROM product_catalog_store_styles "
                "WHERE site_id=:site AND catalog_version_id=:base "
                "AND (:store IS NULL OR store_key<>:store)"
            ),
            params,
        )
        # Freeze fallback details for every existing owner, including unknown
        # later reviewed in a different store. No identity/stock is inferred.
        connection.execute(
            sa.text(
                f"INSERT INTO product_catalog_store_styles(catalog_version_id,site_id,"
                f"store_key,style_id,{_DETAILS}) "
                "SELECT DISTINCT :version,m.site_id,COALESCE(o.store_id,0),m.style_id,"
                + ",".join("m." + field for field in _DETAILS.split(","))
                + " FROM product_catalog_style_members m JOIN product_skus k ON "
                "k.site_id=m.site_id AND k.style_id=m.style_id "
                "JOIN product_sku_ownership o ON o.site_id=k.site_id AND o.sku_id=k.id "
                "WHERE m.site_id=:site AND m.catalog_version_id=:base "
                "AND (:store IS NULL OR COALESCE(o.store_id,0)<>:store) AND NOT "
                "EXISTS(SELECT 1 FROM "
                "product_catalog_store_styles p WHERE p.site_id=m.site_id AND "
                "p.catalog_version_id=:version "
                "AND p.store_key=COALESCE(o.store_id,0) AND p.style_id=m.style_id)"
            ),
            params,
        )
    if store is not None:
        connection.execute(
            sa.text(
                f"INSERT INTO product_catalog_store_styles(catalog_version_id,site_id,"
                f"store_key,style_id,{_DETAILS}) "
                "SELECT :version,m.site_id,:store,m.style_id,"
                + ",".join("m." + field for field in _DETAILS.split(","))
                + " FROM product_catalog_style_members m WHERE m.site_id=:site AND "
                "m.catalog_version_id=:version "
                "AND EXISTS(SELECT 1 FROM product_skus k JOIN product_sku_ownership o"
                " ON o.site_id=k.site_id AND o.sku_id=k.id "
                "WHERE k.site_id=m.site_id AND k.style_id=m.style_id AND "
                "COALESCE(o.store_id,0)=:store) "
            ),
            params,
        )
