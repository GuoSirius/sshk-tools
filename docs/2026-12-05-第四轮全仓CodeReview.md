# 2026-12-05 第四轮全仓 CodeReview（彻底审查 · 已二次复核分批执行）

- 状态：**已二次复核 + 用户 6 项拍板 + P1~P5 批执行完成** —— 本报告结论与证据链保留原貌；复核修正、误报识别、待敲板项与逐批处理结果见 `docs/2026-12-05-第四轮审查二次复核与决策.md`（待决策项统一位置）。
- 版本：v1.1（v1.0 = 19 项结论草稿；v1.1 = 二次复核后回写处理结果）
- 最后更新：2026-12-05（北京时间）
- 关联需求：用户 2026-12-05「彻底全面 codereview」19 条；承接前三轮 CodeReview（结论固化于 `00-index.md` §四 D1~D58）
- 审查基线：`git HEAD c2ef876`；门禁 11 项 + typecheck + knip 实测全绿；全仓 550 业务源文件、577 扫描文件
- 优先级标记：🔴 阻断（数据/安全/契约破口，建议尽快处理） · 🟡 建议（应处理，影响可维护性/一致性） · 💭 打磨（可选，体验/命名）

---

## 零、结论摘要（先看这里）

| 维度 | 结论 | 核心发现 |
|---|---|---|
| ① 环境变量 | ✅ 门禁绿 / ⚠️ 注释不一致 | 双向契约通过；但 `electron.vite.config.ts` 注释写旧名 `SSHK_BUILTIN_TOOLS` / `SSHK_AUTO_UPDATE`，代码实为 `SSHK_BUILD_TOOLS` / `SSHK_APP_AUTO_UPDATE` |
| ② 声明未用 | 🔴 **门禁有盲区** | `knip.json` 主动排除 `exports/types/nsExports/nsTypes`，`pnpm verify` 永远查不出未用导出；全量 knip 实测 **45 未用导出 + 30 未用类型** |
| ③ 重复可提取 | 🟡 局部重复 | 三能力 `host.ts` 4 份同构、dev 门控订阅 4 处重复、参数校验散落；已抽取部分（ListPageShell / useAction / isDevFeaturesEnabled）实现合理 |
| ④ 工具↔应用层流转 | ✅ 已到位 | 三基础能力已全量并入应用本体（D53），无遗留倒流 |
| ⑤ 代码缺陷 | 🟡 3 处 | `NEED_HIDDEN` 死表达式、清单编辑器删除无二次确认（草稿态可辨）、`useImportWizard` 960 行超长 |
| ⑥ 应用分层 | 🟡 1 处 | `AppAdminPage.vue` 500 行硬编码菜单 + 15 页直引（无目录级拆分） |
| ⑦ 健壮性 | ✅ 良好 | 原子写 / await 退出 / AppError 分类 / 双层校验均落实 |
| ⑧ dev/build/developerMode | ✅ 统一 / 🟡 1 死代码 | 唯一判据 `SSHK_DEV` + `isDevFeaturesEnabled` 贯彻到位；`NEED_HIDDEN = false && !SSHK_DEV` 为恒 false 残留 |
| ⑨ 命名 | ✅ 统一 | 全库 `.vue` PascalCase、`.ts` kebab-case、无 `shared.ts` 残留 |
| ⑩ 文档规整 | 🟡 4 份未登记 + 时效滞后 | `EDM历史样本片段判据.md` / `Loading等待反馈规范.md` / `plans/15` / `2026-11-23.json` 未在索引登记；4 份长期文档版本停在 11-13~11-23 |
| ⑪ 三基础能力分配 | 🟡 边界基本合理、配置层需统一 | 能力/数据/密钥归属合理；但「配置数据归属层」三者不一致（模型=main/modules、上传=upload-core/types、分享=share-core），建议统一判据 |
| ⑫ 规范一致性 | 🟡 见 ①⑧⑩ | 无散写工具 id / 时间 API / 裸 dev 判断；问题集中在注释与文档滞后 |
| ⑬ 功能遗漏 | ⚠️ 2 项待验证 | `E-T4`（EDM 图片字段接 FilePickerDialog）仍⬜；A-V2 / D-V3 等验证债（多为实机项，非缺码） |
| ⑭ 能力边界 | ✅ 合理 | 依赖方向单向（工具→应用），本轮无需重划 |
| ⑮ 破坏性 | — | 本报告方案均以「不兼容旧数据、彻底重构」为前提，符合用户总原则 |
| ⑯ 注释/文档/代码一致 | 🔴 3 处 | 见 ①⑧⑩，均为注释与代码/索引漂移 |
| ⑰ 大文件 | 🟡 7 个超 600 行 | 最大 `FileExplorerPage.vue` 1109 行、`useImportWizard.ts` 960 行 |
| ⑱ 目录组织 | ✅ 基本一致 / 🟡 2 处 | 三工具包结构一致；应用管理四模块 `host.ts` 命名与放置不统一 |
| ⑲ 页面组件/布局 | ✅ 规范度高 / 🟡 2 处 | 22 页用 FormHint、10 页用 ListPagination；`ProvidersPage` 有 el-table 未用统一分页壳 |

**一句话总评**：工程健康度高（门禁完备、铁律贯彻、前三轮整改扎实）；本轮真正值得动手的是 **①knip 盲区（使 verify 的"声明未用"检查名存实亡）**、**②注释文档漂移**、**③超大文件与局部重复**。其余多为打磨项。

---

## 一、逐条审查明细

### 第 1 条 · 环境变量：声明未用 / 使用未声明

**实测**（`node scripts/check-env.mjs`）：扫描 577 源文件，源码读取 25 键、模板声明 27 键、外部豁免 6、框架白名单 6 —— ✅ 双向无违规。

🟡 **E-1：`electron.vite.config.ts` 注释使用已废弃的 env 名**
- L36 注释：`SSHK_BUILTIN_TOOLS=edm-studio,badge-studio`
- L43 实码：`process.env.SSHK_BUILD_TOOLS`
- L62 注释：`SSHK_AUTO_UPDATE`
- L67 实码：`process.env.SSHK_APP_AUTO_UPDATE`
- **为什么**：`check-env.mjs` 扫描时剥离注释，且它只校验「源码读取键 ↔ 模板声明键」，注释里的旧名完全逃过门禁；开发者照注释配置会静默失效（本仓已因 env 名漂移出过 2026-11-17 打包裁剪失效事故）。
- **方案**：直接改注释为新名（L36/L62），零兼容成本。建议顺手给 `check-env.mjs` 增加「注释中的 `SSHK_*` 必须也是已声明键」的弱校验（可选，防止再犯）。

---

### 第 2 条 · 代码声明未用 / 使用未声明（🔴 本轮最高优先级）

🔴 **U-1：`pnpm verify` 的 knip 检查存在系统性盲区**
- 证据：`knip.json` L3-8 `"exclude": ["exports","types","nsExports","nsTypes"]`。
- 后果：`pnpm check:knip` 恒绿，但**未使用的导出/类型完全不被检测**。绕过配置执行 `node node_modules/knip/bin/knip.js --include exports,types,nsExports,nsTypes,duplicates` 实测：
  - **45 个未使用导出**（`clearDevOpAuthorization`、`subscribeMediaDownloads`、`classifyExpected`、`readProviders`/`findProvider`、`VERIFY_STEPS_TOTAL`、`SDK_FALLBACK`、`normalizeResetCss`、`hasRenderContent`、`APP_MODULE_DEFAULTS`、`parseChildArgv`、`verifySessionsDir`/`isValidSession` 等）
  - **30 个未使用类型**（`DevCommandResult`、`LogLevel`、`PresetCredentials`、`PluginDeps`、`UtilityInit/Register/IpcResult/HostInvoke/HostResult/Ready`、`AppModuleId`、`UseActionReturn`、`UploadListKind`、`BadgeCustomCss`、`GenerateInput`/`ParseImageInput`、`EdmInvokeEvent` 等）
- 已复核：TS 层 `noUnusedLocals`/`noUnusedParameters` 为 `true`（文件内局部变量已卡死），盲区**只在跨文件的导出/类型**。
- **为什么**：部分为历史重构残留（如 `model-console` 退役后遗留的 `GenerateInput`、`ParseImageInput`）；部分是 barrel 文件（`tools/badge-studio/src/core/index.ts`）为外部包预留的 re-export——这类**不是死代码**，需甄别。
- **方案（三选一，建议 A）**：
  - **A（推荐）**：删除 knip 中 `exports`/`types` 排除项，把当前 75 项按「真死代码→删」「barrel 公共 API→`knip.json` 显式 `ignoreExportsUsedInFile` 或加 `/** @public */` + 白名单」分流清零，之后门禁恢复真实约束力。
  - **B**：保留排除项，但新增一次性脚本 `scripts/check-dead-exports.mjs` 单独跑全量 knip 并维护白名单，纳入 verify。
  - **C**：维持现状，接受"跨文件未用导出靠人工"——不推荐，与项目"门禁守住"铁律冲突。
- **风险提示**：A 方案会一次性暴露 75 项，建议按包分批改（先 `apps/desktop/src/main`，再 `packages/*`，最后 `tools/*`），每批 verify 全绿即提交。

**使用未声明**：无。ESLint `no-restricted-imports` + `check-boundaries.mjs`（扫 2315 条 import）+ TS paths 全覆盖，未发现臆造符号/越层 import。

---

### 第 3 条 · 重复、可提取、抽象合理性

🟡 **R-1：三应用模块的 `host.ts` 同构 4 份**
- `pages/app-admin/{files,models,share,forms}/host.ts` 均为「H2 零裸调」宿主代理，模式一致（声明 `HostApiSpec` + `callHostApi` 包装）。
- **判断**：这是**有意的可读性取舍**——每模块 host 独立便于按需裁剪，且 ESLint 门禁范围按目录卡（`eslint.config.js` L120）。不建议强行合并成一个大 host（反而丢失边界）。
- **可选优化**：抽一个 `createHostProxy(specs)` 工厂消掉重复的包装 boilerplate，各模块 host 只留 spec 表。收益中等，非必要。

🟡 **R-2：developerMode 变更订阅重复 4 处**
- `App.vue` L154-164、`AppAdminPage.vue` L171-180、`tools/edm-studio/.../ContentManagePage.vue` L355-389 等，均为「`config.get('app.developerMode')` + `onChanged` 订阅 + 过滤 namespace/key」。
- **方案**：抽 `@sshk/ui-kit` composable `useDevFeatures()`（内部封装 `SSHK_DEV` + 订阅 + 退订 onBeforeUnmount），调用方一行 `const devFeatures = useDevFeatures()`。与现有 `isDevFeaturesEnabled` 纯函数不冲突（纯函数仍作裁决内核）。

🟡 **R-3：参数校验重复**
- 多处 `if (!x || typeof x !== 'string') throw new AppError(...)` 散在 IPC handler 与 core 之间。项目已有双层校验铁律，但**校验描述文案不统一**。
- **方案**：抽 `@sshk/shared` 的 `assertStr/assertEnum/clampInt` 纯函数（配合现有 `AppError`），统一错误文案模板。属打磨项。

**已抽取部分复核（合理，无需改）**：
- `isDevFeaturesEnabled`（`shared/dev-flag.ts`）：单一裁决点，写法干净，全仓无散拼 ✅
- `ListPageShell`（ui-kit）：四段式外壳，CSS 上收 theme.css，避免 11 页重复 ✅
- `useAction`（ui-kit）：统一 toast 模式 ✅（注：`UseActionReturn` 被 knip 报未用，见 U-1，属类型导出清理）
- `time.ts` / `IP_RESULT` / `configKey()`：真相源唯一 ✅

---

### 第 4 条 · 工具↔应用的能力流转

✅ **结论：已到位，无需要降级/提升的能力**。
- 三基础能力已按 D53/P4-8 并入应用本体（`apps/desktop/src/main/modules/{file,llm,share}` + `pages/app-admin/{files,models,share}`），工具包 `model-console`/`file-manager`/`share-manager` 已退役。
- `@sshk/shared/src/constants.ts` L13 注释明确「仅收录仍以工具形态存在的 id」；`tools/` 下仅剩 `edm-studio`/`badge-studio`/`template-tool` 三个纯工具。
- 依赖方向：工具 → 应用能力（host 注入），应用本体零 import 工具代码。符合 D53 边界铁律。

---

### 第 5 条 · 代码缺陷 / 优化点 / 增强

🟡 **B-1：`NEED_HIDDEN = false && !SSHK_DEV` 死表达式**
- 位置：`AppAdminPage.vue` L97，供 L105/L129/L150 的 `hidden` 字段使用。
- **问题**：恒为 `false`（`false && anything === false`），`hidden` 字段从未起效；真正的门控由 `devOnly` + `filterVisibleMenus` 完成。属历史残留（原设计可能有 `!SSHK_DEV` 直接隐藏，后改为菜单级门控但未清理）。
- **方案**：删除 `NEED_HIDDEN` 常量及三处 `hidden: NEED_HIDDEN`（`AdminMenu.hidden` 字段若无其他用途可一并从类型移除）。零行为变化。

🟡 **B-2：清单编辑器（create-tool）删除操作无二次确认**
- 位置：`components/tool-form/ConfigGroupsSection.vue` L59/L79/L96 —— `groups.splice(gi,1)`、`group.fields.splice(fi,1)`、`pages.splice(pi,1)` 直接删。
- **性质**：这是**向导草稿态**编辑（未落盘），非持久化数据删除；按「危险操作」铁律严格解释应确认，但草稿态可 Ctrl+Z 重建，实际风险低。
- **方案（二选一）**：
  - **A（严格）**：加轻量 `ElMessageBox.confirm`（`closeOnClickModal:false`），符合铁律字面。
  - **B（推荐）**：明确界定「向导草稿态编辑」为铁律例外，在 `AGENTS.md`/总纲 §5.2 写明，避免每次 review 反复纠结；同时给删除加一个"撤销"toast 按钮提升体验。
- 注：真实持久化删除均已确认（`FormsManagePage.removeOne/batchRemove` 走 `askConfirm`，`FileExplorerPage` 删除走 dialog + `confirmDelete`）——门禁 `check-dialogs.mjs` 实测 39 处 `ElMessageBox.confirm` 全通过。

🟡 **B-3：`useImportWizard.ts` 960 行、`buildMappingInner` 单函数 130+ 行**
- 见第 17 条 D-2。

**健壮性正面确认**：密钥写全 `Promise<void>` + await（§5.7）、关键文件原子写、`before-quit` 清理 await、`AppError` 分类统一、危险通道 guarded 实时裁决 —— 均落实，无回退。

---

### 第 6 条 · 应用层分层与组织结构

🟡 **L-1：`AppAdminPage.vue` 500 行，硬编码 15 页直引**
- 位置：L99-168 菜单树、L281-298 `PAGE_META`、L354-410 页面分发。
- **问题**：新增一个模块页需改 3 处（菜单树 + 路由映射 + 模板分支），且 15 个页面组件静态 import 全量进首屏 chunk（虽为管理页影响小）。
- **方案（彻底重构，符合用户偏好）**：
  - 菜单树抽 `app-admin/menus.ts`（数据结构 + 图标），`PAGE_META` 并入菜单节点元数据（一个真相源，消除两处维护）。
  - 页面分发改 `import.meta.glob('./**/pages/*.vue')` + 按 `activePage` 动态组件（对齐工具层 D40 的构建期发现机制），新增页零改壳。
  - 注意：动态组件 + KeepAlive 时需验证缓存 key 与 `onActivated` 行为不变；本次破坏性可接受但**必须实测**。

---

### 第 7 条 · 健壮性 / 可靠性 / 可读性 / 可维护性

✅ 整体良好（见第 5 条正面确认）。唯一可增强项：
- 💭 `ConfigGroupsSection` 的 `groups.splice` 等直接改 reactive 数组，无 undo 路径（见 B-2 方案 B）。
- 💭 `useImportWizard` 的超长函数可读性差（见 D-2）。

---

### 第 8 条 · dev / build / developerMode 判断

✅ **口径统一，贯彻到位**（本轮重点核查结论）：
- 唯一判据 `SSHK_DEV`（`shared/dev-flag.ts` L14），由 `electron.vite.config.ts` `sshkDevDefine()` 注入 main/preload/renderer 三端，值 = `development|dev|preview` ✅
- 总开关 `isDevFeaturesEnabled(isDev, developerMode)`（L22-24），全仓无 `import.meta.env.DEV`、`!app.isPackaged`、散拼 `isDev || developerMode`（实测 grep 零命中）✅
- 主进程 `buildCatalog` 统一裁决 `devFeatures` 随 payload 下发，渲染层不自行拼（D-2）✅
- `GeneralPage` 开关逻辑：dev 下不弹口令、直接设值，`onDeveloperModeChange` 正确区分 `isDev` 分支 ✅
- ESLint `no-restricted-syntax` + `verify-structure` 双门禁卡死 ✅
- 🟡 唯一残留：`NEED_HIDDEN` 死表达式（见 B-1），虽不影响门控正确性，但会误导读者以为存在隐藏逻辑。

---

### 第 9 条 · 文件 / 命名规范

✅ 全库统一：
- `.vue` 全 PascalCase（扫描 0 例外）、`.ts` kebab-case（`useXxx.ts` composable 例外符合约定）、无 `shared.ts` 残留、包名 `@sshk/*` 零例外、IPC channel 全走 `IPC_CHANNELS`。
- 💭 `tools/badge-studio/src/renderer/store/` 目录（4 文件）与 `tools/edm-studio/src/renderer/store.ts`（单文件）命名形态不一致——但遵循「多文件建目录、单文件平铺」常识，可接受。

---

### 第 10 条 · 文档规整（🟡 需整理）

🟡 **D-1：4 份文档未在 `00-index.md` §一清单登记**（违反「唯一入口：任何沟通文档都要在这里登记」）
| 文档 | 现状 |
|---|---|
| `docs/02-architecture/EDM历史样本片段判据.md` | 存在、有内容，索引零命中 |
| `docs/02-architecture/Loading等待反馈规范.md` | 存在，被 `00-CONVENTIONS.md` §2 引用，但索引零命中 |
| `docs/plans/15-EDM文件一键导入设计.md` | 存在，索引只登记到 `plans/14` |
| `docs/verify-sessions/2026-11-23.json` | 存在，索引写「4 个 JSON：11-17/18/19/21」，实为 5 个 |
- **方案**：在 `00-index.md` §一表格补 3 行（前两份标状态、plans/15 标已落地），§一注释的 JSON 清单改为 5 个。

🟡 **D-2：4 份长期文档版本/日期滞后于代码**（代码已推进到 12-05，文档停在 11 月）
| 文档 | 头部版本/日期 | 建议 |
|---|---|---|
| `00-CONVENTIONS.md` | v1.2 / 11-22 | 本轮若有规范增补则顺带升 v1.3；无则不动 |
| `00-index.md` | v2.0 / 11-23 | 变更记录补 v2.2（11-24 EDM 迁移已有、12-05 本轮） |
| `02-architecture/遗留事项与收尾总账.md` | v1.1 / 11-16 | 大批量 ⏳ 项已随 11-22~11-25 落地（见其自身 §补记），应回写状态 |
| `02-architecture/工具插件化需求台账.md` | 11-13 | 作为长期台账，最新条目应更新到 11-23（#198） |
- **不删文档**：经核对无"已废弃且无引用"的文档；`技术选型与任务拆分`、`数据契约` 为门禁强依赖保留原位；历史设计稿均已加"实现已变更"批注（如 `plans/12` L3），符合 §5.6。

🟡 **D-3：`.tmp/` 下 11 个 `release-body-*.md` 临时产物未清理**
- `.gitignore` 已登记 `.tmp`，不影响仓库，但按用户临时文件纪律「用完即删」，建议清理（仅删 `.tmp/release-body-*.md`，不动其他）。

---

### 第 11 条 · 三基础能力（模型/分享/上传文件管理）分配合理性（用户重点）

**逐层拆解现状**：

| 能力 | 内核层 | 配置数据层 | 配置 UI | 工作台 UI | 密钥 | 评价 |
|---|---|---|---|---|---|---|
| **模型** | `packages/llm-gateway`（应用共享包） | `main/modules/llm/presets-data.ts` + `app.llm.*` | `pages/app-admin/models/pages/ProvidersPage.vue` | ChatPage/UsagePage | safeStorage | ✅ 标杆 |
| **分享** | `packages/share-core`（ShareHub + server） | `share-core` + `app.shareHub.*` + `hub-state.json` + NeDB `shareLogs` | `pages/app-admin/share/pages/` 5 页 | 各工具 ShareDialog（`@sshk/share-core/ui`） | safeStorage | ✅ 合理 |
| **上传/文件管理** | `packages/upload-core`（providers + service） | `upload-core/src/upload-manager.ts`（`@sshk/upload-core/types`） | `pages/app-admin/files/pages/ProfilesPage.vue` | FileExplorerPage/ContentsPage | `app:upload:<pid>` | ✅ 合理 |

**结论：分配总体合理**（能力内核都在 `packages/`、配置数据跨工具一致、密钥全在应用层、UI 归应用本体）。三点质疑与改进：

🟡 **C-1：配置数据归属层三者不一致**
- 模型 Provider 数据 → `apps/desktop/src/main/modules/llm/presets-data.ts`（应用层主进程）
- 上传 Profile 数据 → `packages/upload-core/src/upload-manager.ts`（共享包）
- 分享 Hub 数据 → `packages/share-core/src/`（共享包）
- **为什么不一致**：模型预设带"厂商端点+模型名"业务语义且仅应用内消费，故留应用内；上传/分享需被工具经零依赖子入口消费，故在包里。**这种"按消费者决定归属"本身符合 §1.3 判据**，但缺乏统一的显式说明，容易被后来者误判为随手放置。
- **方案（三选一）**：
  - **A（推荐）**：在 `00-CONVENTIONS.md` §1.3 增补一张「三能力归属对照表」（即上表），把"为什么模型留应用内、上传分享在包里"的判据写明，后续新增能力照表归位。零代码改动。
  - **B**：强行统一——把模型预设也抽到 `packages/llm-gateway`（需新增零依赖类型子入口），代价是 llm-gateway 从"纯函数包"变"数据+纯函数包"，与现有定位冲突，**不推荐**。
  - **C**：把上传/分享数据下沉到 `main/modules/`，但会破坏工具的零依赖子入口消费（`upload-core/types`、`share-core/ui`），**不推荐**。

🟡 **C-2：`upload-core` 包内职责偏重**
- `packages/upload-core/src/` 23 文件，其中 `providers/` 8 个含 `node:fs`/`ssh2`/`basic-ftp`/云 SDK（实测 `cloud.ts`/`fs-cloud.ts`/`fs-remote.ts`/`remote.ts`/`local.ts` 均 Node 依赖）。它同时承担「零依赖类型子入口」（`upload-types.ts`）和「Node 侧传输实现」，是两个职责。
- **判断**：子入口设计（`upload-core/types` 隔离 Node 依赖）已经把边界切清楚了，包内共存可接受。**不建议为拆而拆**（会引入跨包类型依赖）。
- 💭 可选打磨：在 `upload-core/package.json` 的 `exports` 里为 `./types` 子入口加显式 `"types"` 字段，强化零依赖契约的机器可读性。

🟡 **C-3：模型能力"可提升为应用级共享"的候选**
- `main/modules/llm/{presets,presets-data}.ts` 的预设数据是**应用级事实数据源**，但目前只在模型管理页 + badge 视觉识别消费。若后续 EDM AI 文案助手（plans/05 §七 D-Q2）也接入，应走 `@sshk/llm-gateway` 的 provider 注入而非直读 main 数据文件——**当前边界正确，无需现在改**。
- 建议：在 D-Q2 落地时顺手确认走 host 能力注入，不直接 import `main/modules/llm/*`。

**哪些建议降到工具层**：本轮**没有**。三能力均为跨工具消费的基础能力，按 §1.3 判据（≥2 消费者 → 应用层）应留在应用层。任何下沉都会破坏 D53 单向依赖。

---

### 第 12 条 · 代码 / 声明 / 使用规范一致性

✅ 除第 1/2/8/10 条所述外，无其他不一致：
- 工具 id：renderer 零字面量（测试中 3 处 fixture 例外，合理）；主进程/迁移链全走 `TOOL_IDS`/`MODULE_IDS` ✅
- 时间：全仓无 `Date.parse`/`toISOString`/`toLocaleString('sv-SE')` 实码（仅注释与测试描述提及）✅
- IPC：主进程 handler 全 `handleOk`，preload 裸 `invoke` 恰好 1 处 ✅
- 弹框：39 处 `ElMessageBox.confirm` 选项守门全过 ✅

---

### 第 13 条 · 功能遗漏 / 不全

⚠️ **实际缺码只有 1 项**（其余为验证债）：
| 项 | 状态 | 说明 |
|---|---|---|
| **E-T4** | ⬜ 待办 | EDM 图片字段接入 `FilePickerDialog`（含文件模式入口）——用户长期台账明确未做，接入时 verify-steps 只新增条目 |
| A-V2 / A-V4 / A-V5 / A-V6 / A-V7 | ⏳ 待验证 | 均为"代码已落、未实机验证"，非缺功能 |
| B-V1~V4 / C-V2/C-V4 / D-V3 / E-V1~V7 / F-V1~V12 | ⏳ 待验证 | 同上，用户拍板"验证优先于新增"，建议按遗留总账逐条清 |
| P9-1 云链路实测 / P9-2 .sshktool 演练 | ⏳ | 需真实账号/样例包，非代码缺失 |

**建议**：若用户希望本轮一并补 E-T4，可与本报告的 knip 清理分批执行（不同文件域，互不冲突）。

---

### 第 14 条 · 工具与应用能力边界

✅ 合理，无需调整。见第 4/11 条。唯一观察：`share-core` 同时含 `server.ts`（HTTP 服务内核）与 `ui/ShareDialog.vue`（业务 UI），包内职责两类——但 `ui` 是独立子入口，消费方可按需引入，符合 D 决策的「领域包承载业务 UI」，不改。

---

### 第 15 条 · 破坏性改动态度

本报告所有方案均以「不兼容旧数据、无兜底、彻底重构」为默认前提，符合用户 2026-11-19 拍板的总原则（plans/12 §总原则）。涉及文件路径/配置键的清理一律"删残留"而非"补兼容"。

---

### 第 16 条 · 注释 / 文档 / 代码一致性（🔴 3 处）

| # | 位置 | 不一致 | 处置 |
|---|---|---|---|
| 🔴 X-1 | `electron.vite.config.ts` L36/L62 | 注释旧 env 名 vs 代码新名 | 改注释（见 E-1） |
| 🟡 X-2 | `00-index.md` §一 | 4 份文档未登记 / JSON 数量错 | 补登记（见 D-1） |
| 🟡 X-3 | `00-CONVENTIONS.md` §1.3 | 表格「下沉该工具 src/」行的说明文字与 D53 例外略缠绕 | 增补三能力归属表（见 C-1 方案 A） |
| ✅ | `plans/12`、`plans/14`、`00-index` D45/D52 等 | 已加"实现已变更/已推翻"批注 | 符合 §5.6，保留 |

---

### 第 17 条 · 大文件 / 臃肿文件（🟡 建议按批次拆）

| 文件 | 行数 | 结构判断 | 拆分建议 |
|---|---|---|---|
| `app-admin/files/pages/FileExplorerPage.vue` | 1109 | 已是「装配层」：15 个 composable 各司其职，template 大 | 🟡 模板段（工具栏/右键菜单/弹框）抽 3 个子组件；script 装配段保持 |
| `tools/edm-studio/.../useImportWizard.ts` | 960 |  wizard 状态机，`buildMappingInner` 130+ 行 | 🔴 拆 `useImportWizard/{ai-refine,cut-upload,mapping}.ts` 三块；`buildMappingInner` 抽纯函数 |
| `main/modules/file/transfer.ts` | 933 | 传输队列 + 分片续传，按职责分节 | 🟡 分片下载逻辑（L783+）抽 `transfer-chunk.ts` |
| `packages/upload-core/src/providers/fs-cloud.ts` | 890 | 云存储 FS 适配，多厂商分支 | 🟡 按厂商拆 `fs-cloud/{oss,s3,cos}.ts`（需评估共享基类的抽取） |
| `tools/badge-studio/.../store/workspace.ts` | 724 | 工作区状态机 | 💭 暂不拆（状态机内聚性强） |
| `tools/edm-studio/pages/ContentManagePage.vue` | 719 | 内容树 + 编辑器 + 门控 | 🟡 编辑器宿主段抽组件 |
| `packages/rich-text/src/components/RichTextEditor.vue` | 659 | 富文本编辑器封装 | 💭 暂不拆（第三方编辑器 wrapper 内聚） |

**原则**：拆分前先跑 `pnpm verify` 留基线，拆后逐文件验证行为（尤其 FileExplorerPage 的 KeepAlive/右键菜单与 transfer 的续传状态）。

---

### 第 18 条 · 目录组织结构

✅ 三工具包结构一致（`tool.manifest.json` + `assets/icon.svg` + `src/{index,main,renderer}`），应用三层（main/preload/renderer）清晰。
🟡 **O-1：`app-admin` 四模块 `host.ts` 位置不统一** —— files/models/share/forms 各有 `host.ts`，但 files 另有 `CloudProfileForm.vue`/`RemoteProfileForm.vue` 平铺在该层，share 有 `share-util.ts`，forms 只有 `host.ts`。
- **方案**：统一为 `pages/app-admin/<module>/{host.ts, store.ts?, pages/, components/, composables/}`，把表单类组件移入 `components/`。纯结构性重构，零行为变化。

---

### 第 19 条 · 页面组件与布局规范

✅ 规范度高：
- `label-width="auto"` 全域执行（唯一命中是注释提及，非违规）✅
- 22 个页面使用 `FormHint`、10 个列表页用 `ListPagination`、11 个用 `ListPageShell`、12 个用 `EmptyState` ✅
- 分页 `layout="total, sizes, prev, pager, next, jumper"` 由 `ListPagination` 统一 ✅
- 图标：菜单全带 SVG path、按钮用 `@element-plus/icons-vue` ✅

🟡 **P-1：`ProvidersPage.vue` 有 `el-table` 但未用 `ListPagination`**
- 实测有 `el-table` 无 `ListPagination` 的页面：`ProvidersPage.vue`、`GeneratePage.vue`、`ContentManagePage.vue`、`ImportPage.vue`、`HomePage.vue`。
- **甄别**：`GeneratePage`/`ContentManage`/`ImportPage`/`HomePage` 的表格是"固定列表/工作表"性质（非分页数据），不用分页合理；**`ProvidersPage`（模型 Provider 列表）若数据可增长则应补 `ListPagination`**。
- **方案**：核实 Provider 数量预期——若允许 >20 个则补；否则在代码注释标明"Provider 为应用级少量配置，无需分页"以免误判。

🟡 **P-2：`f-item` 筛选栏规范覆盖**
- 10 个页面用 `class="f-item"`，含 `ContentsPage`/`RoutesPage`/`LogsPage` 等标准列表页 ✅
- 未用 `f-item` 的列表页（如 `ProvidersPage`/`UsagePage`）为辅助配置页，筛选简单，可接受。

---

## 二、建议执行顺序（供拍板）

| 批次 | 内容 | 风险 | 验证方式 |
|---|---|---|---|
| **P1（强烈建议先做）** | E-1 注释改名、B-1 删死代码、D-1 补文档登记、D-3 清临时文件 | 零 | `pnpm verify` |
| **P2（高价值）** | U-1 knip 盲区修复（按包分批清 75 项） | 中（需甄别 barrel） | 全量 knip + verify |
| **P3（规范沉淀）** | C-1 三能力归属表、R-2 `useDevFeatures` composable、B-2 铁律例外界定 | 低 | verify + review |
| **P4（结构重构）** | L-1 AppAdminPage 菜单数据化、D-2 useImportWizard 拆分、O-1 目录统一、第 17 条其余大文件 | 中高 | verify + 手工实测关键路径 |
| **P5（功能补齐）** | E-T4 EDM 图片字段接 FilePickerDialog（与 P4 并行，文件域独立） | 中 | verify + verify-steps 新增条目 |

每批完成：`pnpm verify` 全绿 → conventional commit → push → `git log -1 --format='%h | %s'` 核验 message（项目铁律 §5.3）。

---

## 三、待用户拍板的问题（二次确认清单）

1. **U-1 方案 A/B/C 选哪个？**（建议 A：删 knip 排除项，分批清零 75 项）
2. **B-2 草稿态删除**：加确认（严格）还是界定为铁律例外 + 撤销 toast（推荐）？
3. **L-1 AppAdminPage 动态组件重构**：本轮做还是排期？（收益高但需实测 KeepAlive 行为）
4. **第 17 条大文件拆分范围**：全拆还是只拆 `useImportWizard` + `FileExplorerPage`？
5. **E-T4** 是否本轮一并补？
6. **P-1 ProvidersPage** 是否预期 >20 个 Provider 需要分页？

---

> 本报告所有结论均已回源码核实当前态（遵循 §5.6「报告结论落到代码前必须验证」）；门禁实测数据、knip 全量清单、grep 证据链均来自 `git HEAD c2ef876` 现场。用户确认后按批次执行，每批独立提交。

---

## 四、处理结果回写（2026-12-05 二次复核后）

> 用户已就 §三 6 项拍板，并逐项二次复核 19 条结论。完整复核过程、误报/漏报甄别、待敲板项统一见 `docs/2026-12-05-第四轮审查二次复核与决策.md`。

| 原项 | 复核定性 | 处理结果 | commit |
|---|---|---|---|
| E-1 env 注释漂移 | ✅ 成立 | 注释改新名（`SSHK_BUILD_TOOLS`/`SSHK_APP_AUTO_UPDATE`） | `cfa9075` |
| U-1 knip 盲区 | ✅ 成立 | 方案 A 清零 75 项（8 删 + 49 去 export + barrel 精简 + 3 转发删）；knip.json 去排除项；总纲 §5.9 铁律 | `de6a174` |
| B-1 NEED_HIDDEN 死代码 | ✅ 成立 | 删常量 + 3 处 hidden 赋值（保留 ToolMenu.hidden 通用契约） | `cfa9075` |
| B-2 草稿态删除 | ✅ 成立（用户拍板严格） | `ConfigGroupsSection` 3 处删除加 `confirmRemove` 二次确认 | `d8a4e2b` |
| C-1 三能力归属 | ⚠️ 转决策项 | 归属对照表 + 按消费者判据落总纲 §1.3；是否调整待 D-新5 敲板 | `d8a4e2b`/规范批 |
| R-2 useDevFeatures | ⚠️ 部分成立转决策 | 实测仅 2 处严格同构，抽取层级待 D-新4 敲板；本轮不改 | — |
| L-1 AppAdminPage | ✅ 成立（用户拍板本轮做） | 菜单数据化 `menus.ts` + glob 动态分发；13 页声明与组件零缺失校验 | `0fff335` |
| D-1 文档未登记 | ✅ 成立 | 补 4 份登记 + verify-sessions 修正为 5 个 | `cfa9075` |
| D-2 文档版本滞后 | ✅ 成立 | 总纲升 v1.3、索引升 v2.2、遗留总账 E-T4 回写 | 规范批 |
| D-3 临时文件 | ✅ 成立 | 清 11 个 `release-body-*.md` | `cfa9075` |
| O-1 目录不统一 | ✅ 成立 | 2 个 ProfileForm 移入 `components/` | `0fff335` |
| P-1 ProvidersPage 分页 | ✅ 成立（用户拍板统一） | 接 `ListPagination` + 前端切片 + 全局序号；总纲 §2.3 口径 | `0fff335` |
| E-T4 | 🔴 **误报** | 代码 2026-11-24 已实现，不重复造轮子；补 verify-steps G5 + 总账回写闭环 | `d347c93` |
| 第 17 条大文件 | ⚠️ 部分成立 | `useImportWizard` prompt 抽离（960→942）；其余深耦合状态机按 D-新3 待敲板 | `981d011` |
| 第 17 条数量 | 🔴 **漏报修正** | 实测 12 个 >600 行（报告少算 5 个），已在二次复核台账登记 | — |

**批次合计**：P1(`cfa9075`) / P2(`de6a174`) / P3(`d8a4e2b`) / P4a(`0fff335`) / P4b(`981d011`) / P5(`d347c93`) / 规范批；每批 `pnpm verify` 全绿（113 文件 / 794 测试）+ knip 零残留后提交推送 main。

