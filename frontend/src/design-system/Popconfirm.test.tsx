import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Button } from "./Button";
import { Popconfirm } from "./Popconfirm";

it("locks a pending confirmation without dismissing or calling it again",async()=>{
 const change=vi.fn(),confirm=vi.fn();render(<Popconfirm open busy onOpenChange={change} onConfirm={confirm} title="清空当前选择？" description="只取消勾选，保留填写。" confirmLabel="清空选择" trigger={<Button>清空选择</Button>}/>);
 const dialog=await screen.findByRole("dialog",{name:"清空当前选择？"});expect(screen.getByRole("button",{name:"取消"})).toBeDisabled();const pending=screen.getByRole("button",{name:"正在处理"});expect(pending).toBeDisabled();fireEvent.click(pending);fireEvent.keyDown(dialog,{key:"Escape"});expect(confirm).not.toHaveBeenCalled();expect(change).not.toHaveBeenCalled();
});
it("disables its trigger when the caller cannot perform the action",()=>{
 const change=vi.fn();render(<Popconfirm open={false} disabled onOpenChange={change} onConfirm={vi.fn()} title="清空当前选择？" description="只取消勾选。" confirmLabel="确认清空" trigger={<Button>清空选择</Button>}/>);const trigger=screen.getByRole("button",{name:"清空选择"});expect(trigger).toBeDisabled();fireEvent.click(trigger);expect(change).not.toHaveBeenCalled();
});
