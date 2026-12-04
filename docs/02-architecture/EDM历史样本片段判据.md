# EDM 历史样本片段判据（2026-12-04 逐项核对）

## 背景与范围

用户 2026-12-04 反馈：视觉选片把「文案多的 summary」识别成 literature、把 banner 的提示文案识别成 summary。按用户建议核对了 `D:\workspace\resource\EDM模板` 下 62 期历史 EDM 的 **Excel 文档 / 效果图 / 成品 HTML** 三件套。

**口径边界（用户 14:35 明确）**：这些 EDM 需求来自多个部门、不同人，每人 Excel 写法不同、命名不规范，且片段库只含最近几期、之前大多没入库。因此**历史 Excel 的标签/命名不作为硬判据**，只用于定位模型偏差的根因。判据的唯一真相源是**当前片段库自身的字段骨架**（sample.yaml / meta fields）——它不依赖任何人的 Excel 写法，且随片段库补全自然演进。核心目标是提高片段识别、数据拆分/解析/回填的正确率。

## 扫描结果（只读脚本统计，详见 `.tmp/edm-file-matrix.txt`）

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

**判定顺序（固定）**：① 先看当前片段库该族的**字段骨架**（有无封面图/IF/DOI/产品列表、是单段导语还是多卡片、是否只有图+链接）——这是唯一硬判据；② 再看效果图/成品里的视觉锚点；③ 文案主题与 Excel 写法只作最后参考。骨架对不上的一律不选，哪怕主题再像。

**数据拆分/回填同理**：按字段骨架决定拆法——`summaryLists` 的 value/children 必须按「导语 + 要点」逐条拆成数组行，不能整段塞一个控件；`literatureProductLists` 按产品逐条建行；repeater 行必须是对象（key 按 itemFields），裸字符串行会让渲染取到 `String.prototype` 同名函数（此前 `function link() { [native code] }` 事故）。

## Excel 素材清单的通用读法（结构与位置规律，非具体命名）

以下是跨多部门样本都可能出现的**结构性**规律，用于引导模型读清单，不依赖任何具体标签写法：

- 行顺序 ≈ 成品区块顺序（抽样 4 期逐行与 HTML 锚点比对，高度一致）——可按位置推断区块归属；
- 「XX 加链接：」「按钮加链接：」这类说明文字是**制作说明**，本身不是邮件正文；
- 「banner 图（元素：…）banner 文案：…」同一格混写：`元素：…` 是给设计的素材清单（不填表单），`banner 文案：` 后的标题才计入 banner 区块（且印在图上，不写入表单）；
- 链接常以「说明文字 + URL」或另格 `https://` 出现，须对号入座到 url/按钮类字段，说明文字不填。

## 固化位置

- 判据常量与 prompt 文本生成：`tools/edm-studio/src/core/fragment-signatures.ts`（`FRAGMENT_SIGNATURES` / `fragmentSignatureText()` / `excelLabelRules()`）+ 单测；
- 注入点：`useImportWizard.ts` 选片 prompt（新增④结构签名核对）与回填 prompt（Excel 判读规则 + 片段族签名）。

## 后续维护

新增片段族或字段改名时同步 `FRAGMENT_SIGNATURES`；新类型历史样本累积后补充「命中期数」统计，避免模型再次因先验偏差误判。
