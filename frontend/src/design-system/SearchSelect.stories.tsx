import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Dialog } from "./Dialog";
import { FormField } from "./FormField";
import { SearchSelect } from "./SearchSelect";
import { GlideSelectField } from "./GlideSelectField";
function Example({disabled=false,empty=false,long=false,inDialog=false}:{disabled?:boolean;empty?:boolean;long?:boolean;inDialog?:boolean}){
 const [value,setValue]=useState("");const field=<FormField label="商品规格" required><SearchSelect value={value} onValueChange={setValue} required disabled={disabled}><option value="">选择款号 / 颜色 / 尺码</option>{!empty&&["黑色 / M","黑色 / L","白色 / S"].map((s,i)=><option key={i} value={String(1001+i)}>{long?"示例超长商品名称，用于检查完整身份及窄屏排版 · ":""}1202 · {s}</option>)}</SearchSelect></FormField>;
 return inDialog?<Dialog open title="弹窗内选择商品" description="虚构选项，用于核对搜索框焦点及菜单位置。" onOpenChange={()=>undefined}>{field}</Dialog>:<div className="storybook-narrow">{field}<p>已选稳定ID：{value||"未选择"}</p></div>;
}
const meta={title:"Design System/Search select",component:Example,args:{disabled:false,empty:false,long:false,inDialog:false}} satisfies Meta<typeof Example>;
export default meta;type Story=StoryObj<typeof meta>;
export const SearchAndChoose:Story={play:async({canvasElement})=>{const canvas=within(canvasElement);await userEvent.click(canvas.getByRole("combobox"));const body=within(canvasElement.ownerDocument.body);await userEvent.type(body.getByRole("searchbox"),"1202 黑色 L");await userEvent.click(body.getByRole("option",{name:"1202 · 黑色 / L"}));await expect(canvas.getByText("已选稳定ID：1002")).toBeVisible();}};
export const Disabled:Story={args:{disabled:true}};
export const Empty:Story={args:{empty:true}};
export const LongLabels:Story={args:{long:true}};
export const InDialog:Story={args:{inDialog:true}};
function EditableStatusExample(){
 const [value,setValue]=useState("车缝");
 return <div className="storybook-narrow"><FormField label="生产状态"><GlideSelectField searchable allowCustomValue maxLength={64} ariaLabel="生产状态" value={value} onChange={setValue} options={[{value:"",label:"清空状态"},{value:"车缝",label:"车缝"},{value:"待入库",label:"待入库"}]}/></FormField><p>当前状态：{value||"未填写"}</p></div>;
}
export const EditableStatus:Story={render:()=> <EditableStatusExample/>};
