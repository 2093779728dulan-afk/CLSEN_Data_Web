"""Small SQLite operational log, following the existing knowledge MCP pattern."""

import json
import os
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from typing import Any


def configured_path() -> Path | None:
    value = os.getenv("CLSEN_ANALYTICS_MCP_ACTIVITY_DB")
    if not value:
        return None
    path = Path(value)
    if not path.is_absolute():
        raise ValueError("MCP activity path must be explicitly absolute")
    return path


class McpActivity:
    def __init__(self, path: Path):
        self.path = path

    def record(
        self,
        *,
        site_id: int,
        user_id: int,
        grant_id: str,
        tool: str,
        elapsed_ms: int,
        error_code: str | None,
        snapshot: str | None,
        selection: dict[str, Any],
    ) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with sqlite3.connect(self.path, timeout=5) as connection:
            connection.execute("""CREATE TABLE IF NOT EXISTS mcp_activity (
                id INTEGER PRIMARY KEY AUTOINCREMENT,site_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,grant_id TEXT NOT NULL,
                queried_at TEXT NOT NULL,
                tool TEXT NOT NULL,elapsed_ms INTEGER NOT NULL,error_code TEXT,
                snapshot TEXT,selection TEXT NOT NULL)""")
            connection.execute(
                (
                    "INSERT INTO mcp_activity(site_id,user_id,grant_id,qu"
                    "eried_at,tool,elapsed_ms,error_code,snapshot,selecti"
                    "on) VALUES(?,?,?,?,?,?,?,?,?)"
                ),
                (
                    site_id,
                    user_id,
                    grant_id,
                    datetime.now(UTC).isoformat(),
                    tool,
                    elapsed_ms,
                    error_code,
                    snapshot,
                    json.dumps(selection, separators=(",", ":")),
                ),
            )
            connection.execute(
                (
                    "DELETE FROM mcp_activity WHERE site_id=? AND id NOT "
                    "IN (SELECT id FROM mcp_activity WHERE site_id=? ORDE"
                    "R BY id DESC LIMIT 1000)"
                ),
                (site_id, site_id),
            )

    def recent(self, *, site_id: int, user_id: int | None) -> dict[str, Any]:
        if not self.path.exists():
            return {"state": "no_calls", "items": []}
        try:
            with sqlite3.connect(
                self.path.as_uri() + "?mode=ro", uri=True, timeout=5
            ) as connection:
                connection.row_factory = sqlite3.Row
                rows = connection.execute(
                    (
                        "SELECT * FROM mcp_activity WHERE site_id=? AND (? IS"
                        " NULL OR user_id=?) ORDER BY id DESC LIMIT 50"
                    ),
                    (site_id, user_id, user_id),
                ).fetchall()
            return {
                "state": "available",
                "items": [
                    {
                        k: json.loads(v) if k == "selection" else v
                        for k, v in dict(row).items()
                    }
                    for row in rows
                ],
            }
        except sqlite3.Error:
            return {"state": "unavailable", "items": []}
