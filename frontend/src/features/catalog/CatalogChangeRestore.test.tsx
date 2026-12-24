import { render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CatalogChangeReview } from "./CatalogChangeReview";
import userEvent from "@testing-library/user-event";
import { CatalogDraftPreviewReadError } from "./catalogApi";
import type { CatalogStyle, CatalogStyleChangePreview } from "./catalogApi";

const style = { style_id: 13, style_code: "QA-RESTORE", standard_name: "原商品", category_id: null } as CatalogStyle;
const category = { category_id: null, code: null, display_name: null };
const preview: CatalogStyleChangePreview = { style_id: 13, draft_id: 91, draft_revision: 1, status: "draft", style_code: style.style_code, base_catalog_publication_revision: 10, before: { standard_name: "原商品", category }, after: { standard_name: "已保存名称", category } };

it("restores the saved preview without creating another draft and blocks a stale approval", async () => {
  const services = { categories: vi.fn().mockResolvedValue([]), prepare: vi.fn(), approve: vi.fn(), load: vi.fn().mockResolvedValue(preview) };
  const result = render(<CatalogChangeReview restoredDraftId={91} catalogPublicationRevision={10} onApproved={vi.fn()} style={style} services={services} />);
  expect(await screen.findByText("已保存名称")).toBeVisible();
  expect(screen.getByRole("button", { name: "批准并生成新目录版本" })).toBeEnabled();
  expect(services.prepare).not.toHaveBeenCalled();
  result.rerender(<CatalogChangeReview restoredDraftId={91} catalogPublicationRevision={11} onApproved={vi.fn()} style={style} services={services} />);
  expect(await screen.findByText("原草稿基准已变化")).toBeVisible();
  expect(screen.getByRole("button", { name: "批准并生成新目录版本" })).toBeDisabled();
  expect(services.load).toHaveBeenCalledTimes(1);
});

it("rejects a saved draft for a different stable style", async () => {
  const services = { categories: vi.fn().mockResolvedValue([]), prepare: vi.fn(), approve: vi.fn(), load: vi.fn().mockResolvedValue({ ...preview, style_id: 14 }) };
  render(<CatalogChangeReview restoredDraftId={91} catalogPublicationRevision={10} onApproved={vi.fn()} style={style} services={services} />);
  await waitFor(() => expect(screen.getByText(/此草稿不属于当前商品/)).toBeVisible());
  expect(screen.getByRole("button", { name: "生成变更预览" })).toBeDisabled();
  expect(services.prepare).not.toHaveBeenCalled();
});

it("rereads a saved draft after preview failure without creating it again", async () => {
  const services={categories:vi.fn().mockResolvedValue([]),prepare:vi.fn().mockRejectedValue(new CatalogDraftPreviewReadError(91)),approve:vi.fn(),load:vi.fn().mockResolvedValue(preview)};
  const user=userEvent.setup();render(<CatalogChangeReview catalogPublicationRevision={10} onApproved={vi.fn()} style={style} services={services}/>);
  await user.click(screen.getByRole("button",{name:"修改名称 / 分类"}));await user.click(await screen.findByRole("button",{name:"生成变更预览"}));
  await user.click(await screen.findByRole("button",{name:"重新读取原草稿"}));expect(await screen.findByText("已保存名称")).toBeVisible();expect(services.prepare).toHaveBeenCalledTimes(1);expect(services.load).toHaveBeenCalledWith(91);
});

it("freezes uncertain draft content and reuses its original operation key", async()=>{
  const services={categories:vi.fn().mockResolvedValue([]),prepare:vi.fn().mockRejectedValueOnce(new TypeError("network lost")).mockResolvedValue(preview),approve:vi.fn()};const guard=vi.fn(),user=userEvent.setup();
  render(<CatalogChangeReview catalogPublicationRevision={10} onApproved={vi.fn()} style={style} services={services} onGuardChange={guard}/>);
  await user.click(screen.getByRole("button",{name:"修改名称 / 分类"}));await user.click(await screen.findByRole("button",{name:"生成变更预览"}));await screen.findByRole("button",{name:"核对原草稿保存"});expect(screen.getByRole("textbox",{name:"标准商品名称（选填）"})).toBeDisabled();
  await user.click(screen.getByRole("button",{name:"核对原草稿保存"}));await screen.findByText("已保存名称");expect(services.prepare).toHaveBeenCalledTimes(2);expect(services.prepare.mock.calls[0]).toEqual(services.prepare.mock.calls[1]);expect(services.prepare.mock.calls[0]?.[4]).toEqual(expect.any(String));
});

it("keeps a successful approval distinct from a failed page refresh", async()=>{
  const services={categories:vi.fn().mockResolvedValue([]),prepare:vi.fn(),approve:vi.fn().mockResolvedValue({catalog_version_id:11}),load:vi.fn().mockResolvedValue(preview)},refresh=vi.fn().mockRejectedValueOnce(new TypeError("refresh lost")).mockResolvedValue(undefined),user=userEvent.setup();
  render(<CatalogChangeReview restoredDraftId={91} catalogPublicationRevision={10} onApproved={refresh} style={style} services={services}/>);await screen.findByText("已保存名称");await user.click(screen.getByRole("button",{name:"批准并生成新目录版本"}));await screen.findByText("本次修改已批准，页面刷新未完成");expect(screen.getByRole("button",{name:"批准并生成新目录版本"})).toBeDisabled();await user.click(screen.getByRole("button",{name:"重新读取商品"}));await waitFor(()=>expect(refresh).toHaveBeenCalledTimes(2));expect(services.approve).toHaveBeenCalledTimes(1);
});

it("reads the original approved draft after a lost approval receipt", async()=>{
  const services={categories:vi.fn().mockResolvedValue([]),prepare:vi.fn(),approve:vi.fn().mockRejectedValue(new TypeError("receipt lost")),load:vi.fn().mockResolvedValueOnce(preview).mockResolvedValue({...preview,status:"approved"})},refresh=vi.fn().mockResolvedValue(undefined),user=userEvent.setup();
  render(<CatalogChangeReview restoredDraftId={91} catalogPublicationRevision={10} onApproved={refresh} style={style} services={services}/>);await screen.findByText("已保存名称");await user.click(screen.getByRole("button",{name:"批准并生成新目录版本"}));await user.click(await screen.findByRole("button",{name:"核对原批准结果"}));await waitFor(()=>expect(refresh).toHaveBeenCalledOnce());expect(services.approve).toHaveBeenCalledOnce();expect(services.load).toHaveBeenLastCalledWith(91);
});
