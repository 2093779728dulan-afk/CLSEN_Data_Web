"""Explicit development-only MCP/web mixed load on the matrix-owned fixture."""

import asyncio
import hashlib
import json
import math
import os
import sys
from pathlib import Path
from time import perf_counter, process_time
from typing import Any


def working_set_bytes() -> int | None:
    if sys.platform == "win32":
        import ctypes
        from ctypes import wintypes

        class Counters(ctypes.Structure):
            _fields_ = [("cb", wintypes.DWORD), ("faults", wintypes.DWORD)] + [
                (name, ctypes.c_size_t)
                for name in (
                    "peak_working",
                    "working",
                    "peak_paged",
                    "paged",
                    "peak_nonpaged",
                    "nonpaged",
                    "pagefile",
                    "peak_pagefile",
                )
            ]

        counters = Counters()
        counters.cb = ctypes.sizeof(counters)
        ctypes.windll.kernel32.GetCurrentProcess.restype = wintypes.HANDLE
        handle = ctypes.windll.kernel32.GetCurrentProcess()
        ctypes.windll.psapi.GetProcessMemoryInfo.argtypes = [
            wintypes.HANDLE,
            ctypes.POINTER(Counters),
            wintypes.DWORD,
        ]
        ctypes.windll.psapi.GetProcessMemoryInfo.restype = wintypes.BOOL
        if ctypes.windll.psapi.GetProcessMemoryInfo(
            handle, ctypes.byref(counters), counters.cb
        ):
            return int(counters.working)
    return None


async def run_mixed_load(
    session: Any, web: Any, style_id: str, day: str, engine: Any
) -> None:
    output = os.getenv("APP_TEST_ANALYTICS_LOAD_OUTPUT")
    if not output:
        return
    samples = int(os.getenv("APP_TEST_ANALYTICS_LOAD_SAMPLES", "1000"))
    assert 100 <= samples <= 3000
    period = {"from_date": day, "to_date": day, "return_basis": "report_date"}
    report = {
        "anchor_date": day,
        "as_of": day,
        "comparison": "none",
        "trend_periods": 1,
    }
    summary = period | {"style_id": style_id}
    cases: dict[str, tuple[str, dict[str, Any]]] = {
        "mcp_summary": ("get_sales_analysis", summary),
        "mcp_sku_page": (
            "get_sales_analysis",
            summary
            | {
                "result_view": "breakdown",
                "dimension": "sku",
                "breakdown_page": 1,
                "breakdown_page_size": 10,
            },
        ),
        "mcp_sales_ranking": (
            "get_sales_report",
            report
            | {
                "view": "ranking",
                "ranking_by": "units",
                "dimension": "sku",
                "page_size": 10,
            },
        ),
        "mcp_comment_counts": ("read_sales_return_comments", period),
        "web_summary": (
            "/api/dashboard/sales-report",
            report | {"view": "brief", "sections": ["summary"]},
        ),
        "web_auth": ("/api/auth/me", {}),
    }
    keys = {
        "mcp_summary": ["summary", "selection", "coverage", "unmapped_sku_ids"],
        "mcp_sku_page": ["periods", "sku_identities", "source_snapshot", "total_items"],
        "mcp_sales_ranking": ["items", "total_items", "source_reference"],
        "mcp_comment_counts": ["counts", "groups", "groups_truncated"],
        "web_summary": ["periods", "source_reference"],
        "web_auth": ["id", "roles"],
    }
    expected: dict[str, str] = {}
    sizes: dict[str, int] = {}
    tool_calls = 0

    async def read(kind: str, budget: dict[str, Any]) -> tuple[str, str, int]:
        nonlocal tool_calls
        target, args = cases[kind]
        if kind.startswith("mcp_"):
            if (
                not budget
                or budget["calls_used"] >= 8
                or budget["expires_in_seconds"] < 10
                or budget["response_bytes_used"] + sizes.get(kind, 131072) + 4096
                > budget["response_byte_limit"]
            ):
                task = await session.call_tool(
                    "get_sales_analysis", summary | {"start_read_budget": True}
                )
                tool_calls += 1
                assert not task.isError and task.meta is not None
                budget.clear()
                budget.update(task.meta["read_budget"])
            response = await session.call_tool(
                target, args | {"read_budget_reference": budget["reference"]}
            )
            tool_calls += 1
            if response.isError:
                assert response.structuredContent is not None
                code = response.structuredContent.get("error", {}).get(
                    "code", "tool_error"
                )
                return code, "", len(response.model_dump_json().encode())
            assert response.structuredContent is not None and response.meta is not None
            budget.update(response.meta["read_budget"])
            body = response.structuredContent
            size = len(response.model_dump_json().encode())
        else:
            response = await asyncio.to_thread(web.get, target, params=args)
            if response.status_code != 200:
                return str(response.status_code), "", len(response.content)
            body, size = response.json(), len(response.content)
        facts = {key: body.get(key) for key in keys[kind]}
        digest = hashlib.sha256(json.dumps(facts, sort_keys=True).encode()).hexdigest()
        return "ok", digest, size

    # Warm each exact query and freeze correctness, outside latency samples.
    for kind in cases:
        status, digest, size = await read(kind, {})
        assert status == "ok", (kind, status)
        expected[kind], sizes[kind] = digest, size
    sequence = (
        ["mcp_summary"] * 7
        + ["mcp_sku_page"] * 4
        + ["mcp_sales_ranking"] * 4
        + ["mcp_comment_counts"]
        + ["web_summary"] * 2
        + ["web_auth"] * 2
    )
    results: dict[str, Any] = {
        "formal_evidence": False,
        "profile": "matrix_fixture_mcp_sdk_asgi_and_web_mixed_reads",
        "production_changed": False,
        "samples_per_phase": samples,
        "phases": [],
        "limits": [
            "one synthetic account; concurrent callers are not independent users",
            "existing sparse synthetic fixture; not dense production data",
            "ASGI excludes real network TLS and proxy",
            "CPU includes harness; no production capacity claim",
        ],
    }

    def stats(rows: list[dict[str, Any]]) -> dict[str, Any]:
        ordered = sorted(float(row["ms"]) for row in rows)

        def percentile(p: float) -> float:
            return round(ordered[max(0, math.ceil(len(ordered) * p) - 1)], 3)

        return {
            "n": len(rows),
            "p50_ms": percentile(0.5),
            "p95_ms": percentile(0.95),
            "p99_ms": percentile(0.99),
            "max_ms": round(max(ordered), 3),
            "errors": sum(row["status"] != "ok" for row in rows),
            "incorrect": sum(
                row["status"] == "ok" and not row["correct"] for row in rows
            ),
            "max_response_bytes": max(row["bytes"] for row in rows),
        }

    for concurrency in [1, 4, 10]:
        next_index = 0
        rows: list[dict[str, Any]] = []
        began, cpu = perf_counter(), process_time()
        memory_before = working_set_bytes()

        async def worker(target: list[dict[str, Any]]) -> None:
            nonlocal next_index
            budget: dict[str, Any] = {}
            while next_index < samples:
                index = next_index
                next_index += 1
                kind = sequence[index % len(sequence)]
                start = perf_counter()
                status, digest, size = await read(kind, budget)
                target.append(
                    {
                        "kind": kind,
                        "status": status,
                        "correct": digest == expected[kind],
                        "bytes": size,
                        "ms": (perf_counter() - start) * 1000,
                    }
                )

        await asyncio.gather(*(worker(rows) for _ in range(concurrency)))
        elapsed = perf_counter() - began
        phase = {
            "concurrent_callers": concurrency,
            "seconds": round(elapsed, 3),
            "cpu_seconds": round(process_time() - cpu, 3),
            "requests_per_second": round(len(rows) / elapsed, 3),
            "database_connections_checked_out_after": engine.pool.checkedout(),
            "harness_and_service_working_set_bytes_before": memory_before,
            "harness_and_service_working_set_bytes_after": working_set_bytes(),
            "overall": stats(rows),
            "by_kind": {
                kind: stats([row for row in rows if row["kind"] == kind])
                for kind in cases
            },
        }
        results["phases"].append(phase)
        results["tool_calls_including_budget_starts"] = tool_calls
        Path(output).write_text(json.dumps(results, indent=2), encoding="utf-8")
        assert phase["overall"]["errors"] == 0 and phase["overall"]["incorrect"] == 0, (
            phase
        )
        print(
            "ANALYTICS_LOAD "
            + json.dumps({"concurrency": concurrency, **phase["overall"]})
        )
