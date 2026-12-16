"""Loopback synthetic API for MCP process/client checks. Never a deployment app."""

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from tests.unit.analytics.test_sales_mcp import source

app = FastAPI()
app.state.auth_status = 200
app.state.request_paths = []


@app.get("/{path:path}")
def synthetic_get(path: str, request: Request) -> JSONResponse:
    app.state.request_paths.append(path)
    if app.state.auth_status != 200:
        return JSONResponse(
            status_code=app.state.auth_status,
            content={"error": {"code": "unauthenticated"}},
        )
    if request.cookies.get("clsen_session") != "synthetic-viewer-session-not-real":
        return JSONResponse(
            status_code=401, content={"error": {"code": "unauthenticated"}}
        )
    response = source(httpx.Request("GET", str(request.url)))
    return JSONResponse(
        status_code=response.status_code,
        content=response.json() if response.content else {},
    )
