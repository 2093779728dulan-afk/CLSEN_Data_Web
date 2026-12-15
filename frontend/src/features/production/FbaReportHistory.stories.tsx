import { useLayoutEffect, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { setSessionCsrfToken } from "../../api/client";
import { FbaReceipts } from "./FbaReceipts";
import { demoReceiptScope, demoSkus } from "./OperationsExperience.fixtures";
import type { FbaBatch, FbaState } from "./fbaTypes";

function sample(): FbaBatch {
  const row = { quantity: "2", fingerprint: "DEMO", occurred_at: "2026-11-04T10:00:00-08:00", business_date: "2026-11-04", raw: { MSKU: "DEMO-0", "Event Type": "Receipts" }, ledger_kind: "RECEIPT" as const, identity: { sku_id: "1001", tracked: true }, bindings: [], existing_candidates: [], same_file_candidates: [] };
  return { id: "707", scope_id: demoReceiptScope.id, filename: "虚构历史接收报告.csv", digest: "a".repeat(64), revision: "1", status: "DRAFT", source_kind: "REPORT", issues: [], history: [], resolved: [], decisions: [],
    rows: [{ ...row, source_row: 2 }, { ...row, source_row: 3, quantity: "-1", ledger_kind: "CORRECTION" }, { ...row, source_row: 4, business_date: "2026-12-05" }, { ...row, source_row: 5, business_date: "2026-12-06" }],
  };
}

let demoBatch = sample();
function Report() {
  const [refresh, setRefresh] = useState(0);
  return <FbaReceipts data={{ references: [], identities: [], events: [], batches: [demoBatch] } as unknown as FbaState} scope={demoReceiptScope} catalog={demoSkus} canWrite refresh={refresh} reload={() => setRefresh(value => value + 1)} />;
}
function HistoryExperience() {
  const [ready, setReady] = useState(false);
  const [router] = useState(() => createMemoryRouter([{ path: "*", element: <Report /> }], { initialEntries: ["/production/warehouses/2?fba_batch=707&fba_legacy=1"] }));
  useLayoutEffect(() => {
    const originalFetch = globalThis.fetch;
    let current = sample();
    demoBatch = current;
    const respond = (value: unknown) => new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } });
    globalThis.fetch = async (input, init) => {
      const path = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href).pathname;
      if (!path.startsWith("/api/")) return originalFetch(input, init);
      if (path.endsWith("/commands/batch-history")) {
        const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as { history_before: string; reason: string };
        const rows = current.rows.map(row => row.business_date < body.history_before ? { ...row, posting_block: "HISTORY", history_before: body.history_before } : row);
        const history = rows.filter(row => row.posting_block === "HISTORY");
        current = { ...current, rows, revision: "2", history_rows: String(history.length), pending_rows: String(rows.length - history.length),
          decisions: rows.map(row => ({ source_row: String(row.source_row), decision: row.posting_block === "HISTORY" ? "HISTORY" : "PENDING", history_before: row.history_before, reason: body.reason })),
        };
        demoBatch = current;
      }
      return respond(path.includes("/batches/707") || path.endsWith("/commands/batch-history") ? current : { items: [] });
    };
    setSessionCsrfToken("storybook-fictional-only");setReady(true);
    return () => { globalThis.fetch = originalFetch;setSessionCsrfToken(undefined); };
  }, []);
  return <main style={{ padding: 24 }}><p>虚构数据页面体验 · 库存保持5件 · 此演示不连接业务库</p>{ready && <AuthzGenerationProvider boundary={{ principalId: 1, roles: ["admin"], siteId: 1, siteConfigVersionId: 1 }} onRevoked={() => undefined}><RouterProvider router={router} /></AuthzGenerationProvider>}</main>;
}

const meta = { title: "Pages/FBA report history", component: HistoryExperience, parameters: { layout: "fullscreen" } } satisfies Meta<typeof HistoryExperience>;
export default meta;
export const HistoricalReport: StoryObj<typeof meta> = {};
