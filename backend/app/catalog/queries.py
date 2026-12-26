"""Bounded catalog-version queries."""

from __future__ import annotations

import json
from collections.abc import Mapping
from contextlib import nullcontext
from dataclasses import dataclass
from datetime import date
from typing import Any

import sqlalchemy as sa
from sqlalchemy.engine import Connection, Engine, RowMapping

from app.api.errors import ApiError
from app.catalog.normalization import safe_source_projection_v1
from app.catalog.scope_projection import SCOPES_WITH_DISPLAY_NAMES
from app.site_context import CurrentSiteContext


def _source_event_timestamp(payload: object, report_type: str) -> str | None:
    """Expose only the original event timestamp, never other raw source fields."""
    if report_type != "return_report" or payload is None:
        return None
    try:
        decoded = json.loads(payload) if isinstance(payload, (str, bytes)) else payload
        if not isinstance(decoded, dict):
            return None
        header, values = decoded["header"], decoded["values"]
        index = header.index("return-date")
        value = values[index]
        return value if isinstance(value, str) and len(value) <= 128 else None
    except ValueError, KeyError, IndexError, TypeError, AttributeError:
        return None


@dataclass(frozen=True, slots=True)
class CatalogSourceSummary:
    first_seen_date: date | None
    latest_seen_date: date | None
    observation_count: int
    source_report_count: int


@dataclass(frozen=True, slots=True)
class CatalogStyleSummary:
    style_id: int
    revision: int
    style_code: str
    standard_name: str
    status: str
    category_id: int | None
    category_code: str | None
    category_name: str | None
    category_recorded: bool
    variant_count: int
    seller_sku_count: int
    source_summary: CatalogSourceSummary
    category_parent: dict[str, object] | None = None


@dataclass(frozen=True, slots=True)
class CatalogSkuSummary:
    sku_id: int
    style_id: int
    revision: int
    internal_display_sku: str | None
    standard_color: str
    standard_size: str
    status: str
    seller_sku_count: int
    source_summary: CatalogSourceSummary
    code_status: str = "legacy"
    code_evidence: str | None = None


@dataclass(frozen=True, slots=True)
class CatalogSellerSkuAlias:
    mapping_id: int
    seller_sku: dict[str, object]
    seller_account: str
    marketplace: str
    mapping_status: str
    source_summary: CatalogSourceSummary


@dataclass(frozen=True, slots=True)
class CatalogEvidenceItem:
    evidence_id: int
    report_type: str
    report_date: date
    event_date: date | None
    dataset_id: int
    published_version_id: int
    source_row_id: int
    evidence_digest: str
    seller_sku: dict[str, object]
    title: dict[str, object] | None
    parent_asin: dict[str, object] | None
    child_asin: dict[str, object] | None
    fnsku: dict[str, object] | None
    source_filename: str | None = None
    source_record_number: int | None = None
    source_event_timestamp: str | None = None
    source_timezone: str | None = None


@dataclass(frozen=True, slots=True)
class CatalogSellerSkuPage:
    page: int
    page_size: int
    total_items: int
    items: tuple[CatalogSellerSkuAlias, ...]


@dataclass(frozen=True, slots=True)
class CatalogEvidencePage:
    page: int
    page_size: int
    total_items: int
    items: tuple[CatalogEvidenceItem, ...]


@dataclass(frozen=True, slots=True)
class CatalogVersionSummary:
    catalog_version_id: int
    version_number: int
    catalog_publication_revision: int
    styles: tuple[CatalogStyleSummary, ...]
    skus: tuple[CatalogSkuSummary, ...]


def _source_summary(
    row: RowMapping | Mapping[str, Any],
) -> CatalogSourceSummary:
    return CatalogSourceSummary(
        first_seen_date=row["first_seen_date"],
        latest_seen_date=row["latest_seen_date"],
        observation_count=int(row["observation_count"] or 0),
        source_report_count=int(row["source_report_count"] or 0),
    )


def _safe_source_ref(
    row: RowMapping | Mapping[str, Any], prefix: str
) -> dict[str, object] | None:
    source_ref_id = row[f"{prefix}_id"]
    if source_ref_id is None:
        return None
    return {
        "source_ref_id": str(source_ref_id),
        "preview": str(row[f"{prefix}_preview"]),
        "digest": "sha256:" + bytes(row[f"{prefix}_sha256"]).hex(),
        "is_unsafe": bool(row[f"{prefix}_unsafe"]),
        "is_truncated": bool(row[f"{prefix}_truncated"]),
    }


class MySqlCatalogQueries:
    def __init__(
        self, engine: Engine, *, context: CurrentSiteContext | None = None
    ) -> None:
        self._engine = engine
        self._context = context

    def _platform_scope(self, site_id: int, requested: int | None = None) -> int | None:
        context = self._context
        if context is None:
            return requested
        if context.site_id != site_id or (
            requested is not None
            and (
                context.store_id is not None
                or context.report_source_scope_id is not None
            )
            and requested != context.report_source_scope_id
        ):
            raise ApiError(
                403, "catalog_scope_forbidden", "平台来源不属于当前有权店铺。"
            )
        # No source means no platform aliases, while the shared internal master
        # stays available. Zero is only a SQL exclusion parameter, never an ID.
        if context.store_id is not None and context.report_source_scope_id is None:
            return 0
        return context.report_source_scope_id or requested

    def name_suggestions(self, *, site_id: int, style_id: int) -> dict[str, object]:
        """Read titles through current, scoped SKU mappings, without changing names."""
        items: list[dict[str, str]] = []
        seen: set[tuple[str, str, int]] = set()
        limited = False
        with self._engine.connect() as connection:
            if self._context and self._context.store_id is not None:
                from app.catalog.ownership import require_style_ownership

                require_style_ownership(
                    connection, site_id, style_id, self._context.store_id
                )
            for kind, table, field, label in (
                ("business_report", "business_report_rows", "title", "经营报告"),
                ("return_report", "return_report_rows", "product_name", "退货报告"),
            ):
                rows = (
                    connection.execute(
                        sa.text(f"""
                        SELECT f.{field} AS name, d.report_date, p.version_id,
                               k.source_row_id, k.report_source_scope_id,
                               scopes.seller_account_display_name
                        FROM product_catalog_publications cp
                        JOIN product_catalog_sku_members sm
                          ON sm.catalog_version_id=cp.current_catalog_version_id
                         AND sm.site_id=cp.site_id AND sm.style_id=:style
                        JOIN product_catalog_mappings m
                          ON m.catalog_version_id=sm.catalog_version_id
                         AND m.site_id=sm.site_id AND m.sku_id=sm.sku_id
                        JOIN report_source_keys k ON k.site_id=m.site_id
                         AND k.report_source_scope_id=m.report_source_scope_id
                         AND k.seller_sku_match_sha256=m.seller_sku_match_sha256
                         AND k.seller_sku_match_bytes=m.seller_sku_match_bytes
                        JOIN report_dataset_scope_assignments a
                          ON a.dataset_id=k.dataset_id AND a.site_id=k.site_id
                         AND a.report_source_scope_id=k.report_source_scope_id
                        JOIN {SCOPES_WITH_DISPLAY_NAMES} scopes
                          ON scopes.id=k.report_source_scope_id
                         AND scopes.site_id=k.site_id
                        JOIN daily_datasets d ON d.id=k.dataset_id
                         AND d.site_id=k.site_id
                        JOIN dataset_publications p ON p.dataset_id=d.id
                         AND p.version_id=k.version_id
                        JOIN dataset_versions v ON v.id=p.version_id
                         AND v.status='published'
                        JOIN version_rows vr ON vr.id=k.source_row_id
                         AND vr.version_id=k.version_id
                         AND vr.row_state='active'
                        JOIN {table} f ON f.version_row_id=vr.id
                         AND f.version_id=vr.version_id
                        WHERE cp.site_id=:site AND k.report_type=:kind
                          AND (:scope IS NULL OR k.report_source_scope_id=:scope)
                        ORDER BY d.report_date DESC,k.source_row_id DESC LIMIT 51
                    """),
                        {
                            "site": site_id,
                            "style": style_id,
                            "kind": kind,
                            "scope": self._platform_scope(site_id),
                        },
                    )
                    .mappings()
                    .all()
                )
                limited = limited or len(rows) > 50
                for row in rows[:50]:
                    name = row["name"]
                    if not isinstance(name, str) or not name.strip():
                        continue
                    safe = safe_source_projection_v1(name)
                    key = (name, kind, int(row["report_source_scope_id"]))
                    if safe.preview != name or safe.is_truncated or key in seen:
                        continue
                    seen.add(key)
                    items.append(
                        {
                            "name": name,
                            "source": f"{row['seller_account_display_name']} · {label} "
                            f"{row['report_date']} · 版本#{row['version_id']} "
                            f"· 记录#{row['source_row_id']}",
                        }
                    )
        return {"items": items, "limited": limited}

    def picker_catalog(
        self, *, site_id: int, style_id: int | None = None
    ) -> dict[str, Any]:
        """Same approved identities as analytics, including unmapped SKUs.

        No source aliases, evidence, sales facts or shop-membership intersection.
        The caller separately validates the requested report scope in this site.
        """
        with self._engine.connect() as connection:
            version = connection.scalar(
                sa.text(
                    "SELECT current_catalog_version_id "
                    "FROM product_catalog_publications "
                    "WHERE site_id=:site"
                ),
                {"site": site_id},
            )
            if version is None:
                return {"catalog_version_id": None, "styles": [], "variants": []}
            params = {"site": site_id, "version": int(version), "style": style_id}
            styles = [
                dict(row)
                for row in connection.execute(
                    sa.text("""
                SELECT r.style_id, r.style_code, r.standard_name, r.status
                FROM product_catalog_style_members m
                JOIN product_style_revisions r ON r.id=m.style_revision_id
                WHERE m.site_id=:site AND m.catalog_version_id=:version
                  AND (:style IS NULL OR r.style_id=:style)
                ORDER BY r.style_code,r.style_id
            """),
                    params,
                ).mappings()
            ]
            variants = (
                [
                    dict(row)
                    for row in connection.execute(
                        sa.text("""
                SELECT r.sku_id, r.standard_color, r.standard_size, r.status
                FROM product_catalog_sku_members m
                JOIN product_sku_revisions r ON r.id=m.sku_revision_id
                WHERE m.site_id=:site AND m.catalog_version_id=:version
                  AND r.style_id=:style ORDER BY r.sku_id
            """),
                        params,
                    ).mappings()
                ]
                if style_id is not None
                else []
            )
            if self._context and self._context.store_id is not None:
                from app.catalog.ownership import ownership_rows

                owners = ownership_rows(connection, site_id)
                selected = {
                    sku
                    for sku, owner in owners.items()
                    if owner["attribution"] == "BOUND"
                    and owner["store_id"] == self._context.store_id
                }
                owned_styles = set(
                    connection.scalars(
                        sa.text(
                            "SELECT DISTINCT style_id FROM product_skus WHERE "
                            "site_id=:site AND id IN :skus"
                        ).bindparams(sa.bindparam("skus", expanding=True)),
                        {"site": site_id, "skus": sorted(selected)},
                    )
                )
                styles = [row for row in styles if int(row["style_id"]) in owned_styles]
                variants = [row for row in variants if int(row["sku_id"]) in selected]
                from app.catalog.store_styles import apply_store_styles

                styles = apply_store_styles(
                    connection, site_id, int(version), self._context.store_id, styles
                )
            for item in styles:
                item["style_id"] = str(item["style_id"])
            for item in variants:
                item["sku_id"] = str(item["sku_id"])
            return {
                "catalog_version_id": str(version),
                "styles": styles,
                "variants": variants,
            }

    def current_catalog(
        self,
        *,
        site_id: int,
        connection: Connection | None = None,
        report_source_scope_id: int | None = None,
        ownership: str = "store",
    ) -> CatalogVersionSummary | None:
        mapping_scope = self._platform_scope(site_id, report_source_scope_id)
        scope = (
            self._engine.connect() if connection is None else nullcontext(connection)
        )
        with scope as connection:
            version = (
                connection.execute(
                    sa.text(
                        """
                        SELECT versions.id, versions.version_number,
                               pointers.catalog_publication_revision
                        FROM product_catalog_publications AS pointers
                        INNER JOIN product_catalog_versions AS versions
                          ON versions.id = pointers.current_catalog_version_id
                         AND versions.site_id = pointers.site_id
                        WHERE pointers.site_id = :site_id
                        """
                    ),
                    {"site_id": site_id},
                )
                .mappings()
                .one_or_none()
            )
            if version is None:
                return None
            version_id = int(version["id"])
            style_rows: Any = (
                connection.execute(
                    sa.text(
                        """
                    SELECT revisions.style_id, revisions.revision,
                           revisions.style_code, revisions.standard_name,
                           revisions.status, members.category_id,
                           members.category_code_snapshot,
                           members.category_name_snapshot,
                           members.category_parent_snapshot,
                           members.category_snapshot_recorded
                    FROM product_catalog_style_members AS members
                    INNER JOIN product_style_revisions AS revisions
                      ON revisions.id = members.style_revision_id
                    WHERE members.catalog_version_id = :version_id
                    ORDER BY revisions.style_id
                    """
                    ),
                    {"version_id": version_id, "scope_id": mapping_scope},
                )
                .mappings()
                .all()
            )
            sku_rows = (
                connection.execute(
                    sa.text(
                        """
                    SELECT revisions.sku_id, revisions.style_id,
                           revisions.revision, revisions.internal_display_sku,
                           revisions.code_status, revisions.code_evidence,
                           revisions.standard_color, revisions.standard_size,
                           revisions.status
                    FROM product_catalog_sku_members AS members
                    INNER JOIN product_sku_revisions AS revisions
                      ON revisions.id = members.sku_revision_id
                    WHERE members.catalog_version_id = :version_id
                      AND (:owned=1 OR :scope_id IS NULL OR EXISTS (
                        SELECT 1 FROM product_catalog_shop_memberships scope_mapping
                        WHERE scope_mapping.site_id=members.site_id
                          AND scope_mapping.catalog_version_id
                              = members.catalog_version_id
                          AND scope_mapping.sku_id=members.sku_id
                          AND scope_mapping.report_source_scope_id=:scope_id
                      ))
                    ORDER BY revisions.sku_id
                    """
                    ),
                    {
                        "version_id": version_id,
                        "scope_id": mapping_scope,
                        "owned": bool(self._context and self._context.store_id),
                    },
                )
                .mappings()
                .all()
            )
            if self._context and self._context.store_id is not None:
                from app.catalog.ownership import ownership_rows

                owners = ownership_rows(connection, site_id)
                selected = {
                    identity
                    for identity, owner in owners.items()
                    if (
                        owner["attribution"] == "UNASSIGNED"
                        if ownership == "unassigned"
                        else owner["attribution"] == "BOUND"
                        and owner["store_id"] == self._context.store_id
                    )
                }
                sku_rows = [row for row in sku_rows if int(row["sku_id"]) in selected]
                selected_styles = {int(row["style_id"]) for row in sku_rows}
                from app.catalog.store_styles import apply_store_styles

                style_rows = apply_store_styles(
                    connection,
                    site_id,
                    version_id,
                    0 if ownership == "unassigned" else self._context.store_id,
                    [
                        row
                        for row in style_rows
                        if int(row["style_id"]) in selected_styles
                    ],
                )
            sku_stats = {
                int(row["sku_id"]): row
                for row in connection.execute(
                    sa.text(
                        """
                        SELECT mappings.sku_id,
                               COUNT(DISTINCT mappings.id) AS seller_sku_count,
                               MIN(COALESCE(evidence.event_date,
                                            evidence.report_date)) AS first_seen_date,
                               MAX(COALESCE(evidence.event_date,
                                            evidence.report_date)) AS latest_seen_date,
                               COUNT(DISTINCT evidence.id) AS observation_count,
                               COUNT(DISTINCT evidence.published_version_id)
                                   AS source_report_count
                        FROM product_catalog_mappings AS mappings
                        LEFT JOIN report_source_keys AS source_keys
                          ON source_keys.site_id = mappings.site_id
                         AND source_keys.report_source_scope_id =
                             mappings.report_source_scope_id
                         AND source_keys.seller_sku_match_sha256 =
                             mappings.seller_sku_match_sha256
                         AND source_keys.seller_sku_match_bytes =
                             mappings.seller_sku_match_bytes
                        LEFT JOIN catalog_source_evidence AS evidence
                          ON evidence.source_key_id = source_keys.id
                        WHERE mappings.catalog_version_id = :version_id
                          AND (:scope_id IS NULL
                               OR mappings.report_source_scope_id=:scope_id)
                        GROUP BY mappings.sku_id
                        """
                    ),
                    {"version_id": version_id, "scope_id": mapping_scope},
                )
                .mappings()
                .all()
            }
            style_stats = {
                int(row["style_id"]): row
                for row in connection.execute(
                    sa.text(
                        """
                        SELECT sku_members.style_id,
                               COUNT(DISTINCT sku_members.sku_id) AS variant_count,
                               COUNT(DISTINCT mappings.id) AS seller_sku_count,
                               MIN(COALESCE(evidence.event_date,
                                            evidence.report_date)) AS first_seen_date,
                               MAX(COALESCE(evidence.event_date,
                                            evidence.report_date)) AS latest_seen_date,
                               COUNT(DISTINCT evidence.id) AS observation_count,
                               COUNT(DISTINCT evidence.published_version_id)
                                   AS source_report_count
                        FROM product_catalog_sku_members AS sku_members
                        LEFT JOIN product_catalog_mappings AS mappings
                          ON mappings.catalog_version_id =
                             sku_members.catalog_version_id
                         AND mappings.site_id = sku_members.site_id
                         AND mappings.sku_id = sku_members.sku_id
                        LEFT JOIN report_source_keys AS source_keys
                          ON source_keys.site_id = mappings.site_id
                         AND source_keys.report_source_scope_id =
                             mappings.report_source_scope_id
                         AND source_keys.seller_sku_match_sha256 =
                             mappings.seller_sku_match_sha256
                         AND source_keys.seller_sku_match_bytes =
                             mappings.seller_sku_match_bytes
                        LEFT JOIN catalog_source_evidence AS evidence
                          ON evidence.source_key_id = source_keys.id
                        WHERE sku_members.catalog_version_id = :version_id
                          AND (:scope_id IS NULL
                               OR mappings.report_source_scope_id=:scope_id)
                        GROUP BY sku_members.style_id
                        """
                    ),
                    {"version_id": version_id, "scope_id": mapping_scope},
                )
                .mappings()
                .all()
            }
            empty_summary: dict[str, Any] = {
                "first_seen_date": None,
                "latest_seen_date": None,
                "observation_count": 0,
                "source_report_count": 0,
            }
            scoped_style_ids = {int(sku["style_id"]) for sku in sku_rows}
            styles = tuple(
                CatalogStyleSummary(
                    style_id=int(row["style_id"]),
                    revision=int(row["revision"]),
                    style_code=str(row["style_code"]),
                    standard_name=str(row["standard_name"]),
                    status=str(row["status"]),
                    category_id=None
                    if row["category_id"] is None
                    else int(row["category_id"]),
                    category_code=None
                    if row["category_code_snapshot"] is None
                    else str(row["category_code_snapshot"]),
                    category_name=None
                    if row["category_name_snapshot"] is None
                    else str(row["category_name_snapshot"]),
                    category_recorded=bool(row["category_snapshot_recorded"]),
                    category_parent=json.loads(row["category_parent_snapshot"])
                    if isinstance(row.get("category_parent_snapshot"), str)
                    else row.get("category_parent_snapshot"),
                    variant_count=sum(
                        int(sku["style_id"]) == int(row["style_id"]) for sku in sku_rows
                    ),
                    seller_sku_count=int(
                        style_stats.get(int(row["style_id"]), empty_summary).get(
                            "seller_sku_count", 0
                        )
                    ),
                    source_summary=_source_summary(
                        style_stats.get(int(row["style_id"]), empty_summary)
                    ),
                )
                for row in style_rows
                if report_source_scope_id is None
                or int(row["style_id"]) in scoped_style_ids
            )
            skus = tuple(
                CatalogSkuSummary(
                    int(row["sku_id"]),
                    int(row["style_id"]),
                    int(row["revision"]),
                    row["internal_display_sku"],
                    str(row["standard_color"]),
                    str(row["standard_size"]),
                    str(row["status"]),
                    int(
                        sku_stats.get(int(row["sku_id"]), empty_summary).get(
                            "seller_sku_count", 0
                        )
                    ),
                    _source_summary(sku_stats.get(int(row["sku_id"]), empty_summary)),
                    str(row["code_status"]),
                    row["code_evidence"],
                )
                for row in sku_rows
            )
        return CatalogVersionSummary(
            version_id,
            int(version["version_number"]),
            int(version["catalog_publication_revision"]),
            styles,
            skus,
        )

    def style_pending_items(
        self,
        *,
        site_id: int,
        style_id: int,
        limit: int = 20,
    ) -> tuple[dict[str, object], ...]:
        """Return bounded active draft summaries associated with one stable style."""

        with self._engine.connect() as connection:
            imports = (
                connection.execute(
                    sa.text(
                        """
                        SELECT id, status, workflow_revision, updated_at
                        FROM catalog_imports
                        WHERE site_id = :site_id
                          AND status IN (
                            'needs_attention', 'validated', 'ready_for_approval'
                          )
                        ORDER BY updated_at DESC, id DESC
                        """
                    ),
                    {"site_id": site_id},
                )
                .mappings()
                .all()
            )
            result: list[dict[str, object]] = []
            for imported in imports:
                import_id = int(imported["id"])
                workflow_revision = int(imported["workflow_revision"])
                rows = (
                    connection.execute(
                        sa.text(
                            """
                            SELECT section, row_key, projection_state, payload_json
                            FROM catalog_import_rows AS current_rows
                            WHERE import_id = :import_id
                              AND site_id = :site_id
                              AND workflow_revision = (
                                  SELECT MAX(previous.workflow_revision)
                                  FROM catalog_import_rows AS previous
                                  WHERE previous.import_id = current_rows.import_id
                                    AND previous.section = current_rows.section
                                    AND previous.workflow_revision <= :workflow_revision
                              )
                              AND section IN ('styles', 'skus', 'mappings')
                            ORDER BY section, id
                            """
                        ),
                        {
                            "import_id": import_id,
                            "site_id": site_id,
                            "workflow_revision": workflow_revision,
                        },
                    )
                    .mappings()
                    .all()
                )
                decoded: list[tuple[str, str, str, dict[str, object]]] = []
                for row in rows:
                    payload_value = row["payload_json"]
                    payload = (
                        json.loads(payload_value)
                        if isinstance(payload_value, str)
                        else payload_value
                    )
                    if not isinstance(payload, dict):
                        continue
                    decoded.append(
                        (
                            str(row["section"]),
                            str(row["row_key"]),
                            str(row["projection_state"]),
                            payload,
                        )
                    )
                style_keys = {
                    row_key
                    for section, row_key, _state, payload in decoded
                    if section == "styles"
                    and str(payload.get("system_style_id")) == str(style_id)
                }
                candidate_sku_keys = {
                    row_key
                    for section, row_key, state, payload in decoded
                    if section == "skus"
                    and state == "included"
                    and payload.get("system_sku_id") is None
                    and payload.get("style_row_key") in style_keys
                }
                mappings = [
                    payload
                    for section, _row_key, state, payload in decoded
                    if section == "mappings"
                    and state == "included"
                    and payload.get("target_sku_row_key") in candidate_sku_keys
                ]
                pending_sku_keys = {
                    str(payload["target_sku_row_key"])
                    for payload in mappings
                    if payload.get("target_sku_row_key") is not None
                }
                if not pending_sku_keys and not mappings:
                    continue
                previews = tuple(
                    str(payload["seller_sku_preview"])
                    for payload in mappings
                    if payload.get("seller_sku_preview") is not None
                )[:3]
                result.append(
                    {
                        "import_id": import_id,
                        "status": str(imported["status"]),
                        "workflow_revision": workflow_revision,
                        "updated_at": imported["updated_at"],
                        "variant_count": len(pending_sku_keys),
                        "seller_sku_count": len(mappings),
                        "seller_sku_previews": previews,
                        "review_path": f"/catalog/imports/{import_id}",
                    }
                )
            return tuple(result[:limit])

    @staticmethod
    def _current_version_id(connection: Any, *, site_id: int) -> int | None:
        value = connection.scalar(
            sa.text(
                "SELECT current_catalog_version_id "
                "FROM product_catalog_publications WHERE site_id = :site_id"
            ),
            {"site_id": site_id},
        )
        return None if value is None else int(value)

    def _variant_is_current(
        self,
        connection: Any,
        *,
        site_id: int,
        version_id: int,
        sku_id: int,
        ownership: str = "store",
    ) -> bool:
        if self._context and self._context.store_id is not None:
            from app.catalog.ownership import require_sku_ownership

            require_sku_ownership(
                connection,
                site_id,
                sku_id,
                self._context.store_id,
                unassigned=ownership == "unassigned",
            )
        value = connection.scalar(
            sa.text(
                "SELECT 1 FROM product_catalog_sku_members "
                "WHERE catalog_version_id = :version_id AND site_id = :site_id "
                "AND sku_id = :sku_id"
            ),
            {"site_id": site_id, "version_id": version_id, "sku_id": sku_id},
        )
        return value is not None

    def variant_seller_skus(
        self,
        *,
        site_id: int,
        sku_id: int,
        page: int,
        page_size: int,
        ownership: str = "store",
    ) -> CatalogSellerSkuPage | None:
        offset = (page - 1) * page_size
        with self._engine.connect() as connection:
            version_id = self._current_version_id(connection, site_id=site_id)
            if version_id is None or not self._variant_is_current(
                connection,
                site_id=site_id,
                version_id=version_id,
                sku_id=sku_id,
                ownership=ownership,
            ):
                return None
            total_items = int(
                connection.scalar(
                    sa.text(
                        "SELECT COUNT(*) FROM product_catalog_mappings "
                        "WHERE catalog_version_id = :version_id "
                        "AND site_id = :site_id AND sku_id = :sku_id "
                        "AND (:scope IS NULL OR report_source_scope_id=:scope)"
                    ),
                    {
                        "version_id": version_id,
                        "site_id": site_id,
                        "sku_id": sku_id,
                        "scope": self._platform_scope(site_id),
                    },
                )
                or 0
            )
            rows = (
                connection.execute(
                    sa.text(
                        f"""
                        SELECT mappings.id AS mapping_id,
                               mappings.seller_sku_match_sha256,
                               mappings.seller_sku_match_bytes,
                               scopes.seller_account_display_name,
                               mappings.marketplace_scope_code,
                               MIN(refs.safe_preview) AS seller_sku_preview,
                               MAX(refs.is_unsafe) AS seller_sku_unsafe,
                               MAX(refs.is_truncated) AS seller_sku_truncated,
                               MIN(COALESCE(evidence.event_date,
                                            evidence.report_date)) AS first_seen_date,
                               MAX(COALESCE(evidence.event_date,
                                            evidence.report_date)) AS latest_seen_date,
                               COUNT(DISTINCT evidence.id) AS observation_count,
                               COUNT(DISTINCT evidence.published_version_id)
                                   AS source_report_count
                        FROM product_catalog_mappings AS mappings
                        INNER JOIN {SCOPES_WITH_DISPLAY_NAMES} AS scopes
                          ON scopes.id = mappings.report_source_scope_id
                         AND scopes.site_id = mappings.site_id
                        LEFT JOIN report_source_keys AS source_keys
                          ON source_keys.site_id = mappings.site_id
                         AND source_keys.report_source_scope_id =
                             mappings.report_source_scope_id
                         AND source_keys.seller_sku_match_sha256 =
                             mappings.seller_sku_match_sha256
                         AND source_keys.seller_sku_match_bytes =
                             mappings.seller_sku_match_bytes
                        LEFT JOIN catalog_source_evidence AS evidence
                          ON evidence.source_key_id = source_keys.id
                        LEFT JOIN catalog_source_refs AS refs
                          ON refs.id = evidence.seller_sku_ref_id
                        WHERE mappings.catalog_version_id = :version_id
                          AND mappings.site_id = :site_id
                          AND (:scope IS NULL OR mappings.report_source_scope_id=:scope)
                          AND mappings.sku_id = :sku_id
                        GROUP BY mappings.id,
                                 mappings.seller_sku_match_sha256,
                               mappings.seller_sku_match_bytes,
                                 scopes.seller_account_display_name,
                                 mappings.marketplace_scope_code
                        ORDER BY mappings.id
                        LIMIT :limit OFFSET :offset
                        """
                    ),
                    {
                        "version_id": version_id,
                        "site_id": site_id,
                        "sku_id": sku_id,
                        "scope": self._platform_scope(site_id),
                        "limit": page_size,
                        "offset": offset,
                    },
                )
                .mappings()
                .all()
            )
        items = tuple(
            CatalogSellerSkuAlias(
                mapping_id=int(row["mapping_id"]),
                seller_sku=_alias_source(row),
                seller_account=str(row["seller_account_display_name"]),
                marketplace=str(row["marketplace_scope_code"]),
                mapping_status="mapped",
                source_summary=_source_summary(row),
            )
            for row in rows
        )
        return CatalogSellerSkuPage(page, page_size, total_items, items)

    def variant_evidence(
        self,
        *,
        site_id: int,
        sku_id: int,
        page: int,
        page_size: int,
        ownership: str = "store",
    ) -> CatalogEvidencePage | None:
        offset = (page - 1) * page_size
        joins = """
            FROM product_catalog_mappings AS mappings
            INNER JOIN report_source_keys AS source_keys
              ON source_keys.site_id = mappings.site_id
             AND source_keys.report_source_scope_id =
                 mappings.report_source_scope_id
             AND source_keys.seller_sku_match_sha256 =
                 mappings.seller_sku_match_sha256
             AND source_keys.seller_sku_match_bytes =
                 mappings.seller_sku_match_bytes
            INNER JOIN catalog_source_evidence AS evidence
              ON evidence.source_key_id = source_keys.id
            INNER JOIN catalog_source_refs AS seller
              ON seller.id = evidence.seller_sku_ref_id
            LEFT JOIN catalog_source_refs AS title
              ON title.id = evidence.title_ref_id
            LEFT JOIN catalog_source_refs AS parent_asin
              ON parent_asin.id = evidence.parent_asin_ref_id
            LEFT JOIN catalog_source_refs AS child_asin
              ON child_asin.id = evidence.child_asin_ref_id
            LEFT JOIN catalog_source_refs AS fnsku
              ON fnsku.id = evidence.fnsku_ref_id
            LEFT JOIN version_rows AS original_row
              ON original_row.id = evidence.source_row_id
             AND original_row.version_id = evidence.published_version_id
            LEFT JOIN parsed_source_rows AS parsed
              ON parsed.id = original_row.original_parsed_source_row_id
            LEFT JOIN parse_attempts AS attempt ON attempt.id = parsed.parse_attempt_id
            LEFT JOIN import_batches AS batch
              ON batch.id = attempt.batch_id AND batch.site_id = mappings.site_id
            LEFT JOIN raw_files AS file ON file.id = batch.raw_file_id
            LEFT JOIN site_config_versions AS config
              ON config.id = batch.site_config_version_id
             AND config.site_id = mappings.site_id
            WHERE mappings.catalog_version_id = :version_id
              AND mappings.site_id = :site_id
              AND mappings.sku_id = :sku_id
              AND (:scope IS NULL OR mappings.report_source_scope_id=:scope)
        """
        parameters = {
            "site_id": site_id,
            "sku_id": sku_id,
            "scope": self._platform_scope(site_id),
        }
        with self._engine.connect() as connection:
            version_id = self._current_version_id(connection, site_id=site_id)
            if version_id is None or not self._variant_is_current(
                connection,
                site_id=site_id,
                version_id=version_id,
                sku_id=sku_id,
                ownership=ownership,
            ):
                return None
            parameters["version_id"] = version_id
            total_items = int(
                connection.scalar(
                    sa.text("SELECT COUNT(DISTINCT evidence.id) " + joins),
                    parameters,
                )
                or 0
            )
            rows = (
                connection.execute(
                    sa.text(
                        """
                        SELECT evidence.id AS evidence_id,
                               evidence.report_type, evidence.report_date,
                               evidence.event_date, evidence.dataset_id,
                               evidence.published_version_id,
                               evidence.source_row_id,
                               COALESCE(batch.source_original_filename,file.original_filename)
                                   AS source_filename,
                               CASE WHEN batch.id IS NOT NULL
                                    THEN parsed.source_row_number
                               END AS source_record_number,
                               CASE WHEN batch.id IS NOT NULL
                                    THEN parsed.decoded_fields
                               END AS source_decoded_fields,
                               config.source_timezone,
                               evidence.evidence_tuple_digest,
                               seller.id AS seller_id,
                               seller.safe_preview AS seller_preview,
                               seller.raw_sha256 AS seller_sha256,
                               seller.is_unsafe AS seller_unsafe,
                               seller.is_truncated AS seller_truncated,
                               title.id AS title_id,
                               title.safe_preview AS title_preview,
                               title.raw_sha256 AS title_sha256,
                               title.is_unsafe AS title_unsafe,
                               title.is_truncated AS title_truncated,
                               parent_asin.id AS parent_asin_id,
                               parent_asin.safe_preview AS parent_asin_preview,
                               parent_asin.raw_sha256 AS parent_asin_sha256,
                               parent_asin.is_unsafe AS parent_asin_unsafe,
                               parent_asin.is_truncated AS parent_asin_truncated,
                               child_asin.id AS child_asin_id,
                               child_asin.safe_preview AS child_asin_preview,
                               child_asin.raw_sha256 AS child_asin_sha256,
                               child_asin.is_unsafe AS child_asin_unsafe,
                               child_asin.is_truncated AS child_asin_truncated,
                               fnsku.id AS fnsku_id,
                               fnsku.safe_preview AS fnsku_preview,
                               fnsku.raw_sha256 AS fnsku_sha256,
                               fnsku.is_unsafe AS fnsku_unsafe,
                               fnsku.is_truncated AS fnsku_truncated
                        """
                        + joins
                        + " ORDER BY evidence.report_date DESC, evidence.id DESC "
                        "LIMIT :limit OFFSET :offset"
                    ),
                    {**parameters, "limit": page_size, "offset": offset},
                )
                .mappings()
                .all()
            )
        items = tuple(
            CatalogEvidenceItem(
                evidence_id=int(row["evidence_id"]),
                report_type=str(row["report_type"]),
                report_date=row["report_date"],
                event_date=row["event_date"],
                dataset_id=int(row["dataset_id"]),
                published_version_id=int(row["published_version_id"]),
                source_row_id=int(row["source_row_id"]),
                source_filename=row["source_filename"],
                source_record_number=row["source_record_number"],
                source_event_timestamp=_source_event_timestamp(
                    row["source_decoded_fields"], str(row["report_type"])
                ),
                source_timezone=row["source_timezone"],
                evidence_digest="sha256:" + bytes(row["evidence_tuple_digest"]).hex(),
                seller_sku=_safe_source_ref(row, "seller") or {},
                title=_safe_source_ref(row, "title"),
                parent_asin=_safe_source_ref(row, "parent_asin"),
                child_asin=_safe_source_ref(row, "child_asin"),
                fnsku=_safe_source_ref(row, "fnsku"),
            )
            for row in rows
        )
        return CatalogEvidencePage(page, page_size, total_items, items)


__all__ = (
    "CatalogEvidenceItem",
    "CatalogEvidencePage",
    "CatalogSellerSkuAlias",
    "CatalogSellerSkuPage",
    "CatalogSkuSummary",
    "CatalogSourceSummary",
    "CatalogStyleSummary",
    "CatalogVersionSummary",
    "MySqlCatalogQueries",
)


def _alias_source(row: RowMapping) -> dict[str, object]:
    """Production mappings may predate reports; render their match key safely."""
    projection = safe_source_projection_v1(
        bytes(row["seller_sku_match_bytes"]).decode("utf-8")
    )
    has_report = row["seller_sku_preview"] is not None
    return {
        "source_ref_id": f"mapping:{int(row['mapping_id'])}",
        "preview": str(row["seller_sku_preview"]) if has_report else projection.preview,
        "digest": "sha256:" + bytes(row["seller_sku_match_sha256"]).hex(),
        "is_unsafe": bool(row["seller_sku_unsafe"])
        if has_report
        else projection.is_unsafe,
        "is_truncated": bool(row["seller_sku_truncated"])
        if has_report
        else projection.is_truncated,
    }
