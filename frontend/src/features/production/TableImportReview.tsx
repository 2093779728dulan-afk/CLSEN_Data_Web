import { businessStoreUrl } from "../../api/businessStore";
import { useState } from "react";
import { FileText } from "lucide-react";
import { Button, Dialog, LinkButton, StatusBadge, Table } from "../../design-system";
import { tableChanges, type TableBaseline, type ImportRow } from "./tableImportDiff";
import styles from "./TableImportReview.module.css";
export type { TableBaseline, ImportRow } from "./tableImportDiff";

export function TableImportReview({ baseline, rows }: { baseline?: TableBaseline; rows: ImportRow[] }) {
  const [sourceOpen, setSourceOpen] = useState(false);
  if (!baseline) return null;
  const changes = tableChanges(baseline.rows, rows);
  const originalUrl = businessStoreUrl(`/api/production/table-baselines/${baseline.id}/original`);
  return <section className={styles.review} aria-label="原表修改核对">
    <header className={styles.header}><h3>原表修改核对</h3><StatusBadge tone={changes.length ? "warn" : "good"} label={changes.length ? `${changes.length} 处修改` : "与原表一致"}/></header>
    <div className={styles.source}><span><FileText size={20} aria-hidden="true"/>{baseline.filename}</span><div><Button variant="quiet" onClick={()=>setSourceOpen(true)}>来源详情</Button><LinkButton variant="quiet" reloadDocument download to={originalUrl}>查看原表</LinkButton></div></div>
    {changes.length ? <Table aria-label="原表与当前填写对照"><thead><tr><th>商品与原表行</th><th>修改项</th><th>原表</th><th>本次</th></tr></thead><tbody>{changes.map((change, i) => <tr key={i}><th scope="row">{change.label}{change.row && <span className={styles.row}>第{change.row}行</span>}</th><td>{change.field}</td><td>{change.before}</td><td>{change.after}</td></tr>)}</tbody></Table> : <p className={styles.unchanged}>与原表一致，无人工修改。</p>}
    <Dialog open={sourceOpen} onOpenChange={setSourceOpen} contentClassName={styles.sourceDrawer} presentation="drawer" title="原表来源">
      <div className={styles.sourceDetail}><dl><div><dt>原始文件</dt><dd>{baseline.filename}</dd></div><div><dt>原表基准明细</dt><dd>{baseline.rows.length} 条</dd></div><div><dt>本次对照</dt><dd>{changes.length ? `${changes.length} 处修改` : "与原表一致"}</dd></div></dl><LinkButton variant="quiet" reloadDocument download to={originalUrl}>下载原表</LinkButton><Button variant="primary" onClick={()=>setSourceOpen(false)}>返回核对</Button></div>
    </Dialog>
  </section>;
}
