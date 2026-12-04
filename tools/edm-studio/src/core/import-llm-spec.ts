/**
 * plans/15：导入向导第二层 LLM 回填的输入规格纯函数（2026-12-04 用户口径重做）。
 * - fieldSpecOf：字段清单带容器子结构（itemFields/columns）——模型据此把 repeater/table
 *   的文案拆分成逐行对象数组，而不是把整段文本塞进单个控件；
 * - groupExcelRows：Excel 单元格按行组织（保留坐标与超链接），模型按「行=一条记录」理解
 *   记录边界，链接地址（cell.l.Target）随行透出供按钮跳转类字段对号入座。
 * 纯函数无 DOM，主进程/渲染层均可引用。
 */
import type { FieldDef } from '@sshk/form-schema'
import type { ExcelCell } from './import-excel.js'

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
  cells: { ref: string; value: string; link?: string }[]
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
    r.cells.push(c.link ? { ref: c.ref, value: c.value, link: c.link } : { ref: c.ref, value: c.value })
    used++
  }
  return [...map.values()].sort((a, b) => a.row - b.row)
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
    .filter((s) => s.key && ['input', 'textarea', 'url', 'number', 'date', 'color'].includes(s.type))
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
  return String(v)
}

/**
 * 图片类回填值硬校验（2026-12-04 用户反馈实锤）：切图清单里缺失某图（上传失败/未上传）时，
 * 模型会无视「值必须用清单里的 url 原文」约束，按其它 URL 的模式 + 切图文件名「编造」地址
 * （如剥掉 -hash8 的原名 URL `xxx/serum-01.png`），落库后 OSS 上对象不存在、预览必挂。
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
