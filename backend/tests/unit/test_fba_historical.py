import hashlib
import json
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from app.api.errors import ApiError
from app.production.fba_historical import annotate_batch, verified_exclusions

Evidence = tuple[SimpleNamespace, SimpleNamespace, dict[str, Any], dict[str, Any]]


@pytest.fixture
def evidence(tmp_path: Path) -> Evidence:
    raw = json.dumps(
        {"new_receipt_events": 0, "stock_basis": "BOOK_PROJECTION"}
    ).encode()
    (tmp_path / "proof.json").write_bytes(raw)
    basis = {
        "schema": "fba-book-projection-basis-v1",
        "site_id": "1",
        "database": "clsen_data_test_history",
        "scope_id": "2",
        "evidence_file": "proof.json",
        "evidence_sha256": hashlib.sha256(raw).hexdigest(),
        "rows": [
            {
                "fingerprint": "f" * 64,
                "source_id": "a" * 64,
                "sku_id": "10",
                "reference_id": "SIM-FBA",
                "business_date": "2026-11-17",
                "quantity": "6",
                "basis_label": "SIM book projection omits receipts",
                "excluded_snapshots": [{"id": "7", "revision": "2"}],
            }
        ],
    }
    (tmp_path / "fba-book-projection-basis.json").write_text(
        json.dumps(basis), encoding="utf-8"
    )
    row = {
        "source_row": 2,
        "fingerprint": "f" * 64,
        "business_date": "2026-11-17",
        "quantity": "6",
        "raw": {"Reference ID": "SIM-FBA"},
        "identity": {"sku_id": "10"},
        "historical_source_candidate": {
            "source_id": "a" * 64,
            "snapshots": [{"id": "7", "revision": "2"}],
        },
    }
    batch = {"scope_id": "2", "rows": [row]}
    decision = {
        "source_row": "2",
        "historical_receipt": True,
        "historical_source": {"excluded_snapshots": [{"id": "7", "revision": "2"}]},
    }
    return (
        SimpleNamespace(production_inventory_source_root=str(tmp_path)),
        SimpleNamespace(site_id=1),
        batch,
        decision,
    )


def test_only_retained_explicit_projection_proof_enables_review(
    evidence: Evidence,
) -> None:
    settings, context, batch, decision = evidence
    annotate_batch(batch, settings, context, "clsen_data_test_history")
    assert batch["rows"][0]["historical_source_candidate"]["review_available"] is True
    assert verified_exclusions(
        batch, [decision], settings, context, "clsen_data_test_history"
    ) == ["7:2:" + "f" * 64]
    for field, value in (
        ("fingerprint", "x" * 64),
        ("quantity", "7"),
        ("business_date", "2026-11-22"),
    ):
        changed = deepcopy(batch)
        changed["rows"][0][field] = value
        with pytest.raises(ApiError):
            verified_exclusions(
                changed, [decision], settings, context, "clsen_data_test_history"
            )


def test_actual_snapshot_cannot_be_excluded_by_checkbox_or_revised_id(
    evidence: Evidence,
) -> None:
    settings, context, batch, decision = evidence
    newer = deepcopy(batch)
    newer["rows"][0]["historical_source_candidate"]["snapshots"] = [
        {"id": "99", "revision": "2"}
    ]
    with pytest.raises(ApiError):
        verified_exclusions(
            newer, [decision], settings, context, "clsen_data_test_history"
        )
    for documents in (
        [{"id": "99", "revision": "2"}],
        [{"id": "7", "revision": "3"}],
        [],
    ):
        decision["historical_source"]["excluded_snapshots"] = documents
        with pytest.raises(ApiError):
            verified_exclusions(
                batch, [decision], settings, context, "clsen_data_test_history"
            )


def test_missing_or_changed_basis_does_not_turn_unknown_into_zero(
    evidence: Evidence,
) -> None:
    settings, context, batch, decision = evidence
    path = Path(settings.production_inventory_source_root)
    (path / "proof.json").write_text("changed", encoding="utf-8")
    with pytest.raises(ApiError):
        annotate_batch(batch, settings, context, "clsen_data_test_history")
    settings.production_inventory_source_root = ""
    annotate_batch(batch, settings, context, "clsen_data_test_history")
    assert batch["rows"][0]["historical_source_candidate"]["review_available"] is False
    with pytest.raises(ApiError):
        verified_exclusions(
            batch, [decision], settings, context, "clsen_data_test_history"
        )


@pytest.mark.parametrize(
    "database,site", [("clsen_data_test_other", 1), ("clsen_data_test_history", 2)]
)
def test_proof_is_bound_to_the_current_database_and_site(
    evidence: Evidence, database: str, site: int
) -> None:
    settings, _, batch, _ = evidence
    with pytest.raises(ApiError):
        annotate_batch(batch, settings, SimpleNamespace(site_id=site), database)
