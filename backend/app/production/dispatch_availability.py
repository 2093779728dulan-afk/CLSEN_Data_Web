"""Bounded read-only dispatch selection; Java remains quantity authority."""

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

StableId = Annotated[str, StringConstraints(pattern=r"^[1-9][0-9]{0,18}$")]


class DispatchSelection(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    sku_id: StableId
    order_line_ids: Annotated[list[StableId], Field(max_length=200)] = Field(
        default_factory=list
    )


class DispatchAvailabilityInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    warehouse_id: StableId
    owner_id: StableId
    items: Annotated[list[DispatchSelection], Field(min_length=1, max_length=50)]

    @model_validator(mode="after")
    def bounded_ids(self) -> DispatchAvailabilityInput:
        ids = [self.warehouse_id, self.owner_id]
        for item in self.items:
            ids.extend([item.sku_id, *item.order_line_ids])
        if any(int(value) > 9223372036854775807 for value in ids):
            raise ValueError("Stable ID exceeds supported range")
        if sum(len(item.order_line_ids) for item in self.items) > 200:
            raise ValueError("At most 200 order line references per batch")
        return self
