"""Recovery keeps the current schema and stock facts; only reads are allowed."""

import os


def read_only_recovery() -> bool:
    return os.getenv("APP_RECOVERY_READ_ONLY", "false") == "true"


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
