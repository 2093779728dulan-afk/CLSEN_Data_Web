"""Bounded views of complete FBA quantities, without truncating source facts."""

from typing import Any

from app.api.errors import ApiError


def project_state(
    state: dict[str, Any],
    projection: str,
    *,
    scope_id: int | None = None,
    sku_id: int | None = None,
    page: int = 1,
) -> dict[str, Any]:
    if projection == "full" or not state.get("initialized"):
        return state
    if projection == "movements":
        if scope_id is None or sku_id is None or not 1 <= page <= 1_000_000:
            raise ApiError(422, "fba_movement_scope", "请选择货主范围和具体SKU。")
        if not any(
            str(row["scope_id"]) == str(scope_id) and str(row["sku_id"]) == str(sku_id)
            for row in state["identities"]
        ):
            raise ApiError(404, "fba_movement_scope", "该SKU不属于当前FBA范围。")
        movements = [
            row
            for row in state["inventory_view"][str(scope_id)]["movements"]
            if str(row["sku_id"]) == str(sku_id)
        ]
        return {
            "items": movements[(page - 1) * 50 : page * 50],
            "total": len(movements),
            "page": page,
            "page_size": 50,
        }
    result = dict(state)
    for field in ("events", "quality_events", "stocktakes", "history", "receipt_links"):
        result[field] = []
    # Preserve each scope's latest observation for the existing reconciliation display.
    observations: dict[str, Any] = {}
    for action in state["actions"]:
        if action["kind"] == "OBSERVATION" and action["status"] == "POSTED":
            scope = str(action["scope_id"])
            if scope not in observations or (
                action["occurred_at"],
                int(action["id"]),
            ) > (observations[scope]["occurred_at"], int(observations[scope]["id"])):
                observations[scope] = action
    result["actions"] = list(observations.values())
    result["inventory_view"] = {
        scope: {**view, "movements": [], "movements_deferred": True}
        for scope, view in state["inventory_view"].items()
    }
    result["projection"] = "overview"
    return result
