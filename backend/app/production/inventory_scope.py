"""Explicit single-subject configuration for new inventory scopes only."""

from app.api.errors import ApiError
from app.config import Settings


def default_opening_scope(settings: Settings) -> dict[str, str] | None:
    identity = settings.production_inventory_default_owner_id
    name = settings.production_inventory_default_owner_name.strip()
    if not identity and not name:
        return None
    if (
        not identity.isascii()
        or not identity.isdecimal()
        or identity.startswith("0")
        or len(identity) > 19
        or int(identity) > 9223372036854775807
        or not name
        or len(name) > 255
    ):
        raise ApiError(
            503,
            "inventory_scope_configuration_invalid",
            "库存初始化范围配置无效, 请联系管理员核对。",
        )
    return {"owner_id": identity, "owner_name": name}
