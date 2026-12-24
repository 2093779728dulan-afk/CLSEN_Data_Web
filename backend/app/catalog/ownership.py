# ruff: noqa: E501, RUF001
"""One explicit owner for a style and all of its stable SKUs.

Membership in reports is evidence to review, never an automatic ownership
decision. Absence here means unknown, distinctly different from UNASSIGNED.
"""

from __future__ import annotations

import json
from dataclasses import replace
from typing import TYPE_CHECKING, Any
from uuid import UUID

if TYPE_CHECKING:
    from app.catalog.inventory import CatalogIdentityInventory
    from app.catalog.production_sources import ProductionSource

import sqlalchemy as sa
from sqlalchemy.engine import Connection, Engine

from app.api.errors import ApiError
from app.auth.sessions import Principal
from app.catalog.canonical_json import CanonicalValue
from app.catalog.commands import semantic_command_digest
from app.catalog.import_repository import MySqlCatalogImportRepository
from app.site_context import CurrentSiteContext
from app.stores import resolve_store_context


def ownership_rows(
    connection: Connection, site_id: int, *, lock: bool = False
) -> dict[int, dict[str, Any]]:
    rows = connection.execute(
        sa.text(
            "SELECT o.*,s.display_name AS store_name FROM product_style_ownership o "
            "LEFT JOIN business_stores s ON s.site_id=o.site_id AND s.id=o.store_id "
            "WHERE o.site_id=:site ORDER BY o.style_id" + (" FOR SHARE" if lock else "")
        ),
        {"site": site_id},
    ).mappings()
    return {int(row["style_id"]): dict(row) for row in rows}


def require_style_ownership(
    connection: Connection,
    site_id: int,
    style_id: int,
    store_id: int | None,
    *,
    unassigned: bool = False,
) -> None:
    if store_id is None and not unassigned:
        return  # Unconfigured, legacy single-site callers retain their contract.
    row = (
        connection.execute(
            sa.text(
                "SELECT store_id,attribution FROM product_style_ownership "
                "WHERE site_id=:site AND style_id=:style FOR SHARE"
            ),
            {"site": site_id, "style": style_id},
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise ApiError(
            409,
            "product_ownership_pending",
            "该商品归属尚待核对，请先明确归属；未保存本次业务。",
        )
    valid = (
        row["attribution"] == "UNASSIGNED"
        if unassigned
        else row["attribution"] == "BOUND" and row["store_id"] == store_id
    )
    if not valid:
        raise ApiError(
            403, "product_store_forbidden", "该商品不属于本次店铺或无店铺货物范围。"
        )


def scope_catalog_items(
    connection: Connection,
    context: CurrentSiteContext,
    items: dict[str, dict[str, Any]],
    *,
    all_accessible: bool = False,
) -> dict[str, dict[str, Any]]:
    if context.store_id is None:
        return items
    owners = ownership_rows(connection, context.site_id)
    allowed = {context.store_id}
    if all_accessible:
        allowed = set(
            connection.scalars(
                sa.text(
                    "SELECT s.id FROM business_stores s JOIN store_user_access a "
                    "ON a.site_id=s.site_id AND a.store_id=s.id WHERE s.site_id=:site "
                    "AND a.user_id=:actor AND a.enabled=1 AND s.status='active'"
                ),
                {"site": context.site_id, "actor": context.principal_user_id},
            )
        )
    result = {}
    for sku, item in items.items():
        owner = owners.get(int(item["style_id"]))
        if owner is None or (
            owner["attribution"] == "BOUND" and owner["store_id"] not in allowed
        ):
            continue
        result[sku] = item | {
            "store_id": str(owner["store_id"]) if owner["store_id"] else None,
            "store_name": owner["store_name"],
            "store_attribution": owner["attribution"],
            "ownership_revision": str(owner["revision"]),
        }
    return result


def validate_source_ownership(
    connection: Connection,
    site_id: int,
    inventory: CatalogIdentityInventory,
    source: ProductionSource,
    store_id: int | None,
) -> None:
    """Reject reuse before creating a source draft; retain the complete base."""
    from app.catalog.normalization import catalog_identity_key_v1

    if store_id is None:
        return
    by_code = {
        catalog_identity_key_v1(str(s["style_code"])).sha256: s
        for s in inventory.styles
    }
    for record in source.rows:
        existing = by_code.get(catalog_identity_key_v1(record.style_code).sha256)
        if existing:
            require_style_ownership(
                connection,
                site_id,
                int(str(existing["style_id"])),
                store_id,
                unassigned=source.product_attribution == "unassigned",
            )


def scope_export_inventory(
    inventory: CatalogIdentityInventory, raw_scope: Any
) -> CatalogIdentityInventory:
    if raw_scope is None:
        return inventory  # Historical exports retain their original contract.
    scope = json.loads(raw_scope) if isinstance(raw_scope, str) else raw_scope
    owned = {int(row[0]) for row in scope["styles"]}
    return replace(
        inventory,
        styles=tuple(
            row for row in inventory.styles if int(str(row["style_id"])) in owned
        ),
        skus=tuple(row for row in inventory.skus if int(str(row["style_id"])) in owned),
    )


def import_product_scope(
    connection: Connection, site_id: int, import_id: int
) -> tuple[int | None, bool]:
    from app.catalog.production_sources import production_evidence

    evidence = production_evidence(connection, import_id=import_id, site_id=site_id)
    store = evidence.get("business_store_id") if evidence else None
    if store is None:
        store = connection.scalar(
            sa.text(
                "SELECT b.store_id FROM catalog_imports i JOIN catalog_exports e ON e.id=i.export_id AND e.site_id=i.site_id "
                "JOIN fact_snapshot_tuples t ON t.id=e.fact_snapshot_tuple_id AND t.site_id=e.site_id "
                "JOIN store_report_scopes b ON b.site_id=t.site_id AND b.report_source_scope_id=t.report_source_scope_id "
                "WHERE i.site_id=:site AND i.id=:id"
            ),
            {"site": site_id, "id": import_id},
        )
    return (
        int(str(store)) if store is not None else None,
        bool(evidence and evidence.get("product_attribution") == "unassigned"),
    )


def retain_other_product_members(
    connection: Connection,
    *,
    site_id: int,
    import_id: int,
    version_id: int,
    base_id: int | None,
) -> None:
    """A store workbook replaces its own products, never another store's members."""
    if base_id is None:
        return
    store, _ = import_product_scope(connection, site_id, import_id)
    if store is None:
        return
    for table, columns, key in [
        (
            "product_catalog_style_members",
            "site_id,style_id,style_revision_id,category_id,category_code_snapshot,category_name_snapshot,category_parent_snapshot,category_snapshot_recorded",
            "style_id",
        ),
        (
            "product_catalog_sku_members",
            "site_id,sku_id,sku_revision_id,style_id",
            "sku_id",
        ),
    ]:
        selected = ",".join("m." + field for field in columns.split(","))
        connection.execute(
            sa.text(
                f"INSERT INTO {table}(catalog_version_id,{columns}) "
                f"SELECT :version,{selected} FROM {table} m "
                "LEFT JOIN product_style_ownership o ON o.site_id=m.site_id AND o.style_id=m.style_id "
                "WHERE m.site_id=:site AND m.catalog_version_id=:base "
                "AND (o.store_id IS NULL OR o.store_id<>:store) "
                f"AND NOT EXISTS(SELECT 1 FROM {table} present WHERE present.site_id=m.site_id "
                f"AND present.catalog_version_id=:version AND present.{key}=m.{key})"
            ),
            {"version": version_id, "site": site_id, "base": base_id, "store": store},
        )


def record_import_ownership(
    connection: Connection,
    *,
    site_id: int,
    actor_id: int,
    import_id: int,
    version_id: int,
    base_id: int | None,
) -> None:
    """Publish ownership with the same catalog transaction; do not backfill old rows."""
    store, unassigned = import_product_scope(connection, site_id, import_id)
    if store is None:
        if connection.scalar(
            sa.text("SELECT COUNT(*) FROM business_stores WHERE site_id=:site"),
            {"site": site_id},
        ):
            raise ApiError(
                409,
                "product_ownership_pending",
                "该建档批次尚未明确商品归属，请从对应店铺重新核对。",
            )
        return
    changed = (
        connection.execute(
            sa.text(
                "SELECT DISTINCT sm.style_id,old.style_id AS old_style FROM product_catalog_style_members sm "
                "LEFT JOIN product_catalog_style_members old ON old.site_id=sm.site_id AND old.style_id=sm.style_id "
                "AND old.catalog_version_id=:base WHERE sm.site_id=:site AND sm.catalog_version_id=:version "
                "AND (old.style_id IS NULL OR old.style_revision_id<>sm.style_revision_id OR EXISTS( "
                "SELECT 1 FROM product_catalog_sku_members k LEFT JOIN product_catalog_sku_members prev "
                "ON prev.site_id=k.site_id AND prev.sku_id=k.sku_id AND prev.catalog_version_id=:base "
                "WHERE k.site_id=sm.site_id AND k.catalog_version_id=sm.catalog_version_id AND k.style_id=sm.style_id "
                "AND (prev.sku_id IS NULL OR prev.sku_revision_id<>k.sku_revision_id)))"
            ),
            {"site": site_id, "version": version_id, "base": base_id},
        )
        .mappings()
        .all()
    )
    for style in changed:
        if style["old_style"] is not None:
            require_style_ownership(
                connection,
                site_id,
                int(style["style_id"]),
                int(str(store)),
                unassigned=unassigned,
            )
        else:
            connection.execute(
                sa.text(
                    "INSERT INTO product_style_ownership(site_id,style_id,store_id,attribution,confirmed_by,source_import_id,reason) "
                    "VALUES(:site,:style,:store,:state,:actor,:source,'明确建档来源及审核批准')"
                ),
                {
                    "site": site_id,
                    "style": style["style_id"],
                    "store": None if unassigned else store,
                    "state": "UNASSIGNED" if unassigned else "BOUND",
                    "actor": actor_id,
                    "source": import_id,
                },
            )
    # New platform links must agree with product ownership, even when the
    # existing style/SKU revisions themselves are unchanged.
    bad = connection.scalar(
        sa.text(
            "SELECT COUNT(*) FROM product_catalog_mappings m JOIN product_skus k ON k.site_id=m.site_id AND k.id=m.sku_id "
            "JOIN store_report_scopes b ON b.site_id=m.site_id AND b.report_source_scope_id=m.report_source_scope_id "
            "LEFT JOIN product_style_ownership o ON o.site_id=k.site_id AND o.style_id=k.style_id "
            "WHERE m.site_id=:site AND m.catalog_version_id=:version "
            "AND NOT EXISTS(SELECT 1 FROM product_catalog_mappings prior WHERE prior.site_id=m.site_id "
            "AND prior.catalog_version_id=:base AND prior.report_source_scope_id=m.report_source_scope_id "
            "AND prior.sku_id=m.sku_id AND prior.seller_sku_match_bytes=m.seller_sku_match_bytes) "
            "AND (o.style_id IS NULL OR o.attribution<>'BOUND' OR o.store_id<>b.store_id)"
        ),
        {"site": site_id, "version": version_id, "base": base_id},
    )
    if bad:
        raise ApiError(
            403,
            "product_store_forbidden",
            "平台SKU关联与商品独立归属不符，请逐行核对。",
        )


class ProductOwnershipService:
    def __init__(self, engine: Engine):
        self.engine = engine

    @staticmethod
    def _preview(
        connection: Connection,
        context: CurrentSiteContext,
        style_id: int,
        target: int | None,
    ) -> dict[str, Any]:
        if context.principal_roles.isdisjoint({"admin", "data_manager"}):
            raise ApiError(403, "role_forbidden", "当前账号没有商品维护权限。")
        if target is not None:
            if target != context.store_id:
                raise ApiError(
                    403, "product_store_forbidden", "请先切换到商品要归属的店铺。"
                )
            resolve_store_context(
                connection,
                site_id=context.site_id,
                principal=Principal(
                    context.principal_user_id, "", "", context.principal_roles, 0, b""
                ),
                store_id=target,
                lock=True,
            )
        pointer = (
            connection.execute(
                sa.text(
                    "SELECT current_catalog_version_id,catalog_publication_revision "
                    "FROM product_catalog_publications WHERE site_id=:site FOR UPDATE"
                ),
                {"site": context.site_id},
            )
            .mappings()
            .one()
        )
        style = (
            connection.execute(
                sa.text(
                    "SELECT r.style_id,r.style_code,r.standard_name FROM product_catalog_style_members m "
                    "JOIN product_style_revisions r ON r.id=m.style_revision_id AND r.site_id=m.site_id "
                    "WHERE m.site_id=:site AND m.catalog_version_id=:version AND m.style_id=:style"
                ),
                {
                    "site": context.site_id,
                    "version": pointer["current_catalog_version_id"],
                    "style": style_id,
                },
            )
            .mappings()
            .one_or_none()
        )
        if style is None:
            raise ApiError(404, "catalog_style_not_found", "商品不存在。")
        old = ownership_rows(connection, context.site_id, lock=True).get(style_id)
        if old and old["attribution"] == "BOUND":
            raise ApiError(
                409,
                "product_ownership_fixed",
                "该商品已明确属于店铺；不能通过重新归属转给另一店。",
            )
        skus = list(
            connection.scalars(
                sa.text(
                    "SELECT r.sku_id FROM product_catalog_sku_members m JOIN product_sku_revisions r "
                    "ON r.id=m.sku_revision_id AND r.site_id=m.site_id WHERE m.site_id=:site "
                    "AND m.catalog_version_id=:version AND r.style_id=:style ORDER BY r.sku_id"
                ),
                {
                    "site": context.site_id,
                    "version": pointer["current_catalog_version_id"],
                    "style": style_id,
                },
            )
        )
        conflicts = list(
            connection.scalars(
                sa.text(
                    "SELECT DISTINCT b.store_id FROM product_catalog_shop_memberships m "
                    "JOIN product_sku_revisions r ON r.sku_id=m.sku_id AND r.site_id=m.site_id "
                    "JOIN store_report_scopes b ON b.site_id=m.site_id AND b.report_source_scope_id=m.report_source_scope_id "
                    "WHERE m.site_id=:site AND m.catalog_version_id=:version AND r.style_id=:style "
                    "AND (:target IS NULL OR b.store_id<>:target)"
                ),
                {
                    "site": context.site_id,
                    "version": pointer["current_catalog_version_id"],
                    "style": style_id,
                    "target": target,
                },
            )
        )
        if conflicts:
            raise ApiError(
                409,
                "product_ownership_conflict",
                "该款存在其他店铺的来源引用，须先核对；不会自动拆SKU或改历史。",
            )
        return {
            "style_id": style_id,
            "style_code": style["style_code"],
            "sku_ids": skus,
            "before": {
                "attribution": old["attribution"] if old else "PENDING",
                "store_id": None,
            },
            "after": {
                "attribution": "BOUND" if target else "UNASSIGNED",
                "store_id": target,
            },
            "expected_revision": int(old["revision"]) if old else 0,
            "catalog_publication_revision": int(
                pointer["catalog_publication_revision"]
            ),
            "stock_effect": False,
            "history_effect": False,
        }

    def preview(
        self, context: CurrentSiteContext, style_id: int, target: int | None
    ) -> dict[str, Any]:
        with self.engine.begin() as connection:
            return self._preview(connection, context, style_id, target)

    def confirm(
        self,
        context: CurrentSiteContext,
        style_id: int,
        target: int | None,
        expected_revision: int,
        publication_revision: int,
        reason: str,
        token: UUID,
    ) -> dict[str, Any]:
        if context.principal_roles.isdisjoint({"admin", "data_manager"}) or (
            target is not None and target != context.store_id
        ):
            raise ApiError(
                403, "product_store_forbidden", "请使用有权店铺的商品维护账号。"
            )
        reason = reason.strip()
        if len(reason) < 3 or len(reason) > 500:
            raise ApiError(
                422,
                "product_ownership_reason_required",
                "请填写至少3个字符的实际归属依据。",
            )
        body: dict[str, CanonicalValue] = {
            "store_id": target,
            "selected_store_id": context.store_id,
            "expected_revision": expected_revision,
            "catalog_publication_revision": publication_revision,
            "reason": reason,
        }
        digest = semantic_command_digest(
            route="product_ownership",
            resource_id=style_id,
            body=body,
            operation_token=token,
        )
        with self.engine.begin() as connection:

            def effect(conn: Connection) -> tuple[int, dict[str, CanonicalValue]]:
                preview = self._preview(conn, context, style_id, target)
                if (
                    preview["expected_revision"] != expected_revision
                    or preview["catalog_publication_revision"] != publication_revision
                ):
                    raise ApiError(
                        409,
                        "product_ownership_stale",
                        "商品归属或目录已变化，请重新预览。",
                    )
                conn.execute(
                    sa.text(
                        "INSERT INTO product_style_ownership(site_id,style_id,store_id,attribution,revision,confirmed_by,reason) "
                        "VALUES(:site,:style,:store,:state,1,:actor,:reason) ON DUPLICATE KEY UPDATE "
                        "store_id=:store,attribution=:state,revision=revision+1,confirmed_by=:actor,reason=:reason"
                    ),
                    {
                        "site": context.site_id,
                        "style": style_id,
                        "store": target,
                        "state": preview["after"]["attribution"],
                        "actor": context.principal_user_id,
                        "reason": reason,
                    },
                )
                return 200, preview | {
                    "revision": expected_revision + 1,
                    "reason": reason,
                }

            saved = MySqlCatalogImportRepository._execute_command(
                connection,
                operation_token=token,
                operation_kind="product_ownership",
                operation_digest=digest,
                site_id=context.site_id,
                actor_user_id=context.principal_user_id,
                resource_id=style_id,
                effect=effect,
            )
            return saved.safe_result
