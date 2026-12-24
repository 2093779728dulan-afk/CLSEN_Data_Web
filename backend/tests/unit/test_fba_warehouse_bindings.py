from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from app.api import production
from app.api.errors import ApiError


@pytest.mark.parametrize("roles", [frozenset({"viewer"}), frozenset({"data_manager"})])
def test_fba_binding_management_requires_admin(roles: frozenset[str]) -> None:
    context = MagicMock(principal_roles=roles)
    with pytest.raises(ApiError) as read:
        production.fba_warehouse_bindings(MagicMock(), context)
    assert read.value.status_code == 403
    with pytest.raises(ApiError) as write:
        production.bind_fba_warehouse(7, {}, MagicMock(), context, MagicMock(), uuid4())
    assert write.value.status_code == 403


def test_binding_command_does_not_forward_user_supplied_store_or_source(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    context = MagicMock(principal_roles=frozenset({"admin"}))
    key = uuid4()
    forwarded = MagicMock(return_value={"id": "7"})
    monkeypatch.setattr(production, "production_request", forwarded)
    monkeypatch.setattr(production, "_operation_actor", lambda *args: "synthetic admin")
    production.bind_fba_warehouse(
        7,
        {
            "operation_token": str(key),
            "expected_revision": "1",
            "reason": "confirmed source",
            "store_id": 2,
            "report_source_scope_id": 2,
        },
        MagicMock(),
        context,
        MagicMock(),
        key,
    )
    assert forwarded.call_args.args[1] is context
    assert forwarded.call_args.kwargs["body"] == {
        "operation_token": str(key),
        "expected_revision": "1",
        "reason": "confirmed source",
        "_actor_name": "synthetic admin",
    }
