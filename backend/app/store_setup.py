# ruff: noqa: RUF001 -- Chinese business messages.
"""Reviewed first activation; preparing metadata never switches live callers."""

import hashlib
import json
from typing import Any

import sqlalchemy as sa


def setup_preview(
    db: Any, site: int, assignments: list[dict[str, Any]], production: dict[str, Any]
) -> dict[str, Any]:
    mode = (
        db.execute(
            sa.text(
                "SELECT enabled,revision FROM store_activation "
                "WHERE site_id=:site FOR UPDATE"
            ),
            {"site": site},
        )
        .mappings()
        .one()
    )
    pointer = (
        db.execute(
            sa.text(
                "SELECT current_catalog_version_id,catalog_publication_revision FROM "
                "product_catalog_publications WHERE site_id=:site FOR UPDATE"
            ),
            {"site": site},
        )
        .mappings()
        .one_or_none()
    ) or {"current_catalog_version_id": None, "catalog_publication_revision": 0}
    stores = [
        dict(row)
        for row in db.execute(
            sa.text(
                "SELECT * FROM business_stores WHERE site_id=:site "
                "ORDER BY id FOR SHARE"
            ),
            {"site": site},
        ).mappings()
    ]
    bindings = [
        dict(row)
        for row in db.execute(
            sa.text(
                "SELECT store_id,report_source_scope_id FROM store_report_scopes "
                "WHERE site_id=:site ORDER BY store_id FOR SHARE"
            ),
            {"site": site},
        ).mappings()
    ]
    default = db.scalar(
        sa.text(
            "SELECT store_id FROM store_legacy_defaults WHERE site_id=:site FOR SHARE"
        ),
        {"site": site},
    )
    users = list(
        db.scalars(
            sa.text(
                "SELECT u.id FROM users u WHERE u.status='active' AND EXISTS(SELECT 1"
                " FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE "
                "ur.user_id=u.id AND r.code IN ('admin','data_manager','viewer')) "
                "ORDER BY u.id FOR SHARE"
            )
        )
    )
    access = [
        dict(row)
        for row in db.execute(
            sa.text(
                "SELECT store_id,user_id,enabled,revision FROM store_user_access "
                "WHERE site_id=:site ORDER BY store_id,user_id FOR SHARE"
            ),
            {"site": site},
        ).mappings()
    ]
    skus = [
        dict(row)
        for row in db.execute(
            sa.text(
                "SELECT "
                "k.sku_id,k.style_id,r.internal_display_sku,r.standard_color,r.standard_size,s.style_code,o.store_id,o.attribution,o.revision"
                " FROM product_catalog_sku_members k JOIN product_sku_revisions r ON "
                "r.site_id=k.site_id AND r.id=k.sku_revision_id JOIN "
                "product_catalog_style_members m ON m.site_id=k.site_id AND "
                "m.catalog_version_id=k.catalog_version_id AND m.style_id=k.style_id "
                "JOIN product_style_revisions s ON s.id=m.style_revision_id AND "
                "s.site_id=m.site_id LEFT JOIN product_sku_ownership o ON "
                "o.site_id=k.site_id AND o.sku_id=k.sku_id WHERE k.site_id=:site AND "
                "k.catalog_version_id=:version ORDER BY k.sku_id FOR SHARE"
            ),
            {"site": site, "version": pointer["current_catalog_version_id"]},
        ).mappings()
    ]
    active = {int(row["id"]) for row in stores if row["status"] == "active"}
    blockers: list[str] = []
    if mode["enabled"]:
        blockers.append("店铺范围已经启用，本入口仅办理首次启用。")
    if default not in active or default not in {row["store_id"] for row in bindings}:
        blockers.append("请将原日报来源绑定到有效的历史默认店铺。")
    scopes = list(
        db.scalars(
            sa.text(
                "SELECT id FROM report_source_scopes WHERE site_id=:site "
                "ORDER BY id FOR SHARE"
            ),
            {"site": site},
        )
    )
    if set(scopes) != {row["report_source_scope_id"] for row in bindings}:
        blockers.append("原有日报来源尚未全部明确归属。")
    missing_access = [
        (store, user)
        for store in sorted(active)
        for user in users
        if not any(
            row["store_id"] == store and row["user_id"] == user and row["enabled"]
            for row in access
        )
    ]
    if not active or missing_access:
        blockers.append("请为现有业务账号配置各启用店铺的访问，账号角色保持统一。")
    chosen = {row["sku_id"]: row for row in assignments}
    if len(chosen) != len(assignments) or set(chosen) - {row["sku_id"] for row in skus}:
        blockers.append("SKU选择存在重复或已不在当前目录中。")
    result = []
    for row in skus:
        decision = chosen.get(row["sku_id"])
        after = {
            "store_id": row["store_id"],
            "attribution": row["attribution"] or "PENDING",
        }
        if decision:
            target = decision["store_id"]
            if target is not None and target not in active:
                blockers.append(f"SKU {row['sku_id']} 目标店铺不可用。")
            if row["attribution"] is not None and target != row["store_id"]:
                blockers.append(f"SKU {row['sku_id']} 已有归属，首次启用不能转移。")
            after = {
                "store_id": target,
                "attribution": "BOUND" if target is not None else "UNASSIGNED",
            }
        result.append(row | {"after": after})
    pending = sum(row["after"]["attribution"] == "PENDING" for row in result)
    if pending:
        blockers.append(f"还有{pending}个SKU待明确归属；不会把未知货物标成无店铺。")
    targets = {row["sku_id"]: row["after"]["store_id"] for row in result}
    for row in db.execute(
        sa.text(
            "SELECT DISTINCT m.sku_id,b.store_id FROM product_catalog_mappings m "
            "JOIN store_report_scopes b ON b.site_id=m.site_id AND "
            "b.report_source_scope_id=m.report_source_scope_id WHERE "
            "m.site_id=:site AND m.catalog_version_id=:version"
        ),
        {"site": site, "version": pointer["current_catalog_version_id"]},
    ).mappings():
        if targets.get(row["sku_id"]) != row["store_id"]:
            blockers.append(
                f"SKU {row['sku_id']} 的平台来源与拟定归属不一致，请先核对。"
            )
    blockers.extend(production.get("blockers", []))
    facts = {
        "mode": dict(mode),
        "pointer": dict(pointer),
        "stores": stores,
        "bindings": bindings,
        "default": default,
        "users": users,
        "access": access,
        "items": result,
        "production": production,
    }
    digest = hashlib.sha256(
        json.dumps(
            facts, sort_keys=True, ensure_ascii=False, separators=(",", ":")
        ).encode()
    ).hexdigest()
    return {
        "digest": digest,
        "enabled": bool(mode["enabled"]),
        "items": result,
        "blockers": list(dict.fromkeys(blockers)),
        "default_store_id": default,
        "account_count": len(users),
        "missing_access": missing_access,
        "stock_effect": False,
        "history_effect": False,
    }
