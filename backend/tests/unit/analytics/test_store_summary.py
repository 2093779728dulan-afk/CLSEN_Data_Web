from typing import Any

from app.api.store_summary import observed_totals


def item(
    value: int | None, *, partial: bool = False, complete: str = "complete"
) -> dict[str, Any]:
    return {
        "period": {
            "facts": {
                "values": {"units": value, "returns": value},
                "quality": {
                    metric: {"is_partial": partial, "source_completeness": complete}
                    for metric in ("units", "returns")
                },
            }
        }
    }


def test_true_zero_is_observed_but_missing_store_does_not_become_zero() -> None:
    zero = observed_totals([item(0), {"period": None}])["units"]
    assert zero["observed_value"] == 0
    assert zero["stores_with_value"] == 1
    assert zero["is_partial"] is True
    assert (
        observed_totals([item(None), {"period": None}])["units"]["observed_value"]
        is None
    )


def test_complete_stores_sum_only_once_and_keep_partial_sources() -> None:
    complete = observed_totals([item(2), item(3)])["units"]
    assert complete["observed_value"] == 5
    assert complete["is_partial"] is False
    partial = observed_totals([item(2), item(3, partial=True)])["units"]
    assert partial["observed_value"] == 5
    assert partial["is_partial"] is True


def test_indeterminate_source_is_not_a_complete_total() -> None:
    total = observed_totals([item(2, complete="indeterminate")])["returns"]
    assert total["observed_value"] == 2
    assert total["source_completeness"] == "indeterminate"
    assert total["is_partial"] is True
