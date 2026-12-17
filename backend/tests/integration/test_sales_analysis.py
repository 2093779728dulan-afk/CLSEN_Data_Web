import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from threading import Barrier
from time import perf_counter
from typing import Any, cast

import pytest
from app.analytics.analysis_models import Grain, SalesAnalysisResponse
from app.analytics.analysis_repository import (
    AnalysisRevisionConflict,
    AnalysisSkuNotFound,
    MySqlSalesAnalysisRepository,
)
from app.analytics.analysis_service import aggregate_totals, quantity_metrics
from app.analytics.style_models import StyleCardResponse
from app.analytics.style_repository import (
    MySqlStyleAnalyticsRepository,
    StyleAnalyticsError,
)
from fastapi.testclient import TestClient

from tests.integration.test_style_analytics import (
    REPORT_DATE,
    ApprovedStyleAnalyticsCase,
    _dataset_case,
    _publication_case,
    catalog_approval_case_fixture,
    style_analytics_case_fixture,
)
from tests.integration.test_style_analytics_api import style_api_client_fixture

__all__ = (
    "_dataset_case",
    "_publication_case",
    "catalog_approval_case_fixture",
    "style_analytics_case_fixture",
    "style_api_client_fixture",
)
pytestmark = pytest.mark.mysql


def test_calendar_report_availability_batch_and_snapshot(
    style_api_client: TestClient,
    style_analytics_case: ApprovedStyleAnalyticsCase,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.analytics.report_models import SalesReportResponse
    from app.analytics.report_repository import MySqlSalesReportRepository

    client = style_api_client
    params: dict[str, Any] = {
        "anchor_date": REPORT_DATE.isoformat(),
        "as_of": REPORT_DATE.isoformat(),
        "return_basis": "report_date",
        "trend_periods": 2,
    }
    # The catalog fixture deliberately has one user-created, unmapped SKU.
    # First prove it is unknown; then explicitly map synthetic source keys.
    import hashlib

    import sqlalchemy as sa

    engine = style_analytics_case.engine
    with engine.connect() as connection:
        member = (
            connection.execute(
                sa.text(
                    "SELECT sku_id,style_id FROM product_catalog_sku_memb"
                    "ers WHERE catalog_version_id=:catalog ORDER BY sku_i"
                    "d LIMIT 1"
                ),
                {"catalog": style_analytics_case.catalog_version_id},
            )
            .mappings()
            .one()
        )
    unknown = client.get(
        "/api/dashboard/sales-report",
        params=params | {"style_ids": [str(member["style_id"])], "view": "entities"},
    )
    assert unknown.status_code == 200, unknown.text
    assert (
        next(
            period
            for period in unknown.json()["periods"]
            if period["window"]["period_id"] == unknown.json()["current_period_id"]
        )["facts"]["values"]["units"]
        is None
    )
    assert (
        unknown.json()["entities"][0]["periods"][unknown.json()["current_period_id"]][
            "values"
        ]["units"]
        is None
    )
    assert "return_sales_ratio" not in unknown.json()
    unknown_ratio = client.get(
        "/api/dashboard/sales-report",
        params=params
        | {"style_ids": [str(member["style_id"])], "include_return_sales_ratio": True},
    )
    assert unknown_ratio.status_code == 200, unknown_ratio.text
    assert unknown_ratio.json()["return_sales_ratio"]["value"] is None
    assert (
        unknown_ratio.json()["return_sales_ratio"]["null_reason"] == "quantity_missing"
    )
    assert (
        unknown_ratio.json()["source_reference"] == unknown.json()["source_reference"]
    )
    quality_params = params | {
        "style_ids": [str(member["style_id"])],
        "view": "quality",
        "expected_source": unknown.json()["source_reference"],
        "page_size": 1,
    }
    quality = client.get("/api/dashboard/sales-report", params=quality_params)
    assert quality.status_code == 200, quality.text
    body = quality.json()
    assert body["counts"]["unmapped_skus"] >= 1
    assert body["counts"]["excluded_entities"] == 1
    assert body["selected_entity_count"] == 1
    assert body["has_more"]
    assert "entities" not in body and "rankings" not in body
    next_quality = client.get(
        "/api/dashboard/sales-report",
        params=quality_params
        | {
            "page": 2,
            "expected_snapshot": body["snapshot"],
        },
    )
    assert next_quality.status_code == 200, next_quality.text
    assert next_quality.json()["snapshot"] == body["snapshot"]
    assert next_quality.json()["items"][0]["key"] != body["items"][0]["key"]
    for changed in (
        {"page": 2},
        {"expected_source": "f" * 64},
        {"quality_filter": "unmapped", "expected_snapshot": body["snapshot"]},
        {"page_size": 2, "expected_snapshot": body["snapshot"]},
    ):
        conflict = client.get(
            "/api/dashboard/sales-report", params=quality_params | changed
        )
        assert conflict.status_code == 409, conflict.text
    only_unmapped = client.get(
        "/api/dashboard/sales-report",
        params=quality_params | {"quality_filter": "unmapped"},
    )
    assert only_unmapped.status_code == 200, only_unmapped.text
    assert all(item["kind"] == "unmapped" for item in only_unmapped.json()["items"])
    assert "quality_filter" not in unknown.json()["query"]
    assert (
        client.get(
            "/api/dashboard/sales-report", params=params | {"quality_filter": "all"}
        ).status_code
        == 422
    )
    historical_day = (REPORT_DATE - timedelta(days=1)).isoformat()
    historical = client.get(
        "/api/dashboard/sales-report",
        params={
            "cycle": "custom",
            "anchor_date": historical_day,
            "from_date": historical_day,
            "to_date": historical_day,
            "as_of": REPORT_DATE.isoformat(),
            "trend_periods": 1,
            "comparison": "none",
            "return_basis": "report_date",
        },
    )
    assert historical.status_code == 200, historical.text
    assert (
        historical.json()["provenance"]["latest_business_report_date"]
        == REPORT_DATE.isoformat()
    )
    assert (
        historical.json()["provenance"]["latest_return_report_date"]
        == REPORT_DATE.isoformat()
    )
    unknown_calendar = client.get(
        "/api/dashboard/sales-report",
        params=params
        | {
            "style_ids": [str(member["style_id"])],
            "view": "calendar",
            "expected_snapshot": unknown.json()["snapshot"],
        },
    )
    assert unknown_calendar.status_code == 200, unknown_calendar.text
    assert all(
        day["values"]["units"] is None for day in unknown_calendar.json()["days"]
    )
    assert all(
        day["quality"]["units"]["value_state"] == "identity_unmapped"
        for day in unknown_calendar.json()["days"]
    )
    record_params: dict[str, Any] = {
        "from": REPORT_DATE.isoformat(),
        "to": REPORT_DATE.isoformat(),
        "return_basis": "report_date",
        "sku_ids": [str(member["sku_id"])],
        "report_type": "return_report",
        "page_size": 1,
    }
    unmapped_records = client.get("/api/dashboard/sales-records", params=record_params)
    assert unmapped_records.status_code == 200, unmapped_records.text
    assert unmapped_records.json()["unmapped_sku_count"] == 1
    assert not unmapped_records.json()["observations"]
    with engine.begin() as connection:
        keys = (
            connection.execute(
                sa.text(
                    "SELECT DISTINCT report_source_scope_id,seller_sku_ma"
                    "tch_sha256,seller_sku_match_bytes FROM report_source"
                    "_keys WHERE site_id=1"
                )
            )
            .mappings()
            .all()
        )
        for index, source in enumerate(keys):
            connection.execute(
                sa.text("""INSERT INTO product_catalog_mappings(
                catalog_version_id,site_id,report_source_scope_id,
                marketplace_scope_code,seller_sku_match_sha256,
                seller_sku_match_bytes,sku_id,decision_source,
                actor_user_id,evidence_digest)
                VALUES(:catalog,1,:scope,'amazon_us',:sha,:value,
                  :sku,'catalog_import',:actor,:digest)"""),
                {
                    "catalog": style_analytics_case.catalog_version_id,
                    "scope": source["report_source_scope_id"],
                    "sha": source["seller_sku_match_sha256"],
                    "value": source["seller_sku_match_bytes"],
                    "sku": member["sku_id"],
                    "actor": style_analytics_case.publication_case.owner_user_id,
                    "digest": hashlib.sha256(
                        f"report-synthetic-{index}".encode()
                    ).digest(),
                },
            )
    multi_params = params | {
        "comparison_modes": ["previous", "year_over_year"],
        "comparison_dates": [(REPORT_DATE - timedelta(days=28)).isoformat()],
    }
    multi = client.get("/api/dashboard/sales-report", params=multi_params)
    assert multi.status_code == 200, multi.text
    multi_report = SalesReportResponse.model_validate(multi.json())
    assert len(multi_report.comparisons) == 3
    assert multi_report.comparison == multi_report.comparisons[0]
    period_ids = {period.window.period_id for period in multi_report.periods}
    assert len(period_ids) == len(multi_report.periods)
    assert all(
        comparison.baseline_period_id in period_ids
        for comparison in multi_report.comparisons
    )
    assert all(len(entity.comparisons) == 3 for entity in multi_report.entities)
    expanded_params = params | {
        "cycle": "month",
        "comparison": "none",
        "trend_periods": 1,
        "comparison_dates": [
            date(2024 + i // 12, i % 12 + 1, 1).isoformat() for i in range(30)
        ],
    }
    expanded = client.get("/api/dashboard/sales-report", params=expanded_params)
    assert expanded.status_code == 200, expanded.text
    expanded_value = expanded.json()
    assert len(expanded_value["comparisons"]) == 30
    assert len({p["window"]["period_id"] for p in expanded_value["periods"]}) == len(
        expanded_value["periods"]
    )
    assert all(
        len(entity["comparisons"]) == 30 for entity in expanded_value["entities"]
    )
    too_many = client.get(
        "/api/dashboard/sales-report",
        params=expanded_params | {"comparison_modes": ["previous"]},
    )
    assert too_many.status_code == 422
    expanded_brief = client.get(
        "/api/dashboard/sales-report",
        params=expanded_params
        | {
            "view": "brief",
            "sections": ["summary", "comparisons"],
            "expected_source": expanded_value["source_reference"],
        },
    )
    assert expanded_brief.status_code == 200, expanded_brief.text
    assert len(expanded_brief.json()["comparisons"]) == 30
    multi_sources = client.get(
        "/api/dashboard/sales-report",
        params=multi_params
        | {"view": "sources", "expected_snapshot": multi_report.snapshot},
    )
    assert multi_sources.status_code == 200, multi_sources.text
    assert multi_sources.json()["snapshot"] == multi_report.snapshot
    records = client.get("/api/dashboard/sales-records", params=record_params)
    assert records.status_code == 200, records.text
    assert records.headers["cache-control"] == "no-store"
    data = records.json()
    assert len(data["observations"]) == 1 and data["has_more"]
    assert data["observations"][0]["sku_id"] == str(member["sku_id"])
    assert data["observations"][0]["reason_label"]
    assert (
        not {"order_id", "customer_comments", "ordered_product_sales"}
        & data["observations"][0]["values"].keys()
    )
    page2 = client.get(
        "/api/dashboard/sales-records",
        params=record_params | {"page": 2, "expected_snapshot": data["snapshot"]},
    )
    assert page2.status_code == 200, page2.text
    assert (
        data["observations"][0]["source_key_id"]
        != page2.json()["observations"][0]["source_key_id"]
    )
    assert (
        sum(
            row["values"]["quantity"]
            for row in data["observations"] + page2.json()["observations"]
        )
        == 3
    )
    assert (
        client.get(
            "/api/dashboard/sales-records", params=record_params | {"page": 2}
        ).status_code
        == 409
    )
    assert (
        client.get(
            "/api/dashboard/sales-records",
            params=record_params | {"expected_snapshot": "0" * 64},
        ).status_code
        == 409
    )
    assert (
        client.get(
            "/api/dashboard/sales-records",
            params=record_params | {"sku_ids": ["999999"]},
        ).status_code
        == 404
    )
    assert (
        client.get(
            "/api/dashboard/sales-records",
            params=record_params | {"sku_ids": [str(member["sku_id"])] * 2},
        ).status_code
        == 422
    )
    anonymous = TestClient(client.app)
    try:
        assert (
            anonymous.get(
                "/api/dashboard/sales-records", params=record_params
            ).status_code
            == 401
        )
    finally:
        anonymous.close()
    available = client.get(
        "/api/dashboard/sales-availability",
        params={"from": REPORT_DATE.isoformat(), "to": REPORT_DATE.isoformat()},
    )
    assert available.status_code == 200, available.text
    assert available.json()["days"][0]["business_report"] is not None
    # Custom ranges reuse all authoritative quantities, identity bounds and projections.
    custom_params: dict[str, str | int | list[str]] = {
        "cycle": "custom",
        "anchor_date": REPORT_DATE.isoformat(),
        "from_date": (REPORT_DATE - timedelta(days=1)).isoformat(),
        "to_date": REPORT_DATE.isoformat(),
        "as_of": REPORT_DATE.isoformat(),
        "comparison_modes": ["previous", "year_over_year"],
        "entity_trend": "true",
        "return_basis": "report_date",
        "trend_periods": 2,
    }
    custom = client.get("/api/dashboard/sales-report", params=custom_params)
    assert custom.status_code == 200, custom.text
    custom_value = custom.json()
    current_custom = next(
        p
        for p in custom_value["periods"]
        if p["window"]["period_id"] == custom_value["current_period_id"]
    )
    assert current_custom["facts"]["values"] == {"units": 3, "returns": 3}
    assert current_custom["coverage"]["business_report"]["expected_days"] == 2
    assert current_custom["coverage"]["business_report"]["published_days"] == 1
    assert all(
        c["alignment"] == "custom_equal_days" for c in custom_value["comparisons"]
    )
    custom_brief = client.get(
        "/api/dashboard/sales-report",
        params=custom_params
        | {
            "view": "brief",
            "sections": ["summary", "rankings", "reasons"],
            "expected_source": custom_value["source_reference"],
        },
    )
    assert custom_brief.status_code == 200, custom_brief.text
    assert (
        custom_brief.json()["periods"][0]["values"] == current_custom["facts"]["values"]
    )
    assert (
        sum(
            r["quantity"]
            for r in custom_brief.json()["reasons"][custom_value["current_period_id"]]
        )
        == 3
    )
    custom_bad = client.get(
        "/api/dashboard/sales-report",
        params=custom_params
        | {"comparison_dates": [(REPORT_DATE - timedelta(days=1)).isoformat()]},
    )
    assert custom_bad.status_code == 422
    custom_unknown = client.get(
        "/api/dashboard/sales-report", params=custom_params | {"sku_ids": ["999999"]}
    )
    assert custom_unknown.status_code == 404
    custom_stale = client.get(
        "/api/dashboard/sales-report",
        params=custom_params | {"expected_source": "0" * 64},
    )
    assert custom_stale.status_code == 409
    # Brief references share sources while snapshots stay actor-bound.
    full = client.get("/api/dashboard/sales-report", params=params)
    assert full.status_code == 200, full.text
    reference = full.json()["source_reference"]
    brief = client.get(
        "/api/dashboard/sales-report",
        params=params
        | {
            "view": "brief",
            "sections": ["summary", "reasons"],
            "expected_source": reference,
        },
    )
    assert brief.status_code == 200, brief.text
    current = next(
        p
        for p in full.json()["periods"]
        if p["window"]["period_id"] == full.json()["current_period_id"]
    )
    assert brief.json()["periods"][0]["values"] == current["facts"]["values"]
    assert brief.json()["periods"][0]["quality"] == current["facts"]["quality"]
    assert brief.json()["snapshot"] == full.json()["snapshot"]
    assert not brief.json()["entities"]
    assert "return_sales_ratio" not in full.json()
    assert "include_return_sales_ratio" not in full.json()["query"]
    ratio_params = params | {
        "include_return_sales_ratio": True,
        "expected_source": reference,
    }
    ratio_full = client.get("/api/dashboard/sales-report", params=ratio_params)
    assert ratio_full.status_code == 200, ratio_full.text
    ratio_body = ratio_full.json()
    assert ratio_body["source_reference"] == reference
    assert ratio_body["snapshot"] == full.json()["snapshot"]
    ratio = ratio_body["return_sales_ratio"]
    assert (ratio["units"], ratio["returns"]) == (
        current["facts"]["values"]["units"],
        current["facts"]["values"]["returns"],
    )
    ratio_brief = client.get(
        "/api/dashboard/sales-report",
        params=ratio_params | {"view": "brief", "sections": ["summary"]},
    )
    assert ratio_brief.status_code == 200, ratio_brief.text
    assert ratio_brief.json()["return_sales_ratio"] == ratio
    ratio_ranking = client.get(
        "/api/dashboard/sales-report",
        params=ratio_params | {"view": "ranking", "ranking_by": "returns"},
    )
    assert ratio_ranking.status_code == 200, ratio_ranking.text
    ratio_entities = {item["entity_id"]: item for item in ratio_body["entities"]}
    assert ratio_ranking.json()["items"]
    for item in ratio_ranking.json()["items"]:
        entity = ratio_entities[item["entity_id"]]
        assert item["return_sales_ratio"] == entity["return_sales_ratio"]
        assert item["return_sales_ratio"]["returns"] == item["quantity"]
        assert (
            item["return_sales_ratio"]["units"]
            == entity["periods"][ratio_body["current_period_id"]]["values"]["units"]
        )
    sales_ranking = client.get(
        "/api/dashboard/sales-report",
        params=ratio_params
        | {"view": "ranking", "ranking_by": "units", "page_size": 1},
    )
    assert sales_ranking.status_code == 200, sales_ranking.text
    sales_items = sales_ranking.json()["items"]
    if sales_ranking.json()["has_more"]:
        following = client.get(
            "/api/dashboard/sales-report",
            params=ratio_params
            | {
                "view": "ranking",
                "ranking_by": "units",
                "page_size": 1,
                "page": 2,
                "expected_snapshot": sales_ranking.json()["snapshot"],
            },
        )
        assert following.status_code == 200, following.text
        sales_items += following.json()["items"]
    assert [item["quantity"] for item in sales_items] == sorted(
        [item["quantity"] for item in sales_items], reverse=True
    )
    for item in sales_items:
        entity = ratio_entities[item["entity_id"]]
        assert (
            item["quantity"]
            == entity["periods"][ratio_body["current_period_id"]]["values"]["units"]
        )
        assert (
            item["total_returns"]
            == entity["periods"][ratio_body["current_period_id"]]["values"]["returns"]
        )
    assert all(
        "return_sales_ratio" not in period["facts"] for period in ratio_body["periods"]
    )
    # Notes share the effective return joins, while default reports stay text-free.
    notes_params: dict[str, Any] = {
        "from_date": REPORT_DATE.isoformat(),
        "to_date": REPORT_DATE.isoformat(),
        "return_basis": "report_date",
        "style_ids": str(member["style_id"]),
        "page_size": 1,
    }
    notes = client.get("/api/dashboard/return-comments", params=notes_params)
    assert notes.status_code == 200, notes.text
    overview = notes.json()
    assert overview["items"] == [] and overview["can_read_text"]
    assert overview["summary"]["return_units"] == current["facts"]["values"]["returns"]
    assert (
        overview["summary"]["valid_records"]
        == overview["summary"]["with_comment_records"]
        + overview["summary"]["without_comment_records"]
    )
    preview_params: dict[str, Any] = notes_params | {
        "view": "previews",
        "expected_snapshot": overview["snapshot"],
    }
    first_notes = client.get("/api/dashboard/return-comments", params=preview_params)
    assert first_notes.status_code == 200, first_notes.text
    note_page = first_notes.json()
    assert note_page["items"] and note_page["has_more"]
    assert len(first_notes.content) <= 32768
    note = note_page["items"][0]
    assert set(note).isdisjoint(
        {"order_id", "license_plate_number", "customer_comments"}
    )
    assert note["quantity"] > 0 and note["text"]
    next_notes = client.get(
        "/api/dashboard/return-comments",
        params=preview_params
        | {"page": note_page["next_page"], "offset": note_page["next_offset"]},
    )
    assert next_notes.status_code == 200, next_notes.text
    assert next_notes.json()["items"][0]["source_key_id"] != note["source_key_id"]
    detail_params: dict[str, Any] = notes_params | {
        "view": "detail",
        "source_key_id": note["source_key_id"],
        "expected_snapshot": overview["snapshot"],
    }
    detail = client.get("/api/dashboard/return-comments", params=detail_params)
    assert detail.status_code == 200, detail.text
    assert detail.json()["items"][0]["text"].startswith(note["text"])
    assert len(detail.content) <= 16384
    for changed, status in [
        ({"expected_snapshot": "f" * 64}, 409),
        ({"source_key_id": "9999999"}, 404),
    ]:
        assert (
            client.get(
                "/api/dashboard/return-comments", params=detail_params | changed
            ).status_code
            == status
        )
    assert (
        client.get(
            "/api/dashboard/return-comments", params=notes_params | {"page_size": 21}
        ).status_code
        == 422
    )
    assert (
        client.get(
            "/api/dashboard/return-comments",
            params=preview_params | {"page": 4, "offset": 3},
        ).status_code
        == 422
    )
    filtered_notes = client.get(
        "/api/dashboard/return-comments",
        params=notes_params
        | {"filter_reason": True, "reason_code": note["reason_code"]},
    )
    assert filtered_notes.status_code == 200, filtered_notes.text
    assert (
        filtered_notes.json()["summary"]["return_units"]
        <= overview["summary"]["return_units"]
    )
    # Exercise ICU filtering and unicode boundaries on one large synthetic value.
    # No original report row or real business data is changed.
    from app.analytics.return_comments import REDACTION_PATTERNS
    from app.analytics.return_comments_repository import filtered_comment_expression

    from tests.integration.test_authentication_api import _create_user, _login

    expression = filtered_comment_expression().replace(
        "report_rows.customer_comments", ":synthetic_comment"
    )
    synthetic_comment = (
        "中🙂" * 10000
        + " email@example.test 123-1234567-1234567 +1 (212) 555-0199 tail"
    )
    regex_params = {
        f"redact_{i}": pattern for i, pattern in enumerate(REDACTION_PATTERNS)
    } | {"synthetic_comment": synthetic_comment}
    with engine.connect() as notes_connection:
        filtered = notes_connection.scalar(
            sa.text("SELECT " + expression), regex_params
        )
        assert isinstance(filtered, str)
        assert (
            "email@example.test" not in filtered
            and "123-1234567-1234567" not in filtered
        )
        assert "555-0199" not in filtered and filtered.endswith("tail")
        assert filtered.startswith("中🙂" * 10000) and "[redacted]" in filtered
        segments = [
            notes_connection.scalar(
                sa.text(f"SELECT SUBSTRING({expression},:start,2048)"),
                regex_params | {"start": offset + 1},
            )
            for offset in range(0, len(filtered), 2048)
        ]
        assert "".join(segments) == filtered

    # Optional local end-to-end check uses this same disposable MySQL fixture,
    # the real authenticated API and the existing frontend build. No real roles
    # or accounts are changed, and the normal backend CI has no browser dependency.
    import os

    if browser_script := os.getenv("CLSEN_RETURN_COMMENTS_BROWSER_SCRIPT"):
        import socket
        import subprocess
        import threading
        import time
        from pathlib import Path

        import uvicorn
        from fastapi import FastAPI
        from fastapi.responses import FileResponse
        from fastapi.staticfiles import StaticFiles

        app = cast(FastAPI, client.app)
        build = Path(browser_script).parent / "build"
        app.mount("/assets", StaticFiles(directory=build / "assets"))

        @app.get("/products/reports", include_in_schema=False)
        def browser_report() -> FileResponse:
            return FileResponse(build / "index.html")

        _, browser_user = _create_user(
            engine, role="data_manager", password="synthetic browser notes"
        )
        with socket.socket() as browser_socket:
            browser_socket.bind(("127.0.0.1", 0))
            browser_port = browser_socket.getsockname()[1]
        server = uvicorn.Server(
            uvicorn.Config(
                app,
                host="127.0.0.1",
                port=browser_port,
                log_level="warning",
                access_log=False,
                lifespan="off",
            )
        )
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        try:
            for _ in range(100):
                if server.started:
                    break
                time.sleep(0.05)
            assert server.started
            completed = subprocess.run(
                [
                    "node",
                    browser_script,
                    str(browser_port),
                    browser_user,
                    str(member["style_id"]),
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                timeout=60,
            )
            assert completed.returncode == 0, completed.stdout + completed.stderr
        finally:
            server.should_exit = True
            thread.join(timeout=10)
            assert not thread.is_alive()

    _, notes_viewer = _create_user(
        engine, role="viewer", password="synthetic notes viewer"
    )
    viewer_client = TestClient(client.app)
    try:
        _login(viewer_client, username=notes_viewer, password="synthetic notes viewer")
        viewer_notes = viewer_client.get(
            "/api/dashboard/return-comments", params=notes_params
        )
        assert viewer_notes.status_code == 200, viewer_notes.text
        assert (
            not viewer_notes.json()["can_read_text"]
            and not viewer_notes.json()["items"]
        )
        assert (
            viewer_client.get(
                "/api/dashboard/return-comments",
                params=notes_params | {"view": "previews"},
            ).status_code
            == 403
        )
        assert (
            viewer_client.get(
                "/api/dashboard/return-comments", params=detail_params
            ).status_code
            == 403
        )
    finally:
        viewer_client.close()
    stale = client.get(
        "/api/dashboard/sales-report",
        params=params | {"view": "brief", "expected_source": "0" * 64},
    )
    assert stale.status_code == 409
    from app.analytics.report_models import SalesReportQuery

    repository = MySqlSalesReportRepository(engine)
    query = SalesReportQuery(
        anchor_date=REPORT_DATE,
        as_of=REPORT_DATE,
        return_basis="report_date",
        trend_periods=2,
    )
    first_actor = repository.report(
        site_id=1,
        site_code="amazon_us",
        reporting_timezone="America/Los_Angeles",
        query=query,
        principal_binding="demo-first-actor",
    )
    assert isinstance(first_actor, SalesReportResponse)
    second_actor = repository.report(
        site_id=1,
        site_code="amazon_us",
        reporting_timezone="America/Los_Angeles",
        query=query.model_copy(
            update={"expected_source": first_actor.source_reference}
        ),
        principal_binding="demo-second-actor",
    )
    assert isinstance(second_actor, SalesReportResponse)
    assert first_actor.snapshot != second_actor.snapshot
    assert first_actor.source_reference == second_actor.source_reference
    with pytest.raises(AnalysisRevisionConflict):
        repository.report(
            site_id=1,
            site_code="amazon_us",
            reporting_timezone="America/Los_Angeles",
            query=query.model_copy(update={"expected_snapshot": first_actor.snapshot}),
            principal_binding="demo-second-actor",
        )
    first = client.get("/api/dashboard/sales-report", params=params)
    assert first.status_code == 200, first.text
    result = SalesReportResponse.model_validate_json(first.text)
    import app.analytics.report_repository as report_module

    calls: list[None] = []
    aggregate = aggregate_totals

    def counted(*args: Any, **kwargs: Any) -> Any:
        calls.append(None)
        return aggregate(*args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(report_module, "aggregate_totals", counted)
        fast = client.get(
            "/api/dashboard/sales-report",
            params=params
            | {
                "view": "brief",
                "sections": ["summary"],
                "expected_source": result.source_reference,
            },
        )
    assert fast.status_code == 200, fast.text
    assert len(calls) == 1  # Only the root current period; no object histories.
    parent = next(
        p for p in result.periods if p.window.period_id == result.current_period_id
    )
    assert fast.json()["periods"][0]["values"] == parent.facts.values.model_dump(
        mode="json"
    )
    assert fast.json()["periods"][0]["quality"] == parent.facts.quality.model_dump(
        mode="json"
    )
    assert fast.json()["snapshot"] == result.snapshot
    assert "sql_execute;dur=" in fast.headers["server-timing"]
    lean = client.get(
        "/api/dashboard/sales-report",
        params=params
        | {
            "entity_periods": "comparison",
            "expected_source": result.source_reference,
        },
    )
    assert lean.status_code == 200, lean.text
    projected = lean.json()
    assert projected["source_reference"] == result.source_reference
    assert projected["rankings"] == result.model_dump(mode="json")["rankings"]
    expected_ids = {
        result.current_period_id,
        *(c.baseline_period_id for c in result.comparisons),
    }
    old_entities = {e.entity_id: e for e in result.entities}
    for item in projected["entities"]:
        assert set(item["periods"]) == expected_ids
        for period_id, facts in item["periods"].items():
            assert facts == old_entities[item["entity_id"]].periods[
                period_id
            ].model_dump(mode="json")
    picks = client.get(
        "/api/catalog/styles",
        params={
            "picker": "true",
            "report_source_scope_id": result.report_source_scope_id,
        },
    )
    assert picks.status_code == 200, picks.text
    assert "metrics" not in picks.text and "seller_sku" not in picks.text
    assert picks.json()["catalog_version_id"] == result.provenance.catalog_version_id
    sku_choices = client.get(
        f"/api/catalog/styles/{member['style_id']}",
        params={
            "picker": "true",
            "report_source_scope_id": result.report_source_scope_id,
        },
    )
    assert sku_choices.status_code == 200, sku_choices.text
    assert str(member["sku_id"]) in {
        v["sku_id"] for v in sku_choices.json()["variants"]
    }
    current = next(
        p for p in result.periods if p.window.period_id == result.current_period_id
    )
    assert current.facts.values.units is not None
    assert current.facts.quality.units.is_partial
    assert current.coverage["business_report"].published_days == 1
    assert (
        sum(r.quantity for r in current.facts.return_reasons)
        == current.facts.values.returns
    )
    assert len({p.window.period_id for p in result.periods}) == len(result.periods)
    assert '"sales"' not in first.text and "ordered_product_sales" not in first.text
    assert "reason_rankings" not in first.json()
    assert "include_reason_rankings" not in first.json()["query"]
    reason_response = client.get(
        "/api/dashboard/sales-report",
        params=params | {"include_reason_rankings": "true", "ranking_limit": 1},
    )
    assert reason_response.status_code == 200, reason_response.text
    reason_report = SalesReportResponse.model_validate_json(reason_response.text)
    ranking_params = params | {
        "include_reason_rankings": "true",
        "ranking_limit": 1,
        "view": "ranking",
        "expected_source": reason_report.source_reference,
        "page_size": 1,
    }
    ranking_page = client.get("/api/dashboard/sales-report", params=ranking_params)
    assert ranking_page.status_code == 200, ranking_page.text
    ranking_body = ranking_page.json()
    assert ranking_body["schema_version"] == "clsen-sales-report-ranking-v1"
    original_rank = reason_report.rankings["highest_returns"]
    assert ranking_body["total_items"] == original_rank.total_eligible
    assert ranking_body["excluded_count"] == original_rank.excluded_count
    assert ranking_body["items"][0]["entity_id"] == original_rank.entries[0].entity_id
    ids = [item["entity_id"] for item in ranking_body["items"]]
    while ranking_body["has_more"]:
        ranking_page = client.get(
            "/api/dashboard/sales-report",
            params=ranking_params
            | {
                "page": ranking_body["next_page"],
                "expected_snapshot": ranking_body["snapshot"],
            },
        )
        assert ranking_page.status_code == 200, ranking_page.text
        ranking_body = ranking_page.json()
        ids.extend(item["entity_id"] for item in ranking_body["items"])
    assert len(ids) == len(set(ids)) == original_rank.total_eligible
    first_rank = client.get("/api/dashboard/sales-report", params=ranking_params).json()
    for changed in (
        {"page": 2},
        {"expected_source": "f" * 64},
        {"page_size": 2, "expected_snapshot": first_rank["snapshot"]},
        {
            "ranking_by": "reason",
            "reason_code": "unknown",
            "expected_snapshot": first_rank["snapshot"],
        },
    ):
        conflict = client.get(
            "/api/dashboard/sales-report", params=ranking_params | changed
        )
        assert conflict.status_code == 409, conflict.text
    assert reason_report.reason_rankings
    reason_code = reason_report.reason_rankings[0].code
    reason_page = client.get(
        "/api/dashboard/sales-report",
        params=ranking_params
        | {"ranking_by": "reason"}
        | ({"reason_code": reason_code} if reason_code is not None else {}),
    )
    assert reason_page.status_code == 200, reason_page.text
    assert (
        reason_page.json()["items"][0]["entity_id"]
        == reason_report.reason_rankings[0].ranking.entries[0].entity_id
    )
    assert "ranking_by" not in reason_response.json()["query"]
    assert "reason_code" not in reason_response.json()["query"]
    reason_entities = {entity.entity_id: entity for entity in reason_report.entities}
    for reason_rank in reason_report.reason_rankings:
        assert reason_rank.ranking.entries
        assert reason_rank.ranking.total_eligible > 0
        assert all(
            entry.entity_id in reason_entities for entry in reason_rank.ranking.entries
        )
        quantities = [
            next(
                (
                    item.quantity
                    for item in entity.periods[
                        reason_report.current_period_id
                    ].return_reasons
                    if item.code == reason_rank.code
                ),
                0,
            )
            for entity in reason_entities.values()
            if entity.periods[reason_report.current_period_id].values.returns
            is not None
            and entity.mapped_sku_count > 0
            and entity.status == "enabled"
        ]
        leader = reason_entities[reason_rank.ranking.entries[0].entity_id]
        assert next(
            (
                item.quantity
                for item in leader.periods[
                    reason_report.current_period_id
                ].return_reasons
                if item.code == reason_rank.code
            ),
            0,
        ) == max(quantities)
    reason_brief = client.get(
        "/api/dashboard/sales-report",
        params=params
        | {
            "include_reason_rankings": "true",
            "ranking_limit": 1,
            "view": "brief",
            "sections": ["summary", "reasons", "entities"],
            "expected_source": reason_report.source_reference,
        },
    )
    assert reason_brief.status_code == 200, reason_brief.text
    assert (
        reason_brief.json()["reason_rankings"]
        == reason_response.json()["reason_rankings"]
    )
    summary_only = client.get(
        "/api/dashboard/sales-report",
        params=params | {"include_reason_rankings": "true", "view": "brief"},
    )
    assert summary_only.status_code == 200, summary_only.text
    assert "reason_rankings" not in summary_only.json()
    # The opt-in changes presentation, not the quantity/source identity.
    opted = client.get(
        "/api/dashboard/sales-report",
        params=params
        | {
            "include_reason_rankings": "true",
            "expected_source": result.source_reference,
        },
    )
    assert opted.status_code == 200, opted.text
    assert opted.json()["snapshot"] == result.snapshot
    calendar_params = params | {
        "view": "calendar",
        "expected_source": result.source_reference,
        "expected_snapshot": result.snapshot,
    }
    calendar = client.get("/api/dashboard/sales-report", params=calendar_params)
    assert calendar.status_code == 200, calendar.text
    daily = calendar.json()
    assert calendar.headers["cache-control"] == "no-store"
    assert daily["snapshot"] == result.snapshot
    assert daily["source_reference"] == result.source_reference
    assert daily["window"]["period_id"] == result.current_period_id
    assert len(daily["days"]) == current.coverage["business_report"].expected_days
    assert (
        sum(d["values"]["units"] or 0 for d in daily["days"])
        == current.facts.values.units
    )
    assert (
        sum(d["values"]["returns"] or 0 for d in daily["days"])
        == current.facts.values.returns
    )
    observed = next(d for d in daily["days"] if d["date"] == REPORT_DATE.isoformat())
    assert observed["business_published"] and observed["return_published"]
    assert observed["values"]["units"] == current.facts.values.units
    missing = next(d for d in daily["days"] if d["date"] != REPORT_DATE.isoformat())
    assert missing["values"]["units"] is None and not missing["business_published"]
    assert (
        '"return_reasons"' not in calendar.text
    )  # compact daily quantities, not source rows
    assert (
        client.get(
            "/api/dashboard/sales-report",
            params=calendar_params | {"expected_snapshot": "0" * 64},
        ).status_code
        == 409
    )
    assert (
        client.get(
            "/api/dashboard/sales-report",
            params=params | {"view": "calendar", "sku_ids": ["999999999"]},
        ).status_code
        == 404
    )
    leap = client.get(
        "/api/dashboard/sales-report",
        params=params
        | {
            "view": "calendar",
            "cycle": "year",
            "anchor_date": "2024-12-31",
            "as_of": "2024-12-31",
            "comparison": "none",
            "trend_periods": 1,
        },
    )
    assert leap.status_code == 200, leap.text
    assert len(leap.json()["days"]) == 366
    assert leap.json()["days"][59]["date"] == "2024-02-29"
    assert len(leap.content) < 1_048_576
    style_ids = [e.style_id for e in result.entities]
    assert style_ids
    comparison = client.get(
        "/api/dashboard/sales-report",
        params=params
        | {"style_ids": style_ids, "view": "entities", "entity_trend": True},
    )
    assert comparison.status_code == 200, comparison.text
    assert {e["style_id"] for e in comparison.json()["entities"]} == set(style_ids)
    for cycle in ("month", "quarter", "year"):
        larger = client.get(
            "/api/dashboard/sales-report", params=params | {"cycle": cycle}
        )
        assert larger.status_code == 200, larger.text
    # Fine-grained buckets reuse three batch reads, never one read per day/SKU.
    for detail_cycle, grain in (
        ("week", "day"),
        ("month", "day"),
        ("quarter", "month"),
        ("year", "month"),
    ):
        captured: list[str] = []

        def capture(
            _conn: Any,
            _cursor: Any,
            statement: str,
            _params: Any,
            _context: Any,
            _many: Any,
            target: list[str] = captured,
        ) -> None:
            if "GROUP BY w.period_id" in statement:
                target.append(statement)

        sa.event.listen(engine, "before_cursor_execute", capture)
        try:
            detail_params = params | {
                "cycle": detail_cycle,
                "breakdown": grain,
                "entity_trend": True,
                "sku_ids": [str(member["sku_id"])],
                "dimension": "sku",
            }
            detail = client.get("/api/dashboard/sales-report", params=detail_params)
        finally:
            sa.event.remove(engine, "before_cursor_execute", capture)
        assert detail.status_code == 200, detail.text
        detail_body = detail.json()
        assert len(captured) == 3
        periods = {p["window"]["period_id"]: p for p in detail_body["periods"]}
        ids = detail_body["breakdown_period_ids"]
        assert ids and len(ids) == len(set(ids))
        root = periods[detail_body["current_period_id"]]
        assert periods[ids[0]]["window"]["from_date"] == root["window"]["from_date"]
        assert periods[ids[-1]]["window"]["to_date"] == root["window"]["to_date"]
        for metric in ("units", "returns"):
            assert (
                sum(periods[i]["facts"]["values"][metric] or 0 for i in ids)
                == root["facts"]["values"][metric]
            )
            assert all(
                detail_body["entities"][0]["periods"][i]["values"][metric]
                == periods[i]["facts"]["values"][metric]
                for i in ids
            )
        if grain == "day":
            assert any(periods[i]["facts"]["values"]["units"] is None for i in ids)
        brief_detail = client.get(
            "/api/dashboard/sales-report",
            params=detail_params
            | {
                "view": "brief",
                "sections": ["summary", "trend", "entities"],
                "expected_source": detail_body["source_reference"],
            },
        )
        assert brief_detail.status_code == 200, brief_detail.text
        assert brief_detail.json()["breakdown_period_ids"] == ids
        assert brief_detail.json()["snapshot"] == detail_body["snapshot"]
        assert (
            client.get(
                "/api/dashboard/sales-report",
                params=detail_params
                | {
                    "breakdown": "week" if grain == "day" else "day",
                    "expected_source": detail_body["source_reference"],
                },
            ).status_code
            == 409
        )
    repository = MySqlSalesReportRepository(style_analytics_case.engine)
    assert (
        repository.availability(
            site_id=999999,
            site_code="other",
            reporting_timezone="UTC",
            from_date=REPORT_DATE,
            to_date=REPORT_DATE,
            principal_binding="other",
        )["source_scope_state"]
        == "missing"
    )
    assert (
        client.get(
            "/api/dashboard/sales-report", params=params | {"sku_ids": ["999999999"]}
        ).status_code
        == 404
    )
    assert (
        client.get(
            "/api/dashboard/sales-report",
            params=params | {"expected_snapshot": "f" * 64},
        ).status_code
        == 409
    )
    sources = client.get(
        "/api/dashboard/sales-report",
        params=params
        | {
            "view": "sources",
            "page_size": 1,
            "expected_source": result.source_reference,
        },
    )
    assert sources.status_code == 200, sources.text
    assert sources.json()["source_reference"] == result.source_reference
    for view in ("sources", "calendar"):
        stale = client.get(
            "/api/dashboard/sales-report",
            params=params | {"view": view, "expected_source": "0" * 64},
        )
        assert stale.status_code == 409
    if sources.json()["has_more"]:
        second = client.get(
            "/api/dashboard/sales-report",
            params=params
            | {
                "view": "sources",
                "page_size": 1,
                "page": 2,
                "expected_snapshot": sources.json()["snapshot"],
                "expected_source": sources.json()["source_reference"],
            },
        )
        assert second.status_code == 200, second.text
        assert second.json()["snapshot"] == sources.json()["snapshot"]
        assert second.json()["source_reference"] == result.source_reference


def test_analysis_matches_existing_card_and_source_rows(
    style_analytics_case: ApprovedStyleAnalyticsCase,
) -> None:
    engine = style_analytics_case.engine
    current = MySqlStyleAnalyticsRepository(engine)
    ledger = current.ledger(
        site_id=1,
        from_date=REPORT_DATE,
        to_date=REPORT_DATE,
        return_basis="report_date",
    )
    style_id = int(ledger.rows[0].style_id)
    card = current.card(
        site_id=1,
        style_id=style_id,
        from_date=REPORT_DATE,
        to_date=REPORT_DATE,
        return_basis="report_date",
        dimension="total",
    )
    repository = MySqlSalesAnalysisRepository(engine)
    kwargs: dict[str, Any] = dict(
        site_id=1,
        site_code="primary",
        currency="USD",
        style_id=style_id,
        from_date=REPORT_DATE,
        to_date=REPORT_DATE,
        return_basis="report_date",
        principal_binding="viewer:7",
    )
    result = repository.analysis(**kwargs)
    # This fixture contains an unapproved SKU: quantities and coverage retain
    # legacy parity, while analysis now also reports identity incompleteness.
    assert any(not variant.seller_sku_aliases for variant in card.variants)
    expected_metrics = quantity_metrics(card.summary.metrics).model_copy(deep=True)
    expected_metrics.units.is_partial = True
    expected_metrics.returns.is_partial = True
    assert result.summary.metrics == expected_metrics
    assert (
        result.reason_quantity_total
        == quantity_metrics(card.summary.metrics).returns.value
    )
    assert result.periods[0].metrics == result.summary.metrics
    assert result.observations == []
    for dimension in ("color", "size", "sku"):
        grouped = repository.analysis(**(kwargs | {"dimension": dimension}))
        assert grouped.snapshot != result.snapshot
        for period in grouped.periods:
            assert (
                sum(int(g.metrics.units.value or 0) for g in period.groups)
                == period.metrics.units.value
            )
            assert (
                sum(int(g.metrics.returns.value or 0) for g in period.groups)
                == period.metrics.returns.value
            )
        with pytest.raises(AnalysisRevisionConflict):
            repository.analysis(
                **(
                    kwargs
                    | {"dimension": dimension, "expected_snapshot": result.snapshot}
                )
            )
    sku_id = int(card.variants[0].sku_id)
    sku = repository.analysis(**(kwargs | {"sku_id": sku_id}))
    assert len(sku.variants) == 1
    assert not card.variants[0].seller_sku_aliases
    expected_sku_metrics = quantity_metrics(card.variants[0].metrics).model_copy(
        deep=True
    )
    expected_sku_metrics.units.is_partial = True
    expected_sku_metrics.returns.is_partial = True
    assert sku.summary.metrics == expected_sku_metrics
    with pytest.raises(AnalysisSkuNotFound):
        repository.analysis(**(kwargs | {"sku_id": 999999999}))
    with pytest.raises(StyleAnalyticsError):
        repository.analysis(**(kwargs | {"site_id": 999999}))
    with pytest.raises(AnalysisRevisionConflict):
        repository.analysis(
            **(
                kwargs
                | {
                    "expected_snapshot": result.snapshot,
                    "from_date": REPORT_DATE - timedelta(days=1),
                }
            )
        )
    for report_type in ("business_report", "return_report"):
        first = repository.analysis(
            **(
                kwargs
                | {
                    "include_source_fields": True,
                    "report_type": report_type,
                    "page_size": 1,
                }
            )
        )
        for row in first.observations:
            assert not {
                "order_id",
                "license_plate_number",
                "customer_comments",
                "ordered_product_sales",
                "ordered_product_sales_b2b",
            }.intersection(row.values)
        if first.has_more:
            second = repository.analysis(
                **(
                    kwargs
                    | {
                        "include_source_fields": True,
                        "report_type": report_type,
                        "page_size": 1,
                        "page": 2,
                        "expected_snapshot": first.snapshot,
                    }
                )
            )
            assert second.snapshot == first.snapshot
            assert {r.source_key_id for r in first.observations}.isdisjoint(
                r.source_key_id for r in second.observations
            )
            with pytest.raises(AnalysisRevisionConflict):
                repository.analysis(
                    **(
                        kwargs
                        | {
                            "include_source_fields": True,
                            "report_type": report_type,
                            "page_size": 1,
                            "page": 2,
                            "expected_snapshot": first.snapshot,
                            "principal_binding": "viewer:8",
                        }
                    )
                )

    event_args = kwargs | {
        "from_date": date(2026, 7, 31),
        "to_date": date(2026, 8, 1),
        "return_basis": "event_date",
    }
    event = repository.analysis(**event_args)
    event_card = current.card(
        site_id=1,
        style_id=style_id,
        from_date=date(2026, 7, 31),
        to_date=date(2026, 8, 1),
        return_basis="event_date",
        dimension="total",
    )
    expected_event_metrics = quantity_metrics(event_card.summary.metrics).model_copy(
        deep=True
    )
    expected_event_metrics.units.is_partial = True
    expected_event_metrics.returns.is_partial = True
    assert event.summary.metrics == expected_event_metrics
    assert event.reason_quantity_total == event.summary.metrics.returns.value
    # An event outside the report band may be unmatched to this style.
    # A global source return must never be invented as this style's return.
    if event.reason_quantity_total:
        assert event.source_report_coverage.contributing_report_date_to is not None
        assert event.source_report_coverage.contributing_report_date_to > date(
            2026, 8, 1
        )
    else:
        assert event.source_report_coverage == event_card.source_report_coverage


def test_analysis_http_contract_permissions_and_validation(
    style_api_client: TestClient,
) -> None:
    client = style_api_client
    params: dict[str, Any] = {
        "from": REPORT_DATE.isoformat(),
        "to": REPORT_DATE.isoformat(),
        "return_basis": "report_date",
    }
    directory = client.get("/api/dashboard/analysis-fields")
    assert directory.status_code == 200
    assert directory.headers["cache-control"] == "no-store"
    assert len(directory.json()["fields"]) == 35
    assert (
        next(f for f in directory.json()["fields"] if f["key"] == "customer_comments")[
            "access"
        ]
        == "restricted_not_exposed"
    )
    ledger = client.get("/api/dashboard/style-ledger", params=params).json()
    style_id = ledger["rows"][0]["style_id"]
    path = f"/api/dashboard/styles/{style_id}/analysis"
    result = client.get(path, params=params)
    assert result.status_code == 200, result.text
    body = result.json()
    expected_metrics = {
        k: v for k, v in ledger["rows"][0]["metrics"].items() if k != "sales"
    }
    assert any(not variant["seller_sku_aliases"] for variant in body["variants"])
    expected_metrics["units"]["is_partial"] = True
    expected_metrics["returns"]["is_partial"] = True
    assert body["summary"]["metrics"] == expected_metrics
    assert body["provenance"]["from"] == REPORT_DATE.isoformat()
    assert client.get(path, params=params | {"sku_id": "99999999"}).status_code == 404
    assert client.get(path, params=params | {"page_size": "101"}).status_code == 422
    assert (
        client.get(
            path, params=params | {"page": "2", "include_source_fields": "true"}
        ).status_code
        == 409
    )
    assert (
        client.get(path, params=params | {"expected_snapshot": "0" * 64}).status_code
        == 409
    )
    from app.analytics.analysis_projection import compact_analysis

    preview = client.get(
        path + "-preview", params=params | {"expected_snapshot": body["snapshot"]}
    )
    assert preview.status_code == 200, preview.text
    projected = compact_analysis(body, source_fields=False)
    assert preview.json()["summary"] == projected["summary"]
    assert preview.json()["snapshot"] == projected["snapshot"]
    assert "periods" not in preview.json()
    trend = client.get(path + "-preview", params=params | {"result_view": "trend"})
    assert trend.status_code == 200 and len(trend.json()["periods"]) == 1
    assert "summary" not in trend.json()
    breakdown = client.get(
        path + "-preview",
        params=params | {"dimension": "sku", "result_view": "breakdown"},
    )
    assert breakdown.status_code == 200, breakdown.text
    assert len(breakdown.json()["periods"][0]["groups"]) == len(body["variants"])
    assert (
        client.get(
            path + "-preview", params=params | {"result_view": "breakdown"}
        ).status_code
        == 422
    )
    client.cookies.clear()
    assert client.get(path + "-preview", params=params).status_code == 401
    assert client.get(path, params=params).status_code == 401
    assert client.get("/api/dashboard/analysis-fields").status_code == 401


def test_long_period_concurrent_analysis_preserves_existing_read(
    style_analytics_case: ApprovedStyleAnalyticsCase,
    style_api_client: TestClient,
    capsys: pytest.CaptureFixture[str],
) -> None:
    # Real MySQL reads over existing sparse synthetic publications, not a dense
    # production load profile. No publication or business write runs concurrently.
    current = MySqlStyleAnalyticsRepository(style_analytics_case.engine)
    ledger = current.ledger(site_id=1, from_date=REPORT_DATE, to_date=REPORT_DATE)
    style_id = int(ledger.rows[0].style_id)
    start = REPORT_DATE - timedelta(days=365)
    barrier = Barrier(4)

    def read_card(concurrent: bool) -> tuple[StyleCardResponse, float]:
        if concurrent:
            barrier.wait(timeout=30)
        began = perf_counter()
        card = current.card(
            site_id=1,
            style_id=style_id,
            from_date=start,
            to_date=REPORT_DATE,
            return_basis="report_date",
            dimension="total",
        )
        return card, perf_counter() - began

    def read_analysis(grain: Grain) -> tuple[SalesAnalysisResponse, float]:
        barrier.wait(timeout=30)
        began = perf_counter()
        result = MySqlSalesAnalysisRepository(style_analytics_case.engine).analysis(
            site_id=1,
            site_code="primary",
            currency="USD",
            style_id=style_id,
            from_date=start,
            to_date=REPORT_DATE,
            return_basis="report_date",
            grain=grain,
            principal_binding="synthetic-viewer:7",
        )
        return result, perf_counter() - began

    baseline, baseline_seconds = read_card(False)
    with ThreadPoolExecutor(max_workers=4) as executor:
        grains: tuple[Grain, ...] = ("day", "week", "month")
        jobs = {grain: executor.submit(read_analysis, grain) for grain in grains}
        original_job = executor.submit(read_card, True)
        results = {grain: job.result(timeout=60) for grain, job in jobs.items()}
        original, original_seconds = original_job.result(timeout=60)
    assert original.summary.metrics == baseline.summary.metrics
    measurements: dict[str, Any] = {
        "synthetic_only": True,
        "formal_evidence": False,
        "profile": "sparse_published_reports_366_days_4_concurrent_reads",
        "sku_count": baseline.style.sku_count,
        "existing_card_serial_ms": round(baseline_seconds * 1000, 3),
        "existing_card_concurrent_ms": round(original_seconds * 1000, 3),
        "analysis": {},
    }
    for grain, (result, seconds) in results.items():
        assert result.summary.metrics == quantity_metrics(baseline.summary.metrics)
        assert (
            result.provenance.catalog_version_id
            == baseline.provenance.catalog_version_id
        )
        assert result.summary.metrics.units.expected_days == 366
        assert result.summary.metrics.units.is_partial
        assert result.periods[0].from_date == start
        assert result.periods[-1].to_date == REPORT_DATE
        for previous, following in zip(
            result.periods, result.periods[1:], strict=False
        ):
            assert previous.to_date + timedelta(days=1) == following.from_date
        if grain == "day":
            assert len(result.periods) == 366
        assert (
            sum(cast(int, p.metrics.units.value or 0) for p in result.periods)
            == result.summary.metrics.units.value
        )
        assert (
            sum(cast(int, p.metrics.returns.value or 0) for p in result.periods)
            == result.reason_quantity_total
        )
        response_bytes = len(result.model_dump_json(by_alias=True).encode())
        http_result = style_api_client.get(
            f"/api/dashboard/styles/{style_id}/analysis",
            params={
                "from": start.isoformat(),
                "to": REPORT_DATE.isoformat(),
                "grain": grain,
                "return_basis": "report_date",
            },
        )
        if response_bytes > 1_048_576:
            assert http_result.status_code == 422
            assert http_result.json()["error"]["code"] == "analytics_response_too_large"
        else:
            assert http_result.status_code == 200, http_result.text
            assert http_result.json()["summary"][
                "metrics"
            ] == result.summary.metrics.model_dump(mode="json")
        if grain in {"week", "month"}:
            assert http_result.status_code == 200
        measurements["analysis"][grain] = {
            "elapsed_ms": round(seconds * 1000, 3),
            "periods": len(result.periods),
            "api_json_bytes": response_bytes,
            "http_status": http_result.status_code,
        }
    with capsys.disabled():
        print("\nSynthetic analysis measurement: " + json.dumps(measurements))


def test_ledger_stable_selection_scope_and_quantities(
    monkeypatch: pytest.MonkeyPatch, request: pytest.FixtureRequest
) -> None:
    """Selected SKU rows must not inherit other variants' quantities or site totals."""
    import hashlib
    from dataclasses import replace

    import sqlalchemy as sa
    from app.catalog.canonical_json import canonical_json_bytes
    from app.catalog.import_service import DraftRow

    import tests.integration.test_catalog_repository as support

    original = support._completed_projection

    def extended(source: Any) -> Any:
        projection = original(source)
        rows = list(projection.rows)
        style = next(row for row in rows if row.row_key == "approval-user-style")
        sku = next(row for row in rows if row.row_key == "approval-user-sku")
        for template, key, changes in (
            (
                sku,
                "ledger-zero-sku",
                {"internal_display_sku": "LEDGER-ZERO-M", "standard_size": "XL"},
            ),
            (style, "ledger-other-style", {"style_code": "LEDGER-OTHER"}),
            (
                sku,
                "ledger-other-sku",
                {
                    "style_row_key": "ledger-other-style",
                    "internal_display_sku": "LEDGER-OTHER-M",
                },
            ),
        ):
            payload = template.payload | changes | {"row_key": key}
            rows.append(
                DraftRow(
                    template.section,
                    key,
                    "user_created",
                    "included",
                    payload,
                    hashlib.sha256(canonical_json_bytes(payload)).digest(),
                )
            )
        return replace(
            projection,
            rows=tuple(
                sorted(
                    rows, key=lambda row: (row.section.encode(), row.row_key.encode())
                )
            ),
        )

    monkeypatch.setattr(support, "_completed_projection", extended)
    client = cast(TestClient, request.getfixturevalue("style_api_client"))
    case = cast(
        ApprovedStyleAnalyticsCase, request.getfixturevalue("style_analytics_case")
    )
    params: dict[str, Any] = {
        "from": REPORT_DATE.isoformat(),
        "to": REPORT_DATE.isoformat(),
        "return_basis": "report_date",
    }
    with case.engine.connect() as connection:
        members = (
            connection.execute(
                sa.text("""
            SELECT m.sku_id,m.style_id,r.internal_display_sku
            FROM product_catalog_sku_members m JOIN product_sku_revisions r
              ON r.id=m.sku_revision_id WHERE m.catalog_version_id=:catalog
        """),
                {"catalog": case.catalog_version_id},
            )
            .mappings()
            .all()
        )
    zero = next(
        row for row in members if row["internal_display_sku"] == "LEDGER-ZERO-M"
    )
    other = next(
        row for row in members if row["internal_display_sku"] == "LEDGER-OTHER-M"
    )
    active = next(row for row in members if row not in (zero, other))
    unmapped = client.get(
        "/api/dashboard/style-ledger", params=params | {"sku_ids": str(zero["sku_id"])}
    )
    assert unmapped.status_code == 409, unmapped.text
    assert unmapped.json()["error"]["code"] == "analytics_selected_identity_unmapped"
    with case.engine.begin() as connection:
        keys = (
            connection.execute(
                sa.text("""
            SELECT DISTINCT report_source_scope_id,
                seller_sku_match_sha256,seller_sku_match_bytes
            FROM report_source_keys WHERE site_id=1
        """)
            )
            .mappings()
            .all()
        )
        insert = sa.text("""INSERT INTO product_catalog_mappings(
            catalog_version_id,site_id,report_source_scope_id,marketplace_scope_code,
            seller_sku_match_sha256,seller_sku_match_bytes,sku_id,decision_source,
            actor_user_id,evidence_digest)
            VALUES(:catalog,1,:scope,'amazon_us',:sha,:value,:sku,'catalog_import',:actor,:digest)
        """)
        for index, source in enumerate(keys):
            connection.execute(
                insert,
                {
                    "catalog": case.catalog_version_id,
                    "scope": source["report_source_scope_id"],
                    "sha": source["seller_sku_match_sha256"],
                    "value": source["seller_sku_match_bytes"],
                    "sku": active["sku_id"],
                    "actor": case.publication_case.owner_user_id,
                    "digest": hashlib.sha256(f"ledger-{index}".encode()).digest(),
                },
            )
        for row in (zero, other):
            value = f"SYNTHETIC-LEDGER-ZERO-{row['sku_id']}".encode()
            connection.execute(
                insert,
                {
                    "catalog": case.catalog_version_id,
                    "scope": keys[0]["report_source_scope_id"],
                    "sha": hashlib.sha256(value).digest(),
                    "value": value,
                    "sku": row["sku_id"],
                    "actor": case.publication_case.owner_user_id,
                    "digest": hashlib.sha256(value).digest(),
                },
            )
    all_result = client.get("/api/dashboard/style-ledger", params=params)
    assert all_result.status_code == 200, all_result.text
    site = all_result.json()
    assert site["total_rows"] == 2
    for basis in ("report_date", "event_date"):
        selected = client.get(
            "/api/dashboard/style-ledger",
            params=params | {"sku_ids": str(zero["sku_id"]), "return_basis": basis},
        )
        assert selected.status_code == 200, selected.text
        result = selected.json()
        assert result["total_rows"] == 1
        assert result["rows"][0]["style_id"] == str(active["style_id"])
        assert result["rows"][0]["metrics"]["units"]["value"] == 0
        assert result["rows"][0]["metrics"]["units"]["value_state"] == "zero"
        assert result["rows"][0]["metrics"]["returns"]["value"] == 0
    one = client.get(
        "/api/dashboard/style-ledger",
        params=params | {"sku_ids": str(active["sku_id"])},
    )
    both = client.get(
        "/api/dashboard/style-ledger",
        params=params | {"sku_ids": [str(active["sku_id"]), str(zero["sku_id"])]},
    )
    for response in (one, both):
        assert response.status_code == 200, response.text
        assert response.json()["rows"][0]["metrics"]["units"]["value"] == 3
        assert response.json()["rows"][0]["metrics"]["returns"]["value"] == 3
        assert response.json()["reconciliation"] == site["reconciliation"]
    style = client.get(
        "/api/dashboard/style-ledger",
        params=params | {"style_ids": str(other["style_id"])},
    )
    assert style.status_code == 200, style.text
    assert style.json()["total_rows"] == 1
    assert style.json()["rows"][0]["style_id"] == str(other["style_id"])
    page = client.get(
        "/api/dashboard/style-ledger",
        params=params | {"sku_ids": str(zero["sku_id"]), "page": 2},
    )
    assert page.status_code == 200, page.text
    assert page.json()["rows"] == [] and page.json()["total_rows"] == 1
    assert page.json()["reconciliation"] == site["reconciliation"]
    for selection in (
        {"sku_ids": "99999999"},
        {"style_ids": "99999999"},
        {"sku_ids": str(zero["sku_id"]), "style_ids": str(other["style_id"])},
    ):
        response = client.get("/api/dashboard/style-ledger", params=params | selection)
        assert response.status_code == 404, response.text
    for ids in (
        [str(zero["sku_id"])] * 2,
        ["bad"],
        ["0"],
        [str(n) for n in range(1, 52)],
    ):
        response = client.get(
            "/api/dashboard/style-ledger", params=params | {"sku_ids": ids}
        )
        assert response.status_code == 422, response.text
