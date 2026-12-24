/** An existing source may select a scope; a new operation must be unambiguous. */
export function inventoryScope<T extends { owner_id?: string; warehouse_id?: string }>(
  scopes: readonly T[] | undefined, owner?: string, warehouse?: string,
): T | undefined {
  const choices = (scopes ?? []).filter(scope => (!warehouse || scope.warehouse_id === warehouse) && !!scope.owner_id);
  if (owner) return choices.find(scope => scope.owner_id === owner);
  return choices.length === 1 ? choices[0] : undefined;
}
