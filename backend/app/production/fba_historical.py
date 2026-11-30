"""Explicit receipt exclusions backed by retained book-projection evidence.

An ordinary count remains authoritative. Neither dates nor a browser checkbox
can turn it into a projection: exclusions require server-owned source evidence.
"""

# ruff: noqa: RUF001
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

from app.api.errors import ApiError


def projection_basis(settings: Any, context: Any, database: str) -> dict[str, Any]:
    if not settings.production_inventory_source_root:
        return {}
    root = Path(settings.production_inventory_source_root)
    path = root / "fba-book-projection-basis.json"
    if not path.is_file():
        return {}
    basis: dict[str, Any] = json.loads(path.read_bytes())
    filename = basis.get("evidence_file", "")
    if (
        basis.get("schema") != "fba-book-projection-basis-v1"
        or basis.get("database") != database
        or str(basis.get("site_id")) != str(context.site_id)
        or not filename
        or Path(filename).name != filename
        or not (root / filename).is_file()
        or hashlib.sha256((root / filename).read_bytes()).hexdigest()
        != basis.get("evidence_sha256")
    ):
        raise ApiError(
            409,
            "fba_historical_basis_invalid",
            "账面推算核对依据的范围或原件已变化，请保留待核。",
        )
    evidence = json.loads((root / filename).read_bytes())
    if (
        evidence.get("new_receipt_events") != 0
        or evidence.get("stock_basis") != "BOOK_PROJECTION"
    ):
        raise ApiError(
            409,
            "fba_historical_basis_invalid",
            "核对资料不能证明本次接收未计入原账面更新。",
        )
    return basis


def row_basis(
    basis: dict[str, Any], batch: dict[str, Any], row: dict[str, Any]
) -> dict[str, Any] | None:
    candidate = row.get("historical_source_candidate")
    if not candidate or str(basis.get("scope_id")) != str(batch["scope_id"]):
        return None
    proofs: list[dict[str, Any]] = basis.get("rows", [])
    for proof in proofs:
        if (
            proof["fingerprint"] == row["fingerprint"]
            and proof["source_id"] == candidate["source_id"]
            and str(proof["sku_id"]) == str((row.get("identity") or {}).get("sku_id"))
            and proof["reference_id"] == row["raw"]["Reference ID"]
            and proof["business_date"] == row["business_date"]
            and str(proof["quantity"]) == row["quantity"]
        ):
            excluded = {
                (str(d["id"]), str(d["revision"])) for d in proof["excluded_snapshots"]
            }
            current = {
                (str(d["id"]), str(d["revision"]))
                for d in candidate.get("snapshots", [])
            }
            if current != excluded:
                return None
            return proof
    return None


def annotate_batch(
    batch: dict[str, Any], settings: Any, context: Any, database: str
) -> dict[str, Any]:
    if not any(row.get("historical_source_candidate") for row in batch.get("rows", [])):
        return batch
    basis = projection_basis(settings, context, database)
    for row in batch["rows"]:
        candidate = row.get("historical_source_candidate")
        if candidate is None:
            continue
        proof = row_basis(basis, batch, row)
        candidate["review_available"] = proof is not None
        candidate["excluded_snapshots"] = proof["excluded_snapshots"] if proof else []
        candidate["basis_label"] = (
            proof["basis_label"] if proof else "库存基准及覆盖关系尚未核实，先保留待核"
        )
        if proof and row.get("posting_block") == "SNAPSHOT_COVERED":
            row["posting_block"] = (
                "" if row.get("existing_candidates") else "BOOK_PROJECTION_REVIEW"
            )
    return batch


def verified_exclusions(
    batch: dict[str, Any],
    decisions: list[dict[str, Any]],
    settings: Any,
    context: Any,
    database: str,
) -> list[str]:
    basis = projection_basis(settings, context, database)
    rows = {str(row["source_row"]): row for row in batch["rows"]}
    result: set[str] = set()
    for decision in decisions:
        if not decision.get("historical_receipt"):
            continue
        row = rows.get(str(decision["source_row"]))
        proof = row_basis(basis, batch, row) if row else None
        if row is None or proof is None:
            raise ApiError(
                409,
                "fba_historical_basis_required",
                "所选历史接收缺少已核实的库存基准与未覆盖依据，请保留待核。",
            )
        selected = decision.get("historical_source", {}).get("excluded_snapshots", [])
        expected = {
            (str(d["id"]), str(d["revision"])) for d in proof["excluded_snapshots"]
        }
        if {(str(d.get("id")), str(d.get("revision"))) for d in selected} != expected:
            raise ApiError(
                409,
                "fba_historical_basis_invalid",
                "账面记录的核对范围已变化，请重新读取历史接收预览。",
            )
        result.update(
            f"{d['id']}:{d['revision']}:{row['fingerprint']}" for d in selected
        )
    return sorted(result)
