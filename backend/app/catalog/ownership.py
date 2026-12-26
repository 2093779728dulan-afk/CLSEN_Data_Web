# ruff: noqa: E501, RUF001
"""One explicit owner for each stable SKU; styles are store-local groups.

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
            "SELECT o.*,s.display_name AS store_name FROM product_sku_ownership o "
            "LEFT JOIN business_stores s ON s.site_id=o.site_id AND s.id=o.store_id "
            "WHERE o.site_id=:site ORDER BY o.sku_id" + (" FOR SHARE" if lock else "")
        ),
        {"site": site_id},
    ).mappings()
    return {int(row["sku_id"]): dict(row) for row in rows}


def require_sku_ownership(
    connection: Connection,
    site_id: int,
    sku_id: int,
    store_id: int | None,
    *,
    unassigned: bool = False,
) -> None:
    if store_id is None and not unassigned:
        if connection.scalar(
            sa.text(
                "SELECT enabled FROM store_activation WHERE site_id=:site FOR SHARE"
            ),
            {"site": site_id},
        ):
            raise ApiError(
                409,
                "store_selection_required",
                "店铺范围已启用，请重新选择店铺后办理。",
            )
        return
    row = (
        connection.execute(
            sa.text(
                "SELECT store_id,attribution FROM product_sku_ownership WHERE "
                "site_id=:site AND sku_id=:sku FOR SHARE"
            ),
            {"site": site_id, "sku": sku_id},
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise ApiError(
            409,
            "product_ownership_pending",
            "该SKU归属尚待核对，请先明确归属；未保存本次业务。",
        )
    valid = (
        row["attribution"] == "UNASSIGNED"
        if unassigned
        else row["attribution"] == "BOUND" and row["store_id"] == store_id
    )
    if not valid:
        raise ApiError(
            403, "product_store_forbidden", "该SKU不属于本次店铺或无店铺货物范围。"
        )


def require_style_ownership(
    connection: Connection,
    site_id: int,
    style_id: int,
    store_id: int | None,
    *,
    unassigned: bool = False,
) -> None:
    if store_id is None and not unassigned:
        if connection.scalar(
            sa.text(
                "SELECT enabled FROM store_activation WHERE site_id=:site FOR SHARE"
            ),
            {"site": site_id},
        ):
            raise ApiError(
                409,
                "store_selection_required",
                "店铺范围已启用，请重新选择店铺后办理。",
            )
        return
    rows = list(
        connection.execute(
            sa.text(
                "SELECT o.store_id,o.attribution FROM product_skus k LEFT JOIN "
                "product_sku_ownership o ON o.site_id=k.site_id AND o.sku_id=k.id "
                "WHERE k.site_id=:site AND k.style_id=:style FOR SHARE"
            ),
            {"site": site_id, "style": style_id},
        ).mappings()
    )
    if any(
        row["attribution"] == "UNASSIGNED"
        if unassigned
        else row["attribution"] == "BOUND" and row["store_id"] == store_id
        for row in rows
    ):
        return
    if not rows or any(row["attribution"] is None for row in rows):
        raise ApiError(
            409, "product_ownership_pending", "该商品归属尚待核对，请先明确归属。"
        )
    raise ApiError(403, "product_store_forbidden", "当前范围没有该款的SKU。")


def require_style_code_change(
    connection: Connection,
    site: int,
    style: int,
    store: int | None,
    unassigned: bool = False,
) -> None:
    if store is None and not unassigned:
        return
    other = connection.scalar(
        sa.text(
            "SELECT COUNT(*) FROM product_skus k JOIN product_sku_ownership o ON o.site_id=k.site_id AND o.sku_id=k.id WHERE k.site_id=:site AND k.style_id=:style AND COALESCE(o.store_id,0)<>:store"
        ),
        {"site": site, "style": style, "store": 0 if unassigned else store},
    )
    if other:
        raise ApiError(
            409,
            "shared_style_code_fixed",
            "该款号下还有其他店铺的SKU，不能通过本店资料修改共同款号；名称与分类仍可在本店维护。",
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
    from app.catalog.store_styles import store_style_rows

    version = connection.scalar(
        sa.text(
            "SELECT current_catalog_version_id FROM product_catalog_publications "
            "WHERE site_id=:site"
        ),
        {"site": context.site_id},
    )
    profiles = (
        {
            store: store_style_rows(connection, context.site_id, int(version), store)
            for store in allowed | {0}
        }
        if version is not None
        else {}
    )
    result = {}
    for sku, item in items.items():
        owner = owners.get(int(item["sku_id"]))
        if owner is None or (
            owner["attribution"] == "BOUND" and owner["store_id"] not in allowed
        ):
            continue
        profile = profiles.get(owner["store_id"] or 0, {}).get(
            int(item["style_id"]), {}
        )
        if profile and "sku_status" in item:
            item = item | {
                "status": "active"
                if item["sku_status"] == "enabled" and profile["status"] == "enabled"
                else "disabled"
            }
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
    by_id = {int(str(row["sku_id"])): row for row in inventory.skus}
    by_code = {
        catalog_identity_key_v1(str(row["internal_display_sku"])).sha256: row
        for row in inventory.skus
        if row.get("internal_display_sku")
    }
    from app.catalog.source_formatting import format_identity_field

    def identity(style: str, color: str, size: str) -> tuple[bytes, ...]:
        return tuple(
            catalog_identity_key_v1(format_identity_field(value, field)[0]).utf8
            for field, value in (
                ("style_code", style),
                ("color", color),
                ("size", size),
            )
        )

    style_codes = {
        int(str(row["style_id"])): str(row["style_code"]) for row in inventory.styles
    }
    natural = {
        identity(
            style_codes[int(str(row["style_id"]))],
            str(row["standard_color"]),
            str(row["standard_size"]),
        ): row
        for row in inventory.skus
        if row.get("standard_color") is not None
        and row.get("standard_size") is not None
    }
    for record in source.rows:
        existing = (
            by_id.get(int(record.selected_sku_id))
            if record.selected_sku_id
            else by_code.get(catalog_identity_key_v1(record.formal_sku).sha256)
            if record.formal_sku
            else None
        )
        existing = existing or natural.get(
            identity(record.style_code, record.color, record.size)
        )
        if existing:
            require_sku_ownership(
                connection,
                site_id,
                int(str(existing["sku_id"])),
                store_id,
                unassigned=source.product_attribution == "unassigned",
            )


def scope_export_inventory(
    inventory: CatalogIdentityInventory, raw_scope: Any
) -> CatalogIdentityInventory:
    if raw_scope is None:
        return inventory  # Historical exports retain their original contract.
    scope = json.loads(raw_scope) if isinstance(raw_scope, str) else raw_scope
    owned = {int(row[0]) for row in scope.get("skus", [])}
    if "skus" not in scope:  # frozen pre-0044 exports retain their original contract
        owned = {
            int(str(row["sku_id"]))
            for row in inventory.skus
            if int(str(row["style_id"])) in {int(item[0]) for item in scope["styles"]}
        }
    style_ids = {
        int(str(row["style_id"]))
        for row in inventory.skus
        if int(str(row["sku_id"])) in owned
    }
    profiles = {int(row["style_id"]): row for row in scope.get("style_details", [])}
    return replace(
        inventory,
        styles=tuple(
            dict(row) | profiles.get(int(str(row["style_id"])), {})
            for row in inventory.styles
            if int(str(row["style_id"])) in style_ids
        ),
        skus=tuple(row for row in inventory.skus if int(str(row["sku_id"])) in owned),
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
                "SELECT b.store_id FROM catalog_imports i JOIN catalog_exports e ON "
                "e.id=i.export_id AND e.site_id=i.site_id "
                "JOIN fact_snapshot_tuples t ON t.id=e.fact_snapshot_tuple_id AND "
                "t.site_id=e.site_id "
                "JOIN store_report_scopes b ON b.site_id=t.site_id AND "
                "b.report_source_scope_id=t.report_source_scope_id "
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
        owner_filter = ""
        if key == "sku_id":
            owner_filter = (
                "AND NOT EXISTS(SELECT 1 FROM product_sku_ownership o WHERE "
                "o.site_id=m.site_id AND o.sku_id=m.sku_id AND o.store_id=:store) "
            )
        connection.execute(
            sa.text(
                f"INSERT INTO {table}(catalog_version_id,{columns}) SELECT :version,{selected} FROM {table} m WHERE m.site_id=:site AND m.catalog_version_id=:base "
                + owner_filter
                + f"AND NOT EXISTS(SELECT 1 FROM {table} present WHERE present.site_id=m.site_id AND present.catalog_version_id=:version AND present.{key}=m.{key})"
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
    "Publish ownership with the same catalog transaction; do not backfill old rows."
    store, unassigned = import_product_scope(connection, site_id, import_id)
    if store is None:
        if connection.scalar(
            sa.text("SELECT enabled FROM store_activation WHERE site_id=:site"),
            {"site": site_id},
        ):
            raise ApiError(
                409,
                "product_ownership_pending",
                "该建档批次尚未明确商品归属，请从对应店铺重新核对。",
            )
        return
    rows = connection.execute(
        sa.text(
            "SELECT k.sku_id,prev.sku_id AS old_sku FROM "
            "product_catalog_sku_members k LEFT JOIN product_catalog_sku_members "
            "prev ON prev.site_id=k.site_id AND prev.sku_id=k.sku_id AND "
            "prev.catalog_version_id=:base WHERE k.site_id=:site AND "
            "k.catalog_version_id=:version AND (prev.sku_id IS NULL OR "
            "prev.sku_revision_id<>k.sku_revision_id)"
        ),
        {"site": site_id, "version": version_id, "base": base_id},
    ).mappings()
    for row in rows:
        if row["old_sku"] is not None:
            require_sku_ownership(
                connection, site_id, int(row["sku_id"]), store, unassigned=unassigned
            )
        else:
            connection.execute(
                sa.text(
                    "INSERT INTO "
                    "product_sku_ownership(site_id,sku_id,store_id,attribution,confirmed_by,source_import_id,reason)"
                    " VALUES(:site,:sku,:store,:state,:actor,:source,'明确建档来源及审核批准')"
                ),
                {
                    "site": site_id,
                    "sku": row["sku_id"],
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
            "SELECT COUNT(*) FROM product_catalog_mappings m JOIN product_skus k "
            "ON k.site_id=m.site_id AND k.id=m.sku_id "
            "JOIN store_report_scopes b ON b.site_id=m.site_id AND "
            "b.report_source_scope_id=m.report_source_scope_id "
            "LEFT JOIN product_sku_ownership o ON o.site_id=k.site_id AND o.sku_id=k.id "
            "WHERE m.site_id=:site AND m.catalog_version_id=:version "
            "AND NOT EXISTS(SELECT 1 FROM product_catalog_mappings prior WHERE "
            "prior.site_id=m.site_id "
            "AND prior.catalog_version_id=:base AND "
            "prior.report_source_scope_id=m.report_source_scope_id "
            "AND prior.sku_id=m.sku_id AND "
            "prior.seller_sku_match_bytes=m.seller_sku_match_bytes) "
            "AND (o.sku_id IS NULL OR o.attribution<>'BOUND' OR o.store_id<>b.store_id)"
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
        sku_ids: list[int] | None = None,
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
                    "SELECT r.style_id,r.style_code,r.standard_name FROM "
                    "product_catalog_style_members m "
                    "JOIN product_style_revisions r ON r.id=m.style_revision_id AND "
                    "r.site_id=m.site_id "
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
        if sku_ids is not None:
            if (
                not sku_ids
                or len(set(sku_ids)) != len(sku_ids)
                or not set(sku_ids).issubset(skus)
            ):
                raise ApiError(
                    422,
                    "product_sku_selection_invalid",
                    "请选择该款下不重复的具体SKU。",
                )
            skus = sorted(sku_ids)
        owners = ownership_rows(connection, context.site_id, lock=True)
        selected_owners = [owners[sku] for sku in skus if sku in owners]
        if any(owner["attribution"] == "BOUND" for owner in selected_owners):
            raise ApiError(
                409,
                "product_ownership_fixed",
                "所选SKU已有店铺归属；不能重新归属到另一店。",
            )
        old = selected_owners[0] if selected_owners else None
        revision = sum(int(owner["revision"]) for owner in selected_owners)
        conflicts = list(
            connection.scalars(
                sa.text(
                    "SELECT DISTINCT b.store_id FROM product_catalog_shop_memberships m "
                    "JOIN product_sku_revisions r ON r.sku_id=m.sku_id AND r.site_id=m.site_id "
                    "JOIN store_report_scopes b ON b.site_id=m.site_id AND "
                    "b.report_source_scope_id=m.report_source_scope_id "
                    "WHERE m.site_id=:site AND m.catalog_version_id=:version AND m.sku_id IN :skus "
                    "AND (:target IS NULL OR b.store_id<>:target)"
                ).bindparams(sa.bindparam("skus", expanding=True)),
                {
                    "site": context.site_id,
                    "version": pointer["current_catalog_version_id"],
                    "style": style_id,
                    "target": target,
                    "skus": skus,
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
            "expected_revision": revision,
            "catalog_publication_revision": int(
                pointer["catalog_publication_revision"]
            ),
            "stock_effect": False,
            "history_effect": False,
        }

    def preview(
        self,
        context: CurrentSiteContext,
        style_id: int,
        target: int | None,
        sku_ids: list[int] | None = None,
    ) -> dict[str, Any]:
        with self.engine.begin() as connection:
            return self._preview(connection, context, style_id, target, sku_ids)

    def confirm(
        self,
        context: CurrentSiteContext,
        style_id: int,
        target: int | None,
        expected_revision: int,
        publication_revision: int,
        reason: str,
        token: UUID,
        sku_ids: list[int] | None = None,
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
            "sku_ids": [int(sku) for sku in sorted(sku_ids)]
            if sku_ids is not None
            else None,
        }
        digest = semantic_command_digest(
            route="product_ownership",
            resource_id=style_id,
            body=body,
            operation_token=token,
        )
        with self.engine.begin() as connection:

            def effect(conn: Connection) -> tuple[int, dict[str, CanonicalValue]]:
                preview = self._preview(conn, context, style_id, target, sku_ids)
                if (
                    preview["expected_revision"] != expected_revision
                    or preview["catalog_publication_revision"] != publication_revision
                ):
                    raise ApiError(
                        409,
                        "product_ownership_stale",
                        "商品归属或目录已变化，请重新预览。",
                    )
                for sku in preview["sku_ids"]:
                    conn.execute(
                        sa.text(
                            "INSERT INTO "
                            "product_sku_ownership(site_id,sku_id,store_id,attribution,revision,confirmed_by,reason)"
                            " VALUES(:site,:sku,:store,:state,1,:actor,:reason) ON DUPLICATE KEY "
                            "UPDATE "
                            "store_id=:store,attribution=:state,revision=revision+1,confirmed_by=:actor,reason=:reason"
                        ),
                        {
                            "site": context.site_id,
                            "sku": sku,
                            "store": target,
                            "state": preview["after"]["attribution"],
                            "actor": context.principal_user_id,
                            "reason": reason,
                        },
                    )
                return 200, preview | {
                    "revision": expected_revision + len(preview["sku_ids"]),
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
