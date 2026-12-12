import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { Dialog } from "./Dialog";
import { GlideSelectField } from "./GlideSelectField";

afterEach(cleanup);

function DialogHarness() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button onClick={() => setOpen(true)} type="button">打开商品信息</button>
      <Dialog closeLabel="关闭商品信息" onOpenChange={setOpen} open={open} title="基础款衬衫">
        <button type="button">查看变体</button>
      </Dialog>
    </>
  );
}

describe("Dialog", () => {
  it("closes with Escape and returns focus to the opener", async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);

    const opener = screen.getByRole("button", { name: "打开商品信息" });
    await user.click(opener);

    expect(screen.getByRole("dialog", { name: "基础款衬衫" })).toBeVisible();
    expect(screen.getByRole("button", { name: "查看变体" }).closest("[data-dialog-body]")?.parentElement)
      .toBe(screen.getByRole("dialog", { name: "基础款衬衫" }));
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(opener).toHaveFocus());
  });
});

it("renders in the supplied native modal container", () => {
  const container = document.createElement("dialog");
  container.setAttribute("open", "");
  document.body.append(container);
  const view = render(<Dialog portalContainer={container} open onOpenChange={() => undefined} title="原生窗口中的确认"><button>继续填写</button></Dialog>);
  expect(container.querySelector('[role="dialog"]')).toBe(screen.getByRole("dialog", { name: "原生窗口中的确认" }));
  view.unmount();
  container.remove();
});

function DialogSelectHarness(){
 const [open,setOpen]=useState(true);const [value,setValue]=useState("车缝");
 return <Dialog open={open} onOpenChange={setOpen} title="编辑进度"><GlideSelectField ariaLabel="生产状态" searchable allowCustomValue value={value} onChange={setValue} options={[{value:"车缝",label:"车缝"}]}/></Dialog>;
}
it("closes a search menu on the first Escape and the parent dialog on the next",async()=>{
 render(<DialogSelectHarness/>);const trigger=screen.getByRole("combobox",{name:"生产状态"});
 await userEvent.click(trigger);await userEvent.type(screen.getByRole("searchbox"),"等辅料");await userEvent.keyboard("{Escape}");
 expect(screen.getByRole("dialog",{name:"编辑进度"})).toBeVisible();expect(screen.queryByRole("listbox")).not.toBeInTheDocument();expect(trigger).toHaveFocus();expect(trigger).toHaveTextContent("车缝");
 await userEvent.keyboard("{Escape}");expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
