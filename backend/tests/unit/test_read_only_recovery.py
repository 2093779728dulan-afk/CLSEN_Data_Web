from unittest.mock import Mock

import pytest
from app.config import Settings
from app.deployment.entrypoint import DeploymentConfigurationError, main
from app.main import create_app
from fastapi.testclient import TestClient


@pytest.mark.parametrize(
    "method,path",
    [
        ("POST", "/api/production/inventory/fba-batch-confirm"),
        ("POST", "/api/production/fba/daily/negative-enable"),
        ("POST", "/api/production/fba/daily/sync"),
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
