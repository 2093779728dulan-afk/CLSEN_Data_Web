import { describe, expect, it } from "vitest";
import { receiptSuggestion, receiptOrderGroups } from "./orderProgress";
import type { OrderLine } from "./types";
const line = (fields: Partial<OrderLine> = {}): OrderLine => ({id:"1",sku_id:"1001",sku_label:"示例商品",expected_units:"100",actual_units:"0",difference_units:"100",produced_units:"120",received_units:"70",...fields});
describe("actual production receipt suggestions", () => {
 it("uses actual production including overproduction",()=>expect(receiptSuggestion(line())).toBe(50n));
 it("subtracts production direct only once",()=>expect(receiptSuggestion(line({production_direct_units:"10"}))).toBe(40n));
 it("preserves unknown and negative discrepancies",()=>{expect(receiptSuggestion(line({produced_units:null}))).toBeUndefined();expect(receiptSuggestion(line({received_units:"125"}))).toBe(-5n);});
 it("does not cancel a negative discrepancy against positive production",()=>{const groups=receiptOrderGroups([{...line({received_units:"125"}),order_id:"1"},{...line({id:"2",received_units:"115"}),order_id:"1"}]);expect(groups[0]?.remaining).toBeUndefined();expect(groups[0]?.complete).toBe(false);});
 it("keeps overproduced stock awaiting receipt after plan has been met",()=>{const groups=receiptOrderGroups([{...line({received_units:"100"}),order_id:"1"}]);expect(groups[0]?.complete).toBe(false);expect(groups[0]?.remaining).toBe(20n);});
});
