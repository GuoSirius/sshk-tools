/**
 * 片段族「AI 识别提示」（aiHint）——2026-12-04 用户拍板方案 C 的动态判据层。
 *
 * 背景：选片/回填 prompt 的判据此前硬编码在 fragment-signatures.ts（8 个内置族），
 * 新增片段或改字段名必须改代码+发版；他人安装后自建片段更无法识别。
 *
 * 本模块让判据「随片段库走」：
 * - 族 meta.yaml 可选写 aiHint（锚点/Excel 标签/易混排除/通用拆分/样式细则，选片+回填均用）；
 * - 版本 meta.yaml 可选写 aiHint（该版本特有的拆分/样式细则，仅参与回填、不参与选片）；
 * - 字段骨架从版本 meta.fields 动态提取（改字段名自动跟随，零改码）；
 * - 内置 8 族硬编码判据**永远作为基线保留**，aiHint 只做追加/增强，不替换不删减——
 *   准确率只升不降（用户红线）；没写 aiHint 的族行为与改动前完全一致。
 *
 * 纯函数无 DOM，主/渲染层均可引用。
 */
import { FRAGMENT_SIGNATURES, type FragmentSignature } from './fragment-signatures.js'

/** 族/版本 meta.yaml 里的 aiHint 段（全部可选；族级=通用判据，版本级=该版本特有回填细则） */
export interface AiHint {
  /** 族的精准说明（替换签名里的默认展示名，让模型一眼认出） */
  name?: string
  /** 视觉/文案锚点：效果图或成品 HTML 里可逐字核对的具体内容 */
  anchors?: string[]
  /** Excel 素材清单里指示本区块的标签（正则源码，大小写不敏感；与内置标签并存） */
  excelLabel?: string
  /** 易混排除：什么情况不要选本族（与内置排除并存） */
  avoid?: string
  /** 字段骨架驱动的拆分细则：复合字段按什么拆、拆成什么（追加到内置细则后） */
  splitRules?: string[]
  /** 样式还原细则（2026-12-04 用户补充）：族特定的颜色/富文本语义——
   *  如「wordCloudLists 每行 text 的颜色取效果图该词的字色」「abstractInformation 里 300+ 红色加粗、
   *  ®/™ 用 <sup>」等通用规则讲不清的对应关系。只写本族特有的，通用 HTML/颜色规则已内置在公用 prompt。 */
  styleRules?: string[]
}

/** 从 meta 原始值解析 aiHint：宽松防御，非对象/字段类型不对一律忽略，绝不让坏数据进 prompt */
export function parseAiHint(raw: unknown): AiHint | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const out: AiHint = {}
  if (typeof r['name'] === 'string' && r['name'].trim()) out.name = r['name'].trim()
  const anchors = toStringArray(r['anchors'])
  if (anchors.length) out.anchors = anchors
  if (typeof r['excelLabel'] === 'string' && r['excelLabel'].trim()) out.excelLabel = r['excelLabel'].trim()
  if (typeof r['avoid'] === 'string' && r['avoid'].trim()) out.avoid = r['avoid'].trim()
  const splitRules = toStringArray(r['splitRules'])
  if (splitRules.length) out.splitRules = splitRules
  const styleRules = toStringArray(r['styleRules'])
  if (styleRules.length) out.styleRules = styleRules
  return Object.keys(out).length ? out : null
}

function toStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v.filter((x): x is string => typeof x === 'string' && Boolean(x.trim())).map((x) => x.trim())
}

/** 一个候选族的动态判据输入 */
export interface FragmentHintCandidate {
  /** 族 code（与内置签名 family 对齐） */
  family: string
  /** 族 meta.name（无内置签名且无 aiHint.name 时的兜底展示名） */
  name: string
  /** 字段骨架（来自版本 meta.fields，形如 "key(type)[subKey,…]"）；改字段名后自动跟随 */
  skeleton: string[]
  /** 族 meta.aiHint */
  aiHint: AiHint | null
}

function keysOfSkeleton(skeleton: string[]): string[] {
  const out: string[] = []
  for (const s of skeleton ?? []) {
    const key = (String(s ?? '').split('(').shift() ?? '').trim()
    if (key && !out.includes(key)) out.push(key)
  }
  return out
}

function dedupe(list: string[]): string[] {
  return [...new Set(list.filter(Boolean))]
}

function joinAvoid(base: string | undefined, extra: string | undefined): string {
  if (!base) return extra ?? ''
  if (!extra) return base
  return base.includes(extra) ? base : `${base}；${extra}`
}

function joinLabel(base: string | undefined, extra: string | undefined): string {
  if (!base) return extra ?? ''
  if (!extra) return base
  return base.includes(extra) ? base : `${base}|${extra}`
}

/**
 * 合并「内置基线 + aiHint + 动态字段骨架」为最终判据列表。
 * 准确度红线：内置基线 anchors/avoid/excelLabel 一律保留，aiHint 只追加；
 * 字段骨架以运行时真实 fields 为准（meta.fields 是真相源），无动态字段才回落内置基线。
 * 候选里没出现的族不输出——选片候选面只给当前品牌实际存在的族。
 */
export function resolveSignatures(candidates: FragmentHintCandidate[]): FragmentSignature[] {
  const out: FragmentSignature[] = []
  for (const c of candidates) {
    if (!c.family) continue
    const base = FRAGMENT_SIGNATURES.find((s) => s.family === c.family)
    const hint = c.aiHint
    const dynamicKeys = keysOfSkeleton(c.skeleton)
    out.push({
      family: c.family,
      name: hint?.name || base?.name || c.name || c.family,
      fields: dynamicKeys.length ? dynamicKeys : (base?.fields ?? []),
      anchors: dedupe([...(base?.anchors ?? []), ...(hint?.anchors ?? [])]),
      excelLabel: joinLabel(base?.excelLabel, hint?.excelLabel),
      avoid: joinAvoid(base?.avoid, hint?.avoid),
    })
  }
  return out
}

/** 收集 aiHint 的拆分细则（供 fieldSplitRules 追加；标族名便于模型对号入座） */
export function extraSplitRules(candidates: FragmentHintCandidate[]): string[] {
  const out: string[] = []
  for (const c of candidates) {
    for (const rule of c.aiHint?.splitRules ?? []) {
      if (rule) out.push(`${c.family}：${rule}`)
    }
  }
  return dedupe(out)
}

/** 收集 aiHint 的样式还原细则（供回填 prompt 追加；标族名便于模型对号入座） */
export function extraStyleRules(candidates: FragmentHintCandidate[]): string[] {
  const out: string[] = []
  for (const c of candidates) {
    for (const rule of c.aiHint?.styleRules ?? []) {
      if (rule) out.push(`${c.family}：${rule}`)
    }
  }
  return dedupe(out)
}

/**
 * 给使用者的「生成 aiHint」提示词模板（界面一键复制 + 文档附录同源）。
 * 使用者贴入：①片段效果图/示例截图 ②版本 meta.fields 字段清单 ③该族 Excel 素材片段，
 * LLM 输出严格 YAML（只输出 aiHint 段），粘回族/版本 meta.yaml 的 aiHint 即可生效：
 * 族级用于选片+通用回填，版本级只写该版本特有拆分/样式细则（仅回填）。
 */
export const AI_HINT_GEN_PROMPT = `你是 EDM 片段库的「AI 识别判据」编写助手。我会给你三份材料：①该片段的效果图或示例截图；②该片段版本 meta.yaml 的 fields 字段清单；③历史 Excel 里属于这个区块的素材片段。请生成一段标准、高质量的 aiHint，让 AI 在「看效果图选片段」和「按 Excel 回填字段」时能准确认出这个片段、并正确拆分它的字段。

严格要求：
1. 只输出一段 YAML（aiHint 的内容，不要包在 \`\`\` 里、不要加任何解释文字），形如：
name: <一句精准说明：这个片段长什么样、由哪些区块组成、字段骨架是什么>
anchors:
  - <效果图或成品 HTML 里能逐字核对的具体文案/视觉锚点，3~6 条>
excelLabel: <正则源码，能命中 Excel 素材清单里指示本区块的制作标签，多个用 | 连接；不要写区块正文>
avoid: <易混排除：什么情况不要选本族、那应该归给哪个族；1 句>
splitRules:
  - <复合字段（repeater/table/image-list）按什么拆、拆成几行、行内子键怎么取；每类复合字段一条>
styleRules:
  - <仅当本族有颜色字段或富文本局部样式时写：哪个 color 字段取效果图哪部分的字色/底色、richtext 里哪些词要加粗/上标/改色；没有则整段省略>
2. 【字段骨架来自 fields，不要写进 aiHint】不要输出 fields 或任何字段名清单——字段名以我给的 fields 为准，运行时自动读取，避免改名后提示词过时。splitRules 里可引用具体字段名说明怎么拆。
3. anchors 必须能在效果图上逐条指认，不要用「好看的横幅」这类空话；Excel 正文里的词句（会随文案变化）不要当锚点，只有栏目标题/按钮文字/固定结构词才算。
4. excelLabel 只匹配「制作标签/区块边界」（如「banner 加链接」「Related Reading」「主旨栏」「EMD 尾部」），不要把正文文案写成正则；正则要能容忍空格与大小写。
5. avoid 要写清与最容易混淆的那个族的结构差异（有/没有封面图、IF、DOI、产品列表、多张并排卡片等），不要只说「注意区分」。
6. splitRules 每行必须是对象且键=fields 里的英文 key；说明行数由效果图实际记录数决定、缺值给空字符串、图片用切图 URL、链接填到 url 类字段。
7. styleRules 只写本族特有的颜色/样式对应关系（如「词云 wordCloudLists 每行 color 取效果图该词字色」「abstractInformation 里数字加粗标红、®/™ 用 <sup> 上标」）；通用 HTML 标签规则已内置公用提示词，不要重复写；没有颜色/富文本样式的族整段省略。
8. 落点选择：族级 aiHint 写族共有的 anchors/excelLabel/avoid/通用 splitRules/styleRules（选片与回填都读）；版本级 aiHint 只写该版本特有的 splitRules/styleRules（如同族多版本同名字段结构不同），不要写 anchors/excelLabel/avoid——版本级不参与选片，留空则只沿用族级规则。
9. 全部内容用中文（字段名、按钮原文、锚点英文词句保留原文）。

材料：
【字段清单 fields】
<把版本 meta.yaml 的 fields 原样贴在这里>
【效果图/示例截图】
<贴图，或逐块描述：区块顺序、卡片数量与排布、按钮文案、配色与分割线>
【Excel 素材片段】
<贴属于这个区块的若干行/单元格，含说明文字与 URL>`
