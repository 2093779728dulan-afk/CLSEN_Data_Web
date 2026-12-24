from __future__ import annotations

from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from app.api.catalog_admin import router as admin_router
from app.api.catalog_changes import CategoryCreateRequest, CategoryUpdateRequest
from app.api.catalog_changes import router as changes_router
from app.api.catalog_dedup import router as dedup_router
from app.api.catalog_exports import (
    CreateCatalogExportRequest,
    ResumeCatalogExportRequest,
)
from app.api.catalog_exports import router as exports_router
from app.api.catalog_imports import (
    ApplyDecisionsRequest,
    ApproveImportRequest,
    ImportRevisionRequest,
)
from app.api.catalog_imports import router as imports_router
from app.api.catalog_queries import router as queries_router
from app.api.catalog_scope import ConfirmCatalogScopeRequest
from app.site_context import CurrentSiteContext
from pydantic import ValidationError


def _context(*roles: str) -> CurrentSiteContext:
    return CurrentSiteContext(
        principal_user_id=1,
        principal_roles=frozenset(roles),
        site_id=1,
        site_code="primary",
        site_display_name="Primary",
        site_config_version_id=3,
        site_config_revision=2,
        source_timezone="UTC",
        reporting_timezone="UTC",
        currency_code="USD",
    )


def test_catalog_detail_exposes_bounded_safe_revision_issues() -> None:
    from app.api.catalog_imports import _detail

    engine = MagicMock()
    connection = engine.connect.return_value.__enter__.return_value
    detail = MagicMock()
    detail.mappings.return_value.one_or_none.return_value = {
        "id": 8,
        "status": "needs_attention",
        "source_kind": "online",
        "owner_user_id": 1,
        "submitted_by_user_id": None,
        "recoverable": False,
        "workflow_revision": 3,
        "parse_attempt_revision": 0,
        "export_id": 2,
        "base_catalog_version_id": None,
        "validation_run_id": None,
        "failure_reason_code": None,
        "raw_file_id": None,
        "catalog_publication_revision": 0,
    }
    issues = MagicMock()
    issues.mappings.return_value.all.return_value = [
        {
            "section": "skus",
            "row_key": "sku:1",
            "field": "/standard_size",
            "severity": "blocking",
            "reason_code": "required",
        }
    ]
    version = MagicMock()
    version.scalar_one_or_none.return_value = None
    connection.execute.side_effect = [detail, issues, version]
    result = _detail(
        engine,
        import_id=8,
        context=_context("admin"),
    )
    assert result["issues"] == issues.mappings.return_value.all.return_value
    query, bindings = connection.execute.call_args_list[1].args
    assert bindings == {"id": 8, "site_id": 1, "revision": 3}
    assert "workflow_revision <= :revision" in str(query)
    assert "LIMIT 500" in str(query)
    assert "safe_message" not in str(query)


def test_catalog_dedup_shadow_route_retains_structured_group_page(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.api.catalog_dedup import list_dedup_groups
    from app.catalog.return_dedup_repository import ReturnDedupGroupPage

    repository = MagicMock()
    repository.list_groups.return_value = ReturnDedupGroupPage(
        dedup_publication_revision=3,
        snapshot_id=4,
        page=1,
        page_size=50,
        total_items=0,
        groups=(),
    )
    monkeypatch.setattr(
        "app.api.catalog_dedup.MySqlReturnDedupRepository", lambda _: repository
    )
    result = list_dedup_groups(_context("admin"), MagicMock(), "all", 1, 50)
    assert result.groups == []
    assert result.snapshot_id == 4
    assert result.dedup_publication_revision == 3
    assert result.payload.startswith("ReturnDedupGroupPage(")


def test_catalog_dedup_shadow_decision_retains_structured_revision(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from types import SimpleNamespace

    from app.api.catalog_dedup import DedupDecisionRequest, decide_dedup_group

    repository = MagicMock()
    repository.decide_group.return_value = SimpleNamespace(
        group_id="a" * 64,
        group_revision=2,
        dedup_publication_revision=4,
        snapshot_id=5,
        decision="duplicate_of",
        canonical_member_id=10,
    )
    monkeypatch.setattr(
        "app.api.catalog_dedup.MySqlReturnDedupRepository", lambda _: repository
    )
    token = uuid4()
    request = DedupDecisionRequest(
        operation_token=token,
        expected_group_revision=1,
        expected_dedup_publication_revision=3,
        decision="duplicate_of",
        canonical_member_id=10,
        reason="FICTIONAL duplicate event confirmed",
    )
    result = decide_dedup_group(
        "a" * 64, request, _context("admin"), MagicMock(), token
    )
    assert result.group_revision == 2
    assert result.dedup_publication_revision == 4
    assert result.canonical_member_id == 10


def _operations(*routers: object) -> set[tuple[str, str]]:
    result: set[tuple[str, str]] = set()
    for router in routers:
        for route in getattr(router, "routes"):  # noqa: B009
            for method in getattr(route, "methods", set()):
                result.add((route.path, method))
    return result


def test_catalog_routers_expose_frozen_resource_surface() -> None:
    operations = _operations(
        admin_router,
        changes_router,
        dedup_router,
        exports_router,
        imports_router,
        queries_router,
    )
    expected = {
        ("/api/catalog/source-scope", "GET"),
        ("/api/catalog/source-scope/confirm", "POST"),
        ("/api/catalog/return-dedup/groups", "GET"),
        ("/api/catalog/return-dedup/groups/{group_id}/decision", "POST"),
        ("/api/catalog/exports", "POST"),
        ("/api/catalog/exports/latest", "GET"),
        ("/api/catalog/exports/{export_id}", "GET"),
        ("/api/catalog/exports/{export_id}/resume", "POST"),
        ("/api/catalog/exports/{export_id}/file", "GET"),
        ("/api/catalog/imports", "POST"),
        ("/api/catalog/imports/from-export", "POST"),
        ("/api/catalog/imports/{import_id}", "GET"),
        ("/api/catalog/imports/{import_id}/rows/{section}", "GET"),
        ("/api/catalog/imports/{import_id}/decisions", "POST"),
        ("/api/catalog/imports/{import_id}/validate", "POST"),
        ("/api/catalog/imports/{import_id}/submit", "POST"),
        ("/api/catalog/imports/{import_id}/approval-preview", "POST"),
        ("/api/catalog/imports/{import_id}/approve", "POST"),
        ("/api/catalog/imports/{import_id}/reject", "POST"),
        ("/api/catalog/imports/{import_id}/rebase", "POST"),
        ("/api/catalog/imports/{import_id}/withdraw", "POST"),
        ("/api/catalog/imports/{import_id}/resume", "POST"),
        ("/api/catalog/imports/{import_id}/file", "GET"),
        ("/api/catalog/styles", "GET"),
        ("/api/catalog/styles/{style_id}", "GET"),
        ("/api/catalog/styles/{style_id}/pending-items", "GET"),
        ("/api/catalog/categories", "GET"),
        ("/api/catalog/categories", "POST"),
        ("/api/catalog/categories/{category_id}", "PUT"),
        ("/api/catalog/styles/{style_id}/change-drafts", "POST"),
        ("/api/catalog/style-change-drafts/{draft_id}", "GET"),
        ("/api/catalog/style-change-drafts/{draft_id}/approve", "POST"),
        ("/api/catalog/variants/{sku_id}/seller-skus", "GET"),
        ("/api/catalog/variants/{sku_id}/evidence", "GET"),
        ("/api/catalog/unmatched", "GET"),
        ("/api/catalog/versions", "GET"),
        ("/api/catalog/versions/{version_id}/diff", "GET"),
        ("/api/catalog/versions/{version_id}/restore", "POST"),
        ("/api/catalog/evidence", "GET"),
        ("/api/catalog/source-identifiers/{source_ref_id}", "GET"),
        (
            "/api/catalog/imports/{import_id}/source-identifiers/{source_ref_id}",
            "GET",
        ),
        ("/api/catalog/commands/{operation_token}", "GET"),
        ("/api/catalog/admin/commands/{operation_token}/lookup", "POST"),
    }
    assert expected <= operations


def test_catalog_models_reject_extra_fields_and_invalid_counters() -> None:
    request = CreateCatalogExportRequest.model_validate(
        {
            "operation_token": str(uuid4()),
            "expected_catalog_publication_revision": 0,
        }
    )
    assert request.operation_token.version == 4
    decision_request = ApplyDecisionsRequest.model_validate(
        {
            "operation_token": str(uuid4()),
            "expected_workflow_revision": 0,
            "mutations": [
                {
                    "mutation_id": str(uuid4()),
                    "type": "update_style",
                    "row_key": "style-1",
                    "decision_group_key": None,
                    "payload": {"standard_name": "Standard name"},
                }
            ],
        }
    )
    assert isinstance(decision_request.mutations, tuple)
    with pytest.raises(ValidationError):
        CreateCatalogExportRequest.model_validate(
            {
                "operation_token": str(uuid4()),
                "expected_catalog_publication_revision": "0",
            }
        )
    with pytest.raises(ValidationError):
        ImportRevisionRequest(
            operation_token=uuid4(),
            expected_workflow_revision=-1,
        )
    with pytest.raises(ValidationError):
        ImportRevisionRequest.model_validate(
            {
                "operation_token": str(uuid4()),
                "expected_workflow_revision": 0,
                "site_id": 1,
            }
        )
    with pytest.raises(ValidationError):
        ApproveImportRequest(
            operation_token=uuid4(),
            expected_workflow_revision=2,
            expected_catalog_publication_revision=0,
            projection_id=1,
            projection_digest="sha256:not-a-digest",
            reason="A sufficiently long approval reason",
        )

    resume = ResumeCatalogExportRequest(
        operation_token=uuid4(),
        expected_job_revision=3,
    )
    assert resume.expected_job_revision == 3
    with pytest.raises(ValidationError):
        ResumeCatalogExportRequest(
            operation_token=uuid4(),
            expected_job_revision=-1,
        )


def test_category_requests_accept_json_alias_arrays() -> None:
    operation_token = str(uuid4())

    created = CategoryCreateRequest.model_validate(
        {
            "operation_token": operation_token,
            "code": "SHORTS",
            "display_name": "短裤",
            "aliases": [],
        }
    )
    updated = CategoryUpdateRequest.model_validate(
        {
            "operation_token": operation_token,
            "display_name": "短裤",
            "aliases": ["短装裤"],
            "status": "enabled",
        }
    )

    assert created.aliases == ()
    assert updated.aliases == ("短装裤",)


def test_scope_confirmation_requires_closed_marketplace_and_uuid4() -> None:
    request = ConfirmCatalogScopeRequest(
        operation_token=uuid4(),
        expected_site_config_revision=1,
        seller_account_scope_key="account-key",
        seller_account_display_name="Primary account",
        marketplace_scope_code="amazon_us",
        reason="Confirm the only configured seller account",
    )
    assert request.marketplace_scope_code == "amazon_us"
    with pytest.raises(ValidationError):
        ConfirmCatalogScopeRequest.model_validate(
            {
                "operation_token": str(uuid4()),
                "expected_site_config_revision": 1,
                "seller_account_scope_key": "account-key",
                "seller_account_display_name": "Primary account",
                "marketplace_scope_code": "amazon_ca",
                "reason": "Confirm the only configured seller account",
            }
        )


@pytest.mark.parametrize(
    "endpoint", ["list_catalog_variant_seller_skus", "list_catalog_variant_evidence"]
)
def test_no_store_variant_read_forwards_explicit_ownership(
    monkeypatch: pytest.MonkeyPatch, endpoint: str
) -> None:
    from app.api import catalog_queries

    repository = MagicMock()
    method = (
        repository.variant_seller_skus
        if endpoint.endswith("seller_skus")
        else repository.variant_evidence
    )
    method.return_value = {"items": [], "page": 1, "page_size": 50, "total_items": 0}
    monkeypatch.setattr(
        catalog_queries, "MySqlCatalogQueries", lambda *_args, **_kwargs: repository
    )
    getattr(catalog_queries, endpoint)(
        sku_id=4,
        context=_context("viewer"),
        engine=MagicMock(),
        page=1,
        page_size=50,
        ownership="unassigned",
    )
    method.assert_called_once_with(
        site_id=1, sku_id=4, page=1, page_size=50, ownership="unassigned"
    )


@pytest.mark.parametrize(
    "ownership,attribution,store,allowed",
    [
        ("unassigned", "UNASSIGNED", None, True),
        ("unassigned", "BOUND", 1, False),
        ("store", "UNASSIGNED", None, False),
        ("store", "BOUND", 1, True),
        ("store", "BOUND", 2, False),
    ],
)
def test_variant_read_ownership_keeps_store_boundary(
    ownership: str, attribution: str, store: int | None, allowed: bool
) -> None:
    from dataclasses import replace

    from app.api.errors import ApiError
    from app.catalog.queries import MySqlCatalogQueries

    context = replace(_context("viewer"), store_id=1)
    connection = MagicMock()
    connection.scalar.side_effect = [4, 1]
    connection.execute.return_value.mappings.return_value.one_or_none.return_value = {
        "attribution": attribution,
        "store_id": store,
    }
    query = MySqlCatalogQueries(MagicMock(), context=context)
    if allowed:
        assert query._variant_is_current(
            connection, site_id=1, version_id=6, sku_id=4, ownership=ownership
        )
    else:
        with pytest.raises(ApiError) as caught:
            query._variant_is_current(
                connection, site_id=1, version_id=6, sku_id=4, ownership=ownership
            )
        assert caught.value.status_code == 403
