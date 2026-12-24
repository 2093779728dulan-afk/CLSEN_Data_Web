"""Whitelisted read projections with fresh authorization on every call."""

import ipaddress
import json
import re
from datetime import date
from typing import Any, Self
from urllib.parse import urlparse

import httpx
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from app.analytics.analysis_models import SalesAnalysisResponse
from app.analytics.analysis_service import snapshot_digest
from app.analytics.knowledge_links import LinkResponse
from app.analytics.report_models import (
    SalesAvailabilityResponse,
    SalesReportBriefResponse,
    SalesReportCalendarResponse,
    SalesReportQualityResponse,
    SalesReportRankingResponse,
    SalesReportResponse,
    SalesReportSourcesResponse,
)
from app.analytics.return_comments import (
    DETAIL_BYTES,
    PREVIEW_BYTES,
    ReturnCommentsQuery,
    ReturnCommentsResponse,
    wire_size,
)
from app.analytics.style_models import StyleLedgerResponse
from app.analytics_mcp.consumption import CONSUMPTION_CONTRACT, CONSUMPTION_VERSION


class ReadError(Exception):
    pass


class _ReadSelection(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    style_id: str = Field(pattern=r"^[1-9][0-9]*$")
    from_date: date
    to_date: date

    @model_validator(mode="after")
    def ordered(self) -> Self:
        if not 0 <= (self.to_date - self.from_date).days < 366:
            raise ValueError("Invalid permitted date range")
        return self


def _internal_provenance_names(value: dict[str, Any]) -> dict[str, Any]:
    # Existing API DTO uses serialization_alias, not validation_alias.
    provenance = dict(value.get("provenance", {}))
    for wire, internal in (("from", "from_date"), ("to", "to_date")):
        if wire not in provenance or internal in provenance:
            raise ReadError("upstream_invalid_response")
        provenance[internal] = provenance.pop(wire)
    return value | {"provenance": provenance}


class AnalyticsClient:
    def __init__(
        self,
        http: httpx.AsyncClient,
        *,
        expected_site_id: str,
        allowed_selection: str | None = None,
        require_dedicated_viewer: bool = True,
        store_id: str | None = None,
    ):
        self.http = http
        self.site_id = expected_site_id
        self.require_dedicated_viewer = require_dedicated_viewer
        self.store_id = store_id
        self.selection = (
            _ReadSelection.model_validate_json(allowed_selection)
            if allowed_selection is not None
            else None
        )

    def for_store(self, store_id: str) -> AnalyticsClient:
        """Per-call selection shares only the HTTP pool, never mutable headers."""
        return AnalyticsClient(
            self.http,
            expected_site_id=self.site_id,
            allowed_selection=self.selection.model_dump_json()
            if self.selection
            else None,
            require_dedicated_viewer=self.require_dedicated_viewer,
            store_id=store_id,
        )

    def _check_selection(self, arguments: dict[str, Any]) -> None:
        if self.selection is None:
            return
        if (
            arguments.get("style_id", self.selection.style_id)
            != self.selection.style_id
            or date.fromisoformat(arguments["from"]) < self.selection.from_date
            or date.fromisoformat(arguments["to"]) > self.selection.to_date
        ):
            raise ReadError("selection_not_allowed")

    async def _get(
        self,
        path: str,
        params: dict[str, Any] | None = None,
        *,
        max_bytes: int = 1_048_576,
    ) -> dict[str, Any]:
        try:
            filtered = {
                key: value for key, value in (params or {}).items() if value is not None
            }
            async with self.http.stream(
                "GET",
                path,
                params=filtered,
                headers={"X-Store-Id": self.store_id} if self.store_id else None,
            ) as response:
                if response.status_code != 200:
                    if response.status_code == 401:
                        raise ReadError("unauthenticated")
                    if response.status_code == 403:
                        raise ReadError("forbidden")
                    if response.status_code == 404:
                        raise ReadError("not_found")
                    if response.status_code >= 500:
                        raise ReadError("upstream_unavailable")
                    raw = await response.aread()
                    if len(raw) > 16384:
                        raise ReadError("upstream_invalid_response")
                    try:
                        error = (
                            response.json()
                            .get("error", {})
                            .get("code", "invalid_request")
                        )
                    except ValueError, AttributeError:
                        error = "upstream_invalid_response"
                    if (
                        not isinstance(error, str)
                        or re.fullmatch(r"[a-z][a-z0-9_]{0,80}", error) is None
                    ):
                        error = "upstream_invalid_response"
                    raise ReadError(error)
                chunks = []
                size = 0
                async for chunk in response.aiter_bytes():
                    size += len(chunk)
                    if size > max_bytes:
                        raise ReadError("response_too_large")
                    chunks.append(chunk)
            value = json.loads(b"".join(chunks))
            if not isinstance(value, dict):
                raise ReadError("upstream_invalid_response")
            return value
        except httpx.TimeoutException as error:
            raise ReadError("upstream_timeout") from error
        except (httpx.HTTPError, ValueError) as error:
            raise ReadError("upstream_invalid_response") from error

    async def _authorize(self) -> dict[str, Any]:
        user = await self._get("/api/auth/me")
        # Do not expose an administrator's broader read access through MCP.
        if self.require_dedicated_viewer and user.get("roles") != ["viewer"]:
            raise ReadError("dedicated_viewer_required")
        principal = str(user.get("id"))
        if user.get("authorization_binding"):
            principal += ":" + str(user["authorization_binding"])
        identity: dict[str, Any] = {"_principal_id": principal}
        if user.get("store_id") is not None:
            identity["access_context"] = {
                "store_id": user["store_id"],
                "report_source_scope_id": user.get("report_source_scope_id"),
                "credential_store_ids": user.get(
                    "credential_store_ids", [user["store_id"]]
                ),
            }
            if "credential_stores" in user:
                identity["access_context"]["credential_stores"] = user[
                    "credential_stores"
                ]
        if self.selection is not None:
            identity["allowed_selection"] = self.selection.model_dump(mode="json")
        return identity

    async def budget_actor(self) -> str:
        user = await self._get("/api/auth/me")
        if self.require_dedicated_viewer and user.get("roles") != ["viewer"]:
            raise ReadError("dedicated_viewer_required")
        return json.dumps(
            [
                self.site_id,
                user.get("id"),
                sorted(user.get("roles", [])),
                user.get("authorization_binding"),
                self.selection.model_dump(mode="json") if self.selection else None,
            ],
            sort_keys=True,
        )

    async def fields(self, arguments: dict[str, Any] | None = None) -> dict[str, Any]:
        identity = await self._authorize()
        principal = identity.pop("_principal_id")
        result = await self._get("/api/dashboard/analysis-fields")
        if result.get("site_id") != self.site_id:
            raise ReadError("scope_mismatch")
        result = result | identity
        arguments = arguments or {}
        report_type = arguments.get("report_type")
        field_keys = sorted(set(arguments.get("field_keys") or []))
        fields = [
            field
            for field in result["fields"]
            if report_type is None or field["report_type"] == report_type
        ]
        if set(field_keys) - {field["key"] for field in fields}:
            raise ReadError("invalid_request")
        if field_keys:
            fields = [field for field in fields if field["key"] in field_keys]
        page, page_size = arguments.get("page", 1), arguments.get("page_size", 10)
        snapshot = snapshot_digest(
            {
                "directory": result,
                "consumption_contract": CONSUMPTION_CONTRACT,
                "principal": principal,
                "selection": {
                    "report_type": report_type,
                    "field_keys": field_keys,
                    "page_size": page_size,
                },
            }
        )
        if (
            arguments.get("expected_snapshot") is not None
            and arguments["expected_snapshot"] != snapshot
        ):
            raise ReadError("analytics_revision_conflict")
        offset = (page - 1) * page_size
        has_more = offset + page_size < len(fields)
        return result | {
            "consumption_contract_version": CONSUMPTION_VERSION,
            **({"consumption_contract": CONSUMPTION_CONTRACT} if page == 1 else {}),
            "fields": fields[offset : offset + page_size],
            "snapshot": snapshot,
            "page": page,
            "page_size": page_size,
            "total_fields": len(fields),
            "has_more": has_more,
            "next_page": page + 1 if has_more else None,
            "instructions": "This is one definition page, not fact coverage. "
            "Keep filters, "
            "page_size and snapshot on subsequent pages until has_more=false. "
            "Restricted definitions do not grant source value access.",
        }

    async def availability(self, arguments: dict[str, Any]) -> dict[str, Any]:
        if self.selection is not None:
            raise ReadError("selection_not_allowed")
        await self._authorize()
        try:
            value = SalesAvailabilityResponse.model_validate_json(
                json.dumps(
                    await self._get("/api/dashboard/sales-availability", arguments)
                )
            )
        except ValidationError as error:
            raise ReadError("upstream_invalid_response") from error
        if value.site_id != self.site_id:
            raise ReadError("scope_mismatch")
        if (
            arguments.get("expected_snapshot") is not None
            and value.snapshot != arguments["expected_snapshot"]
        ):
            raise ReadError("analytics_revision_conflict")
        return value.model_dump(mode="json")

    async def return_comments(self, arguments: dict[str, Any]) -> dict[str, Any]:
        # Legacy restricted sample grants do not authorize buyer note text.
        if self.selection is not None:
            raise ReadError("selection_not_allowed")
        await self._authorize()
        try:
            query = ReturnCommentsQuery.model_validate(arguments)
            limit = DETAIL_BYTES if query.view == "detail" else PREVIEW_BYTES
            raw = await self._get(
                "/api/dashboard/return-comments", arguments, max_bytes=limit
            )
            result = ReturnCommentsResponse.model_validate(raw)
        except ValidationError as error:
            raise ReadError("upstream_invalid_response") from error
        if result.site_id != self.site_id:
            raise ReadError("scope_mismatch")
        if (
            query.expected_snapshot is not None
            and result.snapshot != query.expected_snapshot
        ):
            raise ReadError("analytics_revision_conflict")
        if result.query != query or wire_size(result) > limit:
            raise ReadError("upstream_invalid_response")
        return result.model_dump(mode="json")

    async def report(self, arguments: dict[str, Any]) -> dict[str, Any]:
        if self.selection is not None:
            raise ReadError("selection_not_allowed")
        # HTTP query parameters cannot carry an empty list. Preserve its explicit
        # "no mode baselines" meaning in both the request and equality check.
        if arguments.get("comparison_modes") == []:
            arguments = arguments | {"comparison_modes": None, "comparison": "none"}
        if arguments.get("comparison_dates") == []:
            arguments = arguments | {"comparison_dates": None}
        await self._authorize()
        try:
            raw = await self._get("/api/dashboard/sales-report", arguments)
            model = (
                SalesReportRankingResponse
                if arguments.get("view") == "ranking"
                else SalesReportQualityResponse
                if arguments.get("view") == "quality"
                else SalesReportCalendarResponse
                if arguments.get("view") == "calendar"
                else SalesReportSourcesResponse
                if arguments.get("view") == "sources"
                else SalesReportBriefResponse
                if arguments.get("view") == "brief"
                else SalesReportResponse
            )
            result = model.model_validate_json(json.dumps(raw))
        except ValidationError as error:
            raise ReadError("upstream_invalid_response") from error
        if result.site_id != self.site_id:
            raise ReadError("scope_mismatch")
        if (
            arguments.get("expected_snapshot") is not None
            and result.snapshot != arguments["expected_snapshot"]
        ):
            raise ReadError("analytics_revision_conflict")
        if (
            arguments.get("expected_source") is not None
            and getattr(result, "source_reference", None)
            != arguments["expected_source"]
        ):
            raise ReadError("analytics_revision_conflict")
        if isinstance(result, SalesReportRankingResponse):
            selection = {
                "ranking_by": arguments.get("ranking_by", "returns"),
                "reason_code": arguments.get("reason_code"),
                "page": arguments.get("page", 1),
                "page_size": arguments.get("page_size", 50),
            }
            if any(
                getattr(result, field) != value for field, value in selection.items()
            ):
                raise ReadError("upstream_invalid_response")
        if isinstance(
            result,
            SalesReportResponse | SalesReportBriefResponse | SalesReportQualityResponse,
        ):
            requested = {
                key: value
                for key, value in arguments.items()
                if key not in {"expected_snapshot", "expected_source", "page"}
            }
            returned = result.query.model_dump(mode="json", exclude_none=True)
            for key, value in requested.items():
                if key == "as_of" and value is None:
                    continue
                if returned.get(key) != value:
                    raise ReadError("upstream_invalid_response")
        return result.model_dump(mode="json")

    async def identity_links(self, arguments: dict[str, Any]) -> dict[str, Any]:
        if self.selection is not None:
            raise ReadError("selection_not_allowed")
        await self._authorize()
        result = await self._get("/api/dashboard/sales-identity-links", arguments)
        try:
            result = LinkResponse.model_validate_json(json.dumps(result)).model_dump(
                mode="json"
            )
        except ValidationError as error:
            raise ReadError("upstream_invalid_response") from error
        if result.get("site_id") != self.site_id:
            raise ReadError("scope_mismatch")
        if (
            arguments.get("expected_snapshot")
            and result.get("snapshot") != arguments["expected_snapshot"]
        ):
            raise ReadError("analytics_revision_conflict")
        return result

    async def products(self, arguments: dict[str, Any]) -> dict[str, Any]:
        self._check_selection(arguments)
        directory = await self._authorize()
        if self.selection is None:
            # The legacy ledger DTO has no site identity. Keep its existing
            # directory scope check until that public contract carries a site.
            scope = await self._get("/api/dashboard/analysis-fields")
            if scope.get("site_id") != self.site_id:
                raise ReadError("scope_mismatch")
        selection = {
            key: value
            for key, value in arguments.items()
            if key not in {"expected_snapshot", "page"}
        }
        try:
            if self.selection is not None:
                # A restricted connection never fetches the site's full ledger.
                facts = await self._read_analysis(
                    {
                        "style_id": self.selection.style_id,
                        "from": arguments["from"],
                        "to": arguments["to"],
                        "grain": "week",
                        "include_source_fields": False,
                        "catalog_version": arguments.get("catalog_version"),
                    }
                )
                style = facts["style"]
                search = arguments.get("search", "").casefold()
                matches = any(
                    search in (style[key] or "").casefold()
                    for key in ("style_code", "standard_name")
                )
                page, page_size = (
                    arguments.get("page", 1),
                    arguments.get("page_size", 30),
                )
                total_rows = int(matches)
                items = (
                    [
                        {
                            "style_id": style["style_id"],
                            "style_code": style["style_code"],
                            "name": style["standard_name"],
                            "status": style["status"],
                        }
                    ]
                    if matches and page == 1
                    else []
                )
                full_provenance = facts["provenance"]
            else:
                value = await self._get(
                    "/api/dashboard/style-ledger",
                    {
                        key: value
                        for key, value in arguments.items()
                        if key != "expected_snapshot"
                    }
                    | {"sort": "style_code", "direction": "asc"},
                )
                ledger = StyleLedgerResponse.model_validate_json(
                    json.dumps(_internal_provenance_names(value))
                )
                page, page_size, total_rows = (
                    ledger.page,
                    ledger.page_size,
                    ledger.total_rows,
                )
                items = [
                    {
                        "style_id": row.style_id,
                        "style_code": row.style_code,
                        "name": row.standard_name,
                        "status": row.status,
                    }
                    for row in ledger.rows
                ]
                full_provenance = ledger.provenance.model_dump(
                    mode="json", by_alias=True
                )
        except ValidationError as error:
            raise ReadError("upstream_invalid_response") from error
        provenance = {
            key: value
            for key, value in full_provenance.items()
            if key not in {"consistent_as_of", "fact_cutoff_at"}
        }
        binding = {
            "selection": selection,
            "provenance": provenance,
            "site": self.site_id,
            "user": directory["_principal_id"],
        }
        if self.selection is not None:
            binding["allowed_selection"] = directory["allowed_selection"]
        snapshot = snapshot_digest(binding)
        if (
            arguments.get("expected_snapshot") is not None
            and snapshot != arguments["expected_snapshot"]
        ):
            raise ReadError("analytics_revision_conflict")
        return {
            "snapshot": snapshot,
            "schema_version": "clsen-sales-products-v1",
            "site_id": self.site_id,
            "items": items,
            "page": page,
            "page_size": page_size,
            "total_rows": total_rows,
            "has_more": page * page_size < total_rows,
            "provenance": full_provenance,
            "instructions": "Discover a style, then get_sales_analysis "
            "with result_view=breakdown and dimension=sku for SKU identity. "
            "A discovery page is not an exhaustive all-products result. "
            "Keep snapshot on subsequent pages; restart if sources change.",
        }

    async def analysis(self, arguments: dict[str, Any]) -> dict[str, Any]:
        self._check_selection(arguments)
        await self._authorize()
        return await self._read_analysis(arguments)

    async def _read_analysis(self, arguments: dict[str, Any]) -> dict[str, Any]:
        params = dict(arguments)
        style = params.pop("style_id")
        try:
            value = await self._get(f"/api/dashboard/styles/{style}/analysis", params)
            result = SalesAnalysisResponse.model_validate_json(
                json.dumps(_internal_provenance_names(value))
            )
        except ValidationError as error:
            raise ReadError("upstream_invalid_response") from error
        if result.site_id != self.site_id or result.style.style_id != style:
            raise ReadError("scope_mismatch")
        if params.get("sku_id") != result.selected_sku_id:
            raise ReadError("scope_mismatch")
        if (
            result.grain != params.get("grain", "week")
            or result.dimension != params.get("dimension", "total")
            or result.provenance.return_basis
            != params.get("return_basis", "event_date")
            or result.page != params.get("page", 1)
            or (
                params.get("include_source_fields")
                and result.page_size != params.get("page_size", 50)
            )
        ):
            raise ReadError("upstream_invalid_response")
        if (
            result.provenance.from_date.isoformat() != params["from"]
            or result.provenance.to_date.isoformat() != params["to"]
        ):
            raise ReadError("upstream_invalid_response")
        if (
            params.get("expected_snapshot") is not None
            and result.snapshot != params["expected_snapshot"]
        ):
            raise ReadError("analytics_revision_conflict")
        return result.model_dump(mode="json", by_alias=True)


def validate_url(value: str) -> str:
    parsed = urlparse(value)
    if (
        parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
        or parsed.path not in {"", "/"}
    ):
        raise ValueError("Supply an API origin without credentials or path")
    if parsed.scheme == "https" and parsed.hostname:
        return value.rstrip("/")
    try:
        loopback = (
            parsed.hostname == "localhost"
            or ipaddress.ip_address(parsed.hostname or "").is_loopback
        )
    except ValueError:
        loopback = False
    if parsed.scheme == "http" and loopback:
        return value.rstrip("/")
    raise ValueError("HTTPS is required except for isolated loopback development")
