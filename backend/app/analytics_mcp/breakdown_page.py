"""Opt-in pagination of existing bounded single-style breakdown results."""

from typing import Any

from app.analytics.analysis_service import snapshot_digest
from app.analytics_mcp.client import ReadError


def breakdown_page(
    value: dict[str, Any], *, page: int, page_size: int, expected_snapshot: str | None
) -> dict[str, Any]:
    snapshot = snapshot_digest(
        {
            "source": value["snapshot"],
            "page_size": page_size,
            "auxiliary": sorted(value["periods"][0]["groups"][0]["values"])
            if value["periods"] and value["periods"][0]["groups"]
            else [],
            "projection": "clsen-sales-breakdown-page-v1",
        }
    )
    if (page > 1 and expected_snapshot is None) or (
        expected_snapshot is not None and expected_snapshot != snapshot
    ):
        raise ReadError("analytics_revision_conflict")
    total = sum(len(period["groups"]) for period in value["periods"])
    start, end = (page - 1) * page_size, page * page_size
    offset = 0
    periods = []
    sku_ids: set[str] = set()
    for period in value["periods"]:
        groups = period["groups"][max(0, start - offset) : max(0, end - offset)]
        offset += len(period["groups"])
        if groups:
            periods.append(period | {"groups": groups})
            sku_ids.update(sku for group in groups for sku in group["sku_ids"])
    return value | {
        "schema_version": "clsen-sales-breakdown-page-v1",
        "snapshot": snapshot,
        "source_snapshot": value["snapshot"],
        "periods": periods,
        "sku_identities": [
            item
            for item in value.get("sku_identities", [])
            if item["sku_id"] in sku_ids
        ],
        "identity_scope": "returned_groups",
        "page": page,
        "page_size": page_size,
        "total_items": total,
        "has_more": end < total,
        "next_page": page + 1 if end < total else None,
    }
