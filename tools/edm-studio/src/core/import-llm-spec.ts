/**
 * plans/15：导入向导第二层 LLM 回填的输入规格纯函数（2026-12-04 用户口径重做）。
 * - fieldSpecOf：字段清单带容器子结构（itemFields/columns）——模型据此把 repeater/table
 *   的文案拆分成逐行对象数组，而不是把整段文本塞进单个控件；
 * - groupExcelRows：Excel 单元格按行组织（保留坐标与超链接），模型按「行=一条记录」理解
 *   记录边界，链接地址（cell.l.Target）随行透出供按钮跳转类字段对号入座。
 * 纯函数无 DOM，主进程/渲染层均可引用。
 */
import type { FieldDef } from '@sshk/form-schema'
import type { ExcelCell, ExcelMerge } from './import-excel.js'

/** LLM 字段规格节点：容器字段带 itemFields/columns 子结构（嵌套 repeater 递归展开，2026-12-04 实锤：
 *  procell image-card 的 description 是嵌套 repeater[value]，只展开一层时模型看不到子键、按扁平示例填字符串，
 *  经清洗全丢 → 描述总是缺失。深度限制 3 层防 token 失控） */
export interface LlmFieldSpec {
  key: string
  label: string
  type: string
  required?: boolean
  placeholder?: string
  /** repeater/table 子字段（嵌套容器递归展开） */
  itemFields?: LlmFieldSpec[]
  columns?: LlmFieldSpec[]
  minRows?: number
  maxRows?: number
}

const MAX_SPEC_DEPTH = 3

/** 字段声明 → LLM 规格（section 分隔条剔除；容器字段递归展开子结构） */
export function fieldSpecOf(fields: FieldDef[], depth = 1): LlmFieldSpec[] {
  return fields
    .filter((f) => f.type !== 'section')
    .map((f) => ({
      key: f.key,
      label: f.label,
      type: f.type,
      required: f.required || undefined,
      placeholder: f.placeholder || undefined,
      itemFields: depth < MAX_SPEC_DEPTH && f.itemFields?.length
        ? fieldSpecOf(f.itemFields, depth + 1)
        : undefined,
      columns: depth < MAX_SPEC_DEPTH && f.columns?.length
        ? fieldSpecOf(f.columns.map((c) => ({ key: c.key, label: c.label, type: c.cellType ?? 'input' })), depth + 1)
        : undefined,
      minRows: f.minRows,
      maxRows: f.maxRows,
    }))
}

/**
 * 字段骨架文本（aiHint 动态判据用）：FieldDef[] → ["key(type)[sub,…]", …]，嵌套容器递归展开。
 * 真相源是版本 meta.fields，改字段名后选片/回填 prompt 自动跟随，无需改提示词代码或发版。
 */
export function fieldSkeletonText(fields: FieldDef[], depth = 1): string[] {
  return fields
    .filter((f) => f.key && f.type !== 'section')
    .map((f) => {
      const subDefs = f.itemFields?.length
        ? f.itemFields
        : f.columns?.length
          ? f.columns.map((c) => ({ key: c.key, label: c.label, type: c.cellType ?? 'input' }))
          : []
      if (depth < MAX_SPEC_DEPTH && subDefs.length) {
        return `${f.key}(${f.type})[${fieldSkeletonText(subDefs, depth + 1).join(',')}]`
      }
      return `${f.key}(${f.type})`
    })
}

/** 同族多版本骨架输入（族 code + 该族每个版本的骨架文本） */
export interface VersionSkeletonInput {
  family: string
  versions: { dir: string; skeleton: string[] }[]
}

/** 骨架条目 `key(type)[sub…]` → key 与 type（用于跨版本比对同名字段结构） */
function keyTypeOf(entry: string): { key: string; type: string } | null {
  const m = /^([^()[\]]+)\(([^)]+)\)/.exec(String(entry ?? ''))
  return m ? { key: m[1]!.trim(), type: m[2]!.trim() } : null
}

/**
 * 同族多版本字段骨架差异文本（2026-12-04 用户补充要求：族/版本命名可能不规范，
 * 判据要通用——靠示例图 + 字段结构，不靠名字；尤其注意「同族多版本」与「同名字段不同结构」）。
 *
 * - 单版本族：一行骨架；
 * - 多版本族：逐版本列出骨架，并显式标注「同名字段跨版本类型不同」（如 description 一处 input 字符串、
 *   一处 repeater 复合数组），提醒按本次 target 字段清单的实际类型回填，不可混用。
 * 供选片/回填两处 prompt 共用，纯函数无 DOM。
 */
export function versionSkeletonText(inputs: VersionSkeletonInput[]): string {
  const lines: string[] = []
  for (const fam of inputs) {
    const versions = fam.versions.filter((v) => v.skeleton.length)
    if (!versions.length) continue
    if (versions.length === 1) {
      lines.push(`族 ${fam.family}：字段骨架=[${versions[0]!.skeleton.join(', ')}]`)
      continue
    }
    lines.push(`族 ${fam.family} 共 ${versions.length} 个版本（版本名/族名可能不规范，务必按各自实际字段清单判断）：`)
    for (const v of versions) lines.push(`  · 版本 ${v.dir}：骨架=[${v.skeleton.join(', ')}]`)
    const byKey = new Map<string, { dir: string; type: string }[]>()
    for (const v of versions) {
      for (const entry of v.skeleton) {
        const kt = keyTypeOf(entry)
        if (!kt) continue
        const arr = byKey.get(kt.key) ?? []
        arr.push({ dir: v.dir, type: kt.type })
        byKey.set(kt.key, arr)
      }
    }
    for (const [key, list] of byKey) {
      if (new Set(list.map((x) => x.type)).size < 2) continue
      lines.push(`  ⚠️ 同名字段「${key}」跨版本结构不同：${list.map((x) => `${x.dir}=${x.type}`).join('、')}——按本次字段清单的实际类型回填（字符串/复合数组不可混用）`)
    }
  }
  return lines.join('\n')
}

/** Excel 按行组织的行节点（row 1 基，便于模型直接引用 A1 坐标） */
export interface ExcelRowSpec {
  row: number
  cells: { ref: string; value: string; link?: string; styles?: string }[]
}

/** 单元格按行分组（0 基 row → 1 基），截断 maxCells 个单元格防 token 失控 */
export function groupExcelRows(cells: ExcelCell[], maxCells = 500): ExcelRowSpec[] {
  const map = new Map<number, ExcelRowSpec>()
  let used = 0
  for (const c of cells) {
    if (used >= maxCells) break
    let r = map.get(c.row)
    if (!r) {
      r = { row: c.row + 1, cells: [] }
      map.set(c.row, r)
    }
    const cell: ExcelRowSpec['cells'][number] = { ref: c.ref, value: c.value }
    if (c.link) cell.link = c.link
    if (c.styles) cell.styles = c.styles
    r.cells.push(cell)
    used++
  }
  return [...map.values()].sort((a, b) => a.row - b.row)
}

const MERGE_COL_A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** 0 基列号 → A1 列字母（0→A, 25→Z, 26→AA）；与 import-excel 内部换算同口径 */
function mergeColLetter(col: number): string {
  let s = ''
  for (let n = col; n >= 0; n = Math.floor(n / 26) - 1) s = MERGE_COL_A[n % 26]! + s
  return s
}

/**
 * 合并单元格事实文本（2026-12-07「看 Excel」优化）：合并范围=视觉分组的骨架，
 * 区块标签横跨几列是「标签管着哪些内容」的关键归属证据（如 B3:E3 合并=「主旨栏」管整行）。
 * 输出形如 "B3:E3(跨2行3列，内容='主旨栏')" 的列表；内容取左上角格原文。
 * 上限 maxFacts 条防 token 失控；无合并返回空字符串。
 */
export function excelMergeFacts(merges: ExcelMerge[] | undefined, cells: ExcelCell[], maxFacts = 30): string {
  if (!merges?.length) return ''
  const valueByRef = new Map(cells.map((c) => [c.ref, c.value]))
  const lines: string[] = []
  for (const m of merges.slice(0, maxFacts)) {
    const endRef = `${mergeColLetter(m.col + m.colSpan - 1)}${m.row + m.rowSpan}`
    const span = m.rowSpan > 1 && m.colSpan > 1 ? `跨${m.rowSpan}行${m.colSpan}列` : m.rowSpan > 1 ? `跨${m.rowSpan}行` : `跨${m.colSpan}列`
    const v = valueByRef.get(m.ref)
    lines.push(`${m.ref}:${endRef}(${span}${v ? `，内容='${v.slice(0, 40).replace(/[\n\r]+/g, ' ')}'` : ''})`)
  }
  return lines.join('\n')
}

/** 数组类控件（值 = 数组）：与 form-schema ARRAY_TYPES 同口径 */
const ARRAY_FIELD_TYPES: ReadonlySet<string> = new Set(['repeater', 'table', 'image-list', 'select-multi', 'checkbox'])

/** JSON 字符串还原数组；单值包一层数组（仅限元素为字符串合法的控件） */
function toArray(v: unknown): unknown[] {
  if (Array.isArray(v)) return v
  if (typeof v === 'string' && v.trim()) {
    try {
      const p = JSON.parse(v) as unknown
      if (Array.isArray(p)) return p
    } catch { /* 非 JSON 串，按单值处理 */ }
  }
  return v == null || v === '' ? [] : [v]
}

/**
 * repeater/table 行对象规整：非对象元素尽量包装成行对象而非丢弃（2026-12-04 描述总是缺失实锤）：
 * - 嵌套 repeater（如 procell image-card 的 description[value]）被模型填成字符串 → toArray 得字符串数组，
 *   旧逻辑「行必须为对象」直接过滤成 [] → 描述全丢（结构性必丢，非随机）；
 * - 包装规则：子字段里存在唯一文本子键（优先 key='value'，否则唯一的 input/textarea 子键）时，
 *   字符串元素包装成 { <子键>: str }；无唯一文本子键的多字段 repeater 仍丢弃（无法可靠归属，宁缺毋滥）。
 */
function wrapScalarRows(arr: unknown[], subDefs: FieldDef[]): unknown[] {
  const textKeys = subDefs
    .filter((s) => s.key && ['input', 'textarea', 'richtext', 'url', 'number', 'date', 'color'].includes(s.type))
    .map((s) => s.key)
  const wrapKey = textKeys.includes('value') ? 'value' : textKeys.length === 1 ? textKeys[0]! : ''
  if (!wrapKey) return []
  return arr
    .filter((x) => x != null && typeof x === 'string' && x.trim())
    .map((s) => ({ [wrapKey]: s }))
}

/**
 * LLM 回填值按字段类型清洗（2026-12-04 实锤修复）：
 * - 数组类：repeater/table 的行必须是对象（itemFields/columns 的 key 组行），非对象行（如裸 URL 字符串）
 *   一律丢弃——字符串行进渲染器会取到 String.prototype 同名函数显示成 `function link() { [native code] }`；
 *   例外：子字段存在唯一文本子键时字符串行包装成对象（见 wrapScalarRows，嵌套描述 repeater 的救回通道）；
 *   全部行非法 → 返回 []（调用方按空值跳过写入，宁缺毋滥）；image-list/checkbox/select-multi 元素是字符串，合法保留；
 * - 标量：拒收对象/数组（防 [object Object]），返回 undefined 表示不可用。
 */
export function coerceFieldValueFor(f: FieldDef, v: unknown): unknown {
  if (ARRAY_FIELD_TYPES.has(f.type)) {
    const arr = toArray(v)
    if (f.type === 'repeater' || f.type === 'table') {
      const subDefs: FieldDef[] = f.type === 'table'
        ? (f.columns ?? []).map((c) => ({ key: c.key, label: c.label, type: c.cellType ?? 'input' }))
        : (f.itemFields ?? [])
      if (!subDefs.length) return arr.filter((x) => x != null && typeof x === 'object' && !Array.isArray(x))
      // 行对象优先；全是字符串等标量时尝试按唯一文本子键包装（嵌套描述 repeater 的救回通道）
      const objectRows = arr.filter((x) => x != null && typeof x === 'object' && !Array.isArray(x))
      const rows = objectRows.length ? objectRows : wrapScalarRows(arr, subDefs)
      return rows.map((raw) => {
        // label→key 容错（2026-12-04 image-card 空行实锤）：旧 prompt 示例用中文 label 当键，
        // 模型照抄输出 {"标题":…} 时表单按英文 key 取值全空。此处按 itemFields 的 label 映射回 key。
        const row: Record<string, unknown> = { ...(raw as Record<string, unknown>) }
        for (const sub of subDefs) {
          if (!sub.key || !sub.label || sub.label === sub.key || row[sub.key] !== undefined) continue
          if (row[sub.label] === undefined) continue
          row[sub.key] = row[sub.label]
          delete row[sub.label]
        }
        const out: Record<string, unknown> = { ...row }
        for (const sub of subDefs) {
          if (!sub.key || sub.type === 'section' || out[sub.key] === undefined) continue
          const cleaned = coerceFieldValueFor(sub, out[sub.key])
          if (cleaned === undefined) delete out[sub.key]
          else out[sub.key] = cleaned
        }
        return out
      }).filter((row) => Object.keys(row).length > 0) // 子键全被清洗掉的空行丢弃（宁缺毋滥）
    }
    return arr
  }
  if (v == null || typeof v === 'object') return undefined
  // 颜色字段：常见色名 → HEX，其余原样交给 validateModel 校验
  if (f.type === 'color') return normalizeFillColor(v)
  // 文本类字段（input/textarea/richtext）统一做 HTML 白名单清洗：
  // 能否带标签取决于模板是否 | safe 渲染，与控件类型无关（用户 21:47 口径）——
  // 无标签纯文本原样通过，有标签保留 strong/sup/sub/i/span color 等安全样式、剥危险内容。
  // url/date/number 等非文本字段不清洗（保持纯值语义，避免误伤 URL 里的 & 等）。
  if (f.type === 'input' || f.type === 'textarea' || f.type === 'richtext') return sanitizeRichTextHtml(v)
  return String(v)
}

/**
 * 图片类回填值硬校验（2026-12-04 用户反馈实锤）：切图清单里缺失某图（上传失败/未上传）时，
 * 模型会无视「值必须用清单里的 url 原文」约束，按其它 URL 的模式 + 切图文件名「编造」地址
 * （如剥掉 -hash（内容寻址段）的原名 URL `xxx/serum-01.png`），落库后 OSS 上对象不存在、预览必挂。
 * 递归清洗 image / image-list（含 repeater/table 行内图片子字段）：凡不在已上传切图 URL
 * 清单中的图片地址一律置空/剔除；非图片字段原样保留。allowed 为空时不清洗
 * （本次没有已上传切图，无从比对，避免误伤 Excel 里的真实图片 URL）。
 */
export interface ImageUrlSanitizeResult {
  value: unknown
  stripped: number
}

export function stripUnknownImageUrls(
  f: FieldDef,
  v: unknown,
  allowed: ReadonlySet<string>,
): ImageUrlSanitizeResult {
  if (!allowed.size) return { value: v, stripped: 0 }
  if (f.type === 'image') {
    const s = typeof v === 'string' ? v.trim() : ''
    if (s && !allowed.has(s)) return { value: '', stripped: 1 }
    return { value: v, stripped: 0 }
  }
  if (f.type === 'image-list') {
    const arr = Array.isArray(v) ? v : typeof v === 'string' && v.trim() ? [v] : []
    let stripped = 0
    const kept = arr.filter((x) => {
      const ok = typeof x === 'string' && allowed.has(x.trim())
      if (!ok) stripped++
      return ok
    })
    return { value: kept, stripped }
  }
  if (f.type === 'repeater' || f.type === 'table') {
    if (!Array.isArray(v)) return { value: v, stripped: 0 }
    const subDefs: FieldDef[] = f.type === 'table'
      ? (f.columns ?? []).map((c) => ({ key: c.key, label: c.label, type: c.cellType ?? 'input' }))
      : (f.itemFields ?? [])
    if (!subDefs.length) return { value: v, stripped: 0 }
    let stripped = 0
    const rows = v.map((row) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return row
      const out: Record<string, unknown> = { ...(row as Record<string, unknown>) }
      for (const sub of subDefs) {
        if (!sub.key || out[sub.key] === undefined) continue
        const r = stripUnknownImageUrls(sub, out[sub.key], allowed)
        stripped += r.stripped
        out[sub.key] = r.value
      }
      return out
    })
    return { value: rows, stripped }
  }
  return { value: v, stripped: 0 }
}

/**
 * 文本字段 HTML 样式回填清洗（2026-12-04 用户补充：效果图局部加粗/颜色/上下标要走 HTML 标签）。
 *
 * 背景：效果图里局部 `300+` 红色加粗、`®`/`™` 上标等样式，回填时用
 * `<strong>/<sup>/<sub>/<i>/<span style="color:…">` 包裹才能还原视觉。
 * 【用户口径 21:47】能否带 HTML 标签取决于该字段在模板里是否 `| safe` 渲染（承载富文本语义），
 * 与编辑器控件类型无关——input/textarea 里带 <strong>/<sup> 同样合法（如 summaryLists[].value
 * 是 textarea，但模板 {{ item.value | safe }}）。故所有文本类字段统一走此清洗，不按 type 区分：
 * 无标签的纯文本原样通过；有标签的按白名单保留安全样式、剥危险内容。
 * LLM 可能吐出 `<script>`、`onerror=`、`javascript:` 等危险内容或多余结构标签，
 * 直接落库渲染会带到邮件产物里。此处做白名单清洗：
 * - 允许的标签：strong/b/em/i/sup/sub/span/p/br/div（div/p 仅保留内联样式与文本）；
 * - 属性只保留 style，且 style 仅放行 color/background-color/font-size/font-weight/font-style/
 *   text-decoration/vertical-align，其余（position/url/expression 等）剥离；
 * - 兜底：整段没有允许的 HTML 时原样返回纯文本（不做无谓转义，避免把 &reg; 之类实体弄坏）。
 * 纯字符串函数无 DOM，主/渲染层均可引用。
 */
const RICH_ALLOWED_TAGS: ReadonlySet<string> = new Set([
  'strong', 'b', 'em', 'i', 'sup', 'sub', 'span', 'p', 'br', 'div', 'u', 's', 'small', 'font',
])
const RICH_STYLE_PROPS: readonly string[] = [
  'color', 'background-color', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'vertical-align',
]
const RICH_DANGEROUS = /<\s*\/?\s*(script|style|iframe|object|embed|link|meta|form|input|img|svg|math|template)\b[^>]*>/gi
const RICH_TAG = /<\s*(\/?)\s*([a-z][a-z0-9]*)\b([^>]*)>/gi

/** 清洗 style 属性：只留白名单 CSS 属性，拒 absolute/url()/expression 等危险值 */
function cleanInlineStyle(style: string): string {
  const out: string[] = []
  for (const decl of style.split(';')) {
    const i = decl.indexOf(':')
    if (i < 0) continue
    const prop = decl.slice(0, i).trim().toLowerCase()
    const val = decl.slice(i + 1).trim()
    if (!RICH_STYLE_PROPS.includes(prop) || !val) continue
    if (/url\s*\(|expression\s*\(|javascript:|@import|[<>]/.test(val)) continue
    out.push(`${prop}: ${val}`)
  }
  return out.join('; ')
}

/** 清洗 HTML 标签：白名单标签 + style 白名单属性，危险标签整段丢弃（保留其内部文本） */
export function sanitizeRichTextHtml(input: unknown): string {
  const s = typeof input === 'string' ? input : ''
  if (!s) return ''
  // 先去危险标签（含其内部脚本体的场景：script/style 成对剥离）
  let out = s.replace(/<\s*(script|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
  out = out.replace(RICH_DANGEROUS, '')
  out = out.replace(RICH_TAG, (_m, slash: string, tag: string, attrs: string) => {
    const name = tag.toLowerCase()
    if (!RICH_ALLOWED_TAGS.has(name)) return '' // 非白名单标签丢弃，其内部文本自然保留
    if (name === 'br') return '<br>'
    if (slash) return `</${name}>`
    const sm = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs)
    const cleaned = sm ? cleanInlineStyle(sm[1] ?? sm[2] ?? sm[3] ?? '') : ''
    return cleaned ? `<${name} style="${cleaned}">` : `<${name}>`
  })
  return out
}

/**
 * 颜色字段回填规范化（2026-12-04 用户补充：词云颜色靠效果图识别）：
 * LLM 识别效果图颜色常输出「red / 红色 / rgb(207,19,34) / #CF131F」等多种形态，
 * 而字段校验只认 HEX/RGB(A)/HSL(A)/transparent（见 form-schema isValidCssColor）。
 * 此处把常见英文色名与「红色」等中文色名映射为 HEX，其余原样返回交给字段校验兜底，
 * 非法值不会污染表单（validateGroups 会拦）。纯函数无 DOM。
 */
const NAMED_COLORS: Readonly<Record<string, string>> = {
  red: '#FF0000', green: '#008000', blue: '#0000FF', black: '#000000', white: '#FFFFFF',
  yellow: '#FFFF00', orange: '#FFA500', purple: '#800080', pink: '#FFC0CB', gray: '#808080', grey: '#808080',
  teal: '#008080', cyan: '#00FFFF', magenta: '#FF00FF', gold: '#FFD700', silver: '#C0C0C0', maroon: '#800000',
  '红色': '#FF0000', '绿色': '#008000', '蓝色': '#0000FF', '黑色': '#000000', '白色': '#FFFFFF',
  '黄色': '#FFFF00', '橙色': '#FFA500', '紫色': '#800080', '灰色': '#808080', '青色': '#00FFFF',
}

/** 颜色值规范化：trim + 常见色名转 HEX；已是 CSS 颜色（HEX/rgb/hsl/transparent）原样返回 */
export function normalizeFillColor(input: unknown): string {
  const s = typeof input === 'string' ? input.trim() : ''
  if (!s) return ''
  const mapped = NAMED_COLORS[s.toLowerCase()] ?? NAMED_COLORS[s]
  if (mapped) return mapped
  return s
}

/**
 * strict 渲染兜底（2026-12-04 生成失败实锤）：按字段声明补齐 data 中缺失/为 null 的 key。
 * 表单交互天然为每个字段写入值（哪怕空串）；导入向导数据经 LLM 只写有内容的字段，
 * 未填字段没有 key —— strict 模板输出 `{{ subject }}`（模板第 21 行标题）即抛
 * "attempted to output null or undefined value"。数组类补 []，标量补 ''。
 * fields 宽松结构（主进程 repo 的 unknown[] 与 form-schema FieldDef 均可传入）。
 */
export function fillDeclaredFields(
  fields: readonly unknown[] | undefined,
  data: Record<string, unknown>,
): Record<string, unknown> {
  const out = { ...data }
  for (const raw of fields ?? []) {
    if (!raw || typeof raw !== 'object') continue
    const f = raw as { key?: unknown; type?: unknown }
    if (typeof f.key !== 'string' || !f.key || f.type === 'section') continue
    const v = out[f.key]
    if (v !== undefined && v !== null) continue
    out[f.key] = ARRAY_FIELD_TYPES.has(String(f.type ?? '')) ? [] : ''
  }
  return out
}
