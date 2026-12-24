"""Web and MCP must compute source fingerprints under the same identity review."""

from pathlib import Path

import yaml  # type: ignore[import-untyped]


def test_web_and_mcp_keep_production_platform_identity_review_aligned() -> None:
    root = Path(__file__).resolve().parents[3]
    production = yaml.safe_load(
        (root / "ops/docker-compose.production.yml").read_text(encoding="utf-8")
    )
    mcp = yaml.safe_load(
        (root / "ops/docker-compose.analytics-mcp.yml").read_text(encoding="utf-8")
    )
    setting = "APP_CATALOG_PRODUCTION_SOURCES_ENABLED"
    expected = production["services"]["backend"]["environment"][setting]
    assert expected == "true"
    assert mcp["services"]["analytics-mcp"]["environment"][setting] == expected
    assert mcp["services"]["backend"]["environment"][setting] == expected
