import { SalesIconButton } from "./SalesIconAction";
import { useState } from "react";
import { Check, Eraser, Plus, X } from "lucide-react";
import { Button, Checkbox, FormField, Input } from "../../design-system";
import type { ReportQuery, SalesReport } from "./salesReportsApi";
import { MAX_COMPARISON_PERIODS, shiftPeriod } from "./salesReportPresentation";
import css from "./SalesReports.module.css";

export function SalesComparisonPicker({ query, periods, today, onApply, onClose }: {
  query: Partial<ReportQuery>; periods?: SalesReport["periods"]; today: string;
  onApply: (modes: ("previous" | "year_over_year")[], dates: string[]) => void; onClose: () => void;
}) {
  const initial = query.comparison_modes ?? (query.comparison === "none" ? [] : [query.comparison ?? "previous"]);
  const [modes, setModes] = useState<("previous" | "year_over_year")[]>(initial);
  const [dates, setDates] = useState(query.comparison_dates ?? []);
  const isDay = query.cycle === "custom" && query.from_date === query.to_date;
  const count = modes.length + dates.length;
  const start = query.cycle === "custom" ? query.from_date! : shiftPeriod(query.anchor_date!, query.cycle, 0);
  const limit = new Date(`${start}T00:00:00Z`);
  const customDays = query.cycle === "custom" ? (Date.parse(query.to_date!) - Date.parse(query.from_date!)) / 86400000 + 1 : 1;
  const max = Number.isNaN(limit.valueOf()) ? today : new Date(limit.valueOf() - customDays * 86400000).toISOString().slice(0, 10);
  const options = [...new Map((periods ?? []).filter(p => p.window.from_date < start).map(p => [p.window.from_date, p])).values()].reverse();
  function toggleDate(date: string, selected: boolean) {
    const normalized = shiftPeriod(date, query.cycle, 0);
    setDates(previous => selected ? [...new Set([...previous, normalized])] : previous.filter(value => shiftPeriod(value, query.cycle, 0) !== normalized));
  }
  return <section className={css.pickerPanel}>
    <div><h2>比较期间</h2><p className={css.muted}>可以同时选择上期、去年同期和历史期间，最多{MAX_COMPARISON_PERIODS}项（不含本期）；重合期间自动合并。</p></div>
    <div className={css.row}>{([ ["previous", isDay ? "昨天" : "上期"], ["year_over_year", isDay ? "去年同日" : "去年同期"] ] as const).map(([mode, label]) => <Checkbox key={mode} label={label} checked={modes.includes(mode)} disabled={!modes.includes(mode) && count >= MAX_COMPARISON_PERIODS} onChange={e => { const checked = e.target.checked; setModes(previous => checked ? [...previous, mode] : previous.filter(value => value !== mode)); }} />)}</div>
    {isDay && <Checkbox label="上周同日" checked={dates.includes(shiftPeriod(start, "custom", -7))} disabled={!dates.includes(shiftPeriod(start, "custom", -7)) && count >= MAX_COMPARISON_PERIODS} onChange={e => toggleDate(shiftPeriod(start, "custom", -7), e.target.checked)} />}
    <div className={css.row} role="group" aria-label="批量选择比较期间">{[7, 14, MAX_COMPARISON_PERIODS].map(size => <Button key={size} variant="quiet" title={`替换为之前${size}个周期`} onClick={() => { setModes([]); setDates(Array.from({ length: size }, (_, i) => shiftPeriod(start, query.cycle, -i - 1, customDays))); }}>前{size}期</Button>)}</div>
    {options.length > 0 && <div><h3>历史周期（可多选）</h3><div className={css.comparisonList}>{options.map(period => { const date = period.window.from_date; const checked = dates.some(d => shiftPeriod(d, query.cycle, 0) === date); return <Checkbox key={date} label={period.window.label} checked={checked} disabled={!checked && count >= MAX_COMPARISON_PERIODS} onChange={e => toggleDate(date, e.target.checked)} />; })}</div></div>}
    <form className={css.row} onSubmit={e => { e.preventDefault(); const date = new FormData(e.currentTarget).get("date"); if (typeof date === "string" && date && count < MAX_COMPARISON_PERIODS) toggleDate(date, true); }}><FormField label="添加指定历史期间"><Input name="date" type="date" max={max} required /></FormField><SalesIconButton label="添加期间" icon={<Plus />} type="submit" disabled={count >= MAX_COMPARISON_PERIODS} /></form>
    <p className={css.muted}>自选范围以指定日期为起日，按相同天数比较；其他周期按周／月／季／年定位。切换周期时需重选指定期间。</p>
    {dates.length > 0 && <div className={css.selectedObjects}>{dates.map(date => <Button key={date} variant="quiet" icon={<X size={12} />} onClick={() => toggleDate(date, false)} aria-label={`移除历史期间 ${date}`}>{date}</Button>)}</div>}
    <footer className={css.popoverFooter}><span className={css.muted}>{count} / {MAX_COMPARISON_PERIODS}</span><SalesIconButton label="清除比较" icon={<Eraser />} onClick={() => { setModes([]); setDates([]); }} /><SalesIconButton label="取消" icon={<X />} onClick={onClose} /><SalesIconButton label="应用比较" icon={<Check />} variant="primary" onClick={() => onApply(modes, dates)} /></footer>
  </section>;
}
