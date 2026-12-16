"""Credentials stay in process configuration, never model tool arguments."""

import argparse
import asyncio
import os

import httpx
from mcp.server.stdio import stdio_server

from app.analytics_mcp.client import AnalyticsClient, validate_url
from app.analytics_mcp.server import create_server


async def main() -> None:
    origin = validate_url(os.environ["CLSEN_ANALYTICS_API_ORIGIN"])
    site_id = os.environ["CLSEN_ANALYTICS_SITE_ID"]
    session = os.environ["CLSEN_ANALYTICS_VIEWER_SESSION"]
    if (
        not site_id.isdecimal()
        or int(site_id) < 1
        or not session
        or any(c in session for c in "\r\n;")
    ):
        raise ValueError("Invalid dedicated viewer configuration")
    http = httpx.AsyncClient(
        base_url=origin,
        cookies={"clsen_session": session},
        follow_redirects=False,
        timeout=httpx.Timeout(10, connect=3),
        trust_env=False,
    )
    async with http:
        server = create_server(
            AnalyticsClient(
                http,
                expected_site_id=site_id,
                allowed_selection=os.environ.get("CLSEN_ANALYTICS_ALLOWED_SELECTION"),
            )
        )
        async with stdio_server() as (read, write):
            await server.run(read, write, server.create_initialization_options())


def cli() -> None:
    parser = argparse.ArgumentParser(description="CLSEN read-only sales MCP")
    parser.add_argument(
        "--transport", choices=("stdio", "streamable-http"), default="stdio"
    )
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=24390)
    parser.add_argument("--allowed-host", action="append")
    arguments = parser.parse_args()
    if arguments.transport == "stdio":
        asyncio.run(main())
        return
    import uvicorn

    from app.analytics_mcp.http import create_http_app
    from app.db.engine import create_database_engine
    from app.db.settings import DatabaseSettings
    from app.maintenance.schema_compatibility import assert_schema_compatible

    configured = os.environ["CLSEN_ANALYTICS_DATABASE_URL"]
    engine = create_database_engine(
        DatabaseSettings.from_url(
            configured,
            pool_size=int(os.getenv("CLSEN_ANALYTICS_MCP_DB_POOL_SIZE", "4")),
            max_overflow=int(os.getenv("CLSEN_ANALYTICS_MCP_DB_MAX_OVERFLOW", "0")),
        )
    )
    try:
        assert_schema_compatible(engine, database_identity="analytics-mcp")
        app = create_http_app(
            engine,
            site_id=int(os.environ["CLSEN_ANALYTICS_SITE_ID"]),
            allowed_hosts=tuple(
                arguments.allowed_host or ["127.0.0.1:*", "localhost:*"]
            ),
        )
        uvicorn.run(app, host=arguments.host, port=arguments.port, log_level="warning")
    finally:
        engine.dispose()


if __name__ == "__main__":
    cli()
