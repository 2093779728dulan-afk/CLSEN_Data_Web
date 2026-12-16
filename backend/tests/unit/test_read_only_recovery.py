from unittest.mock import Mock

import pytest
import sqlalchemy as sa
from app.config import Settings
from app.deployment.entrypoint import DeploymentConfigurationError, main
from app.main import create_app
from app.maintenance.schema_compatibility import (
    SchemaCompatibilityFailure,
    assert_schema_compatible,
    schema_event,
)
from fastapi.testclient import TestClient


@pytest.mark.parametrize(
    "mode,revision,accepted",
    [
        ("true", "0039", True),
        ("true", "0037", False),
        ("true", "0040", False),
        ("false", "0039", False),
        ("false", "0037", True),
    ],
)
def test_only_declared_reader_schema_is_accepted(
    monkeypatch: pytest.MonkeyPatch, mode: str, revision: str, accepted: bool
) -> None:
    monkeypatch.setenv("APP_RECOVERY_READ_ONLY", mode)
    engine = sa.create_engine("sqlite://")
    with engine.begin() as connection:
        connection.exec_driver_sql("CREATE TABLE alembic_version(version_num TEXT)")
        connection.execute(
            sa.text("INSERT INTO alembic_version VALUES(:revision)"),
            {"revision": revision},
        )
    try:
        if accepted:
            assert_schema_compatible(engine, database_identity="disposable")
            assert schema_event(None, component="api")["actual_revision"] == revision
        else:
            with pytest.raises(SchemaCompatibilityFailure):
                assert_schema_compatible(engine, database_identity="disposable")
    finally:
        engine.dispose()


@pytest.mark.parametrize(
    "method,path",
    [
        ("POST", "/api/production/inventory/fba-batch-confirm"),
        ("POST", "/api/production/inventory/fba-receiving-confirm"),
        ("POST", "/api/catalog/imports"),
        ("POST", "/api/recovery-probe"),
        ("PUT", "/api/recovery-probe"),
        ("PATCH", "/api/recovery-probe"),
        ("DELETE", "/api/recovery-probe"),
    ],
)
def test_mutations_never_reach_handlers(
    monkeypatch: pytest.MonkeyPatch, method: str, path: str
) -> None:
    monkeypatch.setenv("APP_RECOVERY_READ_ONLY", "true")
    app = create_app(Settings(environment="test", log_level="CRITICAL"))
    called = Mock()
    app.add_api_route(path, called, methods=[method])
    with TestClient(app) as client:
        response = client.request(method, path, json={})
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "recovery_read_only"
        assert response.headers["X-CLSEN-Recovery"] == "read-only"
        assert response.headers["X-Request-ID"]
        assert client.get("/api/health/live").status_code == 200
    called.assert_not_called()


@pytest.mark.parametrize(
    "command",
    [
        "worker",
        "migrate",
        "sync-test-grants",
        "reset-test-database",
        "admin",
        "maintenance",
        "restore-verify",
    ],
)
def test_recovery_writer_roles_refuse_before_secrets_or_connections(
    monkeypatch: pytest.MonkeyPatch, command: str
) -> None:
    monkeypatch.setenv("APP_RECOVERY_READ_ONLY", "true")
    with pytest.raises(DeploymentConfigurationError, match="permits only the API"):
        main([command])
