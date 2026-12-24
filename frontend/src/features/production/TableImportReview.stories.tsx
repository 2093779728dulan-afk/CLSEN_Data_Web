import type { Meta, StoryObj } from "@storybook/react-vite";
import { MemoryRouter } from "react-router-dom";
import { TableImportReview } from "./TableImportReview";
import type { TableBaseline } from "./tableImportDiff";

const baseline:TableBaseline={id:`table-baseline-${"a".repeat(64)}`,kind:"receipt",filename:"合成入库表.xlsx",rows:[{key:"sim-1",label:"合成商品 · 蓝色 · M",row:2,values:{"合格":"8","待检":"2","次品":"0"}}]};
const meta={title:"Patterns/Operation Guidance/Import Review",component:TableImportReview,decorators:[Story=><MemoryRouter><Story/></MemoryRouter>],args:{baseline,rows:[{...baseline.rows[0]!,values:{"合格":"7","待检":"3","次品":"0"}}]}} satisfies Meta<typeof TableImportReview>;
export default meta;
type Story=StoryObj<typeof meta>;
export const Modified:Story={};
export const Unchanged:Story={args:{rows:baseline.rows}};
export const LongSource:Story={args:{baseline:{...baseline,filename:"合成多店共同实收入库资料_长文件名仅检查手机换行_不含真实业务资料.xlsx"}}};
