"""Store metadata/authorization against the real least-privilege MySQL account."""

import os
from collections.abc import Iterator
from contextlib import contextmanager, nullcontext
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any, cast
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from app.analytics_mcp.access import McpAccess, grant_business_context, verify_token
from app.api.dependencies import (
    get_database_engine,
    get_database_session,
    require_csrf_principal,
    require_principal,
)
from app.api.errors import ApiError
from app.auth.sessions import Principal
from app.config import Settings
from app.datasets.repository import MySqlDatasetRepository
from app.datasets.types import DatasetPermissionDenied
from app.db.engine import create_database_engine
from app.db.session import create_session_factory
from app.db.settings import DatabaseSettings
from app.imports.repository import MySqlIngestRepository
from app.imports.types import ImportCommand
from app.main import create_app
from app.stores import require_report_scope, resolve_store_context
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

pytestmark = pytest.mark.mysql


@pytest.fixture()
def store_api(alembic_config: Config, mysql_engine: Engine) -> Iterator[dict[str, Any]]:
    command.upgrade(alembic_config, "head")
    runtime_url = os.environ.get("APP_TEST_RUNTIME_DATABASE_URL")
    assert runtime_url, "least-privilege account required"
    runtime = create_database_engine(DatabaseSettings.from_url(runtime_url))
    assert runtime.url.database == mysql_engine.url.database
    assert runtime.url.username != mysql_engine.url.username
    with runtime.connect() as connection:
        transaction = connection.begin()
        connection.execute(
            sa.text("UPDATE store_activation SET enabled=1 WHERE site_id=1")
        )
        user = connection.execute(
            sa.text("""
            INSERT INTO users(username_normalized,display_name,password_hash,status)
            VALUES(:name,'Store test','unused-test-hash','active')
        """),
            {"name": "stores-" + uuid4().hex},
        ).lastrowid
        assert user is not None
        connection.execute(
            sa.text("""
            INSERT INTO user_roles(user_id,role_id,assigned_by)
            SELECT :user,id,:user FROM roles WHERE code='admin'
        """),
            {"user": int(user)},
        )
        principal = Principal(
            int(user), "store-test", "Store test", frozenset({"admin"}), 0, b""
        )
        settings = Settings(
            environment="test",
            log_level="WARNING",
            session_secret="store-test-session-secret-long-enough",
            session_ttl=timedelta(hours=1),
        )
        app = create_app(
            settings=settings, session_factory=create_session_factory(runtime)
        )

        def session() -> Iterator[Session]:
            with Session(
                bind=connection, join_transaction_mode="create_savepoint"
            ) as db:
                try:
                    yield db
                    db.commit()
                except BaseException:
                    db.rollback()
                    raise

        state = {"principal": principal}
        app.dependency_overrides[get_database_session] = session
        app.dependency_overrides[require_principal] = lambda: state["principal"]
        app.dependency_overrides[require_csrf_principal] = lambda: state["principal"]
        try:
            with TestClient(app) as client:
                yield {
                    "client": client,
                    "connection": connection,
                    "principal": principal,
                    "state": state,
                }
        finally:
            transaction.rollback()
    runtime.dispose()


def _command(
    client: TestClient,
    method: str,
    path: str,
    payload: dict[str, Any],
    key: str | None = None,
) -> Any:
    return client.request(
        method, path, json=payload, headers={"Idempotency-Key": key or str(uuid4())}
    )


def test_first_store_preparation_is_not_activation_and_activation_is_reviewed(
    store_api: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.production import client as production_client
    from app.site_context import resolve_current_site_context
    from app.stores import business_context

    client, connection, principal = (
        store_api["client"],
        store_api["connection"],
        store_api["principal"],
    )
    connection.execute(sa.text("UPDATE store_activation SET enabled=0 WHERE site_id=1"))
    # A warehouse read failure cannot enable anything or be reported as ready.
    monkeypatch.setattr(
        production_client,
        "production_request",
        lambda *args, **kwargs: {
            "blockers": [],
            "warehouses": [],
            "fba_scopes": [],
            "members": [],
        },
    )
    stores = []
    for code in ("sim-gz", "sim-wh"):
        result = _command(
            client, "POST", "/api/admin/stores", {"code": code, "display_name": code}
        )
        assert result.status_code == 200, result.text
        stores.append(result.json()["store_id"])
    assert client.get("/api/stores").json() == {
        "site_id": 1,
        "configured": False,
        "items": [],
    }
    with Session(bind=connection, join_transaction_mode="create_savepoint") as db:
        site = resolve_current_site_context(db, principal)
        assert business_context(db, site=site, principal=principal) == site
        db.commit()
    assert (
        client.get(
            "/api/stores/current", headers={"X-Store-Id": str(stores[0])}
        ).status_code
        == 409
    )
    incomplete = _command(
        client, "POST", "/api/admin/store-setup/preview", {"assignments": []}
    )
    assert incomplete.status_code == 200, incomplete.text
    assert incomplete.json()["blockers"]
    failed = _command(
        client,
        "POST",
        "/api/admin/store-setup/activate",
        {"assignments": [], "expected_digest": incomplete.json()["digest"]},
    )
    assert failed.status_code == 409
    assert (
        connection.scalar(
            sa.text("SELECT enabled FROM store_activation WHERE site_id=1")
        )
        == 0
    )
    for store in stores:
        for user in connection.scalars(
            sa.text("SELECT id FROM users WHERE status='active'")
        ):
            response = _command(
                client,
                "PUT",
                f"/api/admin/stores/{store}/users/{user}",
                {"enabled": True, "expected_revision": 0},
            )
            assert response.status_code == 200, response.text
    scope = int(
        connection.execute(
            sa.text(
                "INSERT INTO "
                "report_source_scopes(site_id,seller_account_scope_key,seller_account_display_name,marketplace_scope_code,confirmed_by_user_id,confirmed_at)"
                " "
                "VALUES(1,:key,'Synthetic','amazon_us',:actor,UTC_TIMESTAMP(6))"
            ),
            {"key": bytes.fromhex(uuid4().hex * 2), "actor": principal.user_id},
        ).lastrowid
    )
    bound = _command(
        client,
        "POST",
        f"/api/admin/stores/{stores[0]}/report-scope",
        {"report_source_scope_id": scope, "legacy_default": True},
    )
    assert bound.status_code == 200, bound.text
    ready = _command(
        client, "POST", "/api/admin/store-setup/preview", {"assignments": []}
    )
    assert ready.status_code == 200, ready.text
    assert ready.json()["blockers"] == [], ready.json()
    # Fresh source/config changes invalidate the reviewed effect before writing.
    connection.execute(
        sa.text("UPDATE business_stores SET revision=revision+1 WHERE id=:id"),
        {"id": stores[1]},
    )
    assert (
        _command(
            client,
            "POST",
            "/api/admin/store-setup/activate",
            {"assignments": [], "expected_digest": ready.json()["digest"]},
        ).status_code
        == 409
    )
    ready = _command(
        client, "POST", "/api/admin/store-setup/preview", {"assignments": []}
    )
    body = {"assignments": [], "expected_digest": ready.json()["digest"]}
    key = str(uuid4())
    activated = _command(client, "POST", "/api/admin/store-setup/activate", body, key)
    assert activated.status_code == 200, activated.text
    assert (
        _command(client, "POST", "/api/admin/store-setup/activate", body, key).json()
        == activated.json()
    )
    assert client.get("/api/stores").json()["configured"] is True
    assert client.get("/api/stores/current").json()["store_id"] == stores[0]
    assert (
        client.get(
            "/api/stores/current", headers={"X-Store-Id": str(stores[1])}
        ).json()["store_id"]
        == stores[1]
    )


def test_store_commands_replay_revision_and_explicit_access(
    store_api: dict[str, Any],
) -> None:
    client = store_api["client"]
    key = str(uuid4())
    payload = {"code": "guangzhou", "display_name": "广州店"}
    created = _command(client, "POST", "/api/admin/stores", payload, key)
    assert created.status_code == 200, created.text
    assert (
        _command(client, "POST", "/api/admin/stores", payload, key).json()
        == created.json()
    )
    assert (
        _command(
            client,
            "POST",
            "/api/admin/stores",
            {**payload, "display_name": "other"},
            key,
        ).status_code
        == 409
    )
    store = created.json()["store_id"]
    # Even an administrator has no implicit business-store access.
    assert client.get("/api/stores").json()["items"] == []
    assert (
        client.get(
            "/api/stores/current", headers={"X-Store-Id": str(store)}
        ).status_code
        == 403
    )

    access = f"/api/admin/stores/{store}/users/{store_api['principal'].user_id}"
    granted = _command(client, "PUT", access, {"enabled": True, "expected_revision": 0})
    assert granted.status_code == 200, granted.text
    current = client.get("/api/stores/current").json()
    assert current["store_id"] == store
    assert current["report_source_scope_id"] is None
    assert (
        _command(
            client, "PUT", access, {"enabled": False, "expected_revision": 0}
        ).status_code
        == 409
    )
    assert (
        _command(
            client, "PUT", access, {"enabled": False, "expected_revision": 1}
        ).status_code
        == 200
    )
    assert client.get("/api/stores/current").status_code == 403
    assert (
        _command(
            client, "PUT", access, {"enabled": True, "expected_revision": 2}
        ).status_code
        == 200
    )
    renewed = client.get("/api/stores/current").json()
    assert renewed["authorization_stamp"] != current["authorization_stamp"]
    assert (
        _command(
            client,
            "PUT",
            f"/api/admin/stores/{store}",
            {
                "display_name": "广州店",
                "status": "disabled",
                "expected_revision": 1,
            },
        ).status_code
        == 200
    )
    assert client.get("/api/stores/current").status_code == 403


def test_two_stores_require_selection_and_never_initialize_from_other(
    store_api: dict[str, Any],
) -> None:
    client, connection = store_api["client"], store_api["connection"]
    stores = []
    for code in ("guangzhou", "wuhan"):
        result = _command(
            client, "POST", "/api/admin/stores", {"code": code, "display_name": code}
        )
        assert result.status_code == 200, result.text
        store = result.json()["store_id"]
        stores.append(store)
        assert (
            _command(
                client,
                "PUT",
                f"/api/admin/stores/{store}/users/{store_api['principal'].user_id}",
                {"enabled": True, "expected_revision": 0},
            ).status_code
            == 200
        )
    assert client.get("/api/stores/current").status_code == 409
    selected = client.get("/api/stores/current", headers={"X-Store-Id": str(stores[1])})
    assert selected.status_code == 200
    assert selected.json()["code"] == "wuhan"
    # Catalog maintenance remains available before this store has sales reports.
    client.cookies.set("clsen_session", "synthetic-catalog-session")
    categories = client.get(
        "/api/catalog/categories", headers={"X-Store-Id": str(stores[1])}
    )
    assert categories.status_code == 200, categories.text
    assert "categories" in categories.json()
    context = resolve_store_context(
        connection, site_id=1, principal=store_api["principal"], store_id=stores[1]
    )
    with pytest.raises(ApiError) as error:
        require_report_scope(context)
    assert cast(Any, error.value).detail["code"] == "store_reports_uninitialized"
    # A stable naked ID in another selection confers no access.
    assert (
        client.get(
            "/api/stores/current", headers={"X-Store-Id": "999999999"}
        ).status_code
        == 403
    )
    store_api["state"]["principal"] = Principal(
        store_api["principal"].user_id,
        "store-test",
        "Store test",
        frozenset({"viewer"}),
        0,
        b"",
    )
    assert (
        _command(
            client,
            "POST",
            "/api/admin/stores",
            {"code": "forbidden", "display_name": "forbidden"},
        ).status_code
        == 403
    )


@pytest.mark.parametrize("source_before", [True, False])
def test_old_grant_is_pinned_to_legacy_store_and_cannot_fall_back(
    store_api: dict[str, Any],
    source_before: bool,
) -> None:
    client, connection = store_api["client"], store_api["connection"]
    principal = store_api["principal"]
    connection.execute(sa.text("UPDATE store_activation SET enabled=0 WHERE site_id=1"))

    def create_source() -> int:
        identity = connection.execute(
            sa.text("""
            INSERT INTO report_source_scopes(site_id,seller_account_scope_key,
                seller_account_display_name,marketplace_scope_code,confirmed_by_user_id,confirmed_at)
            VALUES(1,:scope_key,'Synthetic seller','amazon_us',:actor,UTC_TIMESTAMP(6))
        """),
            {"scope_key": bytes.fromhex(uuid4().hex * 2), "actor": principal.user_id},
        ).lastrowid
        assert identity is not None
        return int(identity)

    scope = create_source() if source_before else None
    with Session(bind=connection, join_transaction_mode="create_savepoint") as db:
        access = McpAccess(db, principal, 1)
        pending = access.create(user_id=None, days=1, request_id="store-test")
        activated = access.change(
            pending["grant_id"], "activate", 1, request_id="store-test"
        )
        token = activated["access_token"]
        assert token
        db.commit()
    stores = []
    for code in ("guangzhou", "wuhan"):
        result = _command(
            client, "POST", "/api/admin/stores", {"code": code, "display_name": code}
        )
        assert result.status_code == 200, result.text
        store = result.json()["store_id"]
        stores.append(store)
        assert (
            _command(
                client,
                "PUT",
                f"/api/admin/stores/{store}/users/{principal.user_id}",
                {"enabled": True, "expected_revision": 0},
            ).status_code
            == 200
        )
    if not source_before:
        scope = create_source()
    bound = _command(
        client,
        "POST",
        f"/api/admin/stores/{stores[0]}/report-scope",
        {"report_source_scope_id": scope, "legacy_default": True},
    )
    assert bound.status_code == 200, bound.text
    connection.execute(sa.text("UPDATE store_activation SET enabled=1 WHERE site_id=1"))
    with Session(bind=connection, join_transaction_mode="create_savepoint") as db:
        grant = verify_token(db, token)
        assert grant is not None and grant.store_id is None
        if not source_before:
            with pytest.raises(ApiError) as missing_source:
                grant_business_context(db, grant)
            assert missing_source.value.status_code == 403
            return
        selected = grant_business_context(db, grant)
        assert selected.store_id == stores[0]
        assert selected.report_source_scope_id == scope
    revoked = _command(
        client,
        "PUT",
        f"/api/admin/stores/{stores[0]}/users/{principal.user_id}",
        {"enabled": False, "expected_revision": 1},
    )
    assert revoked.status_code == 200
    # Web's only remaining store is Wuhan. The old token must still stop.
    assert client.get("/api/stores/current").json()["store_id"] == stores[1]
    with Session(bind=connection, join_transaction_mode="create_savepoint") as db:
        grant = verify_token(db, token)
        assert grant is not None
        with pytest.raises(ApiError) as error:
            grant_business_context(db, grant)
        assert error.value.status_code == 403


def test_same_date_and_same_file_have_independent_sources_and_recovery(
    store_api: dict[str, Any],
) -> None:
    connection, principal = store_api["connection"], store_api["principal"]
    scopes = []
    now = datetime.now(UTC).replace(tzinfo=None)
    for name in ("guangzhou", "wuhan"):
        identity = connection.execute(
            sa.text("""
            INSERT INTO report_source_scopes(site_id,seller_account_scope_key,
                seller_account_display_name,marketplace_scope_code,confirmed_by_user_id,confirmed_at)
            VALUES(1,:key,:name,'amazon_us',:actor,:now)
        """),
            {
                "key": bytes.fromhex(uuid4().hex * 2),
                "name": name,
                "actor": principal.user_id,
                "now": now,
            },
        ).lastrowid
        assert identity is not None
        scopes.append(int(identity))
    digest = uuid4().hex * 2
    raw = connection.execute(
        sa.text("""
        INSERT INTO raw_files(sha256,storage_key,original_filename,media_type,
            size_bytes,uploaded_by_user_id,uploaded_at)
        VALUES(:digest,:key,'content-addressed.csv','text/csv',7,:actor,:now)
    """),
        {
            "digest": bytes.fromhex(digest),
            "key": f"sha256/{digest[:2]}/{digest}",
            "actor": principal.user_id,
            "now": now,
        },
    ).lastrowid
    assert raw is not None
    batches, datasets = [], []
    for scope, name in zip(scopes, ("guangzhou", "wuhan"), strict=True):
        command_input = ImportCommand(
            original_filename=name + ".csv",
            media_type="text/csv",
            created_by_user_id=principal.user_id,
            site_config_version_id=1,
            report_date=date(2026, 9, 1),
            report_source_scope_id=scope,
        )
        batch, created = MySqlIngestRepository._find_or_create_batch(
            connection,
            raw_file_id=int(raw),
            command=command_input,
            created_at=now,
        )
        assert created
        assert MySqlIngestRepository._find_or_create_batch(
            connection,
            raw_file_id=int(raw),
            command=command_input,
            created_at=now,
        ) == (batch, False)
        batches.append(batch)
        repository = MySqlDatasetRepository(
            connection.engine, site_id=1, report_source_scope_id=scope
        )
        dataset, created = repository._lock_or_create_dataset(
            connection,
            site_id=1,
            report_source_scope_id=scope,
            report_date=date(2026, 9, 1),
            report_type="business_report",
            occurred_at=now,
        )
        assert created and dataset.report_source_scope_id == scope
        assert (
            repository._lock_or_create_dataset(
                connection,
                site_id=1,
                report_source_scope_id=scope,
                report_date=date(2026, 9, 1),
                report_type="business_report",
                occurred_at=now,
            )[1]
            is False
        )
        datasets.append(dataset.dataset_id)
        lease = uuid4()
        connection.execute(
            sa.text("""
            INSERT INTO file_ingest_leases(
                lease_token,temporary_path,created_by_user_id,
                status,expires_at,completed_at,raw_file_id,completed_batch_id)
            VALUES(:lease,:path,:actor,'completed',:now,:now,:raw,:batch)
        """),
            {
                "lease": lease.bytes,
                "path": ".ingest/" + lease.hex,
                "actor": principal.user_id,
                "now": now,
                "raw": raw,
                "batch": batch,
            },
        )
        recovered = MySqlIngestRepository._completed_import(connection, lease)
        assert recovered is not None and recovered.batch_id == batch
    assert len(set(batches)) == 2 and len(set(datasets)) == 2
    rows = (
        connection.execute(
            sa.text("""
        SELECT source_original_filename FROM import_batches
        WHERE raw_file_id=:raw ORDER BY id
    """),
            {"raw": raw},
        )
        .scalars()
        .all()
    )
    assert rows == ["guangzhou.csv", "wuhan.csv"]
    guangzhou = MySqlDatasetRepository(
        connection.engine, site_id=1, report_source_scope_id=scopes[0]
    )
    with pytest.raises(DatasetPermissionDenied):
        guangzhou._dataset_by_id(connection, dataset_id=datasets[1], lock=False)
    with pytest.raises(sa.exc.DBAPIError) as immutable:
        connection.execute(
            sa.text(
                "UPDATE import_batches SET report_source_scope_id=:scope "
                "WHERE id=:batch"
            ),
            {"scope": scopes[1], "batch": batches[0]},
        )
    assert immutable.value.orig is not None
    assert immutable.value.orig.args[0] == 1644
    client = store_api["client"]
    store_ids, version_ids = [], []
    for index, name in enumerate(("guangzhou", "wuhan")):
        created = _command(
            client, "POST", "/api/admin/stores", {"code": name, "display_name": name}
        )
        assert created.status_code == 200, created.text
        store = created.json()["store_id"]
        store_ids.append(store)
        granted = _command(
            client,
            "PUT",
            f"/api/admin/stores/{store}/users/{principal.user_id}",
            {"enabled": True, "expected_revision": 0},
        )
        assert granted.status_code == 200, granted.text
        bound = _command(
            client,
            "POST",
            f"/api/admin/stores/{store}/report-scope",
            {"report_source_scope_id": scopes[index], "legacy_default": False},
        )
        assert bound.status_code == 200, bound.text
        if index == 0:
            defaulted = _command(
                client,
                "POST",
                f"/api/admin/stores/{store}/report-scope",
                {"report_source_scope_id": scopes[index], "legacy_default": True},
            )
            assert defaulted.status_code == 200, defaulted.text
        version = connection.execute(
            sa.text("""
            INSERT INTO dataset_versions(dataset_id,report_type,version_no,
                status,ruleset_version,created_by)
            VALUES(:dataset,'business_report',1,'draft','business_report_v1',:actor)
        """),
            {"dataset": datasets[index], "actor": principal.user_id},
        ).lastrowid
        assert version is not None
        version_ids.append(int(version))
        connection.execute(
            sa.text("""
            INSERT INTO dataset_drafts(dataset_id,version_id,version_status,pointed_at)
            VALUES(:dataset,:version,'draft',:now)
        """),
            {"dataset": datasets[index], "version": version, "now": now},
        )
    for index, store in enumerate(store_ids):
        headers = {"X-Store-Id": str(store)}
        calendar = client.get(
            "/api/data-calendar?from=2026-09-01&to=2026-09-01", headers=headers
        )
        assert calendar.status_code == 200, calendar.text
        assert [row["dataset_id"] for row in calendar.json()] == [datasets[index]]
        native = client.get(
            f"/api/data-calendar?from=2026-09-01&to=2026-09-01&store_id={store}"
        )
        assert native.status_code == 200, native.text
        assert [row["dataset_id"] for row in native.json()] == [datasets[index]]
        conflict = client.get(
            "/api/data-calendar?from=2026-09-01&to=2026-09-01"
            f"&store_id={store_ids[1 - index]}",
            headers=headers,
        )
        assert conflict.status_code == 422, conflict.text
        platform_scope = client.get(
            "/api/catalog/styles?contract_version=2"
            f"&report_source_scope_id={scopes[1 - index]}",
            headers={**headers, "Cookie": "clsen_session=synthetic-overridden-session"},
        )
        assert platform_scope.status_code == 403, platform_scope.text
        history = client.get(
            "/api/versions?report_date=2026-09-01&report_type=business_report",
            headers=headers,
        )
        assert history.status_code == 200, history.text
        assert [row["version_id"] for row in history.json()] == [version_ids[index]]
        assert (
            client.get(f"/api/drafts/{version_ids[index]}", headers=headers).status_code
            == 200
        )
        assert (
            client.get(
                f"/api/drafts/{version_ids[1 - index]}", headers=headers
            ).status_code
            == 403
        )
        # Deny the other source before any attempt to open a content object.
        denied = client.get(
            f"/api/imports/{batches[1 - index]}/raw-file", headers=headers
        )
        assert denied.status_code == 403, denied.text

    # Keep repository transactions inside the task-owned fixture transaction.
    @contextmanager
    def nested_transaction() -> Iterator[Any]:
        with connection.begin_nested():
            yield connection

    engine = MagicMock(spec=Engine)
    engine.connect.side_effect = lambda: nullcontext(connection)
    engine.begin.side_effect = nested_transaction
    client.app.dependency_overrides[get_database_engine] = lambda: engine
    runs = []
    for index, store in enumerate(store_ids):
        response = client.post(
            "/api/imports/batch-reviews/preflight",
            json={"batch_ids": [batches[index]]},
            headers={"X-Store-Id": str(store), "Idempotency-Key": str(uuid4())},
        )
        assert response.status_code == 201, response.text
        runs.append(response.json()["id"])
        assert response.json()["items"][0]["filename"] == (
            "guangzhou.csv" if index == 0 else "wuhan.csv"
        )
    for index, store in enumerate(store_ids):
        headers = {"X-Store-Id": str(store)}
        own = client.get(f"/api/imports/batch-reviews/{runs[index]}", headers=headers)
        assert own.status_code == 200, own.text
        denied = client.get(
            f"/api/imports/batch-reviews/{runs[1 - index]}", headers=headers
        )
        assert denied.status_code == 403, denied.text
        listing = client.get("/api/imports/batch-reviews", headers=headers)
        assert listing.status_code == 200, listing.text
        assert [row["id"] for row in listing.json()["items"]] == [runs[index]]
        mixed = client.post(
            "/api/imports/batch-reviews/preflight",
            json={"batch_ids": batches},
            headers={**headers, "Idempotency-Key": str(uuid4())},
        )
        assert mixed.status_code == 404, mixed.text


def test_multi_store_grant_freezes_sources_and_rechecks_membership(
    store_api: dict[str, Any],
) -> None:
    client, connection = store_api["client"], store_api["connection"]
    principal = store_api["principal"]
    stores, scopes = [], []
    for name in ("guangzhou", "wuhan", "third"):
        scope = connection.execute(
            sa.text("""
            INSERT INTO report_source_scopes(site_id,seller_account_scope_key,
                seller_account_display_name,marketplace_scope_code,
                confirmed_by_user_id,confirmed_at)
            VALUES(1,:key,:name,'amazon_us',:actor,UTC_TIMESTAMP(6))
        """),
            {
                "key": uuid4().bytes + uuid4().bytes,
                "name": name,
                "actor": principal.user_id,
            },
        ).lastrowid
        scopes.append(scope)
        created = _command(
            client, "POST", "/api/admin/stores", {"code": name, "display_name": name}
        )
        assert created.status_code == 200, created.text
        store = created.json()["store_id"]
        stores.append(store)
        assert (
            _command(
                client,
                "PUT",
                f"/api/admin/stores/{store}/users/{principal.user_id}",
                {"enabled": True, "expected_revision": 0},
            ).status_code
            == 200
        )
        bound = _command(
            client,
            "POST",
            f"/api/admin/stores/{store}/report-scope",
            {"report_source_scope_id": scope, "legacy_default": name == "guangzhou"},
        )
        assert bound.status_code == 200, bound.text
    with Session(bind=connection, join_transaction_mode="create_savepoint") as db:
        access = McpAccess(db, principal, 1)
        with pytest.raises(ApiError) as required:
            access.create(
                user_id=None, days=1, request_id="synthetic", store_ids=stores[:2]
            )
        assert required.value.status_code == 422
        pending = access.create(
            user_id=None,
            days=1,
            request_id="synthetic",
            store_id=stores[0],
            store_ids=stores[:2],
        )
        assert pending["allowed_store_ids"] == stores[:2]
        active = access.change(
            pending["grant_id"], "activate", 1, request_id="synthetic"
        )
        token = active["access_token"]
        grant = verify_token(db, token)
        assert grant is not None
        assert grant_business_context(db, grant).store_id == stores[0]
        for store, scope in zip(stores[:2], scopes[:2], strict=True):
            context = grant_business_context(db, grant, store)
            assert context.store_id == store and context.report_source_scope_id == scope
        with pytest.raises(ApiError) as outside:
            grant_business_context(db, grant, stores[2])
        assert outside.value.status_code == 403
        rotated = access.change(
            pending["grant_id"], "rotate", 2, request_id="synthetic"
        )
        assert verify_token(db, token) is None
        new_grant = verify_token(db, rotated["access_token"])
        assert (
            new_grant is not None and new_grant.store_bindings == grant.store_bindings
        )
        db.commit()
    # Revoking the default store does not authorize fallback or remove another
    # explicitly frozen store; each tool selection is independently rechecked.
    removed = _command(
        client,
        "PUT",
        f"/api/admin/stores/{stores[0]}/users/{principal.user_id}",
        {"enabled": False, "expected_revision": 1},
    )
    assert removed.status_code == 200, removed.text
    with Session(bind=connection, join_transaction_mode="create_savepoint") as db:
        with pytest.raises(ApiError) as revoked:
            grant_business_context(db, new_grant)
        assert revoked.value.status_code == 403
        assert grant_business_context(db, new_grant, stores[1]).store_id == stores[1]
        db.execute(
            sa.text(
                "UPDATE business_stores SET status='disabled',"
                "revision=revision+1 WHERE id=:id"
            ),
            {"id": stores[1]},
        )
        with pytest.raises(ApiError) as disabled:
            grant_business_context(db, new_grant, stores[1])
        assert disabled.value.status_code == 403


def test_catalog_source_resources_and_lists_stay_in_selected_store(
    store_api: dict[str, Any],
    tmp_path: Path,
) -> None:
    from dataclasses import replace

    from app.catalog.production_sources import _create_export
    from app.catalog.resource_access import require_export_access
    from app.site_context import resolve_current_site_context

    client, db, principal = (
        store_api["client"],
        store_api["connection"],
        store_api["principal"],
    )
    engine = MagicMock(spec=Engine)
    engine.connect.side_effect = lambda: nullcontext(db)
    client.app.dependency_overrides[get_database_engine] = lambda: engine
    stores, scopes, imports, exports = [], [], [], []
    for index, name in enumerate(("guangzhou", "wuhan")):
        scope = db.execute(
            sa.text("""
            INSERT INTO report_source_scopes(site_id,seller_account_scope_key,
                seller_account_display_name,marketplace_scope_code,
                confirmed_by_user_id,confirmed_at)
            VALUES(1,:key,:name,'amazon_us',:actor,UTC_TIMESTAMP(6))
        """),
            {
                "key": uuid4().bytes + uuid4().bytes,
                "name": name,
                "actor": principal.user_id,
            },
        ).lastrowid
        scopes.append(int(scope))
        created = _command(
            client, "POST", "/api/admin/stores", {"code": name, "display_name": name}
        )
        assert created.status_code == 200, created.text
        store = created.json()["store_id"]
        stores.append(store)
        assert (
            _command(
                client,
                "PUT",
                f"/api/admin/stores/{store}/users/{principal.user_id}",
                {"enabled": True, "expected_revision": 0},
            ).status_code
            == 200
        )
        assert (
            _command(
                client,
                "POST",
                f"/api/admin/stores/{store}/report-scope",
                {"report_source_scope_id": scope, "legacy_default": index == 0},
            ).status_code
            == 200
        )
        export = _create_export(
            db,
            site_id=1,
            actor_id=principal.user_id,
            token=uuid4(),
            source={
                "business_store_id": store,
                "report_source_scope_id": int(scope),
                "source_name": name,
                "bindings": {"Synthetic sheet": int(scope)},
                "rows": [],
            },
            base=None,
            revision=0,
            observations=[],
        )
        exports.append(export)
        imported = db.execute(
            sa.text("""
            INSERT INTO catalog_imports(site_id,operation_token,source_kind,
                owner_user_id,export_id,normalization_manifest_id,status,
                workflow_revision,parse_attempt_revision)
            VALUES(1,:token,'production',:actor,:export,
                'catalog_identity_v1','needs_attention',0,0)
        """),
            {"token": uuid4().bytes, "actor": principal.user_id, "export": export},
        ).lastrowid
        imports.append(int(imported))
    from app.manual_tables.models import batches as manual_batches
    from app.manual_tables.service import ManualTables

    manual_ids = []
    timestamp = datetime.now(UTC).replace(tzinfo=None)
    for store in stores:
        manual_id = str(uuid4())
        manual_ids.append(manual_id)
        db.execute(
            manual_batches.insert().values(
                id=manual_id,
                site_id=1,
                store_id=store,
                owner_id=principal.user_id,
                kind="inventory",
                filename="synthetic-same-file.xlsx",
                source_digest="a" * 64,
                storage_key="synthetic/no-file-read",
                size_bytes=7,
                revision=0,
                options_json={},
                result_json={},
                target_json=None,
                created_at=timestamp,
                updated_at=timestamp,
            )
        )
    assert (
        db.scalar(
            sa.text(
                "SELECT COUNT(*) FROM manual_table_batches WHERE source_digest=:digest"
            ),
            {"digest": "a" * 64},
        )
        == 2
    )
    for index, store in enumerate(stores):
        site = resolve_current_site_context(db, principal)
        selected = replace(site, store_id=store, report_source_scope_id=scopes[index])
        manual = ManualTables(
            engine,
            Settings(manual_tables_enabled=True, manual_tables_root=str(tmp_path)),
            selected,
        )
        assert manual.get(manual_ids[index])["source_digest"] == "a" * 64
        with pytest.raises(ApiError) as denied_manual:
            manual.get(manual_ids[1 - index])
        assert denied_manual.value.status_code == 404
        headers = {
            "X-Store-Id": str(store),
            "Cookie": "clsen_session=synthetic-session",
        }
        listed = client.get("/api/catalog/imports", headers=headers)
        assert listed.status_code == 200, listed.text
        assert [item["import_id"] for item in listed.json()["items"]] == [
            imports[index]
        ]
        for suffix in ("", "/rows/styles", "/file"):
            denied = client.get(
                f"/api/catalog/imports/{imports[1 - index]}{suffix}", headers=headers
            )
            assert denied.status_code == 403, denied.text
        for suffix in ("", "/file"):
            denied = client.get(
                f"/api/catalog/exports/{exports[1 - index]}{suffix}", headers=headers
            )
            assert denied.status_code == 403, denied.text
        evidence = client.get(
            f"/api/catalog/evidence?import_id={imports[1 - index]}", headers=headers
        )
        assert evidence.status_code == 403, evidence.text
        site = resolve_current_site_context(db, principal)
        context = replace(site, store_id=store, report_source_scope_id=scopes[index])
        require_export_access(db, context, exports[index])
        with pytest.raises(ApiError) as forbidden:
            require_export_access(db, context, exports[1 - index])
        assert forbidden.value.status_code == 403

    # A queued export/parse actor is rechecked independently of a web selection.
    from app.catalog.resource_access import require_actor_export_access

    for export in exports:
        require_actor_export_access(
            db, site_id=1, actor_id=principal.user_id, export_id=export
        )
    db.execute(
        sa.text(
            "UPDATE store_user_access SET enabled=0,revision=revision+1 "
            "WHERE site_id=1 AND store_id=:store AND user_id=:actor"
        ),
        {"store": stores[0], "actor": principal.user_id},
    )
    with pytest.raises(ApiError) as queued_denied:
        require_actor_export_access(
            db, site_id=1, actor_id=principal.user_id, export_id=exports[0]
        )
    assert queued_denied.value.status_code == 403
    require_actor_export_access(
        db, site_id=1, actor_id=principal.user_id, export_id=exports[1]
    )


def test_inventory_review_ids_and_source_dedup_do_not_cross_stores(
    store_api: dict[str, Any],
) -> None:
    from dataclasses import replace

    from app.production import inventory_review as ir
    from app.site_context import resolve_current_site_context
    from app.stores import business_context
    from sqlalchemy.exc import DBAPIError

    client, db = store_api["client"], store_api["connection"]
    principal = store_api["principal"]
    stores = []
    identifiers = [uuid4(), uuid4(), uuid4()]
    for name in ("guangzhou", "wuhan"):
        result = _command(
            client, "POST", "/api/admin/stores", {"code": name, "display_name": name}
        )
        assert result.status_code == 200
        store = result.json()["store_id"]
        stores.append(store)
        assert (
            _command(
                client,
                "PUT",
                f"/api/admin/stores/{store}/users/{principal.user_id}",
                {"enabled": True, "expected_revision": 0},
            ).status_code
            == 200
        )
    base = resolve_current_site_context(db, principal)
    contexts = [
        business_context(db, site=base, principal=principal, store_id=store)
        for store in stores
    ]
    for index, identity in enumerate(identifiers):
        db.execute(
            ir.reviews.insert().values(
                review_id=identity.bytes,
                site_id=1,
                store_id=stores[index] if index < 2 else None,
                source_identity="a" * 64 if index < 2 else "b" * 64,
                source_digest="c" * 64,
                source_manifest_digest="d" * 64,
                source_format="xlsx",
                source_name="synthetic.xlsx",
                parser_version=ir.PARSER,
                policy_version=ir.POLICY,
                source_snapshot_json={"synthetic_source": index},
                revision=0,
                created_by=principal.user_id,
                updated_by=principal.user_id,
                created_at=datetime.now(UTC).replace(tzinfo=None),
                updated_at=datetime.now(UTC).replace(tzinfo=None),
            )
        )
    for index, context in enumerate(contexts):
        assert ir.source_review_id(db, context, "a" * 64) == identifiers[index].bytes
        assert (
            ir.header_for(db, context, identifiers[index])["store_id"] == stores[index]
        )
        for denied in (identifiers[1 - index], identifiers[2]):
            with pytest.raises(ApiError) as error:
                ir.header_for(db, context, denied)
            assert error.value.status_code == 404
    assert (
        ir.header_for(db, replace(contexts[0], is_legacy_store=True), identifiers[2])[
            "store_id"
        ]
        is None
    )
    with db.begin_nested(), pytest.raises(DBAPIError):
        db.execute(
            sa.update(ir.reviews)
            .where(ir.reviews.c.review_id == identifiers[0].bytes)
            .values(store_id=stores[1])
        )


def test_source_confirmation_initializes_one_dedup_pointer_per_store(
    store_api: dict[str, Any],
) -> None:
    client, connection = store_api["client"], store_api["connection"]
    principal = store_api["principal"]
    engine = MagicMock(spec=Engine)
    engine.connect.side_effect = lambda: nullcontext(connection)

    @contextmanager
    def nested_transaction() -> Iterator[Any]:
        with connection.begin_nested():
            yield connection

    engine.begin.side_effect = nested_transaction
    client.app.dependency_overrides[get_database_engine] = lambda: engine
    scopes = []
    for name in ("guangzhou", "wuhan"):
        created = _command(
            client, "POST", "/api/admin/stores", {"code": name, "display_name": name}
        )
        assert created.status_code == 200, created.text
        store = created.json()["store_id"]
        assert (
            _command(
                client,
                "PUT",
                f"/api/admin/stores/{store}/users/{principal.user_id}",
                {"enabled": True, "expected_revision": 0},
            ).status_code
            == 200
        )
        headers = {"X-Store-Id": str(store), "Cookie": "clsen_session=synthetic"}
        current = client.get("/api/catalog/source-scope", headers=headers)
        assert current.status_code == 200, current.text
        key = str(uuid4())
        response = client.post(
            "/api/catalog/source-scope/confirm",
            headers=headers | {"Idempotency-Key": key},
            json={
                "operation_token": key,
                "expected_site_config_revision": current.json()["site_config_revision"],
                "seller_account_scope_key": "SIM-" + name,
                "seller_account_display_name": name,
                "marketplace_scope_code": "amazon_us",
                "reason": "SIM source confirmation",
            },
        )
        assert response.status_code == 200, response.text
        scopes.append(response.json()["report_source_scope_id"])
    assert len(set(scopes)) == 2
    pointers = connection.execute(
        sa.text(
            "SELECT report_source_scope_id,dedup_publication_revision,"
            "current_snapshot_id "
            "FROM return_dedup_publications WHERE site_id=1 "
            "ORDER BY report_source_scope_id"
        )
    ).all()
    assert pointers == [(scope, 0, None) for scope in sorted(scopes)]


def test_activation_exclusive_lock_waits_for_a_legacy_business_reader(
    mysql_engine: Engine,
) -> None:
    from concurrent.futures import ThreadPoolExecutor, TimeoutError
    from threading import Event

    runtime_url = os.environ.get("APP_TEST_RUNTIME_DATABASE_URL")
    assert runtime_url
    runtime = create_database_engine(DatabaseSettings.from_url(runtime_url))
    assert runtime.url.database == mysql_engine.url.database
    started = Event()
    try:
        with runtime.connect() as reader:
            transaction = reader.begin()
            before = (
                reader.execute(
                    sa.text(
                        "SELECT enabled,revision FROM store_activation "
                        "WHERE site_id=1 FOR SHARE"
                    )
                )
                .mappings()
                .one()
            )

            def activate() -> None:
                with runtime.begin() as writer:
                    started.set()
                    writer.execute(
                        sa.text(
                            "SELECT revision FROM store_activation "
                            "WHERE site_id=1 FOR UPDATE"
                        )
                    )
                    writer.execute(
                        sa.text(
                            "UPDATE store_activation SET enabled=1,revision=revision+1 "
                            "WHERE site_id=1"
                        )
                    )

            with ThreadPoolExecutor(max_workers=1) as pool:
                future = pool.submit(activate)
                assert started.wait(timeout=2)
                try:
                    with pytest.raises(TimeoutError):
                        future.result(timeout=0.2)
                finally:
                    transaction.commit()
                future.result(timeout=3)
        with runtime.begin() as connection:
            from app.catalog.ownership import require_sku_ownership

            with pytest.raises(ApiError) as stale:
                require_sku_ownership(connection, 1, 1, None)
            assert cast(Any, stale.value.detail)["code"] == "store_selection_required"
            connection.execute(
                sa.text(
                    "UPDATE store_activation SET enabled=:enabled,revision=:revision "
                    "WHERE site_id=1"
                ),
                dict(before),
            )
    finally:
        runtime.dispose()
