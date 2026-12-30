import { SalesIconButton } from "./SalesIconAction";
import { useEffect, useState } from "react";
import { Check, ChevronLeft, ChevronRight, RefreshCw, Search, X } from "lucide-react";
import { useAuthzGeneration } from "../../app/AuthzGenerationContext";
import { Button, Checkbox, Radio, FormField, Input, Select, StatusMessage } from "../../design-system";
import { loadStyleChoices, loadSkuChoices, readPickerChoice, type PickerCache, type StyleChoices, type SkuChoices } from "./productAnalyticsApi";
import type { ReportQuery, SalesReport } from "./salesReportsApi";
import css from "./SalesReports.module.css";
import { SalesSkuChoices } from "./SalesSkuChoices";

type Selection = { style_ids?: string[]; sku_ids?: string[]; dimension: "style" | "sku"; include_inactive: boolean };
export function SalesObjectPicker({ query, entities, onApply, onClose, scopeId, catalogVersion, cache, embedded = false }: {
  query: Partial<ReportQuery>; entities?: SalesReport["entities"]; onApply: (selection: Selection) => void; onClose: () => void;
  scopeId?: string; catalogVersion?: string; cache: PickerCache; embedded?: boolean;
}) {
  const { generation } = useAuthzGeneration();
  const [mode, setMode] = useState<"style" | "sku" | "within">(query.sku_ids?.length ? "sku" : query.style_ids?.length === 1 && query.dimension === "sku" ? "within" : "style");
  const [styles, setStyles] = useState(query.style_ids ?? []);
  const [skus, setSkus] = useState(query.sku_ids ?? []);
  const [inactive, setInactive] = useState(query.include_inactive ?? false);
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries((entities ?? []).map(e => [e.sku_id ? `sku:${e.sku_id}` : `style:${e.style_id}`, `${e.style_code}${e.sku_id ? ` · ${e.standard_color} / ${e.standard_size}` : ""}`])));
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const key = `${generation}:${cache.scope}:${scopeId}:${catalogVersion}:${page}:${search}:${retry}`;
  const [loaded, setLoaded] = useState<{ key: string; value: StyleChoices }>();
  const [error, setError] = useState<{ key: string; text: string }>();
  useEffect(() => {
    if (!scopeId || !catalogVersion) return;
    let alive = true;
    void readPickerChoice(cache.styles, key, signal => loadStyleChoices(scopeId, page, search, signal).then(value => {
        if (value.catalog_version_id !== catalogVersion) throw new Error("商品目录已更新，请刷新当前报告后重新选择。");
        return value;
      })).then(value => { if (alive) setLoaded({ key, value }); })
      .catch((reason: unknown) => { if (alive) setError({ key, text: reason instanceof Error ? reason.message : "款式读取失败" }); });
    return () => { alive = false; };
  }, [key, page, search, scopeId, catalogVersion, cache]);
  const options = loaded?.key === key ? loaded.value : undefined;
  const [skuStyle, setSkuStyle] = useState("");
  const skuKey = `${generation}:${cache.scope}:${scopeId}:${catalogVersion}:${skuStyle}:${retry}`;
  const [variants, setVariants] = useState<{ key: string; value: SkuChoices }>();
  const [skuError, setSkuError] = useState<{ key: string; text: string }>();
  useEffect(() => {
    if (!skuStyle || mode !== "sku" || !scopeId || !catalogVersion) return;
    let alive = true;
    void readPickerChoice(cache.skus, skuKey, signal => loadSkuChoices(skuStyle, scopeId, signal).then(value => {
        if (value.catalog_version_id !== catalogVersion) throw new Error("商品目录已更新，请刷新当前报告后重新选择。");
        return value;
      })).then(value => { if (alive) setVariants({ key: skuKey, value }); })
      .catch((reason: unknown) => { if (alive) setSkuError({ key: skuKey, text: reason instanceof Error ? reason.message : "SKU读取失败" }); });
    return () => { alive = false; };
  }, [mode, skuKey, skuStyle, scopeId, catalogVersion, cache]);
  const skuData = variants?.key === skuKey ? variants.value : undefined;
  const count = mode === "sku" ? skus.length : styles.length;
  function choose(id: string, label: string, checked: boolean) {
    const prefix = mode === "sku" ? "sku" : "style";
    setNames(previous => ({ ...previous, [`${prefix}:${id}`]: label }));
    const setter = mode === "sku" ? setSkus : setStyles;
    setter(previous => checked ? [...previous, id] : previous.filter(value => value !== id));
  }
  return <section aria-label="对比对象选择" className={`${css.pickerPanel} ${css.objectPickerPanel}`}>
    <div>{!embedded && <h2>选择款式 / SKU</h2>}<p className={css.muted}>整款全部SKU不受50个手选名额限制；指定SKU对比最多50个，图表同时展示最多5条曲线。</p></div>
    <div className={css.objectPickerBody}>
    <div className={css.segmented} role="group" aria-label="选择对象类型"><button type="button" aria-pressed={mode === "style"} onClick={() => setMode("style")}>按款式</button><button type="button" aria-pressed={mode === "within"} onClick={() => { setMode("within"); if (styles.length !== 1) setStyles([]); }}>整款全部SKU</button><button type="button" aria-pressed={mode === "sku"} onClick={() => setMode("sku")}>按颜色 / 尺码 SKU</button></div>
    <form className={css.row} onSubmit={e => { e.preventDefault(); const value = new FormData(e.currentTarget).get("search"); setSearch(typeof value === "string" ? value : ""); setPage(1); }}><FormField label="搜索款号或名称"><Input name="search" maxLength={100} placeholder="输入款号或商品名称" /></FormField><SalesIconButton label="查找款式" icon={<Search />} type="submit" /></form>
    {error?.key === key && <StatusMessage kind="danger" title="款式读取失败">{error.text}<SalesIconButton label="重新读取款式" icon={<RefreshCw />} onClick={() => setRetry(n => n + 1)} /></StatusMessage>}
    {!options && error?.key !== key && <p role="status">正在读取款式…</p>}
    {options && mode === "style" && <div className={css.objectList}>{options.rows.map(row => <Checkbox key={row.style_id} label={`${row.style_code} · ${row.standard_name}`} checked={styles.includes(row.style_id)} disabled={!styles.includes(row.style_id) && styles.length >= 50} onChange={e => choose(row.style_id, `${row.style_code} · ${row.standard_name}`, e.target.checked)} />)}{!options.rows.length && <p className={css.muted}>没有符合搜索条件的款式。</p>}</div>}
    {options && mode === "within" && <div className={css.objectList}>{options.rows.map(row => <Radio key={row.style_id} name="whole-style" label={`${row.style_code} · ${row.standard_name}`} value={row.style_id} checked={styles.includes(row.style_id)} onChange={() => { setStyles([row.style_id]); setNames(previous => ({ ...previous, [`style:${row.style_id}`]: row.style_code })); }} />)}{!options.rows.length && <p className={css.muted}>没有符合搜索条件的款式。</p>}</div>}
    {options && mode === "sku" && <><FormField label="添加指定SKU的款式"><Select value={skuStyle} onChange={e => setSkuStyle(e.target.value)}><option value="">选择款式以读取颜色、尺码</option>{options.rows.map(row => <option key={row.style_id} value={row.style_id}>{row.style_code} · {row.standard_name}</option>)}</Select></FormField>
      {skuError?.key === skuKey && <StatusMessage kind="danger" title="SKU读取失败">{skuError.text}<SalesIconButton label="重新读取SKU" icon={<RefreshCw />} onClick={() => setRetry(n => n + 1)} /></StatusMessage>}
      {skuStyle && !skuData && skuError?.key !== skuKey && <p role="status">正在读取具体规格…</p>}
      {skuData && <><Button variant="secondary" onClick={() => { setMode("within"); setStyles([skuStyle]); setNames(previous => ({ ...previous, [`style:${skuStyle}`]: skuData.style.style_code })); }}>查看整款全部SKU</Button><SalesSkuChoices key={skuKey} choices={skuData.variants.map(sku => ({ id: sku.sku_id, label: `${skuData.style.style_code} · ${sku.standard_color} · ${sku.standard_size}`, group: sku.standard_color || "颜色待补", size: sku.standard_size }))} selected={skus} limit={50} change={(choice, checked) => choose(choice.id, choice.label, checked)} /></>}
    </>}
    <div className={css.row}><SalesIconButton label="上一组款式" icon={<ChevronLeft />} disabled={page === 1} onClick={() => setPage(n => n - 1)} /><span>第{page}页</span><SalesIconButton label="下一组款式" icon={<ChevronRight />} disabled={!options || options.page * options.page_size >= options.total_rows} onClick={() => setPage(n => n + 1)} /></div>
    {count > 0 && <div className={css.selectedObjects}>{(mode === "sku" ? skus : styles).map(id => <Button key={id} variant="quiet" icon={<X size={12} />} aria-label={`移除 ${names[`${mode === "sku" ? "sku" : "style"}:${id}`] ?? "已选对象"}`} onClick={() => choose(id, names[`${mode === "sku" ? "sku" : "style"}:${id}`] ?? "已选对象", false)}>{names[`${mode === "sku" ? "sku" : "style"}:${id}`] ?? "已选对象"}</Button>)}</div>}
    <Checkbox label="排行包含停用商品" checked={inactive} onChange={e => setInactive(e.target.checked)} />
    </div>
    <footer className={css.popoverFooter}><span className={css.muted}>已选 {count} {mode === "sku" ? "个SKU" : "款"}{!count ? mode === "within" ? " · 请选择一款" : " · 应用后显示全部商品" : mode === "within" ? " · 全部SKU" : ""}</span><Button aria-label="清空已选" variant="quiet" onClick={() => { setStyles([]); setSkus([]); }}>清空</Button><Button variant="secondary" onClick={onClose}>取消</Button><Button icon={<Check size={16} />} variant="primary" disabled={mode === "within" && styles.length !== 1} onClick={() => onApply({ style_ids: mode !== "sku" && styles.length ? styles : undefined, sku_ids: mode === "sku" && skus.length ? skus : undefined, dimension: mode === "style" ? "style" : "sku", include_inactive: inactive })}>应用选择</Button></footer>
  </section>;
}
