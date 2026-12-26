"""Knowledge project's account-bound grants, adapted to existing MySQL accounts.

Reference: CLSEN_Rag clsen_rag/dossier/mcp_access.py. The official SDK remains
responsible for MCP authentication middleware and transport. These are business
grants, not a second account/password/session system.
"""

import hashlib
import json
import secrets
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from urllib.parse import urlsplit
from uuid import uuid4

import sqlalchemy as sa
from sqlalchemy.orm import Session

from app.api.errors import ApiError
from app.auth.sessions import Principal, SessionService
from app.report_scope import validated_report_scope
from app.site_context import CurrentSiteContext, resolve_current_site_context
from app.stores import business_context

READ_SCOPE = "sales:read"


def utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def endpoint_url(value: str | None, *, allow_loopback: bool) -> str | None:
    if value is None:
        return None
    parsed = urlsplit(value)
    local = (
        allow_loopback
        and parsed.scheme == "http"
        and parsed.hostname in {"localhost", "127.0.0.1", "::1"}
    )
    if (
        not value.isascii()
        or any(c.isspace() for c in value)
        or not parsed.hostname
        or not (parsed.scheme == "https" or local)
        or parsed.username
        or parsed.password
        or parsed.path != "/mcp"
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError("invalid_analytics_mcp_url")
    _ = parsed.port
    return value


def account_stamp(row: Any) -> bytes:
    # Login timestamps are not security revisions. Password/status/roles are.
    return hashlib.sha256(
        json.dumps(
            {
                "password_hash": row["password_hash"],
                "status": row["user_status"],
                "roles": sorted(filter(None, str(row["role_codes"] or "").split(","))),
            },
            sort_keys=True,
            separators=(",", ":"),
        ).encode()
    ).digest()


_GRANTS = """SELECT g.*,u.username_normalized AS username,u.display_name,
    u.password_hash,u.status AS user_status,
    (SELECT GROUP_CONCAT(r.code ORDER BY r.code SEPARATOR ',')
             FROM user_roles ur
     JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id) AS role_codes
    FROM analytics_mcp_grants g JOIN users u ON u.id=g.user_id"""


def _store_bindings(value: Any) -> tuple[tuple[int, int], ...]:
    if value is None:
        return ()
    rows = json.loads(value) if isinstance(value, str) else value
    if not isinstance(rows, list) or not 1 <= len(rows) <= 50:
        raise ValueError("invalid_store_bindings")
    result = []
    for row in rows:
        if not isinstance(row, dict) or set(row) != {
            "store_id",
            "report_source_scope_id",
        }:
            raise ValueError("invalid_store_bindings")
        store, source = row["store_id"], row["report_source_scope_id"]
        if type(store) is not int or type(source) is not int or store < 1 or source < 1:
            raise ValueError("invalid_store_bindings")
        result.append((store, source))
    if len({store for store, _ in result}) != len(result):
        raise ValueError("invalid_store_bindings")
    return tuple(result)


def public_grant(row: Any, now: datetime | None = None) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    state = row["state"]
    if state != "revoked":
        if row["user_status"] != "active":
            state = "account_disabled"
        elif bytes(row["subject_stamp"]) != account_stamp(row):
            state = "account_changed"
        elif utc(row["expires_at"]) <= now:
            state = "expired"
    return {
        key: row[key]
        for key in (
            "grant_id",
            "site_id",
            "store_id",
            "report_source_scope_id",
            "user_id",
            "created_by",
            "version",
            "username",
            "display_name",
            "expires_at",
            "created_at",
            "activated_at",
            "revoked_at",
            "replaces_grant_id",
        )
    } | {
        "state": state,
        "allowed_store_ids": [
            store for store, _ in _store_bindings(row.get("store_bindings"))
        ]
        or ([int(row["store_id"])] if row.get("store_id") is not None else []),
        **{
            key: utc(row[key]) if row[key] is not None else None
            for key in ("expires_at", "created_at", "activated_at", "revoked_at")
        },
    }


@dataclass(frozen=True)
class VerifiedGrant:
    grant_id: str
    site_id: int
    expires_at: datetime
    principal: Principal
    store_id: int | None = None
    report_source_scope_id: int | None = None
    context: CurrentSiteContext | None = None
    store_bindings: tuple[tuple[int, int], ...] = ()


def verify_token(session: Session, token: str) -> VerifiedGrant | None:
    if not 32 <= len(token) <= 256 or not token.isascii():
        return None
    row = (
        session.execute(
            sa.text(_GRANTS + " WHERE g.token_sha256=:digest AND g.state='active'"),
            {"digest": hashlib.sha256(token.encode()).digest()},
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        return None
    try:
        bindings = _store_bindings(row.get("store_bindings"))
        if public_grant(row)["state"] != "active":
            return None
    except ValueError, TypeError:
        return None
    return VerifiedGrant(
        grant_id=row["grant_id"],
        store_bindings=bindings,
        site_id=int(row["site_id"]),
        store_id=int(row["store_id"]) if row["store_id"] is not None else None,
        report_source_scope_id=(
            int(row["report_source_scope_id"])
            if row["report_source_scope_id"] is not None
            else None
        ),
        expires_at=utc(row["expires_at"]),
        principal=Principal(
            user_id=int(row["user_id"]),
            username=row["username"],
            display_name=row["display_name"],
            roles=frozenset(filter(None, str(row["role_codes"] or "").split(","))),
            session_id=0,
            csrf_token_hash=b"",
        ),
    )


def grant_business_context(
    session: Session, grant: VerifiedGrant, selected_store_id: int | None = None
) -> CurrentSiteContext:
    site = resolve_current_site_context(session, grant.principal)
    store_id = grant.store_id
    frozen_scope = grant.report_source_scope_id
    if grant.store_bindings:
        store_id = selected_store_id if selected_store_id is not None else store_id
        frozen_scope = (
            dict(grant.store_bindings).get(store_id) if store_id is not None else None
        )
        if frozen_scope is None:
            raise ApiError(
                403,
                "mcp_store_forbidden",
                "This credential does not permit the selected store.",
            )
    if store_id is None:
        configured = session.scalar(
            sa.text(
                "SELECT enabled FROM store_activation WHERE site_id=:site FOR SHARE"
            ),
            {"site": grant.site_id},
        )
        if configured:
            # Old grants are permanently tied to the reviewed legacy identity.
            # Never use the caller's newly authorized sole/first store here.
            store_id = session.scalar(
                sa.text(
                    "SELECT store_id FROM store_report_scopes "
                    "WHERE site_id=:site AND report_source_scope_id=:source"
                ),
                {"site": grant.site_id, "source": grant.report_source_scope_id},
            )
            if store_id is None:
                raise ApiError(
                    403,
                    "mcp_store_binding_required",
                    "Legacy grant store binding is not configured.",
                )
    if selected_store_id is not None and selected_store_id != store_id:
        raise ApiError(
            403,
            "mcp_store_forbidden",
            "This credential does not permit the selected store.",
        )
    context = business_context(
        session,
        site=site,
        principal=grant.principal,
        store_id=store_id,
        reports=True,
    )
    if (
        context.report_source_scope_id is not None
        and context.report_source_scope_id != frozen_scope
    ):
        raise ApiError(
            403, "mcp_scope_mismatch", "Grant source does not match the store."
        )
    return context


class McpAccess:
    def __init__(self, session: Session, principal: Principal, site_id: int):
        self.session, self.principal, self.site_id = session, principal, site_id

    def list(self, *, all_members: bool = False) -> list[dict[str, Any]]:
        if all_members and "admin" not in self.principal.roles:
            raise ApiError(403, "role_forbidden", "Administrator access is required.")
        query = _GRANTS + " WHERE g.site_id=:site"
        if not all_members:
            query += " AND g.user_id=:user"
        rows = self.session.execute(
            sa.text(query + " ORDER BY g.created_at DESC,g.grant_id"),
            {"site": self.site_id, "user": self.principal.user_id},
        ).mappings()
        return [public_grant(row) for row in rows]

    def _audit(self, action: str, grant_id: str, request_id: str) -> None:
        SessionService._write_audit_event(
            self.session,
            actor_user_id=self.principal.user_id,
            event_type="analytics.mcp." + action,
            request_id=request_id,
            payload={"grant_id": grant_id, "site_id": str(self.site_id)},
            occurred_at=datetime.now(UTC),
        )

    def create(
        self,
        *,
        user_id: int | None,
        days: int,
        request_id: str,
        store_id: int | None = None,
        store_ids: Sequence[int] | None = None,
    ) -> dict[str, Any]:
        target = user_id or self.principal.user_id
        if target != self.principal.user_id and "admin" not in self.principal.roles:
            raise ApiError(
                403,
                "role_forbidden",
                "Only an administrator can grant another account.",
            )
        subject = (
            self.session.execute(
                sa.text("""SELECT u.id,u.password_hash,u.status AS user_status,
            (SELECT GROUP_CONCAT(r.code ORDER BY r.code SEPARATOR ',')
             FROM user_roles ur
             JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id) AS role_codes
            FROM users u WHERE u.id=:user FOR UPDATE"""),
                {"user": target},
            )
            .mappings()
            .one_or_none()
        )
        if subject is None or subject["user_status"] != "active":
            raise ApiError(409, "mcp_subject_unavailable", "The account is not active.")
        subject_principal = Principal(
            target,
            "",
            "",
            frozenset(filter(None, str(subject["role_codes"] or "").split(","))),
            0,
            b"",
        )
        if store_ids is not None:
            if (
                not 1 <= len(store_ids) <= 50
                or any(type(value) is not int or value < 1 for value in store_ids)
                or len(set(store_ids)) != len(store_ids)
            ):
                raise ApiError(
                    422,
                    "mcp_store_selection_invalid",
                    "Select unique permitted stores.",
                )
            if store_id is None and len(store_ids) == 1:
                store_id = store_ids[0]
            if store_id is None or store_id not in store_ids:
                raise ApiError(
                    422,
                    "mcp_default_store_required",
                    "Explicitly choose one authorized default store.",
                )
        selected = business_context(
            self.session,
            site=resolve_current_site_context(self.session, subject_principal),
            principal=subject_principal,
            store_id=store_id,
            reports=True,
        )
        store_id = selected.store_id
        frozen_scope = validated_report_scope(
            self.session,
            self.site_id,
            selected.report_source_scope_id,
        )
        bindings = None
        if store_ids is not None:
            bindings = []
            for identity in sorted(store_ids):
                chosen = business_context(
                    self.session,
                    site=resolve_current_site_context(self.session, subject_principal),
                    principal=subject_principal,
                    store_id=identity,
                    reports=True,
                )
                if chosen.report_source_scope_id is None:
                    raise ApiError(
                        409,
                        "store_reports_uninitialized",
                        "Each selected store needs a confirmed report source.",
                    )
                bindings.append(
                    {
                        "store_id": identity,
                        "report_source_scope_id": chosen.report_source_scope_id,
                    }
                )
        existing = (
            self.session.execute(
                sa.text(
                    _GRANTS + " WHERE g.site_id=:site AND g.user_id=:user "
                    "AND (g.store_id <=> :store OR "
                    "(:multiple=0 AND g.store_id IS NULL "
                    "AND g.report_source_scope_id <=> :scope)) "
                    "AND g.state IN ('pending','active') FOR UPDATE"
                ),
                {
                    "site": self.site_id,
                    "user": target,
                    "store": store_id,
                    "scope": frozen_scope,
                    "multiple": int(store_ids is not None and len(store_ids) > 1),
                },
            )
            .mappings()
            .first()
        )
        if existing is not None:
            if public_grant(existing)["state"] in {"pending", "active"}:
                raise ApiError(
                    409, "mcp_grant_exists", "Refresh the existing connection."
                )
            self.session.execute(
                sa.text(
                    "UPDATE analytics_mcp_grants SET state='revoked',"
                    "revoked_at=:now,"
                    "version=version+1 WHERE grant_id=:grant"
                ),
                {"now": datetime.now(UTC), "grant": existing["grant_id"]},
            )
        grant = uuid4().hex
        now = datetime.now(UTC)
        self.session.execute(
            sa.text("""INSERT INTO analytics_mcp_grants
            (grant_id,site_id,store_id,report_source_scope_id,store_bindings,
             user_id,created_by,subject_stamp,
             state,expires_at,version,created_at)
            VALUES (:grant,:site,:store,:scope,CAST(:bindings AS JSON),
                    :user,:actor,:stamp,
                    'pending',:expires,1,:now)
            """),
            {
                "grant": grant,
                "site": self.site_id,
                "store": store_id,
                "scope": frozen_scope,
                "bindings": json.dumps(bindings) if bindings is not None else None,
                "user": target,
                "actor": self.principal.user_id,
                "stamp": account_stamp(subject),
                "expires": now + timedelta(days=days),
                "now": now,
            },
        )
        self._audit("create", grant, request_id)
        return self._get(grant)

    def _get(self, grant_id: str) -> dict[str, Any]:
        row = (
            self.session.execute(
                sa.text(_GRANTS + " WHERE g.grant_id=:grant AND g.site_id=:site"),
                {"grant": grant_id, "site": self.site_id},
            )
            .mappings()
            .one()
        )
        return public_grant(row)

    def change(
        self,
        grant_id: str,
        action: Literal["activate", "rotate", "revoke", "expiry"],
        expected_version: int,
        *,
        request_id: str,
        days: int | None = None,
    ) -> dict[str, Any]:
        subject = self.session.execute(
            sa.text(
                "SELECT user_id FROM analytics_mcp_grants WHERE "
                "grant_id=:grant AND site_id=:site"
            ),
            {"grant": grant_id, "site": self.site_id},
        ).scalar_one_or_none()
        if subject is None:
            raise ApiError(404, "mcp_grant_not_found", "The connection was not found.")
        # Same locking order as issuance: account before grant.
        self.session.execute(
            sa.text("SELECT id FROM users WHERE id=:user FOR UPDATE"), {"user": subject}
        )
        row = (
            self.session.execute(
                sa.text(
                    _GRANTS + " WHERE g.grant_id=:grant AND g.site_id=:site FOR UPDATE"
                ),
                {"grant": grant_id, "site": self.site_id},
            )
            .mappings()
            .one()
        )
        owner = int(subject) == self.principal.user_id
        if not owner and (
            "admin" not in self.principal.roles or action in {"activate", "rotate"}
        ):
            raise ApiError(
                403, "role_forbidden", "Only the account owner can obtain a credential."
            )
        if int(row["version"]) != expected_version:
            raise ApiError(
                409, "mcp_grant_revision_conflict", "Refresh the connection state."
            )
        state = public_grant(row)["state"]
        now = datetime.now(UTC)
        token = None
        if action == "expiry":
            if state not in {"pending", "active", "expired"} or days is None:
                raise ApiError(
                    409, "mcp_grant_unavailable", "The connection cannot be renewed."
                )
            self.session.execute(
                sa.text(
                    "UPDATE analytics_mcp_grants SET expires_at=:expires,"
                    "version=version+1 "
                    "WHERE grant_id=:grant"
                ),
                {"expires": now + timedelta(days=days), "grant": grant_id},
            )
        elif action == "revoke":
            self.session.execute(
                sa.text(
                    "UPDATE analytics_mcp_grants SET state='revoked',"
                    "revoked_at=:now,"
                    "version=version+1 WHERE grant_id=:grant"
                ),
                {"now": now, "grant": grant_id},
            )
        else:
            if state != ("pending" if action == "activate" else "active"):
                raise ApiError(
                    409,
                    "mcp_grant_unavailable",
                    "The connection is not in the required state.",
                )
            token = secrets.token_urlsafe(32)
            digest = hashlib.sha256(token.encode()).digest()
            if action == "activate":
                self.session.execute(
                    sa.text(
                        "UPDATE analytics_mcp_grants SET state='active',"
                        "token_sha256=:digest,"
                        "activated_at=:now,version=version+1 WHERE grant_id=:grant"
                    ),
                    {"digest": digest, "now": now, "grant": grant_id},
                )
            else:
                self.session.execute(
                    sa.text(
                        "UPDATE analytics_mcp_grants SET state='revoked',"
                        "revoked_at=:now,"
                        "version=version+1 WHERE grant_id=:grant"
                    ),
                    {"now": now, "grant": grant_id},
                )
                replacement = uuid4().hex
                self.session.execute(
                    sa.text("""INSERT INTO analytics_mcp_grants
                    (grant_id,site_id,store_id,report_source_scope_id,store_bindings,
             user_id,created_by,subject_stamp,state,token_sha256,expires_at,
                     version,created_at,activated_at,replaces_grant_id)
                    VALUES (:grant,:site,:store,:scope,CAST(:bindings AS JSON),
                    :user,:actor,:stamp,
                            'active',:digest,
                            :expires,1,:now,:now,:previous)"""),
                    {
                        "grant": replacement,
                        "site": self.site_id,
                        "store": row["store_id"],
                        "scope": row["report_source_scope_id"],
                        "bindings": json.dumps(row["store_bindings"])
                        if isinstance(row.get("store_bindings"), list)
                        else row.get("store_bindings"),
                        "user": subject,
                        "actor": self.principal.user_id,
                        "stamp": row["subject_stamp"],
                        "digest": digest,
                        "expires": row["expires_at"],
                        "now": now,
                        "previous": grant_id,
                    },
                )
                grant_id = replacement
        self._audit(action, grant_id, request_id)
        return {"grant": self._get(grant_id), "access_token": token}
