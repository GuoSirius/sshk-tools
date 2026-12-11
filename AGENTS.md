# AGENTS.md · 仓库协作铁律

> **新设备 / 新会话开工第一步**：先完整读取 `docs/00-CONVENTIONS.md`（项目规范与铁律总纲，本文是其摘要），再读 `docs/00-index.md`（文档索引与决策看板）。所有目录/设计/文件/命名/使用/契约规范与铁律以总纲为准；所有决策已敲板并固化到 `docs/00-index.md` §四决策看板（D1~D55），以此为准、实现以代码为准。

## 开发模式铁律（2026-11-14 用户拍板，最高优先级）

**凡以源码 dev 模式运行（`pnpm dev`；判据唯一真相源 = `packages/shared/src/dev-flag.ts` 的 `SSHK_DEV`，由构建期 `__SSHK_DEV__` 注入三端，含 dev/development/preview，D55）：
所有功能、表单项、配置项、工具入口一律全量展示、全量可编辑，不受任何配置变量控制。
`app.developerMode` 等功能开关在 dev 下不参与任何判断——开发模式里没有能关掉功能的变量。**

- `app.developerMode` 这类开关**只作用于打包/安装版**：控制安装后哪些功能展示、哪些可编辑。
- 新增任何功能门控时必须走总开关模式：判据纯函数 `isDevFeaturesEnabled(SSHK_DEV, cfg.developerMode)`（`@sshk/shared` dev-flag.ts 唯一口径），**禁止散写 `isDev || developerMode`、`import.meta.env.DEV` 裸拼**（ESLint `eslint.config.js` 已卡）；禁止直接绑 `cfg.developerMode`、禁止在 dev 分支下再套条件。
- **渲染层统一订阅 `useDevFeatures()`**（`@sshk/ui-kit`，2026-12-05 D-新4 拍板）：应用与工具渲染层一律用它收敛「读开关 + 订阅 `config.onChanged` + 退订」，禁各页手写样板；主进程/工具主进程同步读配置直接调 `isDevFeaturesEnabled`；工具变体（KeepAlive 重查 API）走注入适配器 `readDeveloperMode`/`subscribeDeveloperMode`/`onRefresh`。判据唯一 + 跨层共用即上提共享层，不因「只有 2 处重复」而拒绝抽取。
- 主进程侧同理：开发辅助通道（如 `dev-tools.ts`）的可用性只由「是否源码仓库」决定（内联于 `dev-tools.ts` 的 `guard()`/`findRepoRoot()`，语义等价旧称 `isSourceRepo`），不读任何用户配置。

违反此铁律的典型事故：dev 运行时开发者功能被 `developerMode=false` 关掉，用户看不到「配置」按钮（2026-11-14，commit ac4bc1d 修复）。

## 其它约定

- **CHANGELOG.md 由 release 流程自动生成，AI 禁止手工写入/编辑**；需要交代破坏性变更或发布说明时写进 commit message、需求台账或设计文档，不碰 CHANGELOG（2026-11-17 用户明确纠正）。
- **所有危险操作一律二次确认**（撤销/删除/重新生成/覆盖/清空等，2026-11-17 用户拍板；2026-12-05 收紧：**向导草稿态删除也须确认**，不设例外）——任何会立即失效、不可恢复或覆盖既有数据的高风险动作，执行前必须用 `ElMessageBox.confirm` + `closeOnClickModal:false` + `closeOnPressEscape:false` 让用户明确点确认；不得点一下直接生效。**唯一例外（plans/15 §一 B 类）**：引用类上传到文件库的内容寻址名（`xxx-<hash32>.ext`，撞名升级全量 64 位）重复上传为天然幂等覆盖，跳过或覆盖均无需二次确认；文件系统类上传（原名 + 三选一/覆盖确认）与其它危险操作不变。
- **knip 门禁不可开排除项**（2026-12-05 铁律）：`knip.json` 禁向 `exclude` 加 `exports`/`types`/`nsExports`/`nsTypes`（曾致 75 项未用代码逃逸门禁）；新增未用成员去 `export` 或删死代码，禁删公共 API 凑数。详见总纲 §5.9。
- **第四轮审查二次复核与决策台账** `docs/2026-12-05-第四轮审查二次复核与决策.md` 是决策统一位置。2026-12-05 二次拍板已全部落定并执行（D-新1 knip 全层生效清零 58 项、D-新2 图片闭环/文件入口另立、D-新3 大文件按安全边界拆、D-新4 useDevFeatures 跨层抽取、D-新5 三能力归属应用管+双消费）；后续新增决策项 AI 不得擅自定夺，一律登记该台账待拍板。
- **CodeReview 文档归档**（2026-11-23 更新）：历史 CodeReview 报告已在文档清理中删除、结论固化到 `00-index.md` §四看板；今后如需 review 报告，按 `YYYY-MM-DD-主题.md` 命名新建于 `docs/` 对应分类目录，不再单设 `06-codereview/`。过期文档移入 `99-archive/`（只移不删）。
- 需求/优化/决策一律登记 `docs/02-architecture/工具插件化需求台账.md`（含跨会话补记）。
- 门禁：`pnpm verify` 全绿才准提交（12 道检查 + vitest）；外部产物检查（`check:external` / `check:signature`）为手动诊断，不进自动流程；提交用 conventional commits，推送 main。
