from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from typing import Any, cast
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from app.api import production_fba
from app.api.errors import ApiError
from app.parsers.repository import MySqlParseRepository
from app.parsers.workflow import ParseWorkflow
from app.production.fba_return_reviews import fingerprint, load_reviews
from app.site_context import CurrentSiteContext
from app.workbench.import_orchestration import (
    MySqlWorkbenchImportRepository,
    OrchestrateImportCommand,
    WorkbenchImportOrchestrator,
)
from fastapi import Request
from sqlalchemy import text

from tests.integration.dataset_test_support import DatasetIntegrationCase
from tests.integration.dataset_test_support import (
    dataset_case as _dataset_case,  # noqa: F401
)

pytestmark = pytest.mark.mysql


def test_source_bound_non_receipt_replay_reopen_and_permissions(
    dataset_case: DatasetIntegrationCase,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    case = dataset_case
    baseline = case.seed_baseline(
        report_date=date(2240, 1, 1) + timedelta(days=uuid4().int % 10000),
        variant="nonreceipt-" + uuid4().hex,
        report_type="return_report",
    )
    repository = MySqlWorkbenchImportRepository(case.migration_engine)
    staged = WorkbenchImportOrchestrator(
        case.migration_engine,
        workflow=ParseWorkflow(
            repository=MySqlParseRepository(case.migration_engine), store=case.store
        ),
    ).run(
        OrchestrateImportCommand(
            batch_id=baseline.batch_id,
            sha256_hex=repository.sha256_hex(baseline.batch_id),
            actor_user_id=case.owner_user_id,
            operation_token=uuid4(),
            requested_report_date=baseline.report_date,
        )
    )
    assert staged.dataset_id is not None and staged.version_id is not None
    case.mark_published(staged.dataset_id, staged.version_id)
    with case.migration_engine.begin() as connection:
        scope = connection.execute(
            text("""
            INSERT INTO report_source_scopes(site_id,seller_account_scope_key,
                seller_account_display_name,marketplace_scope_code,
                confirmed_by_user_id,confirmed_at)
            VALUES(1,:key,'SIM nonreceipt seller','amazon_us',:actor,:now)
        """),
            {
                "key": uuid4().bytes + uuid4().bytes,
                "actor": case.owner_user_id,
                "now": datetime.now(UTC).replace(tzinfo=None),
            },
        ).lastrowid
        connection.execute(
            text("""
            INSERT INTO report_dataset_scope_assignments(
                dataset_id,site_id,report_source_scope_id,assigned_at)
            VALUES(:dataset,1,:scope,:now)
        """),
            {
                "dataset": staged.dataset_id,
                "scope": scope,
                "now": datetime.now(UTC).replace(tzinfo=None),
            },
        )
    context = CurrentSiteContext(
        principal_user_id=case.owner_user_id,
        principal_roles=frozenset({"data_manager"}),
        site_id=1,
        site_code="amazon_us",
        site_display_name="SIM",
        site_config_version_id=1,
        site_config_revision=1,
        source_timezone="UTC",
        reporting_timezone="UTC",
        currency_code="USD",
        store_id=1,
    )
    row: dict[str, Any] = {
        "version_id": staged.version_id,
        "source_row": 2,
        "report_date": str(baseline.report_date),
        "report_type": "return_report",
        "sku": "SIM-NO-RECEIPT",
        "quantity": 1,
        "return_date": "2026-12-01T00:00:00-08:00",
        "order_id": "SIM-ORDER",
        "asin": "SIM-ASIN",
        "fnsku": "SIM-FN",
        "status": "Reimbursed",
        "detailed_disposition": "SELLABLE",
        "license_plate_number": "",
    }
    actions: list[dict[str, Any]] = []

    def read(
        _request: object, current: CurrentSiteContext, path: str, query: object = None
    ) -> Any:
        if current.store_id != 1:
            raise ApiError(403, "store_forbidden", "SIM other store")
        if path.startswith("fba-scopes/"):
            return {
                "id": "901",
                "warehouse_id": "902",
                "report_source_scope_id": scope,
                "cutoff_on": "2026-11-01",
            }
        assert path == "fba-state"
        return {
            "identities": [
                {
                    "scope_id": "901",
                    "sku_id": "2",
                    "seller_sku": row["sku"],
                    "asin": row["asin"],
                    "fnsku": row["fnsku"],
                    "tracked": True,
                }
            ],
            "actions": actions,
        }

    monkeypatch.setattr(production_fba, "read", read)
    monkeypatch.setattr(production_fba, "load_reports", lambda *_: [row])
    request = cast(Request, MagicMock())
    runtime = case.runtime_engine()
    token = uuid4()
    body = {
        "scope_id": "901",
        "version_id": str(staged.version_id),
        "source_row": "2",
        "source_fingerprint": fingerprint(row, "901", "2"),
        "expected_revision": "0",
        "decision": "NOT_RECEIVED",
        "reason": "SIM reimbursed, no physical receipt",
        "operation_token": str(token),
    }
    try:
        first = production_fba.review_return(request, context, runtime, body, token)
        assert cast(dict[str, Any], first)["inventory_delta"] == "0"
        assert first == production_fba.review_return(
            request, context, runtime, body, token
        )
        with pytest.raises(ApiError) as conflict:
            production_fba.review_return(
                request, context, runtime, {**body, "reason": "different"}, token
            )
        assert conflict.value.status_code == 409
        for current in (
            replace(context, store_id=2),
            replace(context, principal_roles=frozenset({"viewer"})),
        ):
            with pytest.raises(ApiError) as forbidden:
                production_fba.review_return(request, current, runtime, body, token)
            assert forbidden.value.status_code == 403
        for changes in ({"source_fingerprint": "a" * 64}, {"expected_revision": "0"}):
            other = uuid4()
            with pytest.raises(ApiError) as stale:
                production_fba.review_return(
                    request,
                    context,
                    runtime,
                    {**body, "operation_token": str(other), **changes},
                    other,
                )
            assert stale.value.status_code == 409
        reopen = uuid4()
        second = production_fba.review_return(
            request,
            context,
            runtime,
            {
                **body,
                "operation_token": str(reopen),
                "decision": "REOPEN",
                "expected_revision": "1",
            },
            reopen,
        )
        assert cast(dict[str, Any], second)["revision"] == "2"
        with runtime.connect() as connection:
            assert load_reviews(connection, 1, "901")[0]["decision"] == "REOPEN"
        with case.migration_engine.begin() as connection:
            connection.execute(
                text("DELETE FROM dataset_publications WHERE dataset_id=:dataset"),
                {"dataset": staged.dataset_id},
            )
        after_withdrawal = uuid4()
        with pytest.raises(ApiError) as withdrawn:
            production_fba.review_return(
                request,
                context,
                runtime,
                {
                    **body,
                    "operation_token": str(after_withdrawal),
                    "expected_revision": "2",
                },
                after_withdrawal,
            )
        assert withdrawn.value.status_code == 409
        assert first == production_fba.review_return(
            request, context, runtime, body, token
        )
    finally:
        runtime.dispose()
        with case.migration_engine.begin() as connection:
            connection.execute(
                text("DELETE FROM fba_return_reviews WHERE actor_id=:actor"),
                {"actor": case.owner_user_id},
            )
            connection.execute(
                text(
                    "DELETE FROM report_dataset_scope_assignments "
                    "WHERE dataset_id=:dataset"
                ),
                {"dataset": staged.dataset_id},
            )
            connection.execute(
                text("DELETE FROM report_source_scopes WHERE id=:scope"),
                {"scope": scope},
            )
