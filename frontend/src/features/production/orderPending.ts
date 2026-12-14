import type { Document } from "./types";
import { receiptSuggestion } from "./orderProgress";
import { units } from "./types";

export function orderPending(order: Document, field: "produced_units" | "received_units" | "actual_units") {
  if(field==="produced_units"&&order.production_completion_state==="COMPLETED")return "0";
  const lines = order.lines?.filter(line => line.tracking_state !== "CLOSED");
  if (!lines?.length) return order.lines ? "0" : "待核";
  if(field==="received_units"){const values=lines.map(receiptSuggestion);return values.some(v=>v===undefined||v<0n)?"待核":units(values.reduce<bigint>((sum,v)=>sum+v!,0n).toString());}
  if (lines.some(line => line[field] == null)) return field === "produced_units" ? "待登记" : "待核";
  return units(lines.reduce((total, line) => total + (BigInt(field === "actual_units" ? line.expected_units : line.planned_production_units ?? line.expected_units) > BigInt(line[field]!) ? BigInt(field === "actual_units" ? line.expected_units : line.planned_production_units ?? line.expected_units) - BigInt(line[field]!) : 0n), 0n).toString());
}
