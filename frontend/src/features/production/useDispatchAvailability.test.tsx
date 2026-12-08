import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthzGenerationProvider } from "../../app/AuthzGenerationContext";
import { productionDataChanged, isBusinessWrite } from "../../api/productionReadCache";
import { useDispatchAvailability } from "./useDispatchAvailability";
import type { Source } from "./types";

const read=vi.hoisted(()=>vi.fn<(path:string,init?:RequestInit)=>Promise<unknown>>());
vi.mock("../../api/client",async original=>({...await original<typeof import("../../api/client")>(),requestApi:read}));
const boundary={principalId:1,roles:["admin"],siteId:1,siteConfigVersionId:1};
const wrapper=({children}:{children:React.ReactNode})=><AuthzGenerationProvider boundary={boundary} onRevoked={()=>{}}>{children}</AuthzGenerationProvider>;
const source=(sku:string,ids:string[]=[]):Source=>({sku_id:sku,actual_units:"1",allocations:ids.map(order_line_id=>({order_line_id,units:"1"}))});
function response(init?:RequestInit){const body=JSON.parse(init!.body as string) as {warehouse_id:string;owner_id:string;items:{sku_id:string}[]};return {items:body.items.map(item=>({...item,warehouse_id:body.warehouse_id,owner_id:body.owner_id,state:"ready",dispatch_allowed_units:"9",free_available_units:"9",on_hand_units:"9"}))};}
afterEach(()=>{cleanup();read.mockReset();vi.useRealTimers();});

it("deduplicates SKU and line references, splits at 50 and only runs one batch at a time",async()=>{
 const pending:{init?:RequestInit;resolve:(value:unknown)=>void}[]=[];
 read.mockImplementation((_path,init)=>new Promise(resolve=>pending.push({init,resolve})));
 const sources:Source[]=[...Array.from({length:121},(_,i)=>source(String(i+1))),source("1",["4","4"]),source("1",["3"]),{...source("1",["999"]),fulfillment_mode:"PRODUCTION_DIRECT"},{...source("999"),fulfillment_mode:"PRODUCTION_DIRECT"}];
 const {result}=renderHook(()=>useDispatchAvailability(sources,"1","1",0),{wrapper});
 await waitFor(()=>expect(pending).toHaveLength(1));
 expect((JSON.parse(pending[0]!.init!.body as string) as {items:unknown[]}).items).toHaveLength(50);
 for(let i=0;i<3;i++){await act(async()=>{pending[i]!.resolve(response(pending[i]!.init));await Promise.resolve();});if(i<2)await waitFor(()=>expect(pending).toHaveLength(i+2));}
 await waitFor(()=>expect(Object.keys(result.current)).toHaveLength(121));
 const sent=pending.flatMap(item=>(JSON.parse(item.init!.body as string) as {items:{sku_id:string;order_line_ids:string[]}[]}).items);
 expect(sent.find(item=>item.sku_id==="1")!.order_line_ids).toEqual(["3","4"]);
 expect(read).toHaveBeenCalledTimes(3);expect(isBusinessWrite("/api/production/inventory/availability-batch","POST")).toBe(false);
});

it("bounds combined order references as well as SKU count",async()=>{
 read.mockImplementation((_path,init)=>Promise.resolve(response(init)));
 const sources=Array.from({length:3},(_,i)=>source(String(i+1),Array.from({length:100},(_,n)=>String(i*100+n+1))));
 const {result}=renderHook(()=>useDispatchAvailability(sources,"1","1",0),{wrapper});
 await waitFor(()=>expect(result.current["3"]?.current).toBe(true));
 expect(read).toHaveBeenCalledTimes(2);
});

it("aborts old scope and ignores its late response while preserving the current selection",async()=>{
 const pending:{init?:RequestInit;resolve:(value:unknown)=>void}[]=[];
 read.mockImplementation((_path,init)=>new Promise(resolve=>pending.push({init,resolve})));
 const sources=[source("354")];
 const {result,rerender}=renderHook(({warehouse})=>useDispatchAvailability(sources,warehouse,"1",0),{wrapper,initialProps:{warehouse:"1"}});
 await waitFor(()=>expect(pending).toHaveLength(1));rerender({warehouse:"2"});
 await waitFor(()=>expect(pending).toHaveLength(2));expect(pending[0]!.init!.signal!.aborted).toBe(true);expect(result.current["354"]).toBeUndefined();
 await act(async()=>{pending[1]!.resolve(response(pending[1]!.init));await Promise.resolve();});
 await act(async()=>{pending[0]!.resolve(response(pending[0]!.init));await Promise.resolve();});
 expect(result.current["354"]!.value!.warehouse_id).toBe("2");
});

it("does not refetch on quantity edits, but invalidates after a business write",async()=>{
 read.mockImplementation((_path,init)=>Promise.resolve(response(init)));
 const {result,rerender}=renderHook(({sources})=>useDispatchAvailability(sources,"1","1",0),{wrapper,initialProps:{sources:[source("354")]}});
 await waitFor(()=>expect(result.current["354"]?.current).toBe(true));rerender({sources:[{...source("354"),actual_units:"7"}]});expect(read).toHaveBeenCalledTimes(1);
 act(()=>productionDataChanged("/api/production/shipments/1/confirm"));await waitFor(()=>expect(read).toHaveBeenCalledTimes(2));
});

it("fails closed for missing or wrong-scope results and only retries on explicit refresh",async()=>{
 read.mockResolvedValueOnce({items:[]}).mockImplementation((_path,init)=>Promise.resolve(response(init)));
 const sources=[source("354")];
 const {result,rerender}=renderHook(({refresh})=>useDispatchAvailability(sources,"1","1",refresh),{wrapper,initialProps:{refresh:0}});
 await waitFor(()=>expect(result.current["354"]?.error).toContain("不一致"));expect(read).toHaveBeenCalledTimes(1);
 rerender({refresh:1});await waitFor(()=>expect(result.current["354"]?.current).toBe(true));
});

it("times out a pending batch without sending further batches",async()=>{
 vi.useFakeTimers();read.mockImplementation((_path,init)=>new Promise((_resolve,reject)=>init!.signal!.addEventListener("abort",()=>reject(new Error("aborted")))));
 const sources=Array.from({length:51},(_,i)=>source(String(i+1)));
 const {result}=renderHook(()=>useDispatchAvailability(sources,"1","1",0),{wrapper});
 await act(async()=>vi.advanceTimersByTimeAsync(20_000));
 expect(result.current["1"]?.error).toContain("超时");expect(read).toHaveBeenCalledTimes(1);
});
