import { useState } from "react";
import { Button, Checkbox, FormDialog, FormField, Input, Pagination, Select } from "../../design-system";
import type { SalesReport } from "./salesReportsApi";
import css from "./SalesReports.module.css";

type Choice = { id: string; label: string; group: string; size?: string };

/** Candidate filters never change the caller's selected report scope. */
export function SalesSkuChoices({ choices, selected, limit, change, groupLabel = "颜色" }: {
  choices: Choice[]; selected: string[]; limit: number;
  change: (choice: Choice, checked: boolean) => void; groupLabel?: "颜色" | "款式";
}) {
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [size, setSize] = useState("");
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const groups = [...new Set(choices.map(item => item.group))];
  const sizes = [...new Set(choices.flatMap(item => item.size ? [item.size] : []))];
  const text = search.trim().toLocaleLowerCase();
  const filtered = choices.filter(item => (!text || `${item.label} ${item.id}`.toLocaleLowerCase().includes(text))
    && (!group || item.group === group) && (!size || item.size === size) && (!selectedOnly || selected.includes(item.id)));
  const pages = Math.max(1, Math.ceil(filtered.length / 20));
  const current = Math.min(page, pages);
  const shown = filtered.slice((current - 1) * 20, current * 20);
  return <section className={css.skuChoices} aria-label="SKU候选列表">
    <div className={css.skuFilters}>
      <FormField label="查找SKU"><Input value={search} maxLength={100} placeholder="款号、颜色、尺码或规格ID" onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} onChange={event => { setSearch(event.target.value); setPage(1); }} /></FormField>
      <FormField label={groupLabel}><Select value={group} onChange={event => { setGroup(event.target.value); setPage(1); }}><option value="">全部{groupLabel}</option>{groups.map(value => <option key={value} value={value}>{value}</option>)}</Select></FormField>
      {!!sizes.length && <FormField label="尺码"><Select value={size} onChange={event => { setSize(event.target.value); setPage(1); }}><option value="">全部尺码</option>{sizes.map(value => <option key={value} value={value}>{value}</option>)}</Select></FormField>}
    </div>
    <div className={css.row}><Checkbox label="只看已选" checked={selectedOnly} onChange={event => { setSelectedOnly(event.target.checked); setPage(1); }} /><Button variant="quiet" disabled={!search && !group && !size && !selectedOnly} onClick={() => { setSearch(""); setGroup(""); setSize(""); setSelectedOnly(false); setPage(1); }}>清除筛选</Button></div>
    <p className={css.muted} aria-live="polite">共{choices.length}个候选，匹配{filtered.length}个；筛选不会改变已选项。</p>
    <div className={css.skuChoiceList}>
      {groups.filter(value => shown.some(item => item.group === value)).map(value => <section key={value} className={css.skuChoiceGroup} aria-label={`${value}规格`}>
        <div><strong>{value}</strong><span className={css.muted}>匹配{filtered.filter(item => item.group === value).length}个</span></div>
        {shown.filter(item => item.group === value).map(item => <Checkbox key={item.id} label={item.label} checked={selected.includes(item.id)} disabled={!selected.includes(item.id) && selected.length >= limit} onChange={event => change(item, event.target.checked)} />)}
      </section>)}
      {!filtered.length && <p>没有匹配的规格，可清除筛选后继续查找。</p>}
    </div>
    {pages > 1 && <Pagination page={current} totalItems={filtered.length} totalPages={pages} itemLabel="SKU" onPageChange={setPage} />}
  </section>;
}

export function SalesCurvePicker({ report, selected, apply, close }: {
  report: SalesReport; selected: string[]; apply: (ids: string[]) => void; close: () => void;
}) {
  const [draft, setDraft] = useState(selected);
  const sku = report.query.dimension === "sku";
  const choices = report.entities.map(entity => ({ id: entity.entity_id,
    label: `${entity.style_code}${entity.sku_id ? ` · ${entity.standard_color} / ${entity.standard_size}` : ""}`,
    group: entity.sku_id ? entity.standard_color || "颜色待补" : entity.style_code,
    size: entity.sku_id ? entity.standard_size || undefined : undefined,
  }));
  return <FormDialog open size="large" title="选择图中曲线" description="只改变图中对比对象，不改变报告统计范围；最多5条曲线。"
    onOpenChange={open => { if (!open) close(); }} onSubmit={event => { event.preventDefault(); apply(draft); close(); }}
    actions={<><span className={css.muted}>已选{draft.length}/5条</span><Button variant="secondary" type="button" onClick={close}>取消</Button><Button variant="primary" type="submit">应用曲线</Button></>}>
    <SalesSkuChoices choices={choices} selected={draft} limit={5} groupLabel={sku ? "颜色" : "款式"} change={(choice, checked) => setDraft(previous => checked ? [...previous, choice.id] : previous.filter(id => id !== choice.id))} />
    {!draft.length && <p className={css.muted}>未选单独曲线时显示报告范围合计。</p>}
  </FormDialog>;
}
