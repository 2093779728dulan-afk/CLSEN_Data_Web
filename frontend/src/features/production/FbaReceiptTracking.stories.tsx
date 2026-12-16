import { useLayoutEffect, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { MemoryRouter } from "react-router-dom";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { FbaReceiptTracking, type TrackingDetail } from "./FbaReceiptTracking";
import type { FbaScope } from "./fbaTypes";

function Preview({covered=false}:{covered?:boolean}){
  const [ready,setReady]=useState(false);
  const scope={id:covered?"99002":"99001",warehouse_id:"900",owner_id:"900",revision:"2",seller_account:"FICTIONAL",marketplace:"amazon_us",report_source_scope_id:"900",store_evidence:"虚构展示",cutoff_on:"2026-11-01",opening_basis:"SIM",catalog_version:"SIM",simulated:true} satisfies FbaScope;
  const track={id:"9001",scope_id:scope.id,revision:"2",reference_number:"SIM-HISTORY-ONLY",confirmed_received_units:covered?"3":"0",pending_review_units:covered?"2":"5",sku_count:"1"};
  const detail:TrackingDetail={tracking:track,scope_revision:"2",page:1,page_size:50,total:1,inventory_delta:"0",proof_stale:false,
    sku_totals:[{sku_id:"9001",seller_sku:"SIM-LINEN-BLUE-M",report_period_units:"5",confirmed_received_units:covered?"3":"0",pending_review_units:covered?"2":"5"}],
    items:[{id:"9002",sku_id:"9001",seller_sku:"SIM-LINEN-BLUE-M",business_date:"2026-11-20",quality:"QUALIFIED",units:"5",processed_units:covered?"3":"0",confirmed_units:covered?"3":"0",source_kind:"MANUAL",batch_id:null,source_row:null,evidence:covered?"虚构样例：3件已计入盘点，余量待核":"虚构样例：收货依据待核，未改变库存",balance_revision:"1",candidate_count:"0",reversed_by:null,reversal_of:null,proof_stale:false,decisions:covered?[{mode:"COVERED",units:"3",reason:"虚构盘点覆盖依据",basis_document_id:"900",basis_revision:"2"}]:[],coverage_candidates:[],same_candidates:[],event_candidates:[]}]};
  useLayoutEffect(()=>{
    const original=globalThis.fetch;
    globalThis.fetch=(input,init)=>{
      const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url,window.location.href);
      if(url.pathname==="/api/production/fba/receipt-tracking")return Promise.resolve(new Response(JSON.stringify(url.searchParams.has("tracking_id")?detail:{items:[track]}),{status:200,headers:{"Content-Type":"application/json"}}));
      return original(input,init);
    };
    setReady(true);return()=>{globalThis.fetch=original;};
  // A story instance owns its fixed, fictional response for its mounted lifetime.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[covered]);
  return ready?<AuthzGenerationProvider boundary={{principalId:900,roles:["viewer"],siteId:900,siteConfigVersionId:1}} onRevoked={()=>undefined}><MemoryRouter><FbaReceiptTracking scope={scope} catalog={[]} batches={[]} canWrite={false} refresh={0} saved={()=>undefined}/></MemoryRouter></AuthzGenerationProvider>:null;
}
const meta={title:"Production/FBA Historical Receipt Tracking",component:Preview,parameters:{layout:"padded"}} satisfies Meta<typeof Preview>;
export default meta;
type Story=StoryObj<typeof meta>;
export const PendingEvidence:Story={args:{covered:false}};
export const PartiallyCovered:Story={args:{covered:true}};
