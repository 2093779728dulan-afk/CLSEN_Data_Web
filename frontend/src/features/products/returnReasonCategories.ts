/** Display-only business reading. Original codes and quantities remain authoritative. */
const categories: Record<string, string> = {
  APPAREL_TOO_SMALL: "商品体验", APPAREL_TOO_LARGE: "商品体验", APPAREL_STYLE: "商品体验",
  APPAREL_COLOR: "商品体验", APPAREL_SIZE: "商品体验", QUALITY_UNACCEPTABLE: "商品体验",
  NOT_AS_DESCRIBED: "商品体验", DEFECTIVE: "商品体验", APPAREL_FABRIC: "商品体验", DID_NOT_LIKE_FABRIC: "商品体验", DID_NOT_LIKE_COLOR: "商品体验",
  DAMAGED_BY_FC: "物流配送", DAMAGED_BY_CARRIER: "物流配送", MISSED_ESTIMATED_DELIVERY: "物流配送",
  UNDELIVERABLE_UNKNOWN: "物流配送", NEVER_ARRIVED: "物流配送",
  ORDERED_WRONG_ITEM: "下单与意愿", NO_LONGER_NEEDED: "下单与意愿", UNWANTED_ITEM: "下单与意愿", NOT_COMPATIBLE: "商品体验",
  FOUND_BETTER_PRICE: "下单与意愿", EXTRA_ITEM: "下单与意愿",
};
export const reasonCategory = (code: string | null) => code === null ? "待核对" : categories[code] ?? "待核对";
export function reasonCategoryTotals(reasons: { code: string | null; quantity: number }[]) {
  const totals = new Map<string, number>();
  for (const reason of reasons) { const category = reasonCategory(reason.code); totals.set(category, (totals.get(category) ?? 0) + reason.quantity); }
  return [...totals].sort((a, b) => b[1] - a[1]);
}
