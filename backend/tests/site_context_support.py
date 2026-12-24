"""Explicit legacy site context for direct endpoint unit-test calls."""

from app.auth.sessions import Principal
from app.site_context import CurrentSiteContext


def context_for_site(
    site_id: int = 1, *, principal: Principal | None = None
) -> CurrentSiteContext:
    return CurrentSiteContext(
        principal_user_id=principal.user_id if principal is not None else 1,
        principal_roles=principal.roles
        if principal is not None
        else frozenset({"viewer"}),
        site_id=site_id,
        site_code="synthetic",
        site_display_name="Synthetic site",
        site_config_version_id=1,
        site_config_revision=1,
        source_timezone="UTC",
        reporting_timezone="UTC",
        currency_code="USD",
    )
