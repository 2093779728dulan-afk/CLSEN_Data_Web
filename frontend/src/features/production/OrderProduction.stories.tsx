import { useLayoutEffect, useMemo, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { ProductionCorrectionDialog, ProductionReceiptPending, type ProductionPendingPage } from "./OrderProduction";
type PreviewProps = {empty?:boolean;review?:boolean;withdrawal?:boolean};
function Preview(props: PreviewProps){
  const {empty=false,review=false,withdrawal=false}=props;
  const router=useMemo(()=>createMemoryRouter([{path:"*",element:<PreviewContent empty={empty} review={review} withdrawal={withdrawal}/>}]),[empty,review,withdrawal]);
  return <RouterProvider router={router}/>;
}
function PreviewContent({empty=false,review=false,withdrawal=false}:PreviewProps){
  const [ready,setReady]=useState(false);
  useLayoutEffect(()=>{
    const original=globalThis.fetch;
    globalThis.fetch=(input,init)=>{const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url,window.location.href);
      if(url.pathname==="/api/production/order-production/receipt-pending"){
        const isReview=url.searchParams.get("view")==="review";
        const value:ProductionPendingPage={summary:{order_count:empty?"0":"1",line_count:empty?"0":"1",pending_units:empty?"0":"20",review_line_count:review?"1":"0"},items:empty||isReview&&!review?[]:[{order_id:"9901",order_line_id:"9902",sku_id:"9903",sku_label:"示例款 · 蓝色 · M",order_number:"SIM-PRODUCTION-ONLY",order_revision:"2",produced_units:isReview?null:"80",received_units:"60",production_direct_units:"0",production_unreceived_units:isReview?null:"20",tracking_state:"OPEN",production_completion_state:"COMPLETED"}],page:1,page_size:5,total:empty?0:1};
        return Promise.resolve(new Response(JSON.stringify(value),{status:200,headers:{"Content-Type":"application/json"}}));
      }return original(input,init);
    };
    setReady(true);return()=>{globalThis.fetch=original;};
  },[empty,review]);
  return ready?<AuthzGenerationProvider boundary={{principalId:900,roles:[withdrawal?"data_manager":"viewer"],siteId:review?9903:empty?9902:9901,siteConfigVersionId:1}} onRevoked={()=>undefined}>{withdrawal?<ProductionCorrectionDialog intent="WITHDRAW_MISREPORT" search={new URLSearchParams()} returnFocus={null} close={()=>undefined} saved={()=>undefined}/>:<ProductionReceiptPending search={new URLSearchParams({progress:"active"})} canWrite={false} refresh={0}/>}</AuthzGenerationProvider>:null;
}
const meta={title:"Production/Order Pending Receipts",component:Preview,parameters:{layout:"padded"}} satisfies Meta<typeof Preview>;
export default meta;
type Story=StoryObj<typeof meta>;
export const CompletedStillPending:Story={args:{}};
export const QuantityNeedsReview:Story={args:{review:true}};
export const Empty:Story={args:{empty:true}};
export const WithdrawalSelection:Story={args:{withdrawal:true}};
