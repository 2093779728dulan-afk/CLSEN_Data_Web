import { Disclosure, LinkButton, Table } from "../../design-system";
import { units } from "./types";

export type TransitOpeningRow = { sku_id: string; sku_label: string; units: string; snapshot_on: string; source_filename: string;received_units?:string|null;remaining_units?:string };

export function TransitOpening({ rows, reviewHref }: { rows?: TransitOpeningRow[]; reviewHref?: string }) {
  if (!rows?.length) return null;
  return <section aria-label="期初在途"><Disclosure><summary>历史期初在途资料（不计入当前在途）</summary>
    <h3>{rows[0]!.snapshot_on} · 期初在途</h3>
    {reviewHref && <LinkButton variant="secondary" to={reviewHref}>核对历史接收</LinkButton>}
    <Table aria-label="期初在途明细"><thead><tr><th>SKU</th><th>原期初</th><th>已核销</th><th>待核销</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.sku_id} title={row.source_filename}><th scope="row">{row.sku_label}</th><td>{units(row.units)}</td><td>{row.received_units == null ? "待核" : units(row.received_units)}</td><td>{units(row.remaining_units ?? row.units)}</td></tr>)}</tbody>
      <tfoot><tr><th scope="row">合计</th><td>{units(rows.reduce((total, row) => total + BigInt(row.units), 0n).toString())}</td><td>{rows.some(row=>row.received_units!=null)?`${units(rows.reduce((total,row)=>total+BigInt(row.received_units??"0"),0n).toString())}（已核）`:"待核"}</td><td>{units(rows.reduce((total,row)=>total+BigInt(row.remaining_units??row.units),0n).toString())}</td></tr></tfoot>
    </Table>
    <p>仅保留历史核对，不计入当前在途；原待核状态保持。</p>
    </Disclosure>
  </section>;
}
