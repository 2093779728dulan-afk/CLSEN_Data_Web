import { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { FormField } from "./FormField";
import { SearchSelect } from "./SearchSelect";
import { GlideSelectField } from "./GlideSelectField";

function Example({ changed = () => undefined, required = false }: { changed?: () => void; required?: boolean }) {
  const [value, setValue] = useState(required ? "" : "11");
  return <form aria-label="选择表单" onChangeCapture={changed}><FormField label="商品规格"><SearchSelect value={value} required={required} onValueChange={setValue}>
    <option value="">请选择商品</option><option value="11">1202 · 黑色 / M</option><option value="12">1202 · 黑色 / L</option><option value="13">3104 · 白色 / S</option>
  </SearchSelect></FormField><output>{value}</output><button type="submit">保存</button></form>;
}
it("filters multiple keywords without changing the selection and commits only the picked stable ID", async () => {
  const changed = vi.fn();render(<Example changed={changed} />);
  await userEvent.click(screen.getByRole("combobox", { name: "商品规格" }));
  expect(screen.getByRole("searchbox")).toHaveFocus();
  await userEvent.type(screen.getByRole("searchbox"), "1202 黑色 L");
  expect(screen.getAllByRole("option")).toHaveLength(1);
  expect(screen.getByRole("status")).toHaveTextContent("11");changed.mockClear();
  await userEvent.keyboard("{Enter}");
  expect(screen.getByRole("combobox")).toHaveTextContent("黑色 / L");
  await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
  expect(screen.getByRole("status")).toHaveTextContent("12");
});
it("keeps the current choice on no matches and restores trigger focus on Escape", async () => {
  render(<Example />);const trigger=screen.getByRole("combobox");await userEvent.click(trigger);
  await userEvent.type(screen.getByRole("searchbox"), "不存在");expect(screen.getByText("无匹配结果")).toBeVisible();
  await userEvent.keyboard("{Enter}");expect(screen.getByRole("searchbox")).toBeVisible();
  await userEvent.keyboard("{Escape}");expect(trigger).toHaveFocus();expect(trigger).toHaveTextContent("黑色 / M");
});
it("retains native required validation, marks invalid selection and clears it after choosing", async () => {
  render(<Example required />);const form=screen.getByRole<HTMLFormElement>("form");
  act(()=>{expect(form.checkValidity()).toBe(false);});
  expect(screen.getByRole("combobox")).toHaveAttribute("aria-invalid","true");
  await userEvent.click(screen.getByRole("combobox"));await userEvent.click(screen.getByRole("option",{name:"3104 · 白色 / S"}));
  expect(form.checkValidity()).toBe(true);expect(screen.getByRole("combobox")).not.toHaveAttribute("aria-invalid","true");
});
it("respects a disabled fieldset for the search trigger and its native validation control", () => {
  render(<fieldset disabled><Example required /></fieldset>);
  expect(screen.getByRole("combobox")).toBeDisabled();expect(screen.getByRole("form").querySelector("select")).toBeDisabled();
});

it("can explicitly clear an existing optional selection", async () => {
  render(<Example />);await userEvent.click(screen.getByRole("combobox"));
  await userEvent.click(screen.getByRole("option",{name:"请选择商品"}));
  expect(screen.getByRole("combobox")).toHaveTextContent("请选择商品");
  expect(screen.getByRole("status")).toHaveTextContent("");
});

it("retains the existing non-search select keyboard interaction", async () => {
  const change=vi.fn();render(<GlideSelectField ariaLabel="排序" value="a" onChange={change} options={[{value:"a",label:"名称"},{value:"b",label:"日期"}]}/>);
  screen.getByRole("combobox",{name:"排序"}).focus();await userEvent.keyboard("{Enter}{ArrowDown}{Enter}");
  expect(change).toHaveBeenCalledWith("b",{value:"b",label:"日期"});expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
});

function StatusExample({changed=()=>undefined}:{changed?:(value:string)=>void}) {
 const [value,setValue]=useState("车缝");
 return <><GlideSelectField searchable allowCustomValue maxLength={64} ariaLabel="生产状态" value={value} onChange={next=>{setValue(next);changed(next);}} options={[{value:"",label:"清空状态"},{value:"车缝",label:"车缝"},{value:"待入库",label:"待入库"}]}/><output>{value}</output></>;
}
it("commits custom text only after an explicit choice and retains it when reopening",async()=>{
 const changed=vi.fn();render(<StatusExample changed={changed}/>);
 const trigger=screen.getByRole("combobox",{name:"生产状态"});await userEvent.click(trigger);
 await userEvent.type(screen.getByRole("searchbox"),"等辅料");expect(changed).not.toHaveBeenCalled();
 await userEvent.keyboard("{Escape}");expect(trigger).toHaveTextContent("车缝");expect(trigger).toHaveFocus();
 await userEvent.click(trigger);await userEvent.type(screen.getByRole("searchbox"),"等辅料");await userEvent.keyboard("{Enter}");
 expect(changed).toHaveBeenCalledExactlyOnceWith("等辅料");expect(trigger).toHaveTextContent("等辅料");
 await userEvent.click(trigger);expect(screen.getByRole("option",{name:"等辅料"})).toHaveAttribute("aria-selected","true");
});
it("bounds custom text, avoids duplicate preset choices and permits explicitly clearing a status",async()=>{
 render(<StatusExample/>);const trigger=screen.getByRole("combobox",{name:"生产状态"});await userEvent.click(trigger);
 const search=screen.getByRole("searchbox");await userEvent.type(search,"车缝");expect(screen.getAllByRole("option")).toHaveLength(1);
 await userEvent.clear(search);await userEvent.type(search,"新".repeat(65));expect(search).toHaveValue("新".repeat(64));
 expect(screen.getAllByRole("option")).toHaveLength(1);await userEvent.keyboard("{Escape}");
 await userEvent.click(trigger);await userEvent.click(screen.getByRole("option",{name:"清空状态"}));expect(screen.getByRole("status")).toHaveTextContent("");
});

it("commits a touch selection before focus changes can remove the option",async()=>{
 const changed=vi.fn();render(<StatusExample changed={changed}/>);await userEvent.click(screen.getByRole("combobox",{name:"生产状态"}));
 const touchUp=new Event("pointerup",{bubbles:true,cancelable:true});Object.defineProperty(touchUp,"pointerType",{value:"touch"});
 fireEvent(screen.getByRole("option",{name:"待入库"}),touchUp);
 expect(changed).toHaveBeenCalledExactlyOnceWith("待入库");expect(screen.getByRole("combobox",{name:"生产状态"})).toHaveTextContent("待入库");
});
