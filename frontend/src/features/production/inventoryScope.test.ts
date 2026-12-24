import { expect, it } from "vitest";
import { inventoryScope } from "./inventoryScope";

it("resolves a unique warehouse scope without assuming owner one", () => {
  const scopes = [{ warehouse_id: "2", owner_id: "7" }, { warehouse_id: "3", owner_id: "1" }];
  expect(inventoryScope(scopes, undefined, "2")?.owner_id).toBe("7");
  expect(inventoryScope(scopes)).toBeUndefined();
});
it("retains the fixed source scope and rejects unknown or cross-warehouse references", () => {
  const scopes = [{ warehouse_id: "2", owner_id: "7" }, { warehouse_id: "2", owner_id: "8" }];
  expect(inventoryScope(scopes, "8", "2")).toBe(scopes[1]);
  expect(inventoryScope(scopes, undefined, "2")).toBeUndefined();
  expect(inventoryScope(scopes, "1", "2")).toBeUndefined();
  expect(inventoryScope(scopes, "7", "3")).toBeUndefined();
  expect(inventoryScope(undefined, "7", "2")).toBeUndefined();
});
