# EDM 历史样本片段判据（2026-12-04 逐项核对）

## 背景与范围

用户 2026-12-04 反馈：视觉选片把「文案多的 summary」识别成 literature、把 banner 的提示文案识别成 summary。按用户建议核对了 `D:\workspace\resource\EDM模板` 下 62 期历史 EDM 的 **Excel 文档 / 效果图 / 成品 HTML** 三件套。

**口径边界（用户 14:35 明确，2026-12-04 补充分阶段口径）**：这些 EDM 需求来自多个部门、不同人，每人 Excel 写法不同、命名不规范，且片段库只含最近几期、之前大多没入库。因此**历史 Excel 的标签/命名不作为硬判据**，只用于定位模型偏差的根因。判据的真相源是**当前片段库自身的字段骨架**（sample.yaml / meta fields）+ **效果图/示例图的视觉比对**——不依赖任何人的 Excel 写法，且随片段库补全自然演进。

**分阶段主辅（用户 20:48 / 21:41 定版，覆盖原「效果图单一最高权威」口径）**：
- **第二步选片**：效果图 + 候选版本示例图视觉为主，字段骨架（含同族多版本差异）为强佐证，Excel 结构分析仅辅助，族名/版本名仅参考。族级 aiHint 在认族时优先采纳，版本选择只由示例图承担。
- **第三步回填**：Excel 内容为主（文案/链接/数值/颜色与样式线索），效果图 OCR 仅补 Excel 缺失、并负责结构对应与局部样式还原；不得用 OCR 覆盖 Excel 已有值。
- 两段 prompt 措辞与本节同源，改动任一段须同步 §提示词全景与分工。核心目标始终是提高片段识别、数据拆分/解析/回填的正确率。

## 扫描结果（只读脚本统计）

| 项 | 结果 |
|---|---|
| 日期开头目录 | 62 期（59 期带 Excel，60 期带成品 HTML） |
| 片段族信号命中 | banner 30 期 / image-card 16 期 / literature 15 期 / new-arrivals 6 期 / webinar 3 期 / **summary 仅 1 期（20261203）** |
| 关键发现 | summary 是全新片段类型，历史样本几乎全是 literature → 模型按「经验先验」把文献类文案一律归 literature，是误判主因 |

## 四类易混片段的结构签名（硬判据）

| 片段族 | 字段骨架（片段库 sample.yaml，硬判据） | 效果图/成品锚点（辅助） | Excel 线索（仅参考，写法因人而异） |
|---|---|---|---|
| **banner** | 仅 `image` + `link`（**无文案字段**，文案印在图上） | 顶部通栏大图 + 图上大字 | `banner 文案：` 后的标题可用，但 `元素：` 是制作说明 |
| **summary** | `summaryLists`（value + children 要点层级）+ `buttonLink`/`buttonText` | 「A study published in … reveals …」导语 +「learn about:」+ 要点列表 + 单 CTA | 无专门标签，正文行可直接以 A study published 开头 |
| **literature** | `coverImage` + `journal`/`impactFactor`/`doi`/`publicationDate` + `literatureAbstract` + `literatureProductLists` + `detailImageLists` + `abstractButtonText` | 文献封面图 + IF/DOI/日期 + 被引用产品列表 + View More Publications | 标签写法因人而异，不依赖具体命名 |
| **image-card** | `title` + `lists[image,title,description,link,buttonText]` + `imageColumnWidth`/`listGap` | 「Related Reading & Research Tools」栏目标题 + 2~4 张并排卡片 | 卡片标题/按钮文字可作辅助，不依赖标签命名 |

**判定顺序（选片阶段，2026-12-04 分阶段口径）**：① 先看效果图与候选示例图的**视觉比对**（主判据）；② 再核对当前片段库该族的**字段骨架**（有无封面图/IF/DOI/产品列表、是单段导语还是多卡片、是否只有图+链接）——强佐证，骨架明显对不上且视觉也不像的不选；③ 文案主题与 Excel 写法只作最后参考。视觉与骨架综合判断，不再把骨架写成「唯一硬判据」、也不把视觉写成「唯一权威」——两者互为佐证。此顺序仅用于选片；回填阶段的权威是 Excel，见 §分阶段主辅。

**数据拆分/回填同理**：按字段骨架决定拆法——`summaryLists` 的 value/children 必须按「导语 + 要点」逐条拆成数组行，不能整段塞一个控件；`literatureProductLists` 按产品逐条建行；repeater 行必须是对象（key 按 itemFields），裸字符串行会让渲染取到 `String.prototype` 同名函数（此前 `function link() { [native code] }` 事故）。

## Excel 素材清单的通用读法（结构与位置规律，非具体命名）

以下是跨多部门样本都可能出现的**结构性**规律，用于引导模型读清单，不依赖任何具体标签写法：

- 行顺序 ≈ 成品区块顺序（抽样 4 期逐行与 HTML 锚点比对，高度一致）——可按位置推断区块归属；
- 「XX 加链接：」「按钮加链接：」这类说明文字是**制作说明**，本身不是邮件正文；
- 「banner 图（元素：…）banner 文案：…」同一格混写：`元素：…` 是给设计的素材清单（不填表单），`banner 文案：` 后的标题才计入 banner 区块（且印在图上，不写入表单）；
- 链接常以「说明文字 + URL」或另格 `https://` 出现，须对号入座到 url/按钮类字段，说明文字不填。

## CoDesign 规范原型（未来片段库的结构真相源，2026-12-04 逐页核对）

用户提供的规范稿 `https://codesign.qq.com/app/s/740487950990142`（密码 a2ni）共 6 类模板。这是**未来片段库的规范结构**，不代表当前候选库已实现全部类型；用于让模型按「区块结构」而非文案量识别效果图中每块内容，并指导复合字段的拆分方式。

| 规范模板 | 区块结构（自上而下） | 对应当前片段族 / 回填要点 |
|---|---|---|
| 活动 EDM | 促销 Banner（活动标题 + Valid until + CTA）→ 活动概述 → 产品分类 1~N（图 + 标题 + 描述 + CTA）→ Featured Products（图 + 产品名 + 货号 + 价格） | Banner 文案印图（不填字段）；产品分类卡 = image-card 的 `lists` 逐卡拆行；Featured Products 按产品逐行 |
| 文献 EDM | 文献封面 + 论文标题 / Publication Date / Journal / Impact Factor / DOI → Product Cited in This Literature 表格（Product Name / Cat. No.）→ Keywords → 详情图 | 对应 literature 的 `coverImage`/`journal`/`impactFactor`/`doi`/`literatureProductLists`/`detailImageLists`；产品表格按行拆对象 |
| Webinars EDM | 栏目标签 Webinar → 标题 → 日期时间 → View Webinar Details → 概述 → 「In this webinar, you will learn」要点 → Speaker（姓名/职位）→ Register Now → P.S. | 「概述 + learn 要点 + 单 CTA」与 summary 的 `summaryLists(value/children)` 同构；Speaker/时间是 webinar 专属（当前库未实现） |
| 产品上新 EDM | Banner（新品标题）→ Product Features（要点列表 + CTA）→ New Products（产品卡或 Product Name/Size 表格）→ Data Demonstration 图 | 要点列表按 bullet 逐条拆；产品表格按行拆；演示图归 image-list |
| 产品组合推广 EDM | Banner（推广主题 + 副标）→ 活动概述 → 产品分类 1~N（图 + 标题 + 描述 + Get More Details）→ Featured Products | 与活动 EDM 同骨架，CTA 文案不同；图片/标题/描述/链接属于同一张卡 |
| 册子推广 EDM | Banner（推广主题 + 副标 + Download now）→ 概述 → 分类标题 → 图文卡（图 + 标题 + 描述 + Download now） | **image-card 的规范形态**：每张卡 = 图 + 标题 + 描述 + 下载按钮，必须逐卡拆成一行对象 |

**关键约束**：规范里「Banner」的标题/有效期/按钮都印在 Banner 图上，当前 `banner` 片段只有 `image` + `link` 两个字段，这些文案**不写入表单**；「产品分类/图文卡」的图、标题、描述、按钮链接属于**同一张卡**，拆成 repeater 的一行对象，不能把标题塞进一个控件、链接塞进另一个控件而丢掉卡与卡的对应关系。

## 固化位置

- **内置基线判据**：`tools/edm-studio/src/core/fragment-signatures.ts`（`FRAGMENT_SIGNATURES` / `fragmentSignatureText()` / `excelLabelRules()` / `fieldSplitRules()` / `prototypeSectionText()`）+ 单测。8 个内置族精调判据**永远保留为基线**，只增不减。
- **动态判据层（方案 C）**：`tools/edm-studio/src/core/ai-hint.ts`（`parseAiHint` / `resolveSignatures` / `extraSplitRules` / `extraStyleRules` / `AI_HINT_GEN_PROMPT`）+ `import-llm-spec.ts` 的 `fieldSkeletonText()`。族 meta.yaml 的 `aiHint` + 版本 meta.fields 真实骨架合并进 prompt；
- **注入点**：`useImportWizard.ts` 选片 prompt 与回填 prompt 均改用 `collectHintCandidates()` → `resolveSignatures()` 动态判据（无 aiHint 族 = 内置基线，行为零变化）；
- **界面入口**：内容管理 → 片段族节点 → 元数据 →「AI 识别提示」（文本框 + 一键复制生成提示词 + YAML 实时校验），保存走族 `meta.yaml` 的 `aiHint` 段。

## 提示词全景与分工（2026-12-04 统一梳理，改动任一段须同步本节）

导入向导链路共有 **3 段 LLM 提示词 + 5 组注入文本 + 1 段生成提示词**，职责与权威边界如下——这张表是防脱节/防冲突的唯一对照表：

| # | 提示词 | 代码位置 | 阶段 | 主判据 | 辅助 | 明确不做 |
|---|---|---|---|---|---|---|
| 1 | 视觉选片 | `useImportWizard.ts:aiRefine()` text 数组 | 第二步 | 效果图 + 候选示例图视觉比对 | 字段骨架/版本骨架差异、Excel 结构、族级 aiHint（认族）、规范原型、族名 | 不按名字望文生义；不凭 Excel 文案选片段；不输出候选外 id |
| 2 | 数据回填 | `useImportWizard.ts:buildMappingInner()` prompt 数组 | 第三步 | Excel 单元格原文（文案/链接/数值）+ styles 线索 | 效果图 OCR（仅补缺）、族级 aiHint（认族/拆分/样式）、Excel 通用判读规则、规范原型 | 不用 OCR 覆盖 Excel 已有值；不编造 URL/数值；不按名字猜结构 |
| 3 | 生成 aiHint | `ai-hint.ts:AI_HINT_GEN_PROMPT` | 离线（内容管理复制） | 族内各版本共同结构特征 + 真实 fields | 效果图/Excel 素材 | 不写 fields 清单、不写版本级规则、不包 aiHint 外层键 |

**5 组注入文本**（两段 prompt 共用同一真相源，避免各写一套口径）：

| 文本函数 | 来源 | 用在哪段 | 作用与边界 |
|---|---|---|---|
| `fragmentSignatureText(resolveSignatures(...))` | 内置基线 + 族级 aiHint + 真实字段骨架 | ①② | 认族的结构签名；aiHint 只追加不替换，族名不规范时以视觉/骨架为准 |
| `collectVersionSkeletons()` / `versionSkeletonText()` | 各版本 meta.fields | ①② | 同族多版本骨架差异，⚠️ 标注同名字段跨版本类型不同；选版本看示例图，不靠文字规则 |
| `excelStructureHint()` | 本地已解析 Excel（sheet/表头/样例行） | ① | 辅助佐证（区块顺序/卡片数），非主判据 |
| `fieldSplitRules(extraSplitRules(...))` | 内置拆分细则 + 族级 aiHint.splitRules | ② | 复合字段怎么拆；行数看效果图实际记录数，不看 Excel 单元格数 |
| `prototypeSectionText()` / `excelLabelRules()` | CoDesign 6 类原型 / Excel 通用结构规律 | ② | 仅结构参考与素材清单判读；**不是具体命名硬判据**，各部门命名不规范 |

**防脱节规则（改 prompt 时逐条自检）**：
1. **主辅顺序**：①视觉为主、②Excel 为主——两段不可混用「唯一权威」措辞（已统一）；
2. **aiHint 职责**：族级唯一，只负责认族 + 拆分/样式，**不参与版本选择**（版本看示例图）；生成提示词第 7/8 条与此同源；
3. **骨架与视觉互为佐证**：不再写「骨架唯一硬判据」或「视觉唯一权威」，两者综合判断；
4. **命名不作判据**：族名/版本名/字段名/Excel 标签名都可能不规范，一律以视觉、字段结构、Excel 原文为准；
5. **输出契约一致**：生成提示词要求的字符串数组/不包外层键，与 `parseAiHint()` 解析器一致（解析器另有外层键解包与对象项降级兜底）；
6. **UI 提示同步**：`ImportPage.vue` 的 LabelHint/title 口径须与本表一致（第二步推荐、第三步取值口径）。

## 新增/修改片段是否需要改提示词？——不需要（方案 C）

判据的唯一真相源是**片段库自身**（族 `meta.aiHint` + 版本 `meta.fields`），随片段走、随安装分发：

| 场景 | 操作 | 提示词是否要改 |
|---|---|---|
| 新增片段族 | 建好族/版本（含 fields），可选填 aiHint | 否，自动进候选判据 |
| 改字段名/结构 | 改版本 `meta.fields` | 否，字段骨架运行时自动读取 |
| 修饰某族识别率 | 在族 meta.yaml 填/改 `aiHint` | 否，改片段自身即可 |
| 开发者发布内置族 | 同普通片段，aiHint 随 meta.yaml 打包 | 否 |

**准确度红线**：内置 8 族基线永不被 aiHint 覆盖——`resolveSignatures()` 把基线的 anchors/avoid/excelLabel 与 aiHint 追加合并（去重），aiHint 只做增强。没写 aiHint 的族输出与改动前逐字一致。

## 使用者操作 SOP：生成高质量 aiHint

1. 内容管理选中**片段族节点** → 元数据 →「AI 识别提示」→ 点「复制生成提示词」；
2. 把提示词贴给 AI（外部对话，如 WorkBuddy），并附上三样材料：
   - **字段清单**：内容管理 → 该族**最新版本**节点 → 元数据 →「数据」模式 → 复制 `meta.yaml` 的 `fields:` 段；多版本字段差异大时几个版本的都贴上并注明区别；
   - **效果图/示例截图**：图片直接拖进 AI 对话框上传（多版本每版本一张示例截图）；
   - **Excel 素材片段**：复制历史 Excel 里属于该区块的若干行（含「加链接：」说明行与 URL）；
3. AI 返回一段 YAML，原样粘回文本框（留空 = 沿用内置判据）；红字提示消失即合法，点「保存」写入族 `meta.yaml`（解析器对常见的 `aiHint:` 外层键、对象项写法已做容错转换，但按提示词规范格式输出最稳妥）；
4. 下次导入向导的选片/回填自动使用新判据。

**多版本口径（族级，2026-12-04 用户确认；22:07 复核后定版不再动摇）**：aiHint **只挂族、不挂版本**——族下所有版本共用一份，新建版本（无论同时建还是后续追加）**无需重填**；字段骨架运行时读取该族最新版本 `meta.fields`，字段变化自动跟随；仅当新版本引入新的复合字段拆分方式时才更新 `splitRules`。

**为什么版本级不设 aiHint（规避歧义与冲突）**：
1. **职责错位**：族 = 一种可识别的结构，aiHint 的 anchors/excelLabel/avoid 回答"这是什么、怎么认、怎么拆"，是族的问题；版本只是同一结构的实现变体，不该有独立判据。
2. **抢视觉判据的活**：版本选择在第二步由**拼图中各版本示例截图**承担（用户拍板），文字规则插手会让两套信号打架。
3. **多版本必然互相矛盾**：选片候选是族内全部版本，若每版本一份规则会同时进 prompt 互相冲突；两级并存时族级与版本级对同一字段给两套拆分/样式说明，模型无所适从。
4. **重复且易过时**：版本字段骨架本就在版本 `meta.fields` 运行时读取，aiHint 再描述一遍是重复劳动；版本级配置还要求每建版本重填，违背"新建版本无需重填"。

**逃生通道**：版本间视觉差异大到「看效果图分不清选哪个版本」时，首选**拆成两个族**（族 = 一种可识别的结构）；次选在族级 `anchors`/`avoid` 写清版本区分点。同名字段跨版本结构不同（字符串 vs 复合数组）由 `versionSkeletonText()` 逐版本列骨架并 ⚠️ 标注差异 + 当前版本真实字段清单解决，不需要版本级 aiHint。

生成提示词全文以界面「复制生成提示词」按钮复制的为准（与 `AI_HINT_GEN_PROMPT` 常量同源）：明确要求只输出 YAML、**不写 fields**（字段名以版本 fields 为准、运行时读取，避免改名后过时）、不包 `aiHint:` 外层键、数组项必须是字符串（写成 YAML 对象会被解析器丢弃）、name 只写 4~12 字短名（它进判据列表的「族 code（name）」展示位，不是长说明）、锚点必须效果图上可逐条指认、excelLabel 只匹配制作标签且不含 `^$`、avoid 写清与易混族的结构差异、splitRules 每项是**一行字符串**（开头用 fields 英文 key 点名复合字段）且行数由效果图决定、styleRules 不按控件类型限定（是否带 HTML 标签取决于模板渲染，input/textarea/richtext 都可能）。多版本时只生成**一份族级** aiHint——把各版本共同的结构特征写进 anchors/splitRules，版本间差异交给示例截图与字段骨架，不要为某个版本单独写规则；只写材料里能逐条核对的内容，少写比写错好。

**输出契约（2026-12-04 复核修正）**：提示词写法必须与 `parseAiHint()` 实际解析能力一致——早期版本曾要求「splitRules 每行必须是对象」（误把内置字段拆分细则的口径套到 YAML 格式上），而解析器只收字符串数组，导致生成结果被静默丢弃、校验却显示合法。现已修正，并给解析器加了两层兜底：包了 `aiHint:` 外层键时自动解包；数组里的 YAML 对象项降级转成 `key：value` 字符串。

**注意**：他人安装后自建的片段在自定义内容根（`userData/custom-edm`），meta.yaml 恒可写，aiHint 随片段走——不需要开发者改代码、发版、重装。新类型历史样本累积后补充「命中期数」统计，避免模型再次因先验偏差误判。
