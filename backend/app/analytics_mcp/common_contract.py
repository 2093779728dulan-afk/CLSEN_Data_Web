# ruff: noqa: RUF001 -- Shared Chinese consumer guidance.
"""Canonical shared MCP rules. Data_Web receives an exact, generated copy."""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal, cast

from pydantic import BaseModel, ConfigDict, Field

CONTRACT_ID = "clsen-mcp-consumption"
CONTRACT_VERSION = "1.0.0-rc.1"
BUNDLE_VERSION = "1.0.0-rc.1"
NORMALIZATION_RULE_VERSION = "clsen-apparel-size-alias-v1"
CONTRACT_URI = "clsen-contract://mcp-consumption"
SCHEMA_URIS = {
    "error": "clsen-contract://schemas/error-v1",
    "sku_comparison": "clsen-contract://schemas/sku-comparison-v1",
}
COMMON_INSTRUCTIONS = (
    f"共同消费合同{CONTRACT_ID}/{CONTRACT_VERSION}，资源{CONTRACT_URI}。"
    "来源读取完整、业务资料齐备、返回明细分页是不同状态；版本与游标分别绑定来源。"
    "错误按isError及next_action处理，不将失败、缺失或unknown当0；不重复累加交叉汇总。"
    "双方身份独立，编码一致只作候选；不宣称跨服务同一原子快照。"
    "按工具元数据service和各来源范围/版本标注依据；联用回答分别归属产品知识库和销售日报。\n"
)

SIZE_ALIASES = {
    "XS": ("XS", "X-Small", "X Small", "XSmall", "Extra Small", "Extra-Small"),
    "S": ("S", "Small"),
    "M": ("M", "Medium"),
    "L": ("L", "Large"),
    "XL": ("XL", "X-Large", "X Large", "XLarge", "Extra Large", "Extra-Large"),
    "XXL": ("XXL", "2XL", "XX-Large", "XX Large", "XXLarge", "2X-Large"),
    "3XL": ("3XL", "XXXL", "XXX-Large", "XXX Large", "XXXLarge", "3X-Large"),
}
_SIZE_LABELS = {
    alias.casefold(): size for size, names in SIZE_ALIASES.items() for alias in names
}
NextAction = Literal[
    "stop_source_queries",
    "restart_read",
    "narrow_selection",
    "correct_arguments",
    "stop_current_read",
]
Service = Literal[
    "clsen-product-knowledge", "clsen-sales-analytics", "clsen-sku-comparison"
]


class ErrorInfo(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    code: str = Field(pattern=r"^[a-z][a-z0-9_]{0,99}$")
    message: str = Field(min_length=1)
    source: Service
    retryable: Literal[False] = False
    next_action: NextAction


class ErrorResult(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    error: ErrorInfo


def canonical_size(value: str) -> str:
    return _SIZE_LABELS.get(value.strip().casefold(), value)


def error_payload(
    code: str, source: Service, *, preserve_code_message: bool = False
) -> dict[str, Any]:
    if re.fullmatch(r"[a-z][a-z0-9_]{0,99}", code) is None:
        code = "upstream_invalid_response"
    action: NextAction
    if code in {
        "invalid_token",
        "unauthenticated",
        "forbidden",
        "dedicated_viewer_required",
        "scope_mismatch",
        "selection_not_allowed",
        "data_web_authorization_failed",
    }:
        action = "stop_source_queries"
        message = (
            "停止此来源后续页与依赖查询，说明未读范围；由操作者恢复授权后重新发起。"
        )
    elif code in {
        "analytics_revision_conflict",
        "revision_conflict",
        "cursor_stale",
        "knowledge_updating",
        "comparison_changed",
        "tag_profile_changed",
        "profile_changed",
        "data_web_catalog_changed",
    }:
        action = "restart_read"
        message = "选择或版本已变化；放弃本轮分页，按同一明确选择重新读取第一页。"
    elif code == "read_budget_exhausted":
        action = "stop_current_read"
        message = (
            "本次读取预算已用完；说明已读及未读范围，"
            "不自动更换引用或重开预算绕过。"
        )
    elif code == "read_budget_expired":
        action = "restart_read"
        message = (
            "读取引用已过期或失效；说明未读范围，"
            "等待操作者明确开启新一轮读取。"
        )
    elif code == "comment_read_budget_exhausted":
        action = "stop_current_read"
        message = (
            "本次备注读取额度已用完；说明已读与未读范围，"
            "按操作者明确要求缩小范围或开启新一轮核对。"
        )
    elif code in {"response_too_large", "analytics_response_too_large"}:
        action = "narrow_selection"
        message = "缩小SKU/日期范围、使用较粗分组或减少页大小后发起新查询。"
    elif code in {"invalid_request", "invalid_cursor", "unknown_tool", "invalid_scope"}:
        action = "correct_arguments"
        message = "按工具参数合同更正请求，不能把参数错误当作无数据。"
    else:
        action = "stop_current_read"
        message = "本次读取未完成；说明已读与未读范围，待来源恢复后由操作者重新发起。"
    return ErrorResult(
        error=ErrorInfo(
            code=code,
            source=source,
            next_action=action,
            message=code if preserve_code_message else message,
        )
    ).model_dump(mode="json")


def tool_contract_meta(domain_version: str, service: Service) -> dict[str, Any]:
    return {
        "clsen": {
            "contract_id": CONTRACT_ID,
            "service": service,
            "common_contract_version": CONTRACT_VERSION,
            "domain_contract_version": domain_version,
            "contract_resource": CONTRACT_URI,
        }
    }


def accepts_contract(version: str) -> bool:
    return bool(re.fullmatch(r"1\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?", version))


@lru_cache(maxsize=1)
def load_bundle() -> dict[str, Any]:
    return cast(
        dict[str, Any],
        json.loads(
            Path(__file__).with_name("contract_bundle.json").read_text(encoding="utf-8")
        ),
    )


def contract_resource(
    uri: str, service: Service, tools: list[str], domain_version: str
) -> dict[str, Any] | None:
    if uri == CONTRACT_URI:
        bundle = load_bundle()
        return {
            "contract_id": CONTRACT_ID,
            "common_contract_version": CONTRACT_VERSION,
            "domain_contract_version": domain_version,
            "service": service,
            "normalization_rule_version": NORMALIZATION_RULE_VERSION,
            "bundle_content_sha256": bundle["content_sha256"],
            "bundle_version": BUNDLE_VERSION,
            "available_tools": tools,
            "schemas": SCHEMA_URIS,
            "cross_source_atomic_snapshot": False,
        }
    for name, target in SCHEMA_URIS.items():
        if uri == target:
            return cast(dict[str, Any], load_bundle()["schemas"][name])
    return None
