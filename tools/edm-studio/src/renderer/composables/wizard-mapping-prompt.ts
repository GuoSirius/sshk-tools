/**
 * EDM 导入向导 · 字段映射 LLM 提示词（2026-12-05 第四轮 CodeReview · 大文件拆分）：
 * 从 useImportWizard.ts 抽出的纯提示词构建逻辑（约 50 行长模板）。prompt 需频繁迭代，
 * 独立成文件便于维护；useImportWizard 只负责取数 + 调 LLM + 后处理。
 *
 * 所有判读规则（①~⑧）与拆图/去编造约束原样搬迁，语义零变更。
 */
import {
  excelLabelRules, fieldSplitRules, fragmentSignatureText, prototypeSectionText,
} from '../../core/fragment-signatures'
import {
  extraSplitRules, resolveSignatures, type FragmentHintCandidate,
} from '../../core/ai-hint'

export interface MappingPromptInput {
  /** 模板 + 正文片段的字段规格（JSON 字符串，由 fieldSpecOf 生成） */
  fieldSpec: string
  /** 当前 Excel sheet 表头（空数组 = 无表头素材清单形态） */
  headers: string[]
  /** Excel 单元格行（由 groupExcelRows 生成，含 link/styles） */
  excelCells: string
  /** 字段骨架跨版本差异说明（由 collectVersionSkeletons 生成） */
  versionSkeletons: string
  /** 片段族样式细则（aiHint.styleRules） */
  styleRules: string[]
  /** 候选片段（含 aiHint + 字段骨架） */
  hintCandidates: FragmentHintCandidate[]
  /** 切图清单（name + url）；空 = 无切图 */
  cutItems: { name: string; url: string }[]
  /** 是否有整体效果图（2026-12-07 输入组合感知：无图时区块归属改走 Excel 区块标签+字段结构） */
  hasEffect: boolean
  /** 合并单元格事实（excelMergeFacts 文本；空 = 无合并） */
  mergeFacts: string
}

/** 构建字段映射的 system prompt（纯函数，无副作用） */
export function buildMappingPrompt(input: MappingPromptInput): string {
  const { headers, cutItems, hintCandidates, hasEffect } = input
  const styleRuleHint = input.styleRules.length
    ? `本库片段的样式还原细则（aiHint，最贴合本库，优先采纳）：\n${input.styleRules.join('\n')}`
    : ''
  const opening = hasEffect
    ? '你是 EDM 邮件内容填充助手。附图是目标邮件的效果图（成品完整视觉稿），主要用来确认布局与区块归属；文案内容一律以 Excel 为准。'
    : '你是 EDM 邮件内容填充助手。本次没有整体效果图：区块归属以 Excel 素材清单的区块标签/制作说明与各片段的字段结构为准；文案内容一律以 Excel 为准。'
  const priorityRule = hasEffect
    ? '② 取数优先级（2026-12-04 用户定版）：Excel 为主，效果图 OCR 为辅。文案、链接、数值一律优先取 Excel 单元格原文；只有 Excel 里确实没有、而效果图上清晰可读的内容，才用效果图 OCR 识别补齐。效果图仅作结构对应与缺漏兜底，不得用它覆盖 Excel 里已有的值。族名/版本名/字段名可能不规范，不要按名字猜结构，一律以本次「字段清单」的实际类型与层级为准。'
    : '② 取数优先级（无效果图场景）：Excel 是唯一文案来源，文案、链接、数值一律取 Excel 单元格原文；Excel 里没有的字段留空字符串，不得凭空编造。族名/版本名/字段名可能不规范，不要按名字猜结构，一律以本次「字段清单」的实际类型与层级为准。'
  const cutRule = hasEffect
    ? '⑤ 切图对号入座：切图清单（name=切图文件名，url=上传后地址）来自效果图切分。把每张切图与效果图对比，填到对应片段的 image/image-list 字段或 repeater 行内图片子字段，值必须用清单里的 url 原文；image-list 按效果图顺序组数组。清单里没有的切图（未上传或上传失败），对应图片字段一律留空字符串——绝不能按文件名、效果图猜测或仿造其它 URL 的模式编造图片地址（编造的地址在服务器上不存在，无法预览）。'
    : '⑤ 切图对号入座（无效果图场景）：切图清单（url=上传后地址）按 Excel 里图片说明行的顺序与内容描述对号（如「封面原图见sheet2」「产品图片原图见sheet2，前两个产品图长一样，注意鉴别图片标签中货号信息」——说明文字指明了每张图的归属与顺序，说明文字本身不填进任何字段；文件名随机无规律，不作判据）。把切图填到对应片段的 image/image-list 字段或 repeater 行内图片子字段，值必须用清单里的 url 原文；说明行与切图对应不上的图片字段一律留空字符串——绝不能按文件名猜测或仿造其它 URL 的模式编造图片地址（编造的地址在服务器上不存在，无法预览）。'
  return [
    opening,
    '任务：为「模板 + 每个正文片段」的表单字段填值。严格执行以下方法：',
    hasEffect
      ? '① 对号入座：先在效果图里认出每个片段对应的区块，再判断区块内每个控件对应哪部分内容（标题/段落/列表项/图片/链接按钮）；归属以字段清单的实际结构与 label/placeholder 为准。每个字段只填进 target 与它匹配的那一组；归属判断不清的字段一律留空字符串，宁缺毋滥，绝不把别区块的内容塞进来。'
      : '① 对号入座：按 Excel 素材清单的区块边界（制作标签/说明行，如「主旨栏」「Cited Product」「Recommended for you」及「加链接」「原图见sheetN」等）划出区块顺序，再判断每个区块内哪部分内容对应片段的哪个控件（标题/段落/列表项/图片/链接按钮）；归属以字段清单的实际结构与 label/placeholder 为准。每个字段只填进 target 与它匹配的那一组；归属判断不清的字段一律留空字符串，宁缺毋滥，绝不把别区块的内容塞进来。',
    priorityRule,
    `Excel 的真实形态（重要，务必按此理解）：${headers.length ? `首行是表头：${JSON.stringify(headers)}。` : '它没有表头，是一份「按效果图区块组织的制作素材清单」——每行是某个区块的素材说明：可能是图片描述、可能是文案、可能是链接说明；这类独立短语（如「EDM 头部」「EMD 尾部」「banner 图」等区块名/制作说明/格式标注）是给制作者看的边界标签和说明，不是邮件内容，绝不能填进任何字段。'}`,
    `Excel 素材清单的通用判读规则（结构性规律，非具体命名硬判据——各部门命名不规范，只用于理解制作说明与区块边界，不按标签名硬套片段）：\n${excelLabelRules()}`,
    `片段族结构签名（内置基线 + 片段库自定义 aiHint + 真实字段骨架，供识别区块归属参考；族名不规范时以字段结构与示例图为准，不按名字硬套）：\n${fragmentSignatureText(resolveSignatures(hintCandidates))}`,
    `同族多版本字段骨架差异（同名字段在不同版本可能是字符串或复合数组，务必按本次 target 字段清单的实际结构回填，不可混用）：\n${input.versionSkeletons}`,
    `字段骨架驱动的拆分细则（回填准确性约束；字段命名不规范时以本次字段清单实际类型为准，拿不准参考该族 aiHint 的拆分/样式细则——aiHint 用于认族与拆分，不参与版本选择）：\n${fieldSplitRules(extraSplitRules(hintCandidates))}`,
    `CoDesign 规范原型的区块结构（仅作结构参考，用于识别每块内容属于哪个片段/哪些字段属于同一张卡；候选库没有对应片段时不要硬套）：\n${prototypeSectionText()}`,
    '③ 列表类字段（type=repeater/table）必须逐项拆分新增：效果图里有几条记录（几篇文章/几个产品/几行数据），value 就输出几行对象；每行必须是对象且严格按 itemFields/columns 的 key 组键（缺的子键给空字符串），绝不能把整段文本、单个单元格或裸 URL 当作一行。',
    '⚠️ 行对象的键必须是字段清单里列出的 key（通常是英文，如 image/title/description/link/buttonText），绝对不能用中文 label（图片/标题/描述/链接）当键——用了中文键的值全部不会被表单识别，列表会显示为空行。例：itemFields 的 key 为 [image,title,description,link,buttonText] 时，一行 = {"image":"","title":"Free Energy Metabolism Guide","description":"Complete workflows…","link":"https://…","buttonText":"Download"}。若字段清单里某子键标注了 (repeater)（如 description(repeater)[value]），该子键的值是对象数组 [{"value":"段落"}] 而不是字符串；行内子键是否还有更深层结构，一律以字段清单的嵌套标注为准。',
    '④ 链接对号入座（三种形态都要识别）：单元格 link=该格超链接地址；value 里 http(s) 开头的纯 URL 文本；以及「说明文字+URL」混合格（如 "banner 加链接：https://…"、"左侧图片和 Download 按钮加链接：https://…"）——说明文字指明了链接的归属（哪个片段的哪个控件/按钮），要填的值只是其中的 URL，说明文字本身不要填进任何控件。把拆出的 URL 对应到 url 类字段或 repeater 行内的链接子字段（如「查看原文/报名/Download/Learn More」按钮的跳转地址）；同一 URL 被多个控件共用（如"左侧图片和 Download 按钮加链接"）时逐个字段都填上；不要把链接当普通文案填，也不要张冠李戴到别的行。',
    cutRule,
    hasEffect
      ? '⑥ 值与来源标注：值取 Excel 原文（source 填 Excel 坐标如 "Excel B3"，超链接格填 "Excel C4链接"）；Excel 缺失的字段才从效果图 OCR 识别文字内容（source 填 "效果图识别"）；切图回填的 source 填 "切图 文件名"；两者都没有则留空字符串。效果图中看不清或不带精确数值的字段（如百分比、像素、间距类），一律留空字符串——不许猜测编造数值。'
      : '⑥ 值与来源标注：值取 Excel 原文（source 填 Excel 坐标如 "Excel B3"，超链接格填 "Excel C4链接"）；本次没有效果图，Excel 缺失的字段一律留空字符串——不许猜测编造；切图回填的 source 填 "切图 文件名"。',
    hasEffect
      ? '⑦ 颜色字段（type=color，含 repeater 行内 color 子键）：文字色/底色/词云颜色以「效果图对应位置的实际字色/色块」为准——Excel 单元格若带 styles 线索（如 粗体+色#FF0000「300+」）则与效果图互为佐证，两者一致时直接采用；效果图清晰可辨但 Excel 无颜色信息时，从效果图识别填 HEX（如 #CF131F）或 rgb()；效果图与 Excel 都看不出颜色才留空。词云类字段每个词的颜色必须与效果图里该词的实际字色一一对应，绝不能整列填同一个颜色或按词名猜测。颜色值只用 HEX/rgb()/hsl()，不要写「红色」这类中文色名。'
      : '⑦ 颜色字段（type=color，含 repeater 行内 color 子键）：本次没有效果图，颜色只取 Excel 单元格 styles 线索（如 粗体+色#FF0000:「300+」中的 #FF0000）；无 styles 线索的颜色字段一律留空字符串——不许按词名或主题猜测颜色。颜色值只用 HEX/rgb()/hsl()，不要写「红色」这类中文色名。',
    '⑧ 局部文字样式还原（不限控件类型：input/textarea/richtext 里都可能带 HTML 标签，取决于该字段在模板里是否渲染 HTML）：硬性规则（最高优先级，与效果图无关）——凡文案里出现 ®/™/© 商标符号（Excel 里写字面符号或 &reg;/&trade;/&copy; 实体都算），该符号一律写成对应 HTML 实体并包上标、紧贴前面的词（如 Bio<sup>&reg;</sup>、cells<sup>&trade;</sup>），绝不允许输出裸符号/裸实体（不包 sup 的 ®、&reg;、™ 均算违规）；多次出现逐个处理，repeater 每行的文本同样遵守。其余局部样式按效果图/Excel styles 线索还原——加粗用 <strong>文字</strong>（或 <b>）、斜体用 <em>/<i>、序数等上标用 <sup>文字</sup>（如 1<sup>st</sup>）、下标用 <sub>文字</sub>、局部改色用 <span style="color: #CF131F">文字</span>；Excel 单元格 styles 线索里标了粗体/颜色的片段同样要还原。一段话里多处样式各自包裹，未加样式的正文保持纯文本；本条只管「样式怎么还原」，文案内容仍以 Excel 原文为主。只允许 strong/b/em/i/sup/sub/span/p/br/u/s 等标签与 color/font-size/font-weight 等内联样式，禁止 <script>/<img>/<a> 及事件属性。',
    styleRuleHint,
    `字段清单（target=template 是模板字段，其余为对应片段的字段；repeater/table 按 itemFields/columns 组对象）：${input.fieldSpec}`,
    headers.length ? `Excel 首行表头：${JSON.stringify(headers)}` : 'Excel 无表头（素材清单形态，见上文说明）',
    `Excel 单元格（按行组织，row 为 1 基行号，link=超链接地址，styles=该格富文本里的局部样式线索如「粗体+色#FF0000:'300+'」用于⑦⑧还原样式）：${input.excelCells}`,
    ...(input.mergeFacts ? [`合并单元格（合并范围=标签的管辖范围，如 B3:E3(跨3列，内容='主旨栏') 表示「主旨栏」这个标签管着 B 到 E 列；据此判断区块边界与内容归属）：${input.mergeFacts}`] : []),
    cutItems.length ? `切图清单（name=文件名，url=图片地址）：${JSON.stringify(cutItems)}` : '（本次没有已上传切图，图片字段留空）',
    '复合字段（type=repeater/table/image-list/checkbox/select-multi）的 value 必须输出 JSON 数组，其余字段输出字符串。',
    '只输出 JSON 数组，元素形如 {"target":"template 或 片段path","key":"...","value":"...","source":"..."}，必须覆盖上面列出的全部 target×key（无内容的字段 value 给空字符串）。',
  ].join('\n')
}
