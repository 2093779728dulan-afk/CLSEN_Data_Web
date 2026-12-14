"""Explicit account-bound reading budgets; no facts or credentials are retained."""

import secrets
from collections import OrderedDict
from dataclasses import dataclass
from time import monotonic
from typing import Any

from app.analytics_mcp.client import ReadError

CALL_LIMIT = 12
BYTE_LIMIT = 262_144
RESPONSE_LIMIT = 131_072
LIFETIME_SECONDS = 300


@dataclass
class ReadBudget:
    actor: str
    expires: float
    calls: int = 0
    response_bytes: int = 0
    exhausted: bool = False


class ReadBudgets:
    def __init__(self) -> None:
        self.reads: OrderedDict[str, ReadBudget] = OrderedDict()

    def reserve(self, reference: str | None, actor: str, *, start: bool) -> str:
        now = monotonic()
        if start:
            if reference is not None:
                raise ReadError("invalid_request")
            reference = secrets.token_hex(16)
            self.reads[reference] = ReadBudget(
                actor=actor, expires=now + LIFETIME_SECONDS
            )
            if len(self.reads) > 256:
                self.reads.popitem(last=False)
        value = self.reads.get(reference or "")
        if value is None or value.expires <= now:
            raise ReadError("read_budget_expired")
        if value.actor != actor:
            raise ReadError("scope_mismatch")
        if (
            value.exhausted
            or value.calls >= CALL_LIMIT
            or value.response_bytes >= BYTE_LIMIT
        ):
            raise ReadError("read_budget_exhausted")
        # Count attempts before awaiting upstream; concurrent calls cannot reuse a slot.
        value.calls += 1
        assert reference is not None
        return reference

    def consume(self, reference: str, response_bytes: int) -> dict[str, Any]:
        value = self.reads.get(reference)
        if value is None or value.expires <= monotonic():
            raise ReadError("read_budget_expired")
        if (
            value.exhausted
            or response_bytes > RESPONSE_LIMIT
            or value.response_bytes + response_bytes > BYTE_LIMIT
        ):
            value.exhausted = True
            raise ReadError("read_budget_exhausted")
        value.response_bytes += response_bytes
        return {
            "reference": reference,
            "calls_used": value.calls,
            "call_limit": CALL_LIMIT,
            "response_bytes_used": value.response_bytes,
            "response_byte_limit": BYTE_LIMIT,
            "single_response_byte_limit": RESPONSE_LIMIT,
            "expires_in_seconds": max(0, int(value.expires - monotonic())),
        }
