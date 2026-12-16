"""Per-process budget for expensive analytics; account and write routes stay free."""

import os
from collections.abc import Iterator
from threading import BoundedSemaphore

from fastapi import Request

from app.api.errors import ApiError
from app.api.style_analytics import StyleContext, _Principal


def configured_read_budget(prefix: str = "APP") -> BoundedSemaphore:
    count = int(os.getenv(f"{prefix}_ANALYTICS_READ_CONCURRENCY", "2"))
    if not 1 <= count <= 16:
        raise ValueError("Analytics read concurrency must be between 1 and 16")
    return BoundedSemaphore(count)


def analytics_read_slot(
    request: Request, _principal: _Principal, _context: StyleContext
) -> Iterator[None]:
    budget = request.app.state.analytics_read_budget
    if not budget.acquire(timeout=1):
        raise ApiError(503, "analytics_busy", "分析任务较多，请稍后重新读取。")  # noqa: RUF001
    try:
        yield
    finally:
        budget.release()
