# 15 · EDM「文件导入 → 选择品牌/模板/片段 → 生成邮件」设计（规划稿 v6）

- 状态：**✅ 已落地（P0 前置 ~ P2 全阶段，2026-12-03 分批提交 6 批 + 端到端闭环修复）**
- 日期：2026-12-03（北京时间）
- 关联：台账 #217、#218、#219、`docs/plans/14-EDM旧资产迁移.md`、`tools/edm-studio`
- 版本沿革：
  - **v1**：拿单个样本当通用规律，作废。**v2**：基于 59 个需求改为资产库驱动的推荐式装配。
  - **v3**：补第一步向导、品牌并集、缺失项创建建议、meta 治理四项。
  - **v4**：新增上传判重两类统一改造；第一步改为四项独立输入。
  - **v5**：A 类文件系统保留三选一/覆盖确认；B 类沿用现有 FilePicker 内容 hash 改名，v4 二次 hash 作废。
  - **v6（本版）**：① B 类重复默认动作定为**跳过 + 汇总 toast**，失败给失败提示（狼哥授权我定）；② 判重 key 明确为**源+桶+目录+名+内容hash**；③ 新增**路径格式统一**结论（cloud/remote 收口 `/`，local 保留 FS 语义）；④ 第一步新增**模型厂商 + 模型**选择（狼哥 19:31 插话，登记 #219）。
  - **v7（2026-12-04，狼哥五点需求 + 八点拍板定稿，§九）**：① 选片弃用 ai 元数据比对，改 **sample.webp 示例截图视觉比对**（右键生成；只比片段，模板空壳不比）；② **ai 段整体删除**，slot/orderHint 平移为顶层 `slot`/`order`；③ 第二步选中卡片右上角加对钩徽章；④ 第三步字段确认改**邮件组装式插槽块**布局（header/body/footer 划区，复用 ComposeEditor）；⑤ 数据推导口径 = **效果图管结构对应、Excel 管文案内容**；⑥ 回填口径 = 页头/页尾 sample.yaml 直填、片段 Excel→OCR→默认→空；⑦ 宁缺毋滥：认不出不猜、砍掉本地语义自动选中；⑧ sample 存储 D1 混合 / 重生成 D2 免确认 / 拼图 D3 canvas / D4 复用 ComposeEditor。

---

## 一、前置改造：上传两类统一（P0，先于 EDM 导入）

### 1.1 最终口径（狼哥拍板 + 本次定夺）

| 类 | 范围 | 文件名 | 判重 / 冲突 |
|---|---|---|---|
| **A · 文件系统类** | 文件管理器上传/拖拽/目录上传 | **保持原名**，不做特殊处理 | **保留现有三选一弹框 + 运行时覆盖确认**（与操作系统文件系统一致），本次**完全不动** |
| **B · 引用类** | FilePicker、富文本粘贴、目标位置选择、ImageField、EDM 内联图等一切「上传到文件库供引用」的入口 | **沿用现有 FilePicker 改名**：`xxx-[内容hash前32位].[ext]`（撞名兜底升级全量 64 位，2026-12-05 拍板），不把源/桶/目录编进文件名 | 判重 key = **目标源 + 桶 + 目录 + 原文件名(带后缀) + 内容 hash**；不同源/桶/目录下同一文件不算重名、不算重复上传。重复时**跳过**（非覆盖），**toast 汇总告知**；失败 **toast 提示**，不崩溃 |

### 1.2 重复策略：我定「跳过」（狼哥授权二选一）

| 方案 | 评价 | 选择 |
|---|---|---|
| 覆盖 | 内容 hash 命名下，"重复"=同内容同位置，再传一遍只是无意义重写；云源多耗流量/请求、mtime 变化 | ❌ 不选 |
| **跳过** | 同位置同内容天然幂等，跳过更省；用户通过 toast 明确知道"跳过了几个" | ✅ **采用** |

| 场景 | 行为 | 提示 |
|---|---|---|
| 同位置 + 同名 + 同内容（判重 key 相同） | 跳过，不发上传请求 | `ElMessage.info('已跳过 N 个重复文件（目标位置已有相同内容）')` |
| 跨会话/跨入口重复（关弹框重开、向导重跑、富文本重复粘贴） | **目标位置单文件实查**（`upload:exists`：local stat / remote ftp-size·sftp-stat / cloud **厂商原生 HEAD 优先 + 单 key 前缀列取兜底**，2026-12-05 拍板 A+B），命中抛 `UploadSkippedError` 跳过；探测失败按不存在继续上传（宁重复不误跳） | 同上 toast；EDM 向导计入「跳过重复 N 张」，跳过图的 url 仍进切图清单 |
| 撞名兜底（hash 前缀碰撞、不同内容同存储名） | 探测命中后比对 size：可比对且不一致 = 撞名，**升级全量 64 位 hash 名重传**（绝不跳过/覆盖）；size 不可比对（缺省/0）信任 32 位前缀 | 无独立提示：撞名文件按正常上传成功计入 |
| 点开头文件例外（同名不同内容落同一存储名） | 覆盖（无确认） | 计入 `已覆盖 N 个同名文件`，与跳过分开提示 |
| 上传失败 | 不弹确认、不中断批量；任务卡片保留失败态可重试 | `ElMessage.error('N 个文件上传失败，详情见日志')` + main 侧 `logger.error` 落盘 |

> 上一轮"冲突直接覆盖"的**无需确认**口径不变；改的是默认动作（覆盖→跳过）与提示（用户 19:28 要求给出结果反馈）。

### 1.3 现状核对（逐条查过代码）

| 检查项 | 最终口径 | 代码现状 | 结论 |
|---|---|---|---|
| A 类原名 + 三选一 + 覆盖确认 | 保留 | `useFsTransfer.ts:94-158,167-176`、`transfer.ts:561-566`、`TransferPanel.vue:378` | ✅ 符合，**不动** |
| B 类存储名 | 内容 hash 前 8 位 | `upload-dedupe.ts:46-57 contentName()`；`:37 NAME_HASH_LEN=8` | ✅ 符合 |
| B 类判重 key | 源+桶+目录+名+内容hash | `upload-dedupe.ts:31-34 fingerprintKey()` = `scope\0name\0h\0hash`，`scope`=`sourceId\|bucket\|目录`（`useDirPicker.ts:162-167`） | ✅ 符合：不同源/桶/目录指纹不同，不判重 |
| Provider 同名覆盖 | 静默 | `providers/local.ts:22-25`、`remote.ts:30-35`、`cloud.ts:38-42` | ✅ 符合 |
| 失败落日志 | 静默不崩 | `ipc/upload.ts:20-21 logger.error`；`useUploadPool.ts:306-309` catch 标 failed | ✅ 主链路符合，需补 toast |
| 其他 B 入口未接入改名 | 全部走 hash 名 | 富文本 `RichTextEditor.vue:203-217` 原名直传；EDM 内联 `renderer/upload.ts:40` 固定 `inline-N.ext`；`ContentEditorCore.vue:64-69` 直连 | ❌ **实质 gap** |
| 重复 toast / 失败 toast | 给出结果反馈 | `useUploadPool.ts:342-360` 有跳过 toast；无失败汇总 toast | ⚠️ 保留跳过 toast，补失败 toast |
| `AGENTS.md:20` 覆盖二次确认 | B 类幂等覆盖豁免 | 规则未区分 A/B | ⚠️ 需限定适用范围 |

**结论**：B 类改名算法与判重维度已符合；改造只在**接入面 + 提示 + 路径统一**。

### 1.4 改造落点

| # | 文件 | 改动 |
|---|---|---|
| 1 | `packages/file-picker/src/host-library.ts:89-120` | **统一兜底收口**：`upload()` 内检查 `file.name` 是否已是 `-<8位hex>.<ext>`；不是则算内容 hash 调 `contentName()` 改名后下发。已 hash 名（FilePickerDialog 传来的）原样透传，**杜绝双重改名** |
| 2 | `packages/file-picker/src/composables/useUploadPool.ts:342-360` | 保留同指纹跳过；**跳过 toast 改为汇总式**（明确"目标位置已有相同内容"）；catch 分支（`runUpload`）补失败计数，批末 `ElMessage.error` 汇总 |
| 3 | `packages/rich-text/src/components/RichTextEditor.vue:203-217` | 传原 File，改名由 #1 兜底（验证接入即可） |
| 4 | `tools/edm-studio/src/renderer/upload.ts:26-50`、`core/inline-images.ts:34` | 去掉 `inline-N.ext` 固定名，交给 #1 |
| 5 | `apps/desktop/src/renderer/pages/app-admin/files/pages/ContentEditorCore.vue:64-69` | 直连 `upload.single` 改为走 library |
| 6 | EDM 批量导入编排（新增） | 单张失败 catch 后继续；结果计数（成功/跳过/失败）汇总 toast，**不弹确认、不中断整体导入** |
| 7 | `apps/desktop/src/main/upload.ts` / `ipc/upload.ts` | **不改**：main 不改名，失败日志已有 |
| 8 | `AGENTS.md:20` | 限定适用范围：B 类幂等覆盖豁免二次确认；A 类与其余危险操作不变 |
| 9 | 测试 | `upload-dedupe.test.ts` 保持断言；新增 host-library 兜底改名用例（原名→hash、已 hash 不二次改、不同源/桶/目录同文件不判重） |

**A 类完全不动**。

### 1.5 上传目标路径格式统一（狼哥 19:28 第 3 点）

**结论：cloud/remote 能统一成 `/a/b/c` 根=`/`；local 保留 FS 路径语义，但显示层统一。不能一刀切。**

| 源类型 | 能否统一 `/a/b/c` 根=`/` | 依据 |
|---|---|---|
| cloud | ✅ 可以 | `cloud.ts:38-42,350-351,359-362` 用正则剥首尾斜杠，传 `/a/b/c` → key `a/b/c/name`，无前导 `/`、无 `//` |
| remote | ✅ 可以，且更准 | `remote.ts:31-32,52,89,135,172,186,200` 以 `/` 为规范根、显式防 `//`；当前根 `''` 会 falsy 回落到 `profile.remoteDir`，改 `/` 反而消除隐患 |
| local | ❌ 不建议 | `local.ts:20,36,84` 用 `path.resolve(localDir)`，Windows 上 `/a/b` 解析到盘根、根 `/` 绕过 `defaultDir`；`local-res-rules.ts:44,52` 的安全白名单也依赖 FS 路径语义 |

| 关键实现点 | 做法 |
|---|---|
| 避免 `//` 的根因 | EP cascader 输入文本 = `labels.join('/')`，**根 label 必须继续为 `''`**；只把根 **value** 从 `''` 改为 `'/'`（`useDirPicker.ts:203`）。label 若改成 `'/'` 会拼出 `//a` |
| 判"只选根" | `dirCascaderPicked === ''` → `=== '/'`，涉及 `FilePickerDialog.vue:409`、`UploadTargetDialog.vue:96`、`useDirPicker.ts:115,241,279,313` |
| 归一化 | `normalizeDirInput` / `commitDirInput` / `normalizeRestoredDir` / `dirModel` getter 统一输出 `/a/b/c`、根 `/`（`picker-settings.ts:42-49`、`useDirPicker.ts:124,136-161`）；`validateDirInput` 的前导斜杠 warn 规则同步取消 |
| 显示 | `displayDirPath` 对 cloud/remote 退化为恒等（内部值已是 `/` 格式），local 继续原样显示 FS 路径；两控件显示一致、无双 `/` |
| 持久化迁移 | 存量 `a/b`（无前导）必须兼容：`resolveLastUploadTarget()`（`picker-settings.ts:110-121`）当前**不归一化**，补一次 `normalizeDirInput`；或加 settings `version` 字段走迁移 |
| 边界转换 | `host-library.requestOf()`（`host-library.ts:67-77`）保持 cloud/remote 传 `/a/b/c`、local 传 FS 路径；不改 Provider |
| 文档对齐 | `docs/00-CONVENTIONS.md:154` 已是 `/a/b/c` 根=`/`；`packages/shared/src/fs.ts:7,21-22` 的根 `''` 表述需修正 |

改动文件：`picker-settings.ts`、`useDirPicker.ts`、`FilePickerDialog.vue`、`UploadTargetDialog.vue`、`picker-settings.test.ts`（路径断言整体翻转）、`host-library.ts`（可选边界）、`shared/src/fs.ts`。**local 若你坚持也要 `/` 统一，需额外定义「`/` = defaultDir」映射并改 localres 白名单，风险高，不建议。**

---

## 二、第一步向导：五项独立输入（取消自动识别）

### 2.1 字段定义

| # | 输入 | 交互 | 处理 |
|---|---|---|---|
| 1 | **Excel 文件** | 单文件选择器，过滤 `*.xlsx/*.xls`，排除 `~$`；多份时用户自己选主文件 | **本地读取，不上传**；SheetJS 全单元格 + 坐标解析 |
| 2 | **效果图** | 图片选择器（可多张，默认第一张为主效果图） | **本地读取，不上传**；并排比对用；不做自动判类型 |
| 3 | **切图目录** | 目录选择器 `fs:pickUpload({type:'dir'})`（`browser.ts:418-429`） | 递归扫目录下**所有图片**（`isKindFileName('image', name)` 白名单），保留相对路径；非图片跳过 |
| 4 | **切图上传目标** | `UploadTargetDialog.vue:81-123` 选目标源 + 桶 + 目录（`@confirm({source,target})`） | 只对切图上传；走 §一 B 类统一改名 + 判重，**无冲突策略字段、无确认弹框**；路径格式按 §1.5 |
| 5 | **模型厂商 + 模型**（#219） | 两个联动 `el-select`（厂商→模型）+ 刷新按钮 | **仅本次流程使用，不写全局配置**；用于 P1-8 的 Excel→片段字段 AI 映射 |

### 2.2 模型选择的实现口径（#219）

| 项 | 做法 / 依据 |
|---|---|
| 厂商清单 | `window.api.llm.providers()`（`preload/index.ts:121`），按 `SettingsPage.vue:127-139` 范式：`value=p._id`、`label=p.name`、过滤 `enabled===false`；显示 `hasApiKey` 状态 |
| 模型清单 | `window.api.llm.providerModels(providerId)`（`preload/index.ts:123-124`），`label=value=模型 id`（`SettingsPage.vue:171-173`）；失败时 `allow-create` 手输 + 预设回退（`model-fallback.ts:10-19`） |
| EDM 桥 | `tools/edm-studio/src/renderer/tool-api.ts:33-36` 的 `SshkLlmApi` 补 `providerModels` 声明（1 行，`llmApi()` 已返回同一对象，无需改 preload/main） |
| 默认值 | `app.llm.activeProviderId` 或首个 enabled Provider；工具级 `tools.edm-studio.ai.providerId/.model`（`tool.manifest.json:45-61`）作为"工具默认"，向导选择作为"本次覆盖" |
| 临时状态 | 放向导级 composable/单例 ref，**不调用 `configApi().set`**（先例：badge `vision.ts:20-23,88-100`）；调用时 `llmApi().chat(provider, messages, { model })`，主进程按 `选中模型 → Provider 默认 → 回退` 组链（`ipc/llm.ts:18-21`） |
| UI 复用 | 仓库无现成组合组件；照抄 `SettingsPage.vue:127-139,156-180,348-361` 或 `tools/badge-studio/src/renderer/pages/GeneratePage.vue:327-355`（双下拉 + "不保存则本次会话内有效"） |
| 边界 | **不在向导收集 API Key**（密钥只在模型管理页写入 safeStorage）；无 enabled Provider 时提示去「模型管理」配置；预设 7 家（agnes/openai/deepseek/dashscope/zhipu/ollama/vllm，`presets-data.ts:25-89`），豆包需自建 Provider |

### 2.3 上传行为

- 只上传第 3 项选中的切图；Excel 与效果图留在本地。
- 上传前按 §1.3 改成 `xxx-[hash32].ext`（撞名升级全量 64 位）；重复跳过、失败 toast + 日志，均不中断批量。
- 本地源仍返回 `file://`（`providers/local.ts:26`），**进不了邮件 HTML**：选本地源提示"仅用于预览"，生成前阻断要求改传远程/云。

### 2.4 需要新写的桥接

`tools/edm-studio/src/renderer/host.ts:8-11` 只暴露 `os.pickFile`（单文件）和 `upload`，没有 `pickUpload` / `flattenLocal`。两条路：
- A：扩展 host 暴露 `pickUpload` + `flattenLocal`（改动小）；
- B：新增 `edm:api` action 分别提供 `import:pickExcel`、`import:pickImages`、`import:scanCutDir`（封装更干净，推荐）。

---

## 三、品牌 / 模板 / 片段取并集（system + custom）

系统根 = `resolveEdmRoot()`（打包 `resources/edm-studio/assets/edm`；dev `tools/edm-studio/assets/edm`）；自定义根 = `<userData>/custom-edm`（`context.ts:57-63, :89-92`）。

现成范式（`useContentTree.ts:384-392`）：

```ts
const [sys, cus] = await Promise.all([
  api('content:load', { source: 'system' }),
  api('content:load', { source: 'custom' }),
])
```

| 层 | 合并口径 |
|---|---|
| 品牌 | 按 `code` 去重；ID 统一 `brd_<code>`（`edm-brand-identity.ts:9`），自定义优先但系统 origin 不可编辑 |
| 模板族/版本 | 同品牌+同 code 合并；候选清单标 `origin`，供 UI 区分「系统 / 自定义」 |
| 片段族/版本 | 同上 |

`edm:catalog` 直接复用 `loadEdmModel(root)`（`edm-manifest.ts:205-213`）分别解析两个根再合并，**不要只读 DB**——文件才是真相源（`edm-manifest.ts:1-7`）。

---

## 四、缺失品牌 / 模板 / 片段的创建建议

| 缺失 | 判据 | 建议 |
|---|---|---|
| 品牌 | 输入与所有候选品牌都不匹配 | **新建品牌族**：`<brand>/meta.yaml`，code 用英文小写域名主体（`elabscience`/`procell`） |
| 模板 | 品牌有，但现有模板 `slots` 与效果图区块序列不兼容 | **新建模板族** `template/<family>/`，family 用版式语义名（`standard`/`landing`） |
| 模板 | slots 兼容，仅视觉/结构迭代 | **同族新建版本目录** `v2`（`default` 保留基线，变体不用 vN） |
| 片段 | 效果图出现候选库没有的区块类型 | **新建片段族** `fragment/<family>/`，kebab-case：`data-gallery`/`free-guide`/`event-schedule` |
| 片段 | 语义相同、只是样式变体 | **同族新建版本目录**，语义名：`plain`/`with-bg`/`compact` |

命名规范：品牌 code=小写英文域名主体；族 code=kebab-case 2~3 词；版本目录=`default` 基线 / 语义变体 / `vN` 迭代；meta.name=中文人读名含区分点。

落地路径：`custom-edm/<brand>/<kind>/<family>/<version>/`（meta.yaml + .njk + sample.yaml + css）→ `content:writeFile`（`ipc/content.ts:81-137`）→ `content:reseed`（`:26-30`）。**创建建议要给完整骨架**（目录树 + meta 模板含 §五 `ai:` 段 + 从 Excel 反填的 sample + 「请到内容管理调整样式后重新导入」）。

---

## 五、meta 治理：让 AI 能协调工作

### 5.1 现状问题

族级 meta 多数只有 `code/name/tags:[]` 无 description；版本 description 笼统（`banner/default`=`通栏大图`）；`policy` 全空（**2026-12-06 狼哥决策：通用、不用管**）。

> **2026-12-06 治理进展**（详见 `docs/02-architecture/2026-12-06-片段库族版本命名与元数据规划.md`）：
> - `elabscience/template/standard/v1` 测试数据（fields 含 `theme/channels/gallery/field_1`，njk 仅占位）→ **已直接删除**；
> - `procell/fragment/recommended-events` 有族无版本 → **已补 `default/` 版本目录**；
> - `new-arrivals/meta.yaml` 错别字 → 现值已正确；该族 **已更名 `indicator-showcase`**（内置判据/回放测试同步）；
> - `aiHint` 添加原则收紧为「**只在必要时加**」：系统自带片段用内置基线基本够用，不批量铺开。

### 5.2 建议增加 `ai:` 段（向后兼容）

不改 `fields`（渲染真相），只加机器可读语义：

```yaml
ai:
  intent: literature
  blocks: [cover, title, meta, abstract, detail-gallery, cited-products]
  scenes: [literature]
  slot: body
  orderHint: 20
  imageRoles:
    - { key: coverImage, role: cover, expectedCount: 1 }
  textRoles:
    literatureTitle: title
    publicationDate: date
  keywords: [文献, 高分文献, IF, DOI, Journal]
```

`scenes/blocks/keywords` 用于选片段，`imageRoles/textRoles` 用于把 Excel 单元格映射到字段。

### 5.3 自动填充能力

| ai 字段 | 能否自动推断 | 依据 |
|---|---|---|
| `intent` / `scenes` / `slot` / `orderHint` | ✅ 高 | 族 code 语义 + 品牌 |
| `imageRoles` | ✅ 高 | fields 中 image/image-list 的 key/label + sample 图片数 |
| `textRoles` / `blocks` / `keywords` | ✅ 中 | fields 的 key/label/type + sample 值形态 + njk 结构 |
| 视觉特征 | ⚠️ 需人工或视觉指纹 | 只能从渲染后图片确认 |

**执行方式**：脚本扫描全部 meta.yaml 生成 `ai:` 段，**先 dry-run 给你确认**再写；工作区现有未提交的 `edm-studio/assets` 改动不碰。

### 5.4 命名与合并结论

现有族命名合适保留；`default` 保留基线、变体用语义名不用 `vN`；`image-card/default` 与 `default-bg` 不合并目录（改目录会变确定性 ID）只标 ai 同意图；procell `image-card/default` 与 `product` 不合并（字段差异大）。

**2026-12-06 更新**（决策见 `docs/02-architecture/2026-12-06-片段库族版本命名与元数据规划.md`）：
- `elabscience/template/standard/v1`：**已直接删除**（原「建议归档」作废）；
- 两品牌 `literature` 不合并（跨品牌硬规定 `mail.ts:assertBindingsSameBrand`），并固化为**通用规定**：不同品牌结构类似/一样的片段一律用「继承 / 另存为」各存一份、独立演进，不建跨品牌共享实例；
- `recommended-events` 空族：**已补 `default/`**；错别字已修（且族已更名 `indicator-showcase`）；
- 带价格产品卡 vs 产品表格：**拆两族** `product-card` + `product-table`（骨架待实现）；
- procell 补 webinar / elab 补 recommended-events：**暂不做**。

---

## 六、实施计划（v6 调整）

| 阶段 | # | 内容 |
|---|---|---|
| **P0 前置** | 0 | **B 类上传接入面统一 + 提示**（§一）：`host-library.upload()` 兜底改名 → 跳过/失败 toast → EDM 内联去固定名 → ContentEditorCore 走 library → EDM 批量结果汇总 → AGENTS.md 豁免。**A 类不动，B 类算法不重写** |
| P0 前置 | 0b | **上传目标路径格式统一**（§1.5）：cloud/remote 收口 `/a/b/c` 根=`/`，local 保留 FS 语义但显示一致；存量设置归一化迁移 |
| P0 | 1 | meta `ai:` 段补齐（脚本 dry-run → 确认 → 写入） |
| P0 | 2 | `edm:catalog` 品牌/模板/片段取 system+custom 并集，按 `code` 去重 |
| P0 | 3 | 向导第一页：**分别选 Excel / 效果图 / 切图目录 / 切图上传目标 / 模型厂商+模型**（§二），无自动识别、无冲突策略字段 |
| P0 | 4 | 本地源仅预览硬提示 + 生成前阻断 |
| P0 | 5 | 缺失项给出族/版本创建建议（含骨架模板） |
| P1 | 6 | Excel 全单元格解析 + 效果图并排核对 + 切图清单（沿用 v2） |
| P1 | 7 | 三层推荐（品牌/模板/片段），只从候选清单选、不自造片段（沿用 v2） |
| P1 | 8 | 按所选片段 fields 做 **LLM 映射**（用第一步选的厂商+模型，值带单元格坐标，§2.2） |
| P1 | 9 | 逐字段人工确认（不可省）→ `mail:save` → `mail:generate`，渲染引擎零改动（沿用 v2） |
| P2 | 10 | 59 历史需求抽样回放，片段组合推荐一致率 ≥80% |

**明确不做**：PSD / `.pxcp` 不消费；库里没有的片段不硬凑；无人值守 1:1 视觉还原不承诺；A 类文件系统文件名与冲突交互不改；B 类不引入新的二次 hash 算法；local 上传目标路径不强行 `/` 化；向导不收集 API Key。

---

## 七、台账登记

- **#219**（新增）：EDM 导入第一步新增**模型厂商 + 模型**选择（狼哥 19:31 插话），用于本次新建流程的 Excel→片段字段 AI 映射。现状：IPC/网关/Provider 清单/模型列表/密钥全链路现成（`llm:providers`/`llm:providerModels`/`llm:chat`）；缺口=EDM 的 `tool-api.ts` 补 `providerModels` 声明（1 行）、向导内两个联动 el-select、只存内存的本次选择状态、失败手输回退；不改 preload/main/manifest，不在向导收集密钥。
- **#218**（v6 更新）：A 文件系统原名 + 保留三选一/覆盖确认；B 引用类沿用现有内容 hash 改名，**重复默认跳过 + 汇总 toast、失败 toast + 日志**（狼哥授权我定）；判重 key=源+桶+目录+名+内容hash；新增路径统一结论（cloud/remote 收口 `/a/b/c` 根=`/`，local 保留 FS 语义、显示层一致、避免双 `/`）。
- **#217**（v6 更新）：第一步扩为**五项**独立输入（Excel / 效果图 / 切图目录 / 切图上传目标 / 模型厂商+模型），取消自动角色识别；上传冲突策略由「三选一确认」改为「统一改名 + 跳过 + 提示」。

---

## 八、落地实施记录（2026-12-03）

按「先前置改造、再向导、后收尾」分 6 批提交，每批 `pnpm verify` 全绿后提交、核验 message；最后补一轮端到端闭环修复与 P2 回放。

| 批次 | commit | 内容 |
|---|---|---|
| 1 | `1abaa8b` | P0 前置：B 类引用类上传统一兜底改名 `ensureContentName`（已 hash 名不二次改）、跳过/失败汇总 toast，富文本/内联/内容管理三入口收口，`AGENTS.md` 豁免 B 类幂等覆盖 |
| 2 | `9e7b510` | P0 前置 0b：cloud/remote 路径收口 `/a/b/c` 根=`/`，local 保留 FS 语义；根 label 继续 `''`、只改 value；存量设置归一化迁移 |
| 3 | `fd220a7` | 本地源路径校验平台中立：Windows/Linux/macOS/鸿蒙原样保留，交主进程 Node path 按运行时处理（用户 3 次纠正「不要统一成 Windows」） |
| 4 | `98414ed` | P0-1：42 个 meta.yaml 全部补 `ai:` 段（intent/blocks/scenes/slot/orderHint/imageRoles/textRoles/keywords），不改 `fields` 渲染真相；修正 `new-arrivals` 错别字 |
| 5 | `cf966c2` | P0-2：`edm:catalog` 双根并集，品牌/模板/片段按 code 去重、自定义优先、保留 origins；新增 `catalog-union.ts` + 单测 |
| 6 | `9857a49` | P0-3~P1-9：导入向导 `ImportPage.vue` + `useImportWizard.ts`、Excel 全单元格解析（SheetJS）、三层推荐、LLM 字段映射+人工确认、骨架建议、本地源生成前阻断 |
| 7（闭环修复） | 见下方待提交批次 | 端到端契约断裂修复：见「闭环修复清单」 |

### 闭环修复清单（第一版向导走查发现，已在 P2 回放前修完）

第一版向导虽能走完 UI，但端到端生成链路存在断点。逐条修复：

1. **实体 id 断链**：catalog 给的是文件路径、seed 用确定性 DB id（`tplv_sys_<brand>_<fam>_<dir>` / `cus_tplv_...`），向导却把路径当 `templateVersionId` 传 → `mail:generate` 查不到模板。修复：新增 `core/entity-ids.ts` 单一真相源，seed 与 catalog-union 共用同一套 id 规则；catalog 版本节点带 `entityId`/`kind`，向导用它构造 `templateVersionId` 与 `bindings[].fragmentVersionId`。
2. **`bindings` 为空**：选中的片段从未落进邮件产物。修复：按 `selectedFragments` 构造 bindings（slot/fragmentVersionId/order/data），切图 URL 按 image 字段程序分配。
3. **参数名错误**：`mail:generate` 传 `{ id }`，实际收 `{ _id }` → 永远查不到。修复为 `{ _id }`。
4. **切图未上传**：扫描出清单但从未上传。修复：`uploadCuts()` 走 `os.readDataUri → File → targetLibrary.upload`，成功/跳过/失败汇总 toast、不中断批量；平台中立路径拼接。
5. **模型列表未刷新**：只列厂商默认 model。修复：接 `providerModels()` + 刷新按钮 + 失败 allow-create 手输回退，状态仅存内存不写全局配置。
6. **骨架写入未 reseed**：写完骨架邮件组装下拉看不到。修复：`import:writeSkeleton` 后增量 `seedCustomContent`，免重启即时可见。

### P2-10 回放结果

`core/import-replay.test.ts`：内置 59 期历史需求名（来自 `D:\workspace\resource\EDM模板` 真实目录），按目录名标注类型→期望主片段族，转成语义画像喂给推荐器，验证期望族进入 Top-3 的命中率。

- 结果：**58/58 = 100%**（59 期减去 1 个「仅更新页头」非完整需求），≥80% 验收线。
- 口径边界：回放的是资产检索层（给定正确画像能否选对片段），输入理解层（多模态读效果图/Excel）是 LLM 职责、其误差由向导人工确认闸门兜底，不在回放覆盖内。

### 端到端待真机走查（非阻塞，需 GUI 环境）

- 本地 `localres://` 效果图预览在 Windows/Linux/macOS/鸿蒙的实际表现；
- 云/SFTP 目标下切图批量上传的进度事件与汇总 toast；
- `mail:generate` 产物四形态（template/assembled/inlined/final）与现有引擎一致性。
  以上为 GUI/真机项，代码侧契约与单测已全部闭环。

### 判重补强：跨会话跳过 + hash 名内容自证（2026-12-05，狼哥实测发现）

狼哥实测「多次点击上传，文件 mtime 变了」暴露两处缺口，本轮补强（`pnpm verify` 全绿）：

1. **判重范围缺口**：原实现只查「本次弹框会话任务列表」（`useUploadPool` 指纹），关弹框重开 / 向导重跑 / 富文本重复粘贴都会同内容重传 → 同存储名静默覆盖（mtime 变、云源白耗请求）。修复：`upload-core` 三 Provider 新增可选 `exists(name, ctx)`（local `statSync`、remote FTP `size`/SFTP `stat`、cloud 以完整 key 为前缀单次列取后精确比对——**不列全目录**，桶里几万个对象开销也恒定，规避分页不全与系统开销问题）；`UploadService.exists` 统一降级（未实现/探测失败 = 不存在，宁重复不误跳）；新 IPC `upload:exists` + preload `upload.exists` + 4 处 host 桥接入；`host-library.upload()` 收口探测，命中抛 `UploadSkippedError`（code='duplicate'，带已有 url）；`useUploadPool` 三态返回（ok/skipped/failed）+ 汇总 toast；EDM `uploadCuts` 跳过项 url 仍计入切图清单（文件实际存在，引用不断链）。
2. **hash 名透传误判**：`ensureContentName` 原来纯格式判断 `xxx-<8hex>.ext`，用户特意起的 `a-1234567a.txt` 会被误判为已改名而透传（后续同名不同内容互相覆盖）。修复：透传前**内容自证**——尾部 hex 段必须等于本文件真实内容 SHA-256 的同长前缀；自证不过正常改名。自家产物恒通过（改名就是按同一 hash 生成），无误伤；hash 不可用时回退旧行为。新增 3 个单测覆盖撞名场景。
3. **hash 长度定版 + 探测 A+B**（狼哥 2026-12-05 13:22 拍板）：①`NAME_HASH_LEN` 8→**32**（同目录万级同名文件 birthday 碰撞从 ~1.2% 降到 ~5e-12；碰撞只发生在「同目录+同 basename」内，导入向导按同名子目录天然分流）；②探测命中后 **size 兜底**：可比对且不一致 = 撞名实锤，升级**全量 64 hex 名**重传——判重后碰撞的后果本会变成「跳过+引用错图」（比覆盖更隐蔽），size 兜底把它拦死；size 缺省/0 视为不可比对，信任 32 位前缀（碰撞 ~1e-31 量级）；③cloud 探测改 **A+B**：厂商原生 HEAD 优先（OSS head / COS headObject / 七牛 stat(612=不存在) / S3 HeadObject / OBS getObjectMetadata / BOS headObject / Azure getProperties），404 判定「不存在」，结果不明交单 key 前缀列取兜底，两条路都不列全目录、开销与桶大小无关；④存量 8 位 hash 名自证通过仍透传（旧文件判重兼容），同内容重传会多存一份 32 位名副本（内容寻址下无害）。新增 `isNameCollision` 纯函数 + 单测。

---

---

## 九、v7 设计定稿：sample.webp 视觉选片 + 组装式字段确认（2026-12-04 狼哥拍板）

> 沿革：v6 落地后实机走查，狼哥反馈选片链路效果差——推荐器消费 meta `ai:` 段做语义匹配，但 ai 字段难维护、一个片段的布局常同时适用多场景，元数据无法精准定位。
> **2026-12-04 八点拍板**：① ai 段整体删除不留残余；② 选型定 A（宁缺毋滥，做不到不臆想）；③ sample.webp 读取优先级（dev 全取版本目录；build 时 custom 取版本目录、system 优先 `<userData>/edm-samples/` 回退版本目录）；④ 模板是空壳、webp 无参考意义，只有片段做视觉比对；⑤ 权威划分：**效果图 = 品牌/片段选择/数据填充对应关系的权威，Excel = 文案内容权威**；⑥ D1 混合存储；⑦ D2 免确认；⑧ D3 renderer canvas 拼图、D4 复用 ComposeEditor。

### 9.0 需求清单

| # | 需求（狼哥原话归纳） | 对应现状 | 方案落点 |
|---|---|---|---|
| 1 | 每个模板/片段版本右键「生成示例截图」存 `sample.webp`；导入第一步后，品牌/片段靠效果图与 sample 图比对决策 | `aiRefine()` 把 ai 段喂给 LLM（useImportWizard.ts:392-454），效果差 | §9.2 截图基建 + §9.3 视觉选片 |
| 2 | 第二步选中卡片右上角加对钩徽章 | `.pick-card.picked` 仅变边框色（ImportPage.vue:544） | §9.3 |
| 3 | 第三步改邮件组装式插槽块：header 放页头、footer 放页尾、其余进 body | 第三步是平铺表格分组（模板一组+每片段一组） | §9.4 |
| 4 | 数据推导：Excel 数据优先逐字段对号入座，Excel 缺失的用效果图 OCR 补 | `buildMapping()` 已是此口径，保留 | §9.5 |
| 5 | 回填：页头/页尾直接带示例数据（固定不变）；片段按 Excel→默认→空 | 现状所有片段统一走 Excel 匹配，页头页尾无特殊通道 | §9.5 |

### 9.1 选片方案选型（定稿）

| 方案 | 思路 | 结论 |
|---|---|---|
| **A. sample.webp 视觉比对** | 每片段版本右键生成示例截图，多模态 LLM 拿效果图与各 sample 图比对选片 | ✅ **定稿采用**。视觉真相源、所见即所选；「一个片段适用多场景」不再是问题——比对的是渲染结果不是语义标签 |
| B. ai 元数据继续优化 | 半自动生成/校准 ai 段 | ❌ 淘汰。且按拍板① **ai 段从资产中整体删除**（不留「不再消费但还躺着」的残余） |
| C. 本地视觉指纹（pHash 等） | 效果图切块 vs sample 指纹 | ❌ 整页效果图切块是难题、近似版式区分差，不做 |
| D. DOM/结构指纹 | 渲染 HTML 结构比对 | ❌ 效果图没有 DOM，不可行 |
| E. 纯手动选择 | 只排序不自动选 | ❌ 体验倒退 |
| F. 本地语义推荐兜底 | 无模型时自动选中 | ❌ **一并砍掉（宁缺毋滥）**：本地语义匹配就是实锤「全是错的」的那套，AI 做不到时宁可不自动选、交人工，不臆想 |

**「宁缺毋滥」细则（拍板②落地）**：
- 视觉比对只输出**有把握**的片段；效果图里模型认不出的块输出 `MISSING:<块描述>` 占位，第二步给出提示、由人工在候选卡片手动勾选，**绝不猜一个相近片段凑数**。
- 片段排序仅供人工参考；无模型 / AI 调用失败 → **不自动选中任何片段**（模板仍可按品牌带出默认版本），toast 说明「视觉比对不可用，请手动选择」。
- 本地语义推荐（import-recommend）退役：不再消费 ai 段、不再自动选中；保留为**候选排序参考**（族 code/标签/Excel 关键词命中的排前），推荐分数仅用于卡片展示顺序。

### 9.2 P0 · ai 段删除 + slot/order 顶层化（先于一切）

ai 段（intent/blocks/scenes/slot/orderHint/imageRoles/textRoles/keywords）整体删除；其中 **`slot` 与 `orderHint` 是结构事实**（一个片段固定放哪个插槽、同插槽内的先后），不是语义猜测——提升为版本 meta 顶层字段继续存在：

```yaml
# 片段版本 meta.yaml（顶层，与 fields 平级）
slot: body        # header / body / footer，缺省 body
order: 20         # 同插槽内排序权重，缺省 100（原 orderHint 改名）
```

| 改造点 | 内容 |
|---|---|
| 资产清理 | 脚本扫 42 份 meta.yaml：删整个 `ai:` 段；片段版本若有 `ai.slot`/`ai.orderHint` 平移为顶层 `slot`/`order`；模板版本只删不迁（模板无插槽归属需求）。dry-run 出 diff → 确认 → 写入 |
| `useImportWizard.ts` | `aiOfVersion()`/`orderOf()`/`fragTags()`/`pickFragmentByBlock()`/`autoSelect()` 的 ai 消费全部改读顶层 `slot`/`order`；模板 ai.blocks 信号删除（模板组成不再驱动片段推导，见 §9.3） |
| `ImportPage.vue` | `fragmentOptionLabel` 与 bindings 构造处的 `meta['ai']` 读取改顶层字段 |
| `import-recommend.ts` | ai 段打分逻辑删除，排序信号收窄为族 code/tags/关键词命中（仅排序参考） |
| `import-skeleton.ts` | 骨架 meta 模板删 `ai:`，改输出顶层 `slot`/`order` |
| 单测 | `import-recommend.test`/`import-replay.test`（回放画像不再含 ai）/`edm-assets.test`/`meta-schema` 相关断言同步 |

### 9.3 P1 · sample.webp 截图基建

**生成链路**（右键菜单 → `edm:genSampleShot` action）：

1. **单渲 HTML**：`resolveEntitySample()`（版本 sample.yaml，含 system 覆盖层）+ 版本 njk → 复用 `render.ts` + `css-resolve.ts` 单渲链路（与「单渲预览」同一真相源，保证 sample 图 = sample.yaml 的真实渲染效果）。
2. **离屏截图**：主进程 `BrowserWindow({ show: false })` 加载 HTML（`localres://` 或 data: URL，邮件宽 680px 视口）→ `executeJavaScript` 取 `scrollHeight` → `setContentSize` → `capturePage()`。
3. **编码落盘**：`toImage` 编码 webp → 写入位置见下方读取/写入规则。

**存储与读取优先级（拍板③ + ⑥，D1 混合）**：

| 场景 | 读取 | 写入（右键生成） |
|---|---|---|
| dev（`SSHK_DEV`） | 版本目录 `sample.webp` | 版本目录 |
| build · custom | 版本目录 | 版本目录 |
| build · system | **`<userData>/edm-samples/<brand>/<kind>/<family>/<ver>.webp` 优先，没有则回退版本目录（打包 assets 内只读副本）** | `<userData>/edm-samples/` 同相对路径 |

- 双查读取收口为一个工具函数（如 `core/sample-shot.ts` 的 `resolveSampleShot(root, userDataRoot, selector)`），生成与选片共用。
- **不做过期角标（拍板③）**：示例数据修改改的是数据不是结构，webp 承载结构、一般不过期；结构变了由用户主动右键重新生成。旧「mtime 对比角标」方案作废。

**右键菜单**：`context-menu-items.ts` 版本节点（template/fragment 版本，system+custom）加 `genSampleShot`「生成示例截图」项；生成中禁重复点击，完成 toast。
**二次确认（拍板⑦，D2）**：**免确认**——sample.webp 是可随时重生成的派生缓存，非用户创作数据，高频操作不弹框。

### 9.4 P2 · 视觉选片（只比片段）+ 卡片对钩

**拍板④⑤的两条权威边界**：
- **模板不做视觉比对**：模板是空壳、sample.webp 几乎空白无参考意义。模板选择 = 选中品牌后带出其默认模板族版本（现 `autoSelect` 的模板 Top1 逻辑收窄为「品牌默认」），卡片仍全量展示、用户随时手换；换模板不触发片段重推（模板不再有 ai.blocks 组成信号）。
- **分阶段权威边界（2026-12-04 用户定版，覆盖原「效果图单一最高权威」口径）**：第二步选片以效果图 + 候选版本示例图的**视觉比对为主判据**、字段骨架为强佐证、Excel 结构为辅助、族名/版本名仅参考（族级 aiHint 在认族时优先采纳，但不参与版本选择）；第三步回填以 **Excel 内容为主**、效果图 OCR 仅补 Excel 缺失，效果图同时用于结构对应与局部样式还原。两段 prompt 措辞均已按此口径统一，改动任一段须同步 `docs/02-architecture/EDM历史样本片段判据.md` §提示词全景与分工。

**推理链路（一次 LLM 调用，只出品牌 + 片段）**：

| 步骤 | 内容 |
|---|---|
| 输入·图 | ① 效果图（≤3 张，image_url）；② **片段 contact sheet**：所选品牌全部片段版本 sample 图 canvas 拼图，格内大号序号标注（拍板⑧，D3） |
| 输入·文 | 候选映射表 `N=族code/版本dir（origin）`；品牌清单（code/name）；Excel 表头与文件名作辅助线索 |
| 输出 | `{ "brand": "...", "fragments": ["N", ...按组装顺序], "missing": ["认不出的块描述", ...] }` |
| 把关 | 序号→真实版本映射（防编造）；认不出的块**不猜**，进 missing 交人工（宁缺毋滥） |
| 落地 | 复用 `applyAiChoice()`（只接受 catalog 内 id、AI 品牌等同手动选择）→ `ensureHeaderFooter()`（按顶层 `slot` 字段兜底补齐页头页尾）→ 按 `order` 排序 |

**降级（宁缺毋滥）**：未配模型 / 调用失败 → 不自动选中片段，卡片按本地排序参考展示、toast 引导人工勾选；「全部片段」手动勾选入口保留（现有 fragPathModel 不动）。

**卡片对钩**：`.pick-card.picked` 右上角绝对定位圆形徽章（`--el-color-primary` 底 + `Check` 图标，@element-plus/icons-vue），模板与片段卡片统一；现有主色边框保留。

**风险项（开工前先实测）**：Agnes 官方文档口径图片输入走**公网 URL**，向导是本地 dataURL 直喂——需先用 `agnes-3.0-flash` 实测 data URI 图片输入；若不支持，效果图需经切图上传目标转公网 URL 或加一步转存。Agnes 选型：`agnes-3.0-flash`（免费、图入、512K ctx），选片不够准再试付费 `agnes-3.0-pro`。

### 9.5 P3 · 第三步插槽块化（组装式字段确认）

**数据结构**：

- slot 清单 = 所选模板 njk `slot_*`（`core/slots.ts` 唯一真相源，catalog/`edm-seed` 已算好版本 slot 清单，直接带出）；无 slot 声明时回退 `header/body/footer` 三块。
- `selectedFragments` → 组装式 placement：`slot = 顶层 meta.slot || 'body'`、`order` 沿用页头→正文→页尾排序；片段行支持拖拽重排（`vue-draggable-plus`，同 ComposeEditor）与「→ slot」跨区移动。

**UI（对齐邮件组装「插槽块」样式；拍板⑧，D4 复用 ComposeEditor）**：

| 区 | 内容 |
|---|---|
| 插槽块 header | 页头片段行（备注名 + 片段标识 + 「片段数据」展开钮） |
| 插槽块 body | 正文片段行若干，可拖拽排序、删除；行内展开该片段字段面板 |
| 插槽块 footer | 页尾片段行 |
| 模板数据 | 独立折叠分组置顶 |
| 片段数据面板 | 现第三步按类型渲染的控件（select/image/image-list/textarea/repeater…）整体迁入行内展开面板，不再平铺表格 |

**复用方式**：`ComposeEditor.vue` 加「行内数据面板」模式 prop——插槽块视觉与邮件组装完全一致、拖拽/移动/删除逻辑零重写。

**生成链路不变**：确认后仍按 placement → bindings（slot/order/data）→ `mail:save` → `mail:generate`。

### 9.6 P4 · 数据推导与回填口径

**权威划分（拍板⑤定稿）**：**效果图 = 结构权威**（品牌、片段、字段与数据的对应关系、填充格式）；**Excel = 文案权威**（字段值取 Excel 原文，Excel 缺失才 OCR 效果图补文字）。

| 对象 | 填充顺序 | 来源标注 |
|---|---|---|
| **页头/页尾片段** | **sample.yaml 直填**（固定内容几乎不变，不走 Excel 匹配、不被 AI 覆盖） | `示例数据` |
| body 片段 + 模板字段 | ① Excel 同名/坐标匹配（`localMatch`）→ ② LLM 看效果图决定对应关系、值取 Excel（逐字段对号入座）→ ③ Excel 缺失项从效果图 OCR 补 → ④ 字段 `default` → ⑤ 留空待人工 | `Excel A1` / `效果图识别` / `字段默认值` / `待填` |

- `buildMapping()` 改造：分组时按 slot 区分——header/footer 组直接 `resolveEntitySample()` 填充即返回；LLM 映射仅覆盖 body 片段 + 模板组（省 token、也防 AI 乱改页头页尾固定文案）。
- 切图 URL 分配（`assignImages`）逻辑保留；image 字段仍从已上传切图挑选。

### 9.7 实施计划（v7 定稿，每批 `pnpm verify` 全绿即提交）

| 批次 | 内容 | 涉及 |
|---|---|---|
| **P0** | ai 段删除 + slot/order 顶层化：资产脚本（dry-run→确认→写入）+ 四处代码消费点 + 骨架模板 + 单测同步 | 42 份 meta.yaml、useImportWizard、ImportPage、import-recommend、import-skeleton、相关单测 |
| **P1** | sample 截图基建：`edm:genSampleShot` action（单渲+离屏截图+落盘）+ 右键菜单 + 双查读取工具 | main/ipc、context-menu-items、ContentManagePage |
| **P2** | 视觉选片（只比片段、宁缺毋滥、无本地自动选中）+ canvas contact sheet + 卡片对钩；开工前先实测 Agnes data URI 图入 | useImportWizard、ImportPage |
| **P3** | 第三步插槽块 UI：ComposeEditor 行内数据面板模式 + slot 清单带出 + bindings 口径对齐 | ComposeEditor、ImportPage |
| **P4** | 回填口径：header/footer sample.yaml 直填 + LLM 映射范围收窄到 body+模板 | useImportWizard |

### 9.8 决策记录（2026-12-04 全部拍板）

| # | 问题 | 结论 |
|---|---|---|
| D1 | sample.webp 存储位置 | **混合**：custom/dev 进版本目录；build·system 进 `<userData>/edm-samples/` 优先、版本目录回退 |
| D2 | 重新生成覆盖旧 sample 图要不要二次确认 | **免确认**（派生缓存可随时重生成） |
| D3 | contact sheet 拼图位置 | **renderer canvas** |
| D4 | 第三步插槽块实现方式 | **复用 ComposeEditor**（加行内数据面板模式） |
| 附 | ai 段去留 | **整体删除**；slot/orderHint 平移为顶层 `slot`/`order` |
| 附 | 本地语义推荐兜底 | **砍掉自动选中**，仅保留候选排序参考（宁缺毋滥） |
| 附 | 模板视觉比对 | **不做**（模板空壳无参考意义，只有片段比） |
