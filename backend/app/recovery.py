"""Explicit read-only recovery compatibility; never a writer schema override."""

import os


def read_only_recovery() -> bool:
    return os.getenv("APP_RECOVERY_READ_ONLY", "false") == "true"


def runtime_schema_revision(normal_revision: str) -> str:
    return "0039" if read_only_recovery() else normal_revision


def recovery_request_allowed(method: str, path: str) -> bool:
    return method in {"GET", "HEAD", "OPTIONS"} or (
        method == "POST"
        and path
        in {
            "/api/auth/login",
            "/api/auth/logout",
            "/api/production/inventory/availability-batch",
        }
    )
