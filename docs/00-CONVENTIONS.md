# 项目规范与铁律总纲（新设备必读）

- 状态：**权威汇总 · 唯一入口**。本文件是所有开发规范、设计约定、文件/命名/使用/契约规范、铁律的**统一汇总**，供人及 WorkBuddy 等 AI 工具在本机或**新设备拉取代码后第一时间读取并严格落实**。
- 版本：v1.5
- 日期：2026-12-05（北京时间；v1.5 = D-新1 方案 A 执行：§5.9 knip 门禁升级为「全层生效、renderer ignore 已删、禁止再开任何 ignore/exclude」；v1.4 = 用户二次拍板同步：§1.3 补 useDevFeatures 跨层统一样例与「判据唯一+跨层共用即上提共享层」判据（D-新4 推翻"不为 2 处重复建公共 API"）；v1.3 = 第四轮复核同步：§1.3 补三能力归属对照表与「按消费者归属」判据、§1.2 补应用管理菜单数据化与动态发现规范、§2.3 补列表分页统一口径、§5.2 补草稿态删除也需确认、§5.6 补注释 env 名一致性。详见 `docs/2026-12-05-第四轮审查二次复核与决策.md`）
- 历史：v1.2 = 第三轮复核同步（§5.7 写入与生命周期铁律 + §1.4 docs 树去 03-design）；v1.1 = P8-2 同步（§1.3 D53 例外 + §5.6 P4-8 配置键迁移 + §2.1/§2.3 指向 P8-1 三合一）
- 配套：仓库根 `AGENTS.md`（IDE AI 必读铁律，本文件是其完整展开）；`docs/00-index.md`（文档索引与决策看板 D1~D55）。
- 更新纪律：新增/修改规范**先改本文件**再同步到专项文档；专项文档与本文冲突时以本文为准，除非对应决策编号明确推翻。

---

## 0. 新设备开工第一步（AI 工具必做）

1. 读 `AGENTS.md` → 本文件 → `docs/00-index.md`。
2. 跑 `pnpm install` → `pnpm verify`（13 门禁 + typecheck + lint + build + vitest）全绿才算环境就绪。
3. 任何新需求/新 bug：先看本文 §铁律与 §契约，确认不违反再动手；所有历史决策已敲板并固化到 `docs/00-index.md` §四决策看板（D1~D55），以看板为准，实现以代码为准。
4. 破坏性改动不需要兼容性兜底（应用未正式大批量发布），但**危险操作必须二次确认**、**每批 verify 全绿后立即 commit + push + 核验 message**。

---

## 1. 目录结构与规划规范

### 1.1 仓库顶层

```
sshk-tools/
├── apps/desktop/          # 应用层：main / preload / renderer 三层
├── packages/              # 共享层：@sshk/* 纯逻辑包（无 UI）
│   ├── shared/            # 纯契约 + 裁决 + 机制（time/ipc-result/baked-env/trust）
│   ├── llm-gateway/       # 模型内核（纯函数）
│   ├── upload-core/       # 上传内核
│   ├── share-core/        # 分享内核
│   ├── repository/ backup/ ui-kit/ file-picker/ rich-text/ code-editor/
├── tools/<id>/            # 工具层：每个工具自包含（见 1.2）
├── docs/                  # 沟通文档（唯一入口 docs/00-index.md）
├── scripts/               # 门禁校验脚本（check-*.mjs / verify-structure.mjs）
└── requirement.txt        # 用户原始输入快照，只读
```

### 1.2 工具包目标目录（所有工具对齐，D39/D40）

```
tools/<id>/
├── tool.manifest.json          # 清单（工具元数据唯一真相源）
├── assets/icon.svg             # 必备！icon:"auto" 必须有此文件（CR-10 教训）
├── package.json / tsconfig.json
└── src/
    ├── index.ts                # 渲染入口
    ├── main/                   # 仅"有主进程能力"的工具才有；默认注册入口 export default（D41）
    │   ├── index.ts
    │   └── ipc.ts              # 可再拆 ipc/ 目录
    └── renderer/
        ├── host.ts             # 宿主能力声明（全部工具统一用 createSafeHost）
        ├── store.ts            # 响应式状态（原 state.ts/shared.ts 收敛名）
        ├── pages/              # 只放页面 XxxPage.vue（禁放弹框/组件/纯逻辑）
        ├── components/         # 组件 + 弹框（弹框也是组件）
        └── composables/        # use* 组合式
```

- **唯一 `*Page.vue` 入口**：renderer 顶层只能有一个 `XxxPage.vue`（discovery 单层 glob 依赖）。
- **分层铁律**：renderer 禁引 `electron`/`node:fs`/`BrowserWindow`；main 禁引 `.vue`/`element-plus`/`window.api`。`check-boundaries.mjs` 强制。
- **tools 零侵入宿主（审计 A2 · 2026-12-11 定版）**：tools/ 经 manifest + discovery 的 `import.meta.glob` 装载，**不进宿主 `apps/desktop/package.json` 依赖**；新增工具 = 放目录 + 写 manifest，宿主零改动。禁把工具包加回宿主 dependencies（曾在 A1 清理 badge/edm/dayjs 冗余依赖，knip 压制项同步删除）。
- **工具 id 单一来源**：renderer 一律 `provideToolId(() => props.toolId)` + `useToolId()` 注入，**禁止任何工具 id 字面量或本地 TOOL_ID 常量**；主进程/跨进程/改名迁移链静态引用走 `@sshk/shared` 的 `TOOL_IDS`；manifest id 是最终真相源。

**应用管理页组织（`pages/app-admin/`，2026-12-05 L-1 重构定版）**：

```
pages/app-admin/
├── AppAdminPage.vue        # 唯一壳页：侧栏 + 页头 + 动态分发（不再硬编码菜单/页面 import）
├── menus.ts                # 菜单树 + 图标 + 页头 meta 单一真相源（meta.page = 组件名）
├── module-config-groups.ts # 三个「工具设置」页的页内声明分组
├── files|models|share|forms/
│   ├── host.ts             # 宿主能力声明（各模块独立，禁合并成大 host）
│   ├── pages/XxxPage.vue   # 页面（glob 动态发现，命名与 menus.ts meta.page 对应）
│   ├── components/         # 组件 + 弹框（表单类组件也归此，禁平铺在模块根）
│   └── composables/        # use* 组合式
└── settings/               # 应用设置 4 页（自管页头，显式分发）
```

- **菜单数据化**：新增纯展示页只需 ① `menus.ts` 加带 `meta.page` 的菜单节点 ② `pages/` 放同名 `XxxPage.vue`，壳零改动；带 emit/props 的特殊页（settings 4 页、`*_config` 工具设置页）仍走 `AppAdminPage.vue` 显式分发，不进 glob。
- **组件动态发现**：`import.meta.glob('./*/pages/*.vue', { eager: true, import: 'default' })` + `meta.page` 解析（对齐工具层 D40）；`:key="activePage"` 保证切页重建。
- **目录形态统一**：模块根只放 `host.ts`/`store.ts`/`menus` 类声明与 `pages/`/`components/`/`composables/` 三个目录，禁把表单组件平铺在模块根。

### 1.3 能力归属判据（本次复核定版，用户第 11 条；D53 边界铁律 2026-11-21 补）

| 消费者数 | 归属 | 例 |
|---|---|---|
| ≥2 消费者复用 | 留应用层 `packages/` | llm-gateway / upload-core / share-core / ui-kit / export-core |
| 仅 1 消费者且属"纯工具" | 下沉该工具 `src/` | （FsRuntime 已按 CF-3/Q-03 落定为应用内 `main/modules/file/`，不再下沉工具）|
| 通用无业务 UI | `ui-kit` | ToolPageLayout / EmptyState / FormHint / ListPageShell |
| 含业务语义的 UI | 领域包或宿主 | ShareDialog（已定 `@sshk/share-core/ui`，Q-08/C-4）|

> **下沉不留兼容 re-export（2026-12-11 用户拍板）**：实现从一个包迁到另一个包时，**一律把全部调用点改为新地址的正规导入，不加兼容转发文件**——禁止"实现搬走 + 旧位置留个 `export {...} from '@sshk/新地址'`"的补丁式兼容。例外仅两类（不属兼容）：①包的 `index.ts` barrel 聚合自身模块；②有独立语义的专用入口（如 `rich-text/pure.ts` 主进程安全入口、`shared/preload-shared.ts` 零依赖聚合）。2026-12-11 已据此清理 4 处历史兼容：`content-export.ts`/`ai-copy.ts` 的转发、`ui-kit` 的 `host-api.ts`/`safe-host.ts`（host-api/safe-host 实现下沉 shared 后不再留桥）；`repository/src/id.ts` 被本包 index barrel 聚合属包公共契约，保留。
>
> **基础能力归属判据补**：纯逻辑、零 DOM/框架依赖的宿主代理（host-api/safe-host）归 `@sshk/shared`，不归 ui-kit（A3 · 2026-12-11）。
>
> **`@sshk/shared` 准入纪律（A5+F4 · 2026-12-11）**：只有同时满足「①三端（main/preload/renderer）或 ≥2 包共用 + ②零业务依赖（仅 dayjs/ulid 等基础库）+ ③纯逻辑/纯类型/纯常量」的能力才进 shared，防其膨胀为万能包。新能力按此判据评估后再入 `src/` 根 + `index.ts` barrel；types.ts 已按域拆 `tool-types`/`usage-types`/`share-types`（对外名不变由 index barrel 聚合），新增类型放对应域文件，禁再堆进单一大文件。

> **基础模块例外说明**：文件管理 / 模型管理 / 分享管理三模块属**应用本体**（应用管理页面 `pages/app-admin/{files,models,share}` + main 侧 `main/modules/{file,llm,share}`），**不参与"下沉工具"判定**；依赖方向唯一=工具 → 应用能力，应用本体绝不 import 工具代码（运行时 discovery 除外）。
>
> 密钥一律进 safeStorage（`secrets.bin`），settings 只存 sha256 摘要；上传通道密钥命名空间 `app:upload:<pid>`（勿回退 `getToolSecret('file-manager',...)`）。

**三基础能力（模型 / 分享 / 上传文件管理）归属对照表（2026-12-05 第四轮复核定版，用户第 10/11 条）**：

| 能力 | 内核层 | 配置数据层 | 配置 UI / 工作台 UI | 密钥 | 消费者 |
|---|---|---|---|---|---|
| 模型 | `packages/llm-gateway` | `main/modules/llm/presets-data.ts` + `app.llm.*` | `pages/app-admin/models/` | safeStorage | 仅应用本体 |
| 分享 | `packages/share-core` | `share-core` + `app.shareHub.*` + NeDB | `pages/app-admin/share/` + 工具 `ShareDialog`（`@sshk/share-core/ui`） | safeStorage | 应用 + 工具 |
| 上传/文件管理 | `packages/upload-core` | `upload-core/src/upload-manager.ts`（`@sshk/upload-core/types`） | `pages/app-admin/files/` + 工具上传 | `app:upload:<pid>` | 应用 + 工具 |

- **判据 = 按消费者归属**（与上表一致，非随手放置）：仅应用内消费的数据留 `main/modules/`；需被工具经零依赖子入口消费的放 `packages/`。新增基础能力照此表归位，不得因"看起来不一致"而强行统一。
- **当前不提升、不下沉**：三能力均为跨工具复用基础能力（≥2 消费者 → 应用层），任何下沉都会破坏 D53 单向依赖；模型预设仅应用内消费，若后续 EDM AI 助手接入应走 `@sshk/llm-gateway` provider 注入，**禁直读 `main/modules/llm/*`**。
- **可复用能力组织结构**：跨工具复用 → `packages/@sshk/*` 独立包（边界已清晰，当前无需新建）；仅应用内复用 → `apps/desktop/src/renderer/composables/`；**当能力确属"各层通用判据/宿主订阅"时，即便当前消费者少也应上提到共享层**（用户 2026-12-05 D-新4 拍板推翻"不为 2 处重复建公共 API"——提前规划优先于重复消除，见下方 useDevFeatures 样例）。

**跨层通用能力样例：`useDevFeatures`（2026-12-05 D-新4 定版）**：
- 判据纯函数 `isDevFeaturesEnabled` + `SSHK_DEV` 永久留 `@sshk/shared/dev-flag.ts`（唯一真相源；主进程/工具主进程同步读配置直调）。
- 渲染订阅 composable `useDevFeatures` 上提 `@sshk/ui-kit`（应用 + 工具渲染层共用），收敛「读 `app.developerMode` + 订阅 `config.onChanged` + 退订」样板；支持 `readDeveloperMode`/`subscribeDeveloperMode`/`onRefresh` 注入适配器与 `autoDispose`/`dispose` 生命周期，工具变体（KeepAlive 重查 API）无需另写订阅。
- **判据**：不是"出现 N 个重复才抽"，而是"判据唯一 + 跨层都要用"即抽到共享层；重复消除是副产品，统一口径才是目的。

### 1.4 docs 目录

```
docs/
├── 00-CONVENTIONS.md    ← 本文件，规范总纲（新设备首读）
├── 00-index.md          ← 文档索引与决策看板（D1~D55 唯一权威）
├── 01-requirements/     ← 需求与快照
├── 02-architecture/     ← 现行架构规范、长期台账、工具开发/安全/EDM 权威文档
├── 04-api/              ← 数据契约（门禁强依赖勿删）
├── 05-release/          ← 发布流程、签名、安装指引、依赖升级 SOP
├── plans/               ← 分类计划 00~12
└── verify-sessions/     ← 验证步骤结果快照（数据）
```

> 2026-11-23 文档清理：历史 CodeReview 报告与归档过程稿已删除，结论固化于 `00-index.md` §四。今后新增归档走 `99-archive/`（只移不删）。

命名：一次性 `YYYY-MM-DD-主题.md`；长期维护 `NN-主题.md`。元信息头写 `状态/版本/最后更新/关联需求`。状态机 `草稿→讨论中→已定稿→已归档`。

---

## 2. UI / 页面设计规范

### 2.1 留白与间距（token 在 theme.css `:root`）

- `--sshk-page-padding:20px`（页面根）、`--sshk-gap-sm:8px`/`md:12px`/`lg:16px`。
- 用 `ToolPageLayout` 的页面由全局 `.tool-page-body{padding:var(--sshk-page-padding)}` 提供留白，**页面自身勿再写 padding**；自管根容器页须显式 `padding:var(--sshk-page-padding); box-sizing:border-box`。
- 禁止内容贴边；区块间必须有间距。详见 `plans/01-UI与页面规范.md`（P8-1 三合一唯一清单）。

### 2.2 表单

- **label 一律 `label-width="auto"`**（自动取最宽右对齐），禁固定 px。
- 开关控件文字与开关同排；行内注释只一两个词；长说明放 `FormHint` 的 detail（❓悬浮）。
- 校验**双层铁律**：前端表单校验 + 后端（IPC/入库前）校验都要有；表单校验失败停留、不发 IPC、控件下红字（`color: var(--el-color-danger)`，参照 `ContentEditorCore` 的 tip）；后端业务校验失败 `throw new AppError(msg, 'validation')`（warn 落盘，勿裸 throw Error 刷堆栈）。

### 2.3 列表页（详见 `plans/01-UI与页面规范.md`——P8-1 三合一唯一清单）

1. 筛选控件「label + 控件」且包 `.f-item`（inline-flex + nowrap）整体换行；placeholder 只写短词。
2. 控件宽 180px；时间范围 360px、`datetimerange` 精确到时分秒（value-format `YYYY-MM-DD HH:mm:ss`，default-time `[00:00, 23:59:59]`），闭区间过滤走 shared `inMsRange`。
3. 筛选栏末尾统一「查询」(primary) +「重置」（草稿/生效分离，点查询才生效；重置清空立即生效）。
4. 操作按钮**单独一行居右**、紧凑口径（gap 4px + 归零 EP 兄弟 margin + padding 8px）。
5. 顺序固定：筛选栏 → 操作栏 → 表格 → 分页。分页 `layout="total, sizes, prev, pager, next, jumper"`。
6. 统一组件：`ToolPageLayout` / `EmptyState` / `FormHint` / `FormGrid` / **`ListPagination`**。**空状态一律用 `EmptyState`**（C3 · 2026-12-11）：整页/主区默认 `size="md"`；tab 内、卡片网格、详情占位等局部小区域用 `size="sm"`（避免 160px 撑破布局）；需要插图走 `#illustration` 槽。存量裸 `el-empty` 按页面改造顺带迁，不强制一次性回迁。
7. **分页统一口径（2026-12-05 P-1 定版）**：任何数据可增长的 `el-table` 页必须接 `ListPagination`（前端切片 + index 列显示全局序号 + 删除后钳回末页），禁裸 `el-table` 不分页。**仅固定/工作表性质的表格可豁免**（如生成结果表、导入工作表），豁免须在页面注释写明理由。当前已覆盖：Contents/Routes/Logs 等 11 页 + ProvidersPage（G5-P1 补）。

### 2.4 弹框口径

- `.el-dialog` 唯一内缩层 `padding:12px 16px 0`；body 归零；header `0 0 10px`；footer `12px 0 16px`。
- 自动聚焦走 `focus-on-dialog-open.ts`（`[data-autofocus]`），勿用 EP 原生 autofocus（二次打开失效）。
- **EP dialog 陷阱**：afterLeave 会回发 `update:modelValue=false`（use-dialog.mjs:85），程序性隐藏也回发——v-model 绑 computed 时 setter 必须 no-op，关闭入口直调 doClose。
- Teleport 到 body 的覆盖样式必须放**非 scoped 全局块**（`:deep()` 打不进）。
- 全屏/最小化四态口径见台账 #129 系列；最小化手柄停靠工具页主体右下角 + ResizeObserver 跟随。

### 2.5 按钮语义配色与图标

- primary=查看/新建、success=上传/下载/统计、warning=复制/移动/清理/导出、danger=删除。
- 常用操作外置工具栏，次要项进「更多▾」。
- 图标优先级：`@element-plus/icons-vue` → FontAwesome（`fa-solid/fa-regular` 类名全局可用）→ 自定义 SVG。能用图标处尽量用图标（D50），禁裸 `↓`/`▾`。

### 2.6 CSS 体系（审计 C4 · 2026-12-10 用户定版）

- **以 unocss 原子类为主**（立项之初的约定）：布局、间距、排版等能表达的场景优先写原子类；
  **特殊/复杂情况（动画、深度选择器、主题变量联动、伪元素等）用 scoped CSS**。
- desktop 与 edm-studio 已接 unocss；badge/template 待其页面改造时引入，**新页面一律按此口径写**。

### 2.7 目标目录输入语义（审计配套 UX · 2026-12-10 用户定版）

- **文件系统内操作**（新建目录/新建文件/移动/复制/解压到/粘贴）：手输路径**带 `/` 从通道根开始、不带相对当前目录**（解析唯一口径 `fsPathInput.ts` / `useFsDirPicker.normalizeDestInput(raw, baseDir)`）；多级目录不存在**自动创建**（三驱动 mkdir 均递归，云为隐式目录）；操作完成后 `useFsListing.navigateTo(dir, selectPath?)` **直接进入目标目录并定位**（复用 pendingNavSelect→onLocate→scrollEntryIntoView 链路），免手动逐层进入。
- **上传选择目录**（不在文件系统界面，无「当前目录」上下文）：**带不带 `/` 都基于本地通道根**（`app.upload.local.defaultDir`），唯一收口在主进程 `resolveLocalDirOverride`（`upload-local-dir-core.ts`）；本机绝对路径（盘符/UNC）原样生效；含 `..` 段抛 `AppError('validation')`。

---

## 3. 文件 / 命名规范

- **`.vue` 文件名 PascalCase、目录名 kebab-case**（O-02 方案 A 定版 2026-11-23：全库 95 个 `.vue` 现状即 PascalCase，规范与 §1.2 `XxxPage.vue` 对齐）；`.ts/.js` 文件与目录 kebab-case（composable `useXxx.ts` 例外）；IPC channel `namespace:action`（全走 `IPC_CHANNELS` 常量，无裸字符串）。
- 包名 `@sshk/*` 前缀零例外；工具 id kebab-case 且与目录名一致。
- composable 文件 `useXxx.ts` 允许 camelCase（约定例外，CR-50）。
- 禁 `shared.ts` 做工具内文件名（易与 packages/shared 混淆），用 `store.ts` 或按域命名。
- manifest `name`（展示名）倾向中文统一；`id` 存量不改（toolId 记账/鉴权依赖）。
- **EDM 片段库跨品牌规定（D60/规1，2026-12-06 用户拍板）**：片段不允许跨品牌共享实例。不同品牌出现结构类似/一样的片段时，一律用「继承 / 另存为」在各品牌各存一份、独立演进（样式/配色/默认 Logo/链接/邮箱按品牌不同）；「结构一样」只是可复用信号，不是跨品牌绑定理由。配合 `mail.ts:assertBindingsSameBrand` 的品牌绑定校验。真相源 `docs/02-architecture/2026-12-06-片段库族版本命名与元数据规划.md` §七。
- **EDM `aiHint` 添加原则（D60/规2，2026-12-06 精确化）**：只在必要时添加——系统自带片段用应用内置判据（`fragment-signatures.ts` 基线）基本够用，除非特殊需求才个别在族 `meta.yaml` 填 `aiHint`；不批量铺开。**变更边界**：日常资产变更（新增族/版本、改 `fields`/样式/`name`/`description`）一律不动内置提示词与判据（`fieldSplitRules`/`excelLabelRules`/`prototypeSectionText`/`AI_HINT_GEN_PROMPT` 等通用文本与具体族无关，字段骨架从版本 `meta.fields` 运行时读取）；识别率不足只在对应族 `meta.yaml` 按需加 `aiHint`（只追加，内置基线永不被覆盖）。**唯一例外：族 code 更名**——`resolveSignatures()` 按 `family === c.family` 匹配基线，必须同步 `fragment-signatures.ts` 的 `family` 绑定键（及 name/anchors 可读性同步），否则该族静默丢失基线；更名不改判据逻辑。`policy` 黑白名单暂通用、空数组不用管（规3）。

---

## 4. 契约规范

- **IPC**：`IpcResult`/`AppError` + `check-ipc` 门禁；主进程 handler 一律 `handleOk`/`wrapIpcHandler`，永不 reject；preload 统一解包且保留 code 分类。业务校验失败 `AppError(msg,'validation'|'permission'|'io')`。
- **错误归类注册制（审计 A7/F3 · 2026-12-11）**：新领域有「预期内业务失败」要归类时，领域包导出 `xxxErrorClassifier(err) => IpcErrorCode | null` 并由宿主 `registerErrorClassifier` 注册（范本 `upload-core/uploadErrorClassifier`）；**首选直接抛带 code 的 `AppError`**（ipc-wrap 直通命中，如 llm-gateway `httpAppError`），禁裸 `throw new Error` 刷堆栈；ipc-wrap 内置兜底关键词已清空（F3 完成），不再往里加 SDK 知识。
- **preload**：产物必须 `.cjs`（sandbox）；裸 `ipcRenderer.invoke` 只允许 1 处（统一包装）。
- **时间**：一律北京时间，走 `@sshk/shared` time.ts：`format()`/`toMs()`/`inMsRange()`/`toFileName()`；禁散写 `Date.parse` 比较、`toLocaleString('sv-SE')`、`toISOString`。
- **字数**：`countText().words` = 非空白字符数（中西文逐字符计 1），不是西文按词计。
- **访问密钥**：参数 `?ak=`（勿回退 `?key=`）；每路由独立、未设继承同 root 最近祖先；内核每请求必校、子链接全程透传。
- **分享**：ShareDialog 按 toolId+label+root+entry 复用票据，仅过期/撤销/清空/明确重新生成才新建。
- **env**：`.env.example` 是唯一真相源，`check-env.mjs` 双向契约；`SSHK_APP_OVERRIDABLE` 自身锁死；被删的僵尸变量（如 `SSHK_TOOLS_ALLOW_SECRET_MIGRATION`）不得补登记、应清理残留。
- **路径**：内部统一 `/a/b/c`（根=`/`），normalizeRootRel 输出恒带前导 `/`；本地绝对路径用 main/fs.ts 的 localBasename。
- **localres**：本地资源预览唯一协议 `localres://`（渲染层无 file://）；readMedia 返回 pathToFileURL 换前缀。

---

## 5. 铁律（违反过的事故，勿再犯）

### 5.1 开发模式（最高优先级，AGENTS.md）

凡 `pnpm dev`（`import.meta.env.DEV===true`）：所有功能/表单项/配置项/工具入口**全量展示全量可编辑**，不受任何配置变量控制。`app.developerMode` 只作用于打包版。新增门控走 `devFeatures = isDev || cfg.developerMode`。主进程辅助通道可用性只由"是否源码仓库"决定。

### 5.2 危险操作二次确认

所有撤销/删除/重新生成/覆盖/清空/禁用/降级/退出等高风险动作，必须二次确认且 `closeOnClickModal:false` + `closeOnPressEscape:false`。**Q-21 已补强**：`check-dialogs.mjs` 同时守门 el-dialog 标签与 `ElMessageBox.confirm` 选项（第四轮复核实测 40 处 confirm 全过）。按钮条件不符直接 return 必须给 toast，禁止静默。

- **双轨定标（C1 · 2026-12-11 拍板）**：① **快速/单步确认**（删一条/取消收藏/清空/退出/恢复快照）——统一用 ui-kit `confirmAction({ message, title?, type?, confirmText?, cancelText? }): Promise<boolean>`，双禁选项与危险语义在封装内写死、返回 boolean 免 try/catch；新建代码禁止再裸写 `ElMessageBox.confirm`。② **复杂异步确认**（需展示目标清单/多步后果/表单）——用 ui-kit `ConfirmDialog.vue`。存量裸用按页面改造分批迁到 `confirmAction`，不阻塞其它项；两类都受 `check-dialogs.mjs` 守门。

- **草稿态删除也须确认（2026-12-05 用户拍板严格口径）**：向导/表单编辑器的分组/字段/配置页删除（即便未落盘、可重建）一律二次确认，**不设"草稿态例外"**——避免每次 review 反复纠结。范本 `ConfigGroupsSection.vue` 的 `confirmRemove(label, remove)`。批量参考上传 B 类内容寻址名幂等覆盖豁免（`plans/15 §一`）仍成立，属另一语义。

### 5.3 Git 提交

- `pnpm verify` 全绿才准提交；conventional commits；推送 main。
- **commit 后必须 `git log -1 --format='%h | %s'` 核验 message 非空正确**（用户两次看到 GUI 只显示作者名无 message，严厉纠正过）。
- bash 下禁用 PowerShell 风格 `@'...'@` heredoc（@ 会混进 message 首行）；用 `-m` 单行 subject 或写临时文件 `git commit -F`。
- CHANGELOG.md 由 release 流程生成，AI 禁止手工写。

### 5.4 时间 / 字数 / 工具 id

见 §4 契约。三条都是"声明了真相源却被消费侧绕过"的历史事故高发区。

### 5.5 技术坑速查（详见 `02-architecture/工具插件化需求台账.md` 与工作记忆）

- EP cascader：根 label 置 `''` + `separator='/'`；节点显式 `leaf` 字段钉死；挂载即触发根懒加载勿 resolve([])；`:deep()` 打不进 teleport popper。
- el-dropdown 裸用禁忌：menu/item 脱离 dropdown 会 inject 抛错；自管右键菜单用原生 ul/li + data-command 委托。
- 管理员拖放：Windows UIPI 拦普通→提权进程拖放，代码无法绕过，用 isElevated + 黄条引导。
- S3 指令必须 `new (cmd('X'))(...)`；ali-oss listParts XML 字段大写开头防御性双读。
- 主进程禁引 `@sshk/rich-text` 根入口（会 JSX parser 解析 .vue 报错），纯函数走 `@sshk/rich-text/pure`。
- 检查更新判定一律 `checkForUpdates().isUpdateAvailable`，禁字符串比版本。
- grid 列错位根治=单容器 + `subgrid`；CSS 截断只对自身文本生效，溢出量用 scrollWidth 量。
- 多会话同仓提交竞态：并发期避免 git add，用路径限定提交；撞车后先查 `git show --stat HEAD`，勿盲目 retry。

### 5.6 一致性口径（本次复核新增）

- 报告/文档中"已被删除/改名"的东西（D18 env 开关、`?key=`、旧工具名 upload-manager），处置方向是**清理残留**，不是补登记/补兼容；但历史设计稿加"实现已变更"批注而非改写历史结论。
- 迁移兼容代码、IPC 通道名、文件名即使"旧"也必须保留（改名迁移链 first-wins）。
- 任何"报告结论"落到代码前必须回源码验证当前态——两份 CodeReview 报告已发现多处"当前已修复/失实"条目（CR-21/CR-51/R5/R6）。
- **P4-8c（C-3）配置键一次性迁移已落定**：`tools.file-manager.editorMode` → `app.modules.fileManager.editorMode`、`tools.model-console.*` → `app.modules.modelManager.*`（模块 id model-manager，C-11；旧键弃用不写运行时迁移，存量数据不迁移）；`app.fs.multipart.*` / `app.upload.*` / `app.shareHub.*` / `app.llm.*` / 密钥命名空间不动。新代码禁再写旧键。
- **verify-steps 现址 `apps/desktop/src/app-shared/verify-steps.ts`**（P5-2 · C-10：宿主专用，shared 回归纯契约；D4 审计 2026-12-11 目录 `src/shared/` → `src/app-shared/` 改名，避免与 `packages/shared` 混淆，别名 `@app/app-shared/*`）；其 target 白名单门禁在 `scripts/verify-structure.mjs` §3a-2（KNOWN：纯工具 3 家 + 模块 id 3 个 + share 预览路由）。
- **注释中的 env 名 / 符号名必须与实际代码一致（2026-12-05 E-1 事故）**：`check-env.mjs` 扫描时剥离注释，注释里写废弃 env 名（如 `SSHK_BUILTIN_TOOLS`/`SSHK_AUTO_UPDATE`）会静默逃逸门禁，照注释配置不生效。改 env 名（§4 env 三段式分组）时必须全仓 grep 同步注释、文档、代码；CHANGELOG/历史台账里的旧名是历史记录，保留不改。

### 5.7 写入与生命周期铁律（2026-11-22 第三轮复核新增，勿再犯）

> 来源：第三轮 CodeReview F-02/F-05/N-1/N-10~N-13，均为"失败静默吞 / 非原子写 / fire-and-forget"导致的数据丢失隐患，已全量修复。新代码必须遵守：

- **密钥/配置写必须让失败可见**：`setToolSecret`/`setApiKey`/`setUploadSecret`/`setAccessKey`/`importSecretsJson`/`importPreset` 等所有写密钥的契约一律 `Promise<void>`，IPC handler 必须 `await` 后再返回成功，交 `handleOk` 统一转错误 toast。**禁止 `void ... .catch(()=>{})` 静默吞**（`SecretsStore` 头注释承诺"失败向上抛→toast"，任何中间层截断都是违约）。get 保持同步快照语义（set 完成后下个 tick 可见，须注释说明）。
- **关键小文件落盘一律原子写**：`secrets.bin`、`hub-state.json`、备份导入的 `settings.json` 必须 `tmp + rename` 原子替换（范本 `FsTransferStore.save`）；禁止直接 `writeFile` 覆写——崩溃/断电留半截文件，下次解析失败静默回退=数据全丢。解析/落盘失败必须 `logger.error`（非 `console.warn`），用户可见层要有提示。
- **退出清理必须 await 完成**：`onBeforeQuit` 中 `shareHubHost.dispose()` 等落盘动作一律 `await`；`window.ts` 的 `before-quit` 用 `preventDefault()` + 清理完成后 `app.quit()`，禁止 fire-and-forget 让最后 ≤500ms 状态被退出中断。
- **能力删除必须贯穿到所有真实调用点**：删一个宿主能力（如 P7-1 的 `runLocalOcr`）不能只删声明/注释——必须 grep 全仓（含 `examples/` 的 dist 与签名 `.sshktool` 包、测试描述、manifest capabilities/ipcAllowlist、骨架白名单、文档能力表），有真实调用的必须删通道+重建产物+重签包，否则运行外部包示例会 TypeError。历史设计稿按 §5.6 加"实现已变更"批注保留。
- **死代码清理要一并收口契约表**：删通道/能力时同步清理 `IPC_CHANNELS` 常量、manifest `channels`、宿主 `host.ts` 映射三处，`knip` 验证零残留引用。

### 5.8 迁移兼容克制原则（2026-11-23 用户拍板）

- **新增代码默认不做迁移兼容**：不写旧键/旧字段/旧通道的读取兜底，不为历史数据加转换分支。确需兼容时**先向用户说明并等用户决定**，禁止自作主张加迁移。
- **若用户同意加迁移**：兼容逻辑必须**独立成小块、贴近入口、加显式注释标注可删除点**，禁止散落渗透进业务逻辑深层——目标是随时能干净移除，不留隐式耦合。
- 与 §5.6 不冲突：§5.6 说的是**已落地**的迁移链（改名 first-wins、P4-8c 配置键一次性迁移）保留不动；本条约束的是**新增**兼容的开发决策。
### 5.9 knip 门禁不可开排除项（2026-12-05 第四轮复核铁律）

- **`knip.json` 的 `exclude` 严禁加入 `exports`/`types`/`nsExports`/`nsTypes`**：第四轮复核前这四项被排除，导致 `pnpm check:knip` 恒绿而 45 个未用导出 + 30 个未用类型（75 项）完全逃逸——"声明未用"门禁形同虚设，已全量清零恢复约束力。
- **新增未用成员的处置**：仅同文件内部使用的成员**去掉 `export`**（不删实现）；真无引用（含测试）的死代码才删；barrel re-export 若公共 API 由包根 `src/index.ts` 直接转发，则精简子 barrel（`core/index.ts` 只留实际消费者需的项），禁为"消除告警"删公共 API。
- **knip 门禁全层生效（2026-12-05 D-新1 方案 A 终版）**：`knip.json` 已删除 `apps/desktop`/`tools/*` 的 `src/renderer/**` ignore 与全部 exports/types exclude——**main/renderer/shared/tools 无盲区**，`pnpm check:knip` 恒零残留；新增导出若无外部消费者会被门禁直接拦截（仅同文件内部使用一律不写 `export`）。禁止为让门禁变绿再开任何 ignore/exclude——确需豁免（如 barrel 公共 API 预留）必须先在台账落档用户拍板。

