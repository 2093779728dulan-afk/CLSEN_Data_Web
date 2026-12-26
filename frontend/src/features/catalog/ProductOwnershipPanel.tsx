import { useRef, useState } from "react";
import { ApiRequestError, commandApi, createOperationKey, requestApi, writeApi } from "../../api/client";
import { businessStoreBoundary } from "../../api/businessStore";
import { Button, Disclosure, FormField, Input, LinkButton, Pagination, StatusMessage, Table } from "../../design-system";
import { useProductionLeave } from "../production/useProductionLeave";

function OwnershipLeaveGuard({unknown}:{unknown:boolean}) {return useProductionLeave(false,!unknown,unknown).prompt;}

type Item={sku_id:number;internal_display_sku:string|null;standard_color:string;standard_size:string;style_id:number;style_code:string;standard_name:string;attribution:string};
type Page={items:Item[];total:number;page:number;page_size:number};
type Preview={style_id:number;style_code:string;sku_ids:number[];before:{attribution:string};after:{attribution:string;store_id:number|null};expected_revision:number;catalog_publication_revision:number;stock_effect:false};
export function ProductOwnershipPanel({onSaved}:{onSaved:()=>void}) {
  const [group,setGroup]=useState<"pending"|"unassigned">("pending"),[value,setValue]=useState<Page>(),[page,setPage]=useState(1);
  const [preview,setPreview]=useState<Preview>(),[reason,setReason]=useState("核对商品来源后明确归属"),[busy,setBusy]=useState(false),[error,setError]=useState<string>(),[notice,setNotice]=useState<string>(),[unknown,setUnknown]=useState(false);
  const command=useRef<{key:string;body:Record<string,unknown>}|undefined>(undefined);
  const [confirming,setConfirming]=useState(false);
  const load=async(selected=group,next=page)=>{setBusy(true);setError(undefined);try{setValue(await requestApi<Page>(`/api/catalog/product-ownership?group=${selected}&page=${next}`));setGroup(selected);setPage(next);}catch(e){setError(e instanceof Error?e.message:"商品归属读取失败。");}finally{setBusy(false);}};
  const check=async(item:Item,store:boolean)=>{setBusy(true);setError(undefined);setNotice(undefined);try{const result=await writeApi<Preview>(`/api/catalog/styles/${item.style_id}/ownership-preview`,{idempotent:false,body:{sku_ids:[item.sku_id],store_id:store?Number(businessStoreBoundary().storeId):null}});setPreview(result);command.current=undefined;}catch(e){setError(e instanceof Error?e.message:"归属预览未完成。");}finally{setBusy(false);}};
  const confirm=async()=>{if(!preview)return;setBusy(true);setConfirming(true);setError(undefined);command.current??={key:createOperationKey(),body:{sku_ids:preview.sku_ids,store_id:preview.after.store_id,expected_revision:preview.expected_revision,catalog_publication_revision:preview.catalog_publication_revision,reason}};const original=command.current;
    try{await commandApi(`/api/catalog/styles/${preview.style_id}/ownership`,{...original.body,operation_token:original.key},original.key);setUnknown(false);setPreview(undefined);command.current=undefined;setNotice("商品归属已确认，SKU和库存数量保持。");onSaved();await load();}
    catch(e){setUnknown(!(e instanceof ApiRequestError)||e.status>=500);setError(e instanceof Error?e.message:"保存结果尚未确认，请重发原操作核对。");}finally{setBusy(false);setConfirming(false);}};
  return <>{(confirming||unknown)&&<OwnershipLeaveGuard unknown={unknown}/>}<Disclosure onToggle={event=>{if(event.currentTarget.open&&!value&&!busy)void load();}}><summary>商品归属待核与无店铺货物</summary>
    <div role="group" aria-label="商品归属记录"><Button variant="quiet" disabled={busy||unknown||!!preview} aria-pressed={group==="pending"} onClick={()=>void load("pending",1)}>归属待核</Button><Button variant="quiet" disabled={busy||unknown||!!preview} aria-pressed={group==="unassigned"} onClick={()=>void load("unassigned",1)}>无店铺货物</Button></div>
    {error&&<StatusMessage kind="danger" title={unknown?"先核实原保存结果":"商品归属办理未完成"}>{error}</StatusMessage>}{notice&&<StatusMessage kind="success" title={notice}/>}
    {busy&&<p role="status">正在核对商品归属…</p>}
    {preview?<section aria-label="商品归属影响预览"><h3>{preview.style_code}</h3><p>{preview.before.attribution==="PENDING"?"归属待核":"无店铺货物"} → {preview.after.store_id?"当前店铺商品":"明确无店铺货物"}</p><p>涉及 {preview.sku_ids.length} 个SKU。库存数量不变，原收发历史保留；确认后仅所选SKU按此归属办理。</p><FormField label="归属确认依据"><Input value={reason} disabled={busy||unknown} onChange={e=>{command.current=undefined;setReason(e.target.value);}}/></FormField><Button disabled={busy||reason.trim().length<3} onClick={()=>void confirm()}>{unknown?"核对原操作结果":"确认商品归属"}</Button><Button variant="quiet" disabled={busy||unknown} onClick={()=>{setPreview(undefined);command.current=undefined;}}>取消</Button></section>:
    value&&<><Table aria-label="商品归属列表"><thead><tr><th>款号</th><th>商品</th><th>办理</th></tr></thead><tbody>{value.items.map(item=><tr key={item.sku_id}><th>{item.style_code}</th><td>{item.internal_display_sku||`${item.standard_color} · ${item.standard_size}`}</td><td>{item.attribution==="UNASSIGNED"&&<LinkButton variant="quiet" to={`/catalog/styles/${item.style_id}?ownership=unassigned`}>查看商品</LinkButton>}<Button disabled={busy||!businessStoreBoundary().storeId} onClick={()=>void check(item,true)}>关联当前店铺</Button>{item.attribution==="PENDING"&&<Button variant="quiet" disabled={busy} onClick={()=>void check(item,false)}>标记无店铺</Button>}</td></tr>)}</tbody></Table>{!value.total&&<p>暂无此类商品。</p>}<Pagination page={value.page} totalItems={value.total} totalPages={Math.max(1,Math.ceil(value.total/50))} onPageChange={next=>void load(group,next)}/></>}
  </Disclosure></>;
}
