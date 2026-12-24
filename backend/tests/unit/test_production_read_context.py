"""Production reads release authentication's connection and row lock first."""

from contextlib import AbstractContextManager
from typing import Self, cast

import pytest
from app.api import dependencies as deps
from app.auth.sessions import Principal, SessionService
from app.db.session import SessionFactory
from app.site_context import CurrentSiteContext
from fastapi import FastAPI
from fastapi.testclient import TestClient


@pytest.mark.parametrize(
    "valid,commit_fails", [(True, False), (False, False), (True, True)]
)
def test_authentication_finishes_before_downstream_read(
    monkeypatch: pytest.MonkeyPatch, valid: bool, commit_fails: bool
) -> None:
    events: list[str] = []
    principal = Principal(1, "fixture", "Fixture", frozenset({"viewer"}), 1, b"hash")
    context = CurrentSiteContext(
        1, principal.roles, 2, "QA", "QA", 1, 1, "UTC", "UTC", "USD"
    )

    class OwnedSession(AbstractContextManager["OwnedSession"]):
        def __enter__(self) -> Self:
            events.append("acquire")
            return self

        def __exit__(self, *args: object) -> None:
            events.append("release")

        def commit(self) -> None:
            events.append("commit")
            if commit_fails:
                raise RuntimeError("fixture commit failure")

        def rollback(self) -> None:
            events.append("rollback")

    class ProofService:
        def get_principal(
            self, session: object, *, session_token: str
        ) -> Principal | None:
            assert session_token == "fixture-session"
            events.append("proof-and-last-seen")
            return principal if valid else None

    def resolve(session: object, actual: Principal) -> CurrentSiteContext:
        assert actual == principal
        events.append("site")
        return context

    monkeypatch.setattr(deps, "resolve_current_site_context", resolve)

    def resolve_business(
        session: object,
        *,
        site: CurrentSiteContext,
        principal: Principal,
        store_id: int | None,
    ) -> CurrentSiteContext:
        assert site == context and principal.user_id == context.principal_user_id
        assert store_id is None
        events.append("store")
        return site

    monkeypatch.setattr(deps, "business_context", resolve_business)
    app = FastAPI()
    app.dependency_overrides[deps.get_session_factory] = lambda: cast(
        SessionFactory, OwnedSession
    )
    app.dependency_overrides[deps.get_session_service] = lambda: cast(
        SessionService, ProofService()
    )

    @app.get("/read")
    def read(actual: deps.ProductionReadContext) -> dict[str, int]:
        assert actual == context
        assert events[-2:] == ["commit", "release"]
        events.append("downstream")
        return {"site_id": actual.site_id}

    with TestClient(app, raise_server_exceptions=False) as client:
        missing = client.get("/read")
        assert missing.status_code == 401
        assert not events
        client.cookies.set("clsen_session", "fixture-session")
        response = client.get("/read")
    assert response.status_code == (401 if not valid else 500 if commit_fails else 200)
    assert ("downstream" in events) == (valid and not commit_fails)
    if not valid or commit_fails:
        assert events[-2:] == ["rollback", "release"]
