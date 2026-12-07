/**
 * EDM 导入向导 · AI 选片提示词（2026-12-07 输入组合感知改造）：
 * 从 useImportWizard.ts aiRefine 抽出的纯提示词构建逻辑，prompt 需频繁迭代、独立成文件便于维护。
 *
 * 输入画像（2026-12-07 用户拍板）：有整体效果图时维持原有「视觉比对为主」判据（语义零变更）；
 * 无效果图时判据整体切换——Excel 全量结构 × 字段骨架 × aiHint 为主判据，示例拼图降为结构参考；
 * Excel 内嵌图（logo 横幅/内容素材）作为品牌识别与素材佐证，但禁止当区块效果图与拼图做布局比对
 * （用户实锤：素材原图是封面/figure/产品图局部，与整块示例拼图无可比性）。
 * 文件名一律不作判据（用户实锤：Excel/效果图/切图命名随机无规律）。
 */

export interface RefinePromptInput {
  /** 是否有整体效果图（已上传成功的） */
  hasEffect: boolean
  /** 是否附了 Excel 版面图（无效果图时的视觉佐证：表格版式渲染，合并单元格呈现区块分组） */
  layoutShot: boolean
  /** Excel 内嵌图片（按 sheet+行列排序后的位置元信息；图本身作为 content parts 附在 prompt 之后） */
  embeddedImages: { sheet: string; row: number; col: number }[]
  /** 是否有已解析的 Excel 单元格 */
  hasExcel: boolean
  /** 局部推导：品牌/模板已由用户选定锁定，模型只出片段 */
  fixedBrand: boolean
  /** 候选品牌名/code（fixedBrand 时也传，供 brandMismatch 提示） */
  brandName: string
  brandCode: string
  /** 拼图序号 → 候选 id 映射 */
  sheetNo: { n: number; id: string }[]
  /** 候选结构信息（slot/order） */
  candMeta: unknown
  /** 片段族结构签名文本（内置基线 + aiHint + 字段骨架） */
  signatureText: string
  /** 同族多版本字段骨架差异文本 */
  versionSkeletons: string
  /** Excel 结构线索文本（全量单元格） */
  excelHint: string
}

export function buildRefinePrompt(input: RefinePromptInput): string {
  const { hasEffect, fixedBrand, brandName, brandCode, sheetNo, candMeta, signatureText, versionSkeletons, excelHint } = input
  const embedded = input.embeddedImages
  const sheetLine = `拼图序号与候选片段的对应关系：${JSON.stringify(sheetNo)}；候选的结构信息（slot=插槽归属，order=同插槽排序）：${JSON.stringify(candMeta)}`
  const outLine = fixedBrand
    ? '只输出 JSON：{"fragments":["片段id", ...按组装顺序],"missing":["..."]}；不要输出 brand 字段（品牌已固定）'
    : '只输出 JSON：{"brand":"品牌code","fragments":["片段id", ...按组装顺序],"missing":["..."],"brandMismatch":"品牌不符时的观察，符合则空字符串"}'

  if (hasEffect) {
    // 有整体效果图：原有判据原样保留（视觉比对为主，质量红线不动）
    return [
      '你是 EDM 邮件组装助手。前 1~N 张附图是目标邮件的效果图（成品完整视觉稿），最后一张附图是「候选片段示例拼图」（每格左上角红字为序号）。',
      sheetLine,
      fixedBrand
        ? '任务：品牌与模板已由用户选定，不要改品牌；只从拼图中找出效果图里出现的每个区块对应的片段，按组装顺序（页头→正文→页尾）输出。'
        : `任务：看效果图认出品牌（logo/文案），并从拼图中找出效果图里出现的每个区块对应的片段，按组装顺序（页头→正文→页尾）输出。注意：拼图只来自候选品牌「${brandName}」（code=${brandCode}）——若效果图上的 logo/品牌文案明显不是这个品牌，把观察到的品牌特征写进 brandMismatch 字段提醒人工换品牌；仍能认区块就照常输出 fragments。`,
      '判据优先级（务必遵守，主辅不可颠倒）：① 主判据=效果图与候选示例图的视觉比对（谁长得像就选谁）；② 强佐证=字段结构骨架是否吻合（区块内有哪些控件、几行几列、同名字段是字符串还是复合数组），视觉与骨架要综合判断，不能只看轮廓；③ 辅助=Excel 结构线索（区块顺序/卡片数/列表结构/固定文案），不可仅凭 Excel 文案相似就选某个片段；④ 仅参考=族名/版本名与规范原型——命名往往不规范，绝不可望文生义，对不上但视觉与骨架吻合照样选。族级 aiHint（若有）是片段作者对本库的补充判据，在认族环节优先采纳，但不参与版本选择。',
      '比对方法（逐个候选仔细核对，不要只看整体轮廓）：对每个候选片段，与效果图中的区块逐项核对——',
      '① 内部结构：标题/正文的层级与排版、卡片数量与排布方式（几列几行）、列表行结构、图文方位（左图右文/上图下文）；',
      '② 视觉特征：按钮形状与文案、标签/徽章、边框圆角、配色、分割线；',
      '③ 文字内容特征：区块内出现的具体词句（如栏目标题、按钮文字）是否与效果图一致；',
      '④ 字段结构：对照下方「同族多版本字段骨架」与「片段族结构签名」，核对区块的字段构成——尤其同族有多个版本时，以示例图对应版本的骨架为准；同名字段在不同版本可能是字符串或复合数组，选错版本会导致后续回填错位。',
      `片段族结构签名（内置基线 + 片段库自定义 aiHint + 真实字段骨架，供参考的结构判据；族名不规范时以视觉与骨架为准）：\n${signatureText}`,
      `同族多版本字段骨架差异（选片要选到与示例图一致的具体版本，注意同名字段跨版本结构不同）：\n${versionSkeletons}`,
      '规范原型口径（CoDesign 6 类模板，仅作区块类型参考，候选库没有对应片段时不要硬选）：Banner 的标题/有效期/CTA 都印在图上；图文卡=图+标题+描述+CTA 同属一张卡；文献=封面+IF/DOI+被引用产品表格。命名或原型不完全一致时以示例图为准。',
      '判定标准：视觉与字段结构综合吻合才算匹配；轮廓或文案主题相似但结构明显对不上的不选；某族拿不准时对照该族 aiHint 的专属说明（若有）——aiHint 用于认族、且只参与认族；选哪个版本一律看拼图示例图与字段骨架。',
      '认不出的区块宁缺毋滥放进 missing（输出区块描述），绝不猜一个相近片段凑数；只能从候选 id 中选择，不得编造。',
      `Excel 结构分析（辅助佐证，非主判据）：\n${excelHint}`,
      outLine,
    ].join('\n')
  }

  // 无整体效果图：Excel 全量结构 × 字段骨架 × aiHint 为主判据（2026-12-07 输入组合感知）
  const layoutLine = input.layoutShot
    ? '第一张附图是「Excel 版面图」——素材清单按表格版式渲染（合并单元格已呈现）：合并范围=区块标签的管辖范围（如 B3:E3 合并的「主旨栏」管着 B 到 E 列），据此看清区块分组、区块顺序与内容排布。它是制作素材清单的版面，不是邮件效果图——禁止把它与拼图做邮件布局比对；表格里的文字仍以下方 Excel 结构数据原文为准（版面图只看结构，不读文案）。'
    : ''
  const embeddedLine = embedded.length
    ? `另附 ${embedded.length} 张 Excel 内嵌图片（按工作表+行列位置排序）：页首附近的横幅/logo 图是品牌识别的主要证据；封面图/文献结果图/产品图等内容素材原图不是邮件区块效果图——禁止把它们与拼图做布局比对，只能作内容类型佐证。`
    : ''
  const brandTask = fixedBrand
    ? '任务：品牌与模板已由用户选定，不要改品牌；按 Excel 结构与字段骨架判断每个区块对应的片段，按组装顺序（页头→正文→页尾）输出。'
    : embedded.length
      ? `任务：先从 Excel 内嵌图片（logo 横幅）与 Excel 全量文本线索认出品牌，再从拼图中找出 Excel 素材清单里每个区块对应的片段，按组装顺序（页头→正文→页尾）输出。注意：拼图只来自候选品牌「${brandName}」（code=${brandCode}）——若品牌证据明显不是这个品牌，把观察到的品牌特征写进 brandMismatch 字段提醒人工换品牌；仍能认区块就照常输出 fragments。`
      : `任务：从 Excel 全量文本线索（公司名/产品名/栏目文案）认出品牌，再从拼图中找出 Excel 素材清单里每个区块对应的片段，按组装顺序（页头→正文→页尾）输出。注意：拼图只来自候选品牌「${brandName}」（code=${brandCode}）——若品牌证据明显不是这个品牌，把观察到的品牌特征写进 brandMismatch 字段提醒人工换品牌；仍能认区块就照常输出 fragments。`
  return [
    '你是 EDM 邮件组装助手。本次没有整体效果图；最后一张附图是「候选片段示例拼图」（每格左上角红字为序号），只作片段结构形态参考，不做视觉比对。',
    layoutLine,
    embeddedLine,
    sheetLine,
    brandTask,
    '判据优先级（务必遵守）：① 主判据=Excel 结构分析与字段骨架、aiHint 锚点的综合匹配——素材清单的区块标签（制作说明/栏目标题）、区块顺序、列表行数、固定文案，与各候选的字段构成逐项核对；② 参考=候选示例拼图的结构形态（认族用，本次没有效果图）；③ 仅参考=族名/版本名与规范原型——命名往往不规范，绝不可望文生义。族级 aiHint（若有）是片段作者对本库的补充判据，认族环节优先采纳，但不参与版本选择。',
    '判定方法（逐个候选核对 Excel 结构与候选字段骨架）：',
    '① 区块边界：Excel 素材清单里的制作标签/说明行（如「主旨栏」「内容预览栏」「Cited Product」「Recommended for you」及「加链接」「原图见 sheetN」等制作说明）划出区块顺序，逐段对应候选片段；',
    '② 字段结构：列表类区块按 Excel 的行数与列数核对 repeater/table 行结构与子字段（几条记录/几个子键），同名字段跨版本类型不同时以候选骨架差异说明为准；',
    '③ 内容类型吻合：固定字段（如 Journal/DOI/Impact Factor/Keywords）指向文献类片段，产品名+货号（Cat. No.）指向产品类片段，按证据类型对号，不按主题相似凑数；',
    input.hasExcel
      ? '判定标准：Excel 证据充分（区块标签/结构/文案与某候选的字段构成吻合）即选；Excel 覆盖不到、结构拿不准的区块宁缺毋滥放进 missing（输出区块描述），绝不猜一个相近片段凑数；只能从候选 id 中选择，不得编造。'
      : '判定标准：本次没有可解析的 Excel 内容，证据不足时宁缺毋滥放进 missing（输出区块描述），绝不猜一个相近片段凑数；只能从候选 id 中选择，不得编造。',
    `片段族结构签名（内置基线 + 片段库自定义 aiHint + 真实字段骨架，认族与选版本的核心判据）：\n${signatureText}`,
    `同族多版本字段骨架差异（选片要选到具体版本，注意同名字段跨版本结构不同）：\n${versionSkeletons}`,
    `Excel 结构分析（无效果图时的主判据，全量内容）：\n${excelHint}`,
    outLine,
  ].filter(Boolean).join('\n')
}
