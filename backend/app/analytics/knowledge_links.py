"""Human-confirmed identities, independent of sales facts and knowledge ownership."""

from datetime import UTC, datetime
from typing import Annotated, Any, Literal, Self

import sqlalchemy as sa
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.orm import Session

from app.analytics.analysis_service import snapshot_digest
from app.api.errors import ApiError
from app.auth.sessions import Principal

TextId = Annotated[str, Field(min_length=1, max_length=128, pattern=r"^\S(?:.*\S)?$")]


class LinkQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    style_id: Annotated[str, Field(pattern=r"^[1-9][0-9]*$")]
    knowledge_base_id: TextId | None = None
    current_knowledge_revision: TextId | None = None
    page: int = Field(default=1, ge=1, le=10000)
    page_size: int = Field(default=50, ge=1, le=100)
    expected_snapshot: Annotated[str | None, Field(pattern=r"^[0-9a-f]{64}$")] = None


class LinkConfirmation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sku_id: Annotated[str, Field(pattern=r"^[1-9][0-9]*$")]
    expected_revision: int = Field(ge=0)
    expected_catalog_version_id: Annotated[str, Field(pattern=r"^[1-9][0-9]*$")]
    state: Literal["confirmed", "revoked"] = "confirmed"
    knowledge_base_id: TextId
    parent_sku: TextId
    seller_sku: TextId
    knowledge_revision: TextId
    knowledge_color: TextId
    knowledge_size: TextId
    observed_at: datetime
    evidence: str = Field(min_length=1, max_length=1000)
    independently_verified: Literal[True]

    @model_validator(mode="after")
    def explicit_evidence(self) -> Self:
        if self.observed_at.tzinfo is None or self.observed_at > datetime.now(UTC):
            raise ValueError("observed_at must be an actual past UTC-aware instant")
        if not self.evidence.strip():
            raise ValueError("confirmation evidence is required")
        return self


class LinkEvidence(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    sku_revision_id: str
    catalog_version_id: str
    revision: int
    state: Literal["confirmed", "revoked"]
    knowledge_base_id: str
    parent_sku: str
    seller_sku: str
    knowledge_revision: str
    knowledge_color: str
    knowledge_size: str
    observed_at: datetime
    recorded_at: datetime
    actor_user_id: str
    evidence: str


class LinkItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sku_id: str
    style_id: str
    standard_color: str
    standard_size: str
    internal_display_sku: str | None
    state: Literal[
        "unconfirmed",
        "confirmed",
        "revoked",
        "sales_identity_changed",
        "knowledge_base_mismatch",
        "knowledge_revision_changed",
    ]
    revision: int
    knowledge_current_revision_verified: Literal[False]
    confirmation: LinkEvidence | None


class LinkResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    schema_version: Literal["clsen-sales-identity-links-v1"]
    site_id: str
    report_source_scope_id: str
    catalog_version_id: str
    snapshot: str
    can_confirm: bool
    items: list[LinkItem]
    page: int
    page_size: int
    total_items: int
    has_more: bool
    next_page: int | None
    notes: list[str]


_MEMBERS = """SELECT m.sku_id,m.sku_revision_id,m.style_id,s.standard_color,
    s.standard_size,s.internal_display_sku FROM product_catalog_sku_members m
    JOIN product_sku_revisions s ON s.id=m.sku_revision_id AND s.site_id=m.site_id
    AND s.sku_id=m.sku_id WHERE m.site_id=:site AND m.catalog_version_id=:catalog
    AND m.style_id=:style ORDER BY m.sku_id"""


def context(
    session: Session,
    site_id: int,
    *,
    lock: bool = False,
    report_source_scope_id: int | None = None,
) -> tuple[int, int]:
    # The site's existing publication row serializes confirmations and publication.
    row = session.execute(
        sa.text(
            "SELECT current_catalog_version_id FROM product_catalog_publications "
            "WHERE site_id=:site" + (" FOR UPDATE" if lock else "")
        ),
        {"site": site_id},
    ).scalar_one_or_none()
    scopes = (
        session.execute(
            sa.text(
                "SELECT id FROM report_source_scopes WHERE site_id=:site "
                "AND (:scope IS NULL OR id=:scope)"
            ),
            {"site": site_id, "scope": report_source_scope_id},
        )
        .scalars()
        .all()
    )
    if row is None or len(scopes) != 1:
        raise ApiError(
            409,
            "analytics_source_scope_required",
            "An approved catalog and one confirmed scope are required.",
        )
    return int(row), int(scopes[0])


def read_links(
    session: Session,
    site_id: int,
    principal: Principal,
    query: LinkQuery,
    *,
    report_source_scope_id: int | None = None,
    authorization_stamp: str | None = None,
) -> dict[str, Any]:
    catalog, scope = context(
        session, site_id, report_source_scope_id=report_source_scope_id
    )
    members = (
        session.execute(
            sa.text(_MEMBERS),
            {"site": site_id, "catalog": catalog, "style": int(query.style_id)},
        )
        .mappings()
        .all()
    )
    if not members:
        raise ApiError(
            404,
            "catalog_style_not_found",
            "This style has no SKU in the current authorized catalog.",
        )
    links = (
        session.execute(
            sa.text("""SELECT l.* FROM analytics_knowledge_links l
        JOIN (SELECT sku_id,MAX(revision) AS revision FROM analytics_knowledge_links
          WHERE site_id=:site AND scope_id=:scope GROUP BY sku_id) latest
          ON latest.sku_id=l.sku_id AND latest.revision=l.revision
        WHERE l.site_id=:site AND l.scope_id=:scope"""),
            {"site": site_id, "scope": scope},
        )
        .mappings()
        .all()
    )
    by_sku = {int(row["sku_id"]): row for row in links}
    items = []
    for member in members:
        link = by_sku.get(int(member["sku_id"]))
        state = "unconfirmed"
        if link:
            state = str(link["state"])
            if state == "confirmed":
                if int(link["sku_revision_id"]) != int(member["sku_revision_id"]):
                    state = "sales_identity_changed"
                elif (
                    query.knowledge_base_id
                    and link["knowledge_base_id"] != query.knowledge_base_id
                ):
                    state = "knowledge_base_mismatch"
                elif (
                    query.current_knowledge_revision
                    and link["knowledge_revision"] != query.current_knowledge_revision
                ):
                    state = "knowledge_revision_changed"
        items.append(
            {
                "sku_id": str(member["sku_id"]),
                "style_id": str(member["style_id"]),
                "standard_color": member["standard_color"],
                "standard_size": member["standard_size"],
                "internal_display_sku": member["internal_display_sku"],
                "state": state,
                "revision": int(link["revision"]) if link else 0,
                "knowledge_current_revision_verified": False,
                "confirmation": None
                if link is None
                else {
                    k: (
                        v.replace(tzinfo=UTC).isoformat()
                        if isinstance(v, datetime)
                        else str(v)
                        if k
                        in {
                            "id",
                            "actor_user_id",
                            "catalog_version_id",
                            "sku_revision_id",
                        }
                        else v
                    )
                    for k, v in link.items()
                    if k not in {"site_id", "scope_id", "sku_id"}
                },
            }
        )
    snapshot = snapshot_digest(
        {
            "principal": principal.user_id,
            "roles": sorted(principal.roles),
            "store_authorization": authorization_stamp,
            "site": site_id,
            "scope": scope,
            "catalog": catalog,
            "items": items,
            "query": query.model_dump(exclude={"page", "expected_snapshot"}),
        }
    )
    if (query.page > 1 and query.expected_snapshot is None) or (
        query.expected_snapshot and query.expected_snapshot != snapshot
    ):
        raise ApiError(
            409,
            "analytics_revision_conflict",
            "Identity evidence changed; restart from page one.",
        )
    offset = (query.page - 1) * query.page_size
    more = offset + query.page_size < len(items)
    return {
        "schema_version": "clsen-sales-identity-links-v1",
        "site_id": str(site_id),
        "report_source_scope_id": str(scope),
        "catalog_version_id": str(catalog),
        "snapshot": snapshot,
        "can_confirm": bool(principal.roles & {"admin", "data_manager"}),
        "items": items[offset : offset + query.page_size],
        "page": query.page,
        "page_size": query.page_size,
        "total_items": len(items),
        "has_more": more,
        "next_page": query.page + 1 if more else None,
        "notes": [
            (
                "Confirmation records are explicit historical evidenc"
                "e, not live knowledge validation."
            ),
            (
                "Read the knowledge identity and current revision ind"
                "ependently before joining facts."
            ),
            (
                "Unconfirmed or changed links do not remove sales fac"
                "ts or imply zero sales."
            ),
        ],
    }


def confirm_link(
    session: Session,
    site_id: int,
    principal: Principal,
    body: LinkConfirmation,
    *,
    report_source_scope_id: int | None = None,
) -> dict[str, Any]:
    if not principal.roles & {"admin", "data_manager"}:
        raise ApiError(403, "role_forbidden", "Catalog manager permission is required.")
    catalog, scope = context(
        session, site_id, lock=True, report_source_scope_id=report_source_scope_id
    )
    if str(catalog) != body.expected_catalog_version_id:
        raise ApiError(
            409,
            "analytics_revision_conflict",
            "The catalog changed; reload identity evidence.",
        )
    member = session.execute(
        sa.text(
            "SELECT sku_revision_id FROM product_catalog_sku_memb"
            "ers WHERE site_id=:site AND catalog_version_id=:cata"
            "log AND sku_id=:sku"
        ),
        {"site": site_id, "catalog": catalog, "sku": int(body.sku_id)},
    ).scalar_one_or_none()
    if member is None:
        raise ApiError(
            404,
            "analytics_sku_not_found",
            "The SKU is not in this site's current catalog.",
        )
    previous = session.execute(
        sa.text(
            "SELECT COALESCE(MAX(revision),0) FROM analytics_know"
            "ledge_links WHERE site_id=:site AND scope_id=:scope "
            "AND sku_id=:sku"
        ),
        {"site": site_id, "scope": scope, "sku": int(body.sku_id)},
    ).scalar_one()
    if previous != body.expected_revision:
        raise ApiError(
            409,
            "analytics_revision_conflict",
            "The identity confirmation changed; reload it.",
        )
    if body.state == "confirmed":
        duplicate = session.execute(
            sa.text("""SELECT l.sku_id FROM analytics_knowledge_links l
            WHERE l.site_id=:site AND l.scope_id=:scope AND l.sku_id<>:sku
              AND l.state='confirmed' AND l.knowledge_base_id=:knowledge_base_id
              AND l.parent_sku=:parent_sku AND l.seller_sku=:seller_sku
              AND l.revision=(SELECT MAX(n.revision) FROM analytics_knowledge_links n
                WHERE n.site_id=l.site_id AND n.scope_id=l.scope_id
                AND n.sku_id=l.sku_id)
            LIMIT 1"""),
            body.model_dump()
            | {"site": site_id, "scope": scope, "sku": int(body.sku_id)},
        ).scalar_one_or_none()
        if duplicate is not None:
            raise ApiError(
                409,
                "knowledge_identity_already_linked",
                (
                    "This exact knowledge SKU is linked to another sales "
                    "SKU; revoke that link first."
                ),
            )
    values = body.model_dump(
        exclude={
            "expected_revision",
            "expected_catalog_version_id",
            "independently_verified",
        }
    ) | {
        "site_id": site_id,
        "scope_id": scope,
        "sku_revision_id": member,
        "catalog_version_id": catalog,
        "revision": previous + 1,
        "actor_user_id": principal.user_id,
        "recorded_at": datetime.now(UTC).replace(tzinfo=None),
        "observed_at": body.observed_at.astimezone(UTC).replace(tzinfo=None),
    }
    columns = ",".join(values)
    placeholders = ",".join(":" + k for k in values)
    session.execute(
        sa.text(
            f"INSERT INTO analytics_knowledge_links ({columns}) VALUES ({placeholders})"
        ),
        values,
    )
    session.commit()
    return {"sku_id": body.sku_id, "revision": previous + 1, "state": body.state}
