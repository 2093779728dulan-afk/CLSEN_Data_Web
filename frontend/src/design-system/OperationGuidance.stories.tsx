import type { Meta, StoryObj } from "@storybook/react-vite";
import { ArrowRight, Boxes, ClipboardCheck, PackageCheck, ShoppingBag, Store, FileText } from "lucide-react";
import { useRef, useState } from "react";
import { Button, CardRail, Dialog, ExpandableCard, FlipCard, FormDialog, FormField, HintStack, Input, Popconfirm, SortableCardList, StatusBadge, StatusMessage, Toast, ToastProvider, type WorkflowCardItem } from "./index";
import styles from "./OperationGuidance.stories.module.css";

type Stage="order"|"receipt"|"packing"|"fba";
type State="ready"|"conflict"|"unknown"|"readonly";
const stages={
  order:{label:"下订单",Icon:ShoppingBag,destination:"共享工厂",quantity:"订货件数",action:"确认下单",limit:1000,warning:"生成草稿后再确认下单；数量不代表已生产或已入库。",check:"同一工厂总单可以有两店需求，每条SKU保留自己的店铺。"},
  receipt:{label:"入库",Icon:Boxes,destination:"国内共用仓",quantity:"本次实收件数",action:"确认入库",limit:8,warning:"只登记本次实际收到的数量；更正须保留原单和依据。",check:"国内仓可以共用，入库商品继续按原SKU的店铺分类。"},
  packing:{label:"装箱",Icon:PackageCheck,destination:"广州FBA仓",quantity:"本次装箱件数",action:"确认发货",limit:8,warning:"本批只能装广州店商品；所有箱内数量应与本次出货数量一致。",check:"装箱预览8件，当前可发8件；预计入库与订单差额不能放行。"},
  fba:{label:"FBA验收",Icon:ClipboardCheck,destination:"广州FBA仓",quantity:"本次验收件数",action:"确认接收",limit:8,warning:"只接收本店绑定仓和对应货件；先区分新增、已入账、已覆盖与待核。",check:"货件SIM-FBA-GZ-021，已发12件、已收4件、待收8件；不是新的12件。"},
} as const;

function Guide({stage="order",initialState="ready",long=false}:{stage?:Stage;initialState?:State;long?:boolean}) {
  const info=stages[stage];const [state,setState]=useState<State>(initialState);const [quantity,setQuantity]=useState("");const [reason,setReason]=useState("");const [attempt,setAttempt]=useState(false);const [review,setReview]=useState(false);const [drawer,setDrawer]=useState(false);const [toast,setToast]=useState(false);const [result,setResult]=useState("");const [clearing,setClearing]=useState(false);const [selection,setSelection]=useState(2);const input=useRef<HTMLInputElement>(null);
  const valid=/^[1-9][0-9]*$/.test(quantity);const excessive=valid&&BigInt(quantity)>BigInt(info.limit);const error=!valid?"请填写大于0的整数。":excessive?`本次最多${info.limit}件，请核对来源或重新读取。`:undefined;
  const locked=state==="readonly"||state==="unknown"||!!result;
  function preview(){setAttempt(true);if(error){input.current?.focus();return;}if(state!=="ready")return;setReview(true);}
  return <ToastProvider><main className={styles.page}>
    <header className={styles.pageHeader}><h1>{info.label}</h1><StatusBadge label="虚构示例" tone="quiet"/></header>
    <nav className={styles.steps} aria-label="业务链路">{Object.entries(stages).map(([key,item])=><div key={key} aria-current={key===stage?"step":undefined}><item.Icon size={18} aria-hidden="true"/><span>{item.label}</span></div>)}</nav>
    <section className={styles.workbench} aria-label={`${info.label}示例`}>
      <header className={styles.context}><div><span>当前店铺</span><strong>广州店</strong></div><div><span>本次目的地</span><strong>{info.destination}</strong></div><StatusBadge label={result?"演示已完成":state==="unknown"?"结果待核":"草稿未生效"} tone={result?"good":state==="unknown"?"warn":"quiet"}/></header>
      {state==="readonly"&&<StatusMessage kind="info" title="当前账号只读">可以查看资料；提交需由具有写入权限的账号办理。</StatusMessage>}
      {state==="conflict"&&<StatusMessage kind="warning" title="来源已更新，旧预览不能确认" action={<Button onClick={()=>{setState("ready");setReview(false);}}>重新核对当前版本</Button>}>已保留数量和依据，重新读取后请再次预览。</StatusMessage>}
      {state==="unknown"&&<StatusMessage kind="warning" title="操作结果待核实" action={<Button onClick={()=>{setResult("原操作已完成一次，已回读演示结果");setState("ready");}}>查询原操作结果</Button>}>当前输入已锁定。沿用原操作标识核对结果，避免重复办理。</StatusMessage>}
      {result&&<StatusMessage kind="success" title={result}/>}
      {attempt&&error&&<StatusMessage kind="danger" title="请先处理数量问题" action={<Button variant="quiet" onClick={()=>input.current?.focus()}>定位数量字段</Button>}>{error}</StatusMessage>}
      <div className={styles.columns}><section className={styles.formArea}><p className={styles.product}>{long?"合成商品：超长款号与颜色规格仅用于检查窄屏换行 SIM-非常长的商品名称-深海蓝色-加长规格":"合成商品 SIM-3104 · 海蓝色 · M"}</p>
        <FormField label={info.quantity} required error={attempt?error:undefined}><Input ref={input} inputMode="numeric" value={quantity} disabled={locked} onChange={e=>{setQuantity(e.target.value);setReview(false);}}/></FormField>
        <FormField label="来源依据"><Input value={reason} disabled={locked} onChange={e=>setReason(e.target.value)}/></FormField>
        <div className={styles.inline}><span>已选 {selection} 项</span><Popconfirm open={clearing} onOpenChange={setClearing} disabled={locked||!selection} title="清空当前选择？" description="只取消勾选，填写内容和原单据会保留。" confirmLabel="清空选择" trigger={<Button variant="quiet" disabled={locked||!selection}>清空选择</Button>} onConfirm={()=>{setSelection(0);setClearing(false);setToast(true);}}/></div>
      </section><aside className={styles.side}><p>{info.warning}</p><ExpandableCard title="查看核对依据"><p>{info.check}</p><Button variant="quiet" onClick={()=>setDrawer(true)}>侧栏查看来源</Button></ExpandableCard></aside></div>
      <footer className={styles.actions}><Button variant="primary" disabled={locked||state!=="ready"} icon={<ArrowRight size={16}/>} onClick={preview}>预览本次影响</Button></footer>
    </section>
    <section className={styles.stateControls} aria-label="演示状态切换"><Button disabled={!!result||state==="readonly"} onClick={()=>{setReview(false);setState("conflict");}}>模拟版本冲突</Button><Button disabled={!!result||state==="readonly"} onClick={()=>{setReview(false);setState("unknown");}}>模拟结果未知</Button></section>
    <FormDialog open={review} onOpenChange={setReview} title="核对本次影响" description="虚构示例" actions={<><Button onClick={()=>setReview(false)}>返回修改</Button><Button variant="primary" disabled={locked||state!=="ready"||!!error} onClick={()=>{setReview(false);setResult(`演示完成：${info.action} ${quantity} 件`);setToast(true);}}>确认演示</Button></>}>
      <dl className={styles.facts}><div><dt>店铺</dt><dd>广州店</dd></div><div><dt>目的地</dt><dd>{info.destination}</dd></div><div><dt>本次数量</dt><dd>{quantity}件</dd></div><div><dt>来源依据</dt><dd>{reason||"演示固定来源 SIM-021"}</dd></div></dl><StatusMessage kind="warning" title="请核对后确认">{info.warning}</StatusMessage>
    </FormDialog>
    <Dialog open={drawer} onOpenChange={setDrawer} presentation="drawer" title="来源资料"><p>{info.check}</p><p>来源 SIM-021</p><Button onClick={()=>setDrawer(false)}>返回填写</Button></Dialog>
    <Toast open={toast} onOpenChange={setToast} kind="success" title={selection?"演示回执已更新":"当前选择已清空"} action={!selection?{label:"恢复选择",onSelect:()=>{setSelection(2);setToast(false);}}:undefined}/>
  </main></ToastProvider>;
}
const initialCards:WorkflowCardItem[]=[{id:"scope",icon:<Store size={22}/>,title:"先核对店铺",description:"共用仓库不改变SKU的店铺身份。"},{id:"quantity",icon:<Boxes size={22}/>,title:"填写本次数量",description:"草稿数量、实际在库和当前可发量各有含义。"},{id:"source",icon:<FileText size={22}/>,title:"保留来源依据",description:"按原订单、原箱或原货件继续核对。"}];
function Cards(){const [items,setItems]=useState(initialCards);const [tips,setTips]=useState(initialCards);return <main className={styles.page}><header className={styles.pageHeader}><h1>卡片交互</h1><StatusBadge label="虚构示例" tone="quiet"/></header><section className={`${styles.cardGrid} ${styles.featureCards}`}><ExpandableCard title="可展开卡片" summary="本批广州店 · 待核2项"><p>适合来源、差异说明和次要明细。阻塞提示保留在卡片外。</p></ExpandableCard><FlipCard title="可翻面说明卡" front={<p>一份装箱单只装一家店铺的商品。</p>} back={<p>需要了解原因时主动翻面；关键数量和提交按钮始终留在主操作区。</p>}/></section><CardRail label="横向浏览操作提示" items={initialCards}/><section className={styles.cardGrid}><div className={styles.stackClip}><HintStack items={tips} onDismiss={id=>setTips(value=>value.filter(item=>item.id!==id))}/><Button variant="quiet" disabled={tips.length===initialCards.length} onClick={()=>setTips(initialCards)}>恢复全部提示</Button></div><SortableCardList items={items} onReorder={setItems}/></section></main>;}
const meta={title:"Patterns/Operation Guidance",component:Guide,parameters:{docs:{description:{component:"提醒优先级与卡片复用候选。全部使用虚构数据，刷新重置；正式业务接入按原合同及对应授权。Toast用于已确认轻反馈；Popconfirm只用于可逆选择；库存写入保留FormDialog影响核对。"}}},args:{stage:"order",initialState:"ready",long:false}} satisfies Meta<typeof Guide>;
export default meta;type Story=StoryObj<typeof meta>;
export const Order:Story={};
export const Receipt:Story={args:{stage:"receipt"}};
export const Packing:Story={args:{stage:"packing"}};
export const FbaReceiving:Story={args:{stage:"fba"}};
export const UnknownResult:Story={args:{stage:"fba",initialState:"unknown"}};
export const ReadOnly:Story={args:{initialState:"readonly"}};
export const LongContent:Story={args:{stage:"packing",long:true}};
export const CardPatterns:Story={render:()=> <Cards/>};
