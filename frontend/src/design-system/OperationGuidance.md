# 操作提醒与卡片模式

状态：少字及Google风格Storybook卡片已获用户体验确认；下单、入库、当前仓库出货及兼容装箱、FBA相关来源/补充展示已本地接入，本批局部应用已获用户体验确认。本说明配合项目原frontend-development-standard使用，不替代权限、预览、修订及库存合同。

## 从哪里开始

Storybook分组`Patterns/Operation Guidance`：Order、Receipt、Packing、FbaReceiving是四个环节的交互样例，UnknownResult与ReadOnly用于失败边界，LongContent用于长商品名，CardPatterns用于卡片选择。全部资料虚构、刷新重置、不请求业务接口。正式业务接入必须复用真实服务结果，不能复制故事里的演示状态机或固定上限。

| 用户处境 | 复用入口 | 使用方式与边界 |
| --- | --- | --- |
| 缺字段、数量不合法 | FormField + StatusMessage | 在字段旁解释原因，提交后汇总并可定位字段；保留输入，阻塞操作。颜色同时配文字。 |
| 来源/店铺/货件不一致 | StatusMessage | 持续说明范围和下一动作，不能使用稍后消失的Toast作为唯一提示。前端提示不替代后端拒绝。 |
| 草稿保存、复制、轻量选择变化 | ToastProvider + Toast | 真实成功回执后显示；重要结果仍留页面。可撤回的本地选择可以提供恢复动作；通知撤销不能伪装业务冲销。 |
| 清空当前勾选等可逆选择 | Popconfirm | 靠近触发按钮、默认聚焦取消；Escape/外点取消并返回焦点。busy时禁止再次确认、取消和外部关闭。 |
| 确认订单、库存或出货变更 | FormDialog | 保留完整SKU、店铺、仓库、来源、日期、数量净影响及确认按钮；不能缩成Toast或小Popconfirm。 |
| 来源修订变化 | 持续警告 + 重新读取动作 | 保留用户填写，废弃旧预览，重新读取后再次预览；禁止静默换版本确认。 |
| 超时、结果未知 | 持续警告 + 查询原操作结果 | 锁定输入和重复提交，沿用原操作标识回读；未知不当失败或成功，不能在Toast里自动重试。 |
| 临时查看一条来源 | Dialog presentation=drawer | 复用原弹层焦点/返回行为，关闭后继续原表单；不能为同一操作同时堆两层确认。 |
| 次要依据或差异说明 | ExpandableCard | 原生details保留键盘与挂载内容；关键阻塞提示和主要数量始终可见。 |
| 阅读操作说明 | FlipCard | 显式翻面按钮，隐藏面inert；关键业务事实和提交动作不能藏在背面。减少动态效果时直接切换。 |
| 浏览同级提示 | CardRail | 原生横向滚动、吸附与前后按钮，支持触控和键盘；关键明细仍使用分页表格，不自动轮播。 |
| 收起可选小贴士 | HintStack | 手势和“稍后再看”等价，父层提供恢复；不能划走阻塞问题、删除单据、收货或跳过验收。 |
| 调整界面展示顺序 | SortableCardList | Motion单列拖动并提供上移/下移；稳定id、受控items/onReorder，disabled时禁止修改。复杂跨容器拖拽仍沿原dnd-kit选型。不得改变实际发货、分配、入账顺序。 |

## 调用约定

从`design-system`公共入口导入。已有Toast、Dialog、FormDialog、Disclosure沿用原API；本批新增Popconfirm与WorkflowCards中的五个卡片组件。卡片只负责展示/交互，调用者维护权限、busy/unknown、草稿与服务端回执。

```tsx
<Popconfirm
  trigger={<Button>清空选择</Button>}
  title="清空当前选择？"
  description="只取消勾选，填写内容和原单据会保留。"
  open={open}
  onOpenChange={setOpen}
  busy={busy || unknown}
  disabled={!canEdit}
  confirmLabel="清空选择"
  onConfirm={() => { setSelected([]); setOpen(false); }}
/>
```

Popconfirm的onConfirm由调用者执行；组件不自动关闭、不发请求、不产生新操作标识、不自动重试。禁止把库存写入绑定到拖拽、划走或翻面事件。

`WorkflowCardItem`使用稳定id、title、description。CardRail接收items；HintStack以onDismiss通知调用者收起提示；SortableCardList以onReorder返回本地新顺序。输入规模由业务列表控制，数千行明细继续使用现有分页核对，不复制成数千张动画卡。

新增消费页面应先选择本组相近故事，再接实际组件；补齐本页面的缺证、未初始化、只读、失败/未知、修订冲突与刷新恢复。沿用共享Token、普通字号、Lucide和Motion，减少动态效果保留全部信息和按钮。

## 设计参考

- [Animate UI](https://animate-ui.com)：动作与状态变化的短动效，保持现有项目主题。
- [React Bits Stack](https://reactbits.dev/components/stack)：可选提示的叠卡/手势浏览思路。
- [Radix Popover](https://www.radix-ui.com/primitives/docs/components/popover)：锚定浮层、碰撞避让、焦点与Escape。
- [Motion Reorder](https://motion.dev/docs/react-reorder)：简单本地列表排序，配套按钮替代拖拽。

本批只参考交互原则，使用项目现有依赖编写受控源码，没有复制上游源码、安装UI整套库或更换框架。Vue Bits公开站点本次访问受限（vuebits.dev DNS失败，vue-bits.dev返回403），未把未读取的组件算作已核对。


2026-12-23用户要求精简小字：样例默认只显示必要字段、关键提示与动作；开发说明留在本文档，字段问题按需出现，不重复铺设页头、脚注、页尾和卡片使用说明。


2026-12-23卡片外观按用户要求参考[Google Material 3 Cards](https://m3.material.io/components/cards/overview)：采用局部圆角、描边/填充层级、圆形图标和文字动作，沿项目原Token。WorkflowCardItem支持可选icon；Disclosure的showAction默认true，仅本批ExpandableCard设为false并提供加号。不得据此更换全站主题，后续优先复用本批真实组件。


## 业务页面使用位置与接入顺序

用户已确认当前Storybook外观与交互。按页面的实际用途选用，沿原任务逐步接入，不全站替换。

| 位置 | 适用UI | 保留的信息与边界 | 当前进度 |
| --- | --- | --- | --- |
| 下单导入：其他模板、规格参考、填写规则及来源说明 | ExpandableCard | 默认收起次要说明，保留所有模板、原表及来源输入；导入错误和重复来源提示仍常驻 | 首批已接入本地9499；主下单入口为“其他模板与原表”，兼容表单沿用同组件 |
| 入库：原单依据、导入差异、历史记录 | ExpandableCard、只读Drawer | 本次合格/待检/次品、日期、仓库、阻塞问题和净影响不折叠；不把未收货当已入库 | 本批已本地接入，用户体验通过 |
| 装箱与出货：箱单补充信息、来源查看 | ExpandableCard、只读Drawer | 每份装箱单仅一家店；箱内合计、当前可发不足及正式确认始终明确 | 本批已本地接入，用户体验通过 |
| FBA验收：货件依据、接收历史与差异明细 | ExpandableCard、只读Drawer | 绑定店铺/仓库/货件、质量、待核问题和实际入账影响保持可见 | 本批已本地接入，用户体验通过 |
| 业务总览、仓库、店铺管理：少量摘要及详情 | 展开卡片、侧栏；少量同级内容可用CardRail | 复用现有分页与总览分组，大量订单/库存不改成横滑或叠卡 | 仅有适用位置，不属本批页面改版 |
| 各环节保存成功、清空勾选 | 真实成功后Toast；可逆清空用Popconfirm | 重要结果留页面，业务生效仍完整确认；未知结果常驻并沿原key查询 | 保持原反馈与完整确认，不增加重复通知或批量改全局命令hook |
| 操作帮助、可选提示、个人展示顺序 | FlipCard、HintStack、SortableCardList | 只用于非关键阅读和本地偏好，不隐藏问题、不划走单据、不改变业务顺序 | 保留Storybook可复用能力，尚无必须接入的业务位置 |

首批只改下单导入补充信息展示，不增加页面小字、接口调用、业务写入或第三方依赖。下一环节先处理入库的来源查看与差异说明，再依次处理装箱、FBA；每次复用现有页面与原业务保护，不复制Storybook演示状态机。


2026-12-23用户批准“进行应用，ui样式统一为Google的设计样式”：实际使用已确认的白色描边/浅灰填充、局部16px圆角、圆形图标和轻量动作。下单沿上批模板卡片；入库的库存参照、收齐产品、来源参照和历史记录复用ExpandableCard；仓库出货主入口的导入、来源订单及补充资料卡片与兼容装箱历史同步。TableImportReview及独立仓库出货DispatchImportChanges统一原表对照，差异表保持可见；前者提供只读来源侧栏，返回原位置且保留输入。FBA的可选商品组、原单份额与实收关联卡片同风格，数量改用文字分隔，不用斜杠表示。后续出货问题持续显示，不藏在折叠区。

ExpandableCard支持原生details的open/onToggle/ref及className，已接入的入库库存参照、已收齐列表继续按原展开状态读取/挂载；不要为美化把大表默认全部加载。实际原表对照新增Storybook `Patterns/Operation Guidance/Import Review`（有修改、未修改、长文件名三例），使用真实组件和虚构资料。来源侧栏与业务确认分工保留；未新增业务写入端点、权限、自动重试、第三方依赖或全局主题。
