from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast
from uuid import uuid4

import pytest
import sqlalchemy as sa
from app.catalog.approval import CatalogPublicationConflict
from app.catalog.commands import CatalogDecisionMutation
from app.catalog.import_repository import MySqlCatalogImportRepository
from app.catalog.production_sources import (
    ProductionSource,
    ProductionSourceRow,
    create_production_import,
)
from app.catalog.queries import MySqlCatalogQueries
from app.catalog.repository import load_import_rows
from app.catalog.service import CatalogService

from tests.integration.dataset_test_support import (
    dataset_case as _dataset_case,  # noqa: F401
)
from tests.integration.publication_test_support import PublicationIntegrationCase
from tests.integration.publication_test_support import (
    publication_case as _publication_case,  # noqa: F401
)
from tests.integration.test_catalog_repository import (
    _prepare_ready_import,
    catalog_approval_case_fixture,  # noqa: F401
)

pytestmark = pytest.mark.mysql


def test_fba_snapshot_preview_uses_owned_sku_without_creating_sales_mapping(
    catalog_approval_case: PublicationIntegrationCase, tmp_path: Path
) -> None:
    from app.api.errors import ApiError
    from app.api.production_fba import snapshot_preview
    from app.production.identity import catalog_for_report_scope, production_skus

    case = catalog_approval_case
    runtime, import_id, preview = _prepare_ready_import(case)
    stores: list[int] = []
    try:
        CatalogService(runtime).approve_import(
            import_id=import_id,
            site_id=1,
            actor_user_id=case.owner_user_id,
            actor_roles=frozenset({"data_manager"}),
            operation_token=uuid4(),
            expected_workflow_revision=2,
            expected_catalog_publication_revision=0,
            projection_id=preview.projection_id,
            projection_digest=preview.projection_digest,
            reason="Approve fictional FBA preview catalog",
            now=datetime(2026, 8, 21, 15, 5, tzinfo=UTC),
        )
        published = MySqlCatalogQueries(runtime).current_catalog(site_id=1)
        assert published is not None
        selected = next(sku for sku in published.skus if sku.seller_sku_count == 0)
        with runtime.begin() as connection:
            scope = int(
                connection.scalar(
                    sa.text(
                        "SELECT id FROM report_source_scopes WHERE site_id=1 "
                        "AND marketplace_scope_code='amazon_us' ORDER BY id LIMIT 1"
                    )
                )
            )
            for code in ("sim-fba-unmapped", "sim-fba-other"):
                store = int(
                    connection.execute(
                        sa.text(
                            "INSERT INTO business_stores"
                            "(site_id,code,display_name,status) "
                            "VALUES(1,:code,:code,'active')"
                        ),
                        {"code": code},
                    ).lastrowid
                )
                stores.append(store)
                connection.execute(
                    sa.text(
                        "INSERT INTO store_user_access"
                        "(site_id,store_id,user_id,enabled) "
                        "VALUES(1,:store,:actor,1)"
                    ),
                    {"store": store, "actor": case.admin_user_id},
                )
            connection.execute(
                sa.text(
                    "INSERT INTO product_sku_ownership"
                    "(site_id,sku_id,store_id,attribution,confirmed_by,reason) "
                    "VALUES(1,:sku,:store,'BOUND',:actor,'Fictional FBA ownership')"
                ),
                {
                    "sku": selected.sku_id,
                    "store": stores[0],
                    "actor": case.admin_user_id,
                },
            )
        settings: Any = SimpleNamespace(
            production_demo_mode=False,
            production_qa_catalog_mode=False,
            production_inventory_source_root=str(tmp_path / "sources"),
        )
        context: Any = SimpleNamespace(
            site_id=1,
            site_code="amazon_us",
            store_id=stores[0],
            report_source_scope_id=scope,
            principal_user_id=case.admin_user_id,
            principal_roles=frozenset({"admin"}),
        )
        catalog = production_skus(settings, context, runtime)
        assert set(catalog_for_report_scope(runtime, context, catalog, scope)) == {
            str(selected.sku_id)
        }
        legacy: Any = SimpleNamespace(site_id=1, store_id=None)
        assert str(selected.sku_id) not in catalog_for_report_scope(
            runtime, legacy, catalog, scope
        )
        raw = (
            "clsen-source-kind,snapshot-date,sku,asin,fnsku,qualified-units,source-reference\n"
            f"MANUAL_STOCKTAKE_V1,2026-12-19,{selected.internal_display_sku},"
            "B000000001,X000000001,8,Fictional confirmed workbook row\n"
        ).encode()

        async def chunks() -> Any:
            yield raw

        request: Any = SimpleNamespace(
            app=SimpleNamespace(state=SimpleNamespace(settings=settings)), stream=chunks
        )
        result = asyncio.run(snapshot_preview(request, context, runtime, scope))
        assert result["available_units"] == "8"
        assert result["transit_units"] is None
        assert result["missing_skus"] == 0
        assert [row["sku_id"] for row in result["rows"]] == [str(selected.sku_id)]
        assert result["stock_effect"] is False
        context.store_id = stores[1]
        with pytest.raises(ApiError) as error:
            asyncio.run(snapshot_preview(request, context, runtime, scope))
        assert (
            cast(dict[str, str], error.value.detail)["code"] == "fba_snapshot_identity"
        )
        context.store_id = stores[0]
        context.principal_roles = frozenset({"viewer"})
        with pytest.raises(ApiError) as error:
            asyncio.run(snapshot_preview(request, context, runtime, scope))
        assert cast(dict[str, str], error.value.detail)["code"] == "role_forbidden"
        with runtime.connect() as connection:
            assert (
                connection.scalar(
                    sa.text(
                        "SELECT COUNT(*) FROM product_catalog_mappings "
                        "WHERE site_id=1 AND sku_id=:sku"
                    ),
                    {"sku": selected.sku_id},
                )
                == 0
            )
    finally:
        with case.dataset_case.migration_engine.begin() as connection:
            for store in stores:
                for table in ("product_sku_ownership", "store_user_access"):
                    connection.execute(
                        sa.text(
                            f"DELETE FROM {table} WHERE site_id=1 AND store_id=:store"
                        ),
                        {"store": store},
                    )
                connection.execute(
                    sa.text(
                        "DELETE FROM business_stores WHERE site_id=1 AND id=:store"
                    ),
                    {"store": store},
                )
        runtime.dispose()


@pytest.mark.parametrize("existing_owner", ["same_store", "other_store", "pending"])
def test_existing_style_new_sku_gets_owner_with_approved_platform_mapping(
    catalog_approval_case: PublicationIntegrationCase, existing_owner: str
) -> None:
    from app.api.errors import ApiError

    case = catalog_approval_case
    runtime, import_id, preview = _prepare_ready_import(case)
    service = CatalogService(runtime)
    actor = case.admin_user_id
    try:
        service.approve_import(
            import_id=import_id,
            site_id=1,
            actor_user_id=case.owner_user_id,
            actor_roles=frozenset({"data_manager"}),
            operation_token=uuid4(),
            expected_workflow_revision=2,
            expected_catalog_publication_revision=0,
            projection_id=preview.projection_id,
            projection_digest=preview.projection_digest,
            reason="Approve fictional base catalog",
            now=datetime(2026, 8, 21, 15, 5, tzinfo=UTC),
        )
        before = MySqlCatalogQueries(runtime).current_catalog(site_id=1)
        assert before is not None
        reused = next(sku for sku in before.skus if sku.seller_sku_count == 0)
        style = next(item for item in before.styles if item.style_id == reused.style_id)
        with runtime.begin() as connection:
            stores = [
                int(
                    connection.execute(
                        sa.text(
                            "INSERT INTO business_stores"
                            "(site_id,code,display_name,status) "
                            "VALUES(1,:code,:code,'active')"
                        ),
                        {"code": code},
                    ).lastrowid
                )
                for code in ("sim-sku-owner", "sim-other-owner")
            ]
            connection.execute(
                sa.text(
                    "INSERT INTO store_user_access(site_id,store_id,user_id,enabled) "
                    "VALUES(1,:store,:actor,1)"
                ),
                {"store": stores[0], "actor": actor},
            )
            connection.execute(
                sa.text("UPDATE store_activation SET enabled=1 WHERE site_id=1")
            )
            connection.execute(
                sa.text(
                    "INSERT INTO product_sku_ownership"
                    "(site_id,sku_id,store_id,attribution,confirmed_by,reason) "
                    "VALUES(1,:sku,:store,'BOUND',:actor,'Fictional base ownership')"
                ),
                [
                    {"sku": sku.sku_id, "store": stores[0], "actor": actor}
                    for sku in before.skus
                ],
            )
            scope = connection.execute(
                sa.text("SELECT id FROM report_source_scopes WHERE site_id=1 LIMIT 1")
            ).scalar_one()
            connection.execute(
                sa.text(
                    "INSERT INTO store_report_scopes"
                    "(site_id,store_id,report_source_scope_id,created_by) "
                    "VALUES(1,:store,:scope,:actor)"
                ),
                {"store": stores[0], "scope": scope, "actor": actor},
            )
        created = create_production_import(
            runtime,
            site_id=1,
            actor_id=actor,
            token=uuid4(),
            source=ProductionSource(
                source_name="Fictional existing style with a new specification",
                report_source_scope_id=scope,
                channel_evidence="Explicit fictional platform registration",
                rows=[
                    ProductionSourceRow(
                        style_code=style.style_code,
                        color="SIM-New-Color",
                        size="SIM-New-Size",
                        formal_sku="SIM-NEW-SKU",
                    ),
                    ProductionSourceRow(
                        style_code=style.style_code,
                        color=reused.standard_color,
                        size=reused.standard_size,
                        formal_sku=reused.internal_display_sku,
                        selected_sku_id=reused.sku_id,
                    ),
                ],
            ),
            expected_revision=1,
            store_id=stores[0],
        )
        new_import = int(str(created["import_id"]))
        repo = MySqlCatalogImportRepository(runtime)
        args: dict[str, Any] = dict(
            import_id=new_import, site_id=1, actor_user_id=actor
        )
        with runtime.connect() as connection:
            rows = load_import_rows(
                connection, import_id=new_import, workflow_revision=0
            )
        repo.apply_decisions(
            **args,
            operation_token=uuid4(),
            expected_workflow_revision=0,
            mutations=tuple(
                CatalogDecisionMutation(
                    uuid4(),
                    "update_sku",
                    row.row_key,
                    None,
                    {
                        "internal_display_sku": row.payload["source_formal_sku"],
                        "code_status": "confirmed",
                        "code_evidence": "Explicit fictional SKU confirmation",
                    },
                )
                for row in rows
                if row.section == "skus" and row.payload.get("source_formal_sku")
            ),
        )
        validated = repo.validate_import(
            **args, operation_token=uuid4(), expected_workflow_revision=1
        )
        with runtime.connect() as connection:
            issues = connection.execute(
                sa.text(
                    "SELECT reason_code,safe_detail_json FROM catalog_import_issues "
                    "WHERE import_id=:id AND workflow_revision=2"
                ),
                {"id": new_import},
            ).all()
        assert validated.safe_result["blocking_issue_count"] == 0, issues
        repo.transition_import(
            **args,
            operation_token=uuid4(),
            expected_workflow_revision=2,
            command="submit",
        )
        proposed = service.preview_import(
            **args,
            actor_roles=frozenset({"admin"}),
            operation_token=uuid4(),
            expected_workflow_revision=3,
            now=datetime.now(UTC),
        )
        if existing_owner != "same_store":
            with case.dataset_case.migration_engine.begin() as connection:
                if existing_owner == "pending":
                    connection.execute(
                        sa.text(
                            "DELETE FROM product_sku_ownership "
                            "WHERE site_id=1 AND sku_id=:sku"
                        ),
                        {"sku": reused.sku_id},
                    )
                else:
                    connection.execute(
                        sa.text(
                            "UPDATE product_sku_ownership SET store_id=:store "
                            "WHERE site_id=1 AND sku_id=:sku"
                        ),
                        {"sku": reused.sku_id, "store": stores[1]},
                    )
        command = args | dict(
            actor_roles=frozenset({"admin"}),
            operation_token=uuid4(),
            expected_workflow_revision=3,
            expected_catalog_publication_revision=1,
            projection_id=proposed.projection_id,
            projection_digest=proposed.projection_digest,
            reason="Approve fictional new specification and explicit mapping",
            now=datetime.now(UTC),
        )
        if existing_owner != "same_store":
            with pytest.raises(ApiError) as error:
                service.approve_import(**command)
            assert cast(dict[str, str], error.value.detail)["code"] == (
                "product_ownership_pending"
                if existing_owner == "pending"
                else "product_store_forbidden"
            )
            assert MySqlCatalogQueries(runtime).current_catalog(site_id=1) == before
            with runtime.connect() as connection:
                assert (
                    connection.scalar(
                        sa.text(
                            "SELECT COUNT(*) FROM product_skus "
                            "WHERE site_id=1 AND internal_display_sku='SIM-NEW-SKU'"
                        )
                    )
                    == 0
                )
            return
        approved = service.approve_import(**command)
        assert service.approve_import(**command) == approved
        after = MySqlCatalogQueries(runtime).current_catalog(site_id=1)
        assert after is not None
        new_sku = next(
            sku for sku in after.skus if sku.internal_display_sku == "SIM-NEW-SKU"
        )
        assert new_sku.style_id == style.style_id
        assert new_sku.seller_sku_count == 1
        assert len(after.skus) == len(before.skus) + 1
        assert {sku.sku_id for sku in before.skus} < {sku.sku_id for sku in after.skus}
        with runtime.connect() as connection:
            owner = connection.execute(
                sa.text(
                    "SELECT store_id,attribution,source_import_id "
                    "FROM product_sku_ownership WHERE site_id=1 AND sku_id=:sku"
                ),
                {"sku": new_sku.sku_id},
            ).one()
            assert tuple(owner) == (stores[0], "BOUND", new_import)
    finally:
        with case.dataset_case.migration_engine.begin() as connection:
            connection.execute(
                sa.text("DELETE FROM product_sku_ownership WHERE site_id=1")
            )
            # Immutable bindings stay protected throughout the behavior checks.
            # Only the migration account removes this fixture's synthetic link.
            trigger = connection.execute(
                sa.text("SHOW CREATE TRIGGER trg_store_report_scopes_no_delete")
            ).one()[2]
            connection.execute(
                sa.text("DROP TRIGGER trg_store_report_scopes_no_delete")
            )
            try:
                connection.execute(
                    sa.text("DELETE FROM store_report_scopes WHERE site_id=1")
                )
            finally:
                connection.execute(sa.text(trigger))
            connection.execute(sa.text("DELETE FROM store_user_access WHERE site_id=1"))
            connection.execute(sa.text("DELETE FROM business_stores WHERE site_id=1"))
            connection.execute(
                sa.text("UPDATE store_activation SET enabled=0 WHERE site_id=1")
            )
        runtime.dispose()


def test_unlisted_reused_sku_joins_shop_only_on_approval_and_restore_is_forward(
    catalog_approval_case: PublicationIntegrationCase,
) -> None:
    case = catalog_approval_case
    runtime, import_id, preview = _prepare_ready_import(case)
    service = CatalogService(runtime)
    try:
        initial = service.approve_import(
            import_id=import_id,
            site_id=1,
            actor_user_id=case.owner_user_id,
            actor_roles=frozenset({"data_manager"}),
            operation_token=uuid4(),
            expected_workflow_revision=2,
            expected_catalog_publication_revision=0,
            projection_id=preview.projection_id,
            projection_digest=preview.projection_digest,
            reason="Initial approved catalog",
            now=datetime(2026, 8, 21, 15, 5, tzinfo=UTC),
        )
        current = MySqlCatalogQueries(runtime).current_catalog(site_id=1)
        assert current is not None
        # This existing product was created without any external mapping.
        sku = next(s for s in current.skus if s.seller_sku_count == 0)
        style = next(s for s in current.styles if s.style_id == sku.style_id)
        with runtime.connect() as c:
            scope = int(
                c.scalar(
                    sa.text(
                        "SELECT id FROM report_source_scopes "
                        "WHERE site_id=1 ORDER BY id "
                        "LIMIT 1"
                    )
                )
            )
            before = int(
                c.scalar(
                    sa.text("SELECT COUNT(*) FROM product_catalog_shop_memberships")
                )
            )
        source = ProductionSource(
            source_name="Unlisted existing stock joins approved shop",
            report_source_scope_id=scope,
            channel_evidence="Explicit shop registration",
            rows=[
                ProductionSourceRow(
                    style_code=style.style_code,
                    color=sku.standard_color,
                    size=sku.standard_size,
                    selected_sku_id=sku.sku_id,
                )
            ],
        )
        created = create_production_import(
            runtime,
            site_id=1,
            actor_id=case.owner_user_id,
            token=uuid4(),
            source=source,
            expected_revision=1,
        )
        new_import = int(cast(int, created["import_id"]))
        with runtime.connect() as c:
            assert (
                int(
                    c.scalar(
                        sa.text("SELECT COUNT(*) FROM product_catalog_shop_memberships")
                    )
                )
                == before
            )
        imports = MySqlCatalogImportRepository(runtime)
        imports.validate_import(
            import_id=new_import,
            site_id=1,
            actor_user_id=case.owner_user_id,
            operation_token=uuid4(),
            expected_workflow_revision=0,
        )
        imports.transition_import(
            import_id=new_import,
            site_id=1,
            actor_user_id=case.owner_user_id,
            operation_token=uuid4(),
            expected_workflow_revision=1,
            command="submit",
        )
        now = datetime.now(UTC)
        proposed = service.preview_import(
            import_id=new_import,
            site_id=1,
            actor_user_id=case.admin_user_id,
            actor_roles=frozenset({"admin"}),
            operation_token=uuid4(),
            expected_workflow_revision=2,
            now=now,
        )
        arguments = dict(
            import_id=new_import,
            site_id=1,
            actor_user_id=case.admin_user_id,
            actor_roles=frozenset({"admin"}),
            expected_workflow_revision=2,
            projection_id=proposed.projection_id,
            projection_digest=proposed.projection_digest,
            reason="Approve shop registration, no listing",
            now=now,
        )
        with pytest.raises(CatalogPublicationConflict):
            service.approve_import(
                **arguments,
                operation_token=uuid4(),
                expected_catalog_publication_revision=0,
            )
        with runtime.connect() as c:
            assert (
                int(
                    c.scalar(
                        sa.text("SELECT COUNT(*) FROM product_catalog_shop_memberships")
                    )
                )
                == before
            )
        token = uuid4()
        approved = service.approve_import(
            **arguments, operation_token=token, expected_catalog_publication_revision=1
        )
        assert (
            service.approve_import(
                **arguments,
                operation_token=token,
                expected_catalog_publication_revision=1,
            )
            == approved
        )
        params: dict[str, Any] = {
            "v": approved.catalog_version_id,
            "sku": sku.sku_id,
            "scope": scope,
        }
        with runtime.connect() as c:
            assert (
                c.scalar(
                    sa.text(
                        "SELECT COUNT(*) FROM product_catalog_shop_memberships WHERE "
                        "site_id=1 AND catalog_version_id=:v AND sku_id=:sku AND "
                        "report_source_scope_id=:scope"
                    ),
                    params,
                )
                == 1
            )
            assert (
                c.scalar(
                    sa.text(
                        "SELECT COUNT(*) FROM product_catalog_mappings "
                        "WHERE site_id=1 AND "
                        "catalog_version_id=:v AND sku_id=:sku"
                    ),
                    params,
                )
                == 0
            )
        selected = MySqlCatalogQueries(runtime).current_catalog(
            site_id=1, report_source_scope_id=scope
        )
        assert selected and sku.sku_id in {s.sku_id for s in selected.skus}
        restored = service.restore_version(
            site_id=1,
            target_version_id=initial.catalog_version_id,
            actor_user_id=case.admin_user_id,
            actor_roles=frozenset({"admin"}),
            operation_token=uuid4(),
            expected_catalog_publication_revision=2,
            reason="Restore membership with its approved version",
            now=now,
        )
        with runtime.connect() as c:
            assert (
                c.scalar(
                    sa.text(
                        "SELECT COUNT(*) FROM product_catalog_shop_memberships WHERE "
                        "site_id=1 AND catalog_version_id=:v AND sku_id=:sku"
                    ),
                    {"v": restored.catalog_version_id, "sku": sku.sku_id},
                )
                == 0
            )
    finally:
        runtime.dispose()


def test_same_style_sku_stores_versioned_details_and_228_row_registration(
    catalog_approval_case: PublicationIntegrationCase,
) -> None:
    """Entirely fictional 42 reused + 186 new, with a shared style kept separate."""
    from dataclasses import replace

    from app.api.errors import ApiError
    from app.catalog.change_service import (
        CatalogStyleChangeError,
        MySqlCatalogStyleChangeService,
    )
    from app.catalog.commands import CatalogDecisionMutation
    from app.catalog.inventory import load_catalog_identity_inventory
    from app.catalog.ownership import (
        ownership_rows,
        require_sku_ownership,
        scope_export_inventory,
    )
    from app.catalog.repository import load_import_rows
    from app.catalog.store_styles import scoped_catalog_sql, store_style_rows
    from app.site_context import CurrentSiteContext

    case = catalog_approval_case
    runtime = case.dataset_case.runtime_engine()
    actor = case.admin_user_id
    repo = MySqlCatalogImportRepository(runtime)
    service = CatalogService(runtime)

    def current(query: MySqlCatalogQueries) -> Any:
        result = query.current_catalog(site_id=1)
        assert result is not None
        return result

    def publish(
        rows: list[ProductionSourceRow],
        revision: int,
        store: int | None = None,
        ready_import_id: int | None = None,
    ) -> Any:
        created = (
            {"import_id": ready_import_id}
            if ready_import_id is not None
            else create_production_import(
                runtime,
                site_id=1,
                actor_id=actor,
                token=uuid4(),
                source=ProductionSource(
                    source_name="Fictional store registration", rows=rows
                ),
                expected_revision=revision,
                store_id=store,
            )
        )
        identity = int(str(created["import_id"]))

        def args() -> dict[str, Any]:
            return dict(
                import_id=identity,
                site_id=1,
                actor_user_id=actor,
                operation_token=uuid4(),
                expected_workflow_revision=repo.get_state(
                    import_id=identity, site_id=1
                ).workflow_revision,
            )

        with runtime.connect() as connection:
            draft = load_import_rows(
                connection, import_id=identity, workflow_revision=0
            )
        style_codes = {
            row.row_key: str(row.payload["style_code"])
            for row in draft
            if row.section == "styles"
        }
        formal_codes = {
            (row.style_code, row.color, row.size): row.formal_sku for row in rows
        }
        mutations = tuple(
            CatalogDecisionMutation(
                uuid4(),
                "update_sku",
                row.row_key,
                None,
                {
                    "internal_display_sku": formal_codes[
                        (
                            style_codes[str(row.payload["style_row_key"])],
                            str(row.payload["standard_color"]),
                            str(row.payload["standard_size"]),
                        )
                    ],
                    "code_status": "confirmed",
                    "code_evidence": "Fictional explicit SKU labels",
                },
            )
            for row in draft
            if row.section == "skus" and row.payload.get("system_sku_id") is None
        )
        if mutations:
            repo.apply_decisions(**args(), mutations=mutations)
        validated = repo.validate_import(**args())
        assert validated.safe_result["blocking_issue_count"] == 0, validated.safe_result
        repo.transition_import(**args(), command="submit")
        preview = service.preview_import(
            **args(), actor_roles=frozenset({"admin"}), now=datetime.now(UTC)
        )
        command = args() | dict(
            actor_roles=frozenset({"admin"}),
            expected_catalog_publication_revision=revision,
            projection_id=preview.projection_id,
            projection_digest=preview.projection_digest,
            reason="Fictional store contract verification",
            now=datetime.now(UTC),
        )
        approved = service.approve_import(**command)
        assert service.approve_import(**command) == approved
        return approved

    def sku(style: str, number: int, color: str = "Sand") -> ProductionSourceRow:
        return ProductionSourceRow(
            style_code=style,
            color=color,
            size=f"S{number}",
            formal_sku=f"{style}-{color}-S{number}",
        )

    reused = [sku(f"SIM-{index % 8}", index) for index in range(42)]
    other = [sku("SIM-0", 1000 + index, "Black") for index in range(2)]
    publish(reused + other, 0)
    before = MySqlCatalogQueries(runtime).current_catalog(site_id=1)
    assert before and len(before.skus) == 44
    ids_before = {item.internal_display_sku: item.sku_id for item in before.skus}
    try:
        with runtime.begin() as connection:
            stores = []
            for name in ("sim-guangzhou", "sim-wuhan"):
                store = int(
                    connection.execute(
                        sa.text(
                            "INSERT INTO "
                            "business_stores(site_id,code,display_name,status) "
                            "VALUES(1,:code,:code,'active')"
                        ),
                        {"code": name},
                    ).lastrowid
                )
                stores.append(store)
                connection.execute(
                    sa.text(
                        "INSERT INTO "
                        "store_user_access(site_id,store_id,user_id,enabled) "
                        "VALUES(1,:store,:user,1)"
                    ),
                    {"store": store, "user": actor},
                )
            connection.execute(
                sa.text("UPDATE store_activation SET enabled=1 WHERE site_id=1")
            )
            for item in before.skus:
                store = (
                    stores[0]
                    if "Black" in str(item.internal_display_sku)
                    else stores[1]
                )
                connection.execute(
                    sa.text(
                        "INSERT INTO "
                        "product_sku_ownership(site_id,sku_id,store_id,attribution,confirmed_by,reason)"
                        " VALUES(1,:sku,:store,'BOUND',:actor,'Fictional explicit "
                        "allocation')"
                    ),
                    {"sku": item.sku_id, "store": store, "actor": actor},
                )
        base_context = CurrentSiteContext(
            actor,
            frozenset({"admin"}),
            1,
            "SIM",
            "Synthetic",
            1,
            1,
            "UTC",
            "UTC",
            "USD",
            store_id=stores[0],
        )
        guangzhou = MySqlCatalogQueries(runtime, context=base_context)
        wuhan = MySqlCatalogQueries(
            runtime, context=replace(base_context, store_id=stores[1])
        )
        assert len(current(guangzhou).skus) == 2
        assert len(current(wuhan).skus) == 42
        shared = next(item for item in before.styles if item.style_code == "SIM-0")
        # Both stores can read the existing scope-name projection without a view
        # created outside the migration chain, even with no platform mappings.
        for query in (guangzhou, wuhan):
            assert query.name_suggestions(site_id=1, style_id=shared.style_id) == {
                "items": [],
                "limited": False,
            }
        assert (
            len(
                guangzhou.picker_catalog(site_id=1, style_id=shared.style_id)[
                    "variants"
                ]
            )
            == 2
        )
        assert (
            len(wuhan.picker_catalog(site_id=1, style_id=shared.style_id)["variants"])
            == 6
        )
        with runtime.begin() as connection:
            from app.catalog.ownership import require_style_code_change

            with pytest.raises(ApiError) as code_error:
                require_style_code_change(connection, 1, shared.style_id, stores[1])
            assert (
                cast(Any, code_error.value.detail)["code"] == "shared_style_code_fixed"
            )
        with runtime.begin() as connection, pytest.raises(ApiError):
            require_sku_ownership(
                connection, 1, ids_before[other[0].formal_sku], stores[1]
            )
        new_rows = (
            reused
            + [sku(f"SIM-{index % 8}", 2000 + index) for index in range(25)]
            + [sku(f"SIM-NEW-{index // 7}", index) for index in range(161)]
        )
        assert len(new_rows) == 228
        # The source is deliberately unbound, as a pre-store draft would be.
        with runtime.begin() as connection:
            connection.execute(
                sa.text("UPDATE store_activation SET enabled=0 WHERE site_id=1")
            )
        legacy = create_production_import(
            runtime,
            site_id=1,
            actor_id=actor,
            token=uuid4(),
            source=ProductionSource(
                source_name="Legacy fictional Wuhan source", rows=new_rows
            ),
            expected_revision=1,
        )
        with runtime.begin() as connection:
            connection.execute(
                sa.text("UPDATE store_activation SET enabled=1 WHERE site_id=1")
            )
        from app.catalog.production_sources import rebase_production_import

        rebased = rebase_production_import(
            runtime,
            import_id=int(str(legacy["import_id"])),
            site_id=1,
            actor_id=actor,
            token=uuid4(),
            expected_revision=1,
            expected_workflow_revision=0,
            target_store_id=stores[1],
        )
        successor = int(str(rebased["successor_import_id"]))
        with runtime.connect() as connection:
            assert (
                connection.scalar(
                    sa.text(
                        "SELECT "
                        "CAST(JSON_UNQUOTE(JSON_EXTRACT(p.evidence_payload_json,'$.production_source.business_store_id'))"
                        " AS UNSIGNED) FROM catalog_imports i JOIN "
                        "catalog_export_payloads p ON p.export_id=i.export_id WHERE "
                        "i.id=:id"
                    ),
                    {"id": successor},
                )
                == stores[1]
            )
        approved = publish(new_rows, 1, stores[1], successor)
        after = MySqlCatalogQueries(runtime).current_catalog(site_id=1)
        assert after and len(after.skus) == 230
        assert len(after.styles) == 31
        assert len(current(guangzhou).skus) == 2
        assert len(current(wuhan).skus) == 228
        ids_after = {item.internal_display_sku: item.sku_id for item in after.skus}
        assert all(ids_after[code] == identity for code, identity in ids_before.items())
        with runtime.begin() as connection:
            assert (
                connection.scalar(
                    sa.text(
                        "SELECT COUNT(*) FROM product_catalog_mappings WHERE "
                        "site_id=1 AND catalog_version_id=:version"
                    ),
                    {"version": approved.catalog_version_id},
                )
                == 0
            )
            owners = ownership_rows(connection, 1)
            inventory = load_catalog_identity_inventory(
                connection, site_id=1, catalog_version_id=approved.catalog_version_id
            )
            scoped = scope_export_inventory(
                inventory,
                {
                    "skus": [
                        [identity, owner["revision"]]
                        for identity, owner in owners.items()
                        if owner["store_id"] == stores[1]
                    ]
                },
            )
            assert len(scoped.skus) == 228
        change = MySqlCatalogStyleChangeService(runtime)
        own_style = next(
            item for item in current(wuhan).styles if item.style_id == shared.style_id
        )
        draft = change.create_draft(
            site_id=1,
            style_id=shared.style_id,
            actor_user_id=actor,
            operation_token=uuid4(),
            expected_catalog_publication_revision=2,
            expected_style_revision=own_style.revision,
            standard_name="Wuhan-only name",
            category_action="keep",
            category_id=None,
            store_id=stores[1],
        )
        draft_id = int(str(draft["draft_id"]))
        with pytest.raises(CatalogStyleChangeError):
            change.preview(site_id=1, draft_id=draft_id, store_id=stores[0])
        result = change.approve(
            site_id=1,
            draft_id=draft_id,
            actor_user_id=actor,
            operation_token=uuid4(),
            expected_draft_revision=1,
            expected_catalog_publication_revision=2,
            reason="Fictional store-specific details",
            store_id=stores[1],
        )
        assert (
            next(
                item
                for item in current(wuhan).styles
                if item.style_id == shared.style_id
            ).standard_name
            == "Wuhan-only name"
        )
        assert (
            next(
                item
                for item in current(guangzhou).styles
                if item.style_id == shared.style_id
            ).standard_name
            != "Wuhan-only name"
        )
        with runtime.connect() as connection:
            selection = connection.begin()
            # Analytics uses the bound store's immutable style revision too.
            scope = int(
                connection.execute(
                    sa.text(
                        "INSERT INTO "
                        "report_source_scopes(site_id,seller_account_scope_key,seller_account_display_name,marketplace_scope_code,confirmed_by_user_id,confirmed_at)"
                        " VALUES(1,:key,'Synthetic "
                        "Wuhan','amazon_us',:actor,UTC_TIMESTAMP(6))"
                    ),
                    {"key": bytes.fromhex(uuid4().hex * 2), "actor": actor},
                ).lastrowid
            )
            connection.execute(
                sa.text(
                    "INSERT INTO "
                    "store_report_scopes(site_id,store_id,report_source_scope_id,created_by)"
                    " VALUES(1,:store,:scope,:actor)"
                ),
                {"store": stores[1], "scope": scope, "actor": actor},
            )
            sql = scoped_catalog_sql(
                "SELECT r.standard_name FROM product_catalog_style_members m "
                "JOIN product_style_revisions r ON r.id=m.style_revision_id "
                "WHERE m.site_id=1 AND m.catalog_version_id=:version AND "
                "m.style_id=:style"
            )
            assert (
                connection.scalar(
                    sa.text(sql),
                    {
                        "version": result["catalog_version_id"],
                        "style": shared.style_id,
                        "report_source_scope_id": scope,
                    },
                )
                == "Wuhan-only name"
            )
            assert (
                store_style_rows(connection, 1, approved.catalog_version_id, stores[0])[
                    shared.style_id
                ]["standard_name"]
                != "Wuhan-only name"
            )
            selection.rollback()
    finally:
        # Only this task fixture's synthetic metadata; shared catalog teardown follows.
        with case.dataset_case.migration_engine.begin() as connection:
            connection.execute(
                sa.text("DELETE FROM product_sku_ownership WHERE site_id=1")
            )
            connection.execute(sa.text("DELETE FROM store_user_access WHERE site_id=1"))
            connection.execute(sa.text("DELETE FROM business_stores WHERE site_id=1"))
            connection.execute(
                sa.text("UPDATE store_activation SET enabled=0 WHERE site_id=1")
            )
        runtime.dispose()
