/**
 * plans/15 §六 P1-6：Excel 全单元格 + 坐标解析（纯函数，主进程读文件后喂进来）。
 * - 每个 sheet 全量单元格，保留 A1 坐标与行列序号，供向导并排核对与 LLM 字段映射引用；
 * - 跳过 ~$ 临时文件由选择侧负责（见 import:pickExcel）；
 * - 不上传 Excel 本身，只在本地解析。
 */
import type { ExcelEmbeddedImage } from './import-excel-images.js'

/** 单个单元格：值 + A1 坐标 + 行列号（0 基） */
export interface ExcelCell {
  ref: string
  row: number
  col: number
  value: string
  /** 单元格超链接目标（SheetJS cell.l.Target，锚点 # 开头的内部跳转忽略）；纯文本 URL 不在此列 */
  link?: string
  /** 富文本样式线索（2026-12-04 用户补充：局部加粗/颜色有些从 Excel 即可得知）；
   *  形如「粗体+色#CF131F:'300+'; 普通:' new flow'」，仅当单元格含 SheetJS 富文本 runs 时存在。
   *  value 仍是纯文本原文（回填取值用），本字段只作 LLM 还原样式的辅助线索。 */
  styles?: string
}

/** 合并单元格范围（2026-12-07「看 Excel」优化：合并=视觉分组的骨架，区块标签横跨几列是归属关键事实） */
export interface ExcelMerge {
  /** 左上角 A1 坐标（内容所在格） */
  ref: string
  row: number
  col: number
  /** 跨行数/跨列数（均 ≥2 才输出） */
  rowSpan: number
  colSpan: number
}

interface ExcelSheet {
  name: string
  /** 有效区域（含数据的最大行/列，0 基） */
  ref: string
  rows: number
  cols: number
  cells: ExcelCell[]
  /** 首行作为表头时的候选列名（去重、过滤空） */
  headers: string[]
  /** 合并单元格（只含跨行或跨列 ≥2 的；无合并为空数组） */
  merges: ExcelMerge[]
}

export interface ExcelBook {
  name: string
  sheets: ExcelSheet[]
  /** 内嵌图片（xlsx zip 的 xl/media，按锚点行列排序；.xls/解压失败为空，2026-12-07 识别优化） */
  images?: ExcelEmbeddedImage[]
}

/** SheetJS 输出的最小结构（避免本模块直接 import xlsx，便于纯函数单测） */
export interface RawWorkbook {
  SheetNames: string[]
  Sheets: Record<string, {
    '!ref'?: string
    [cell: string]: unknown
  }>
}

function cellText(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean' || v instanceof Date) return String(v)
  // SheetJS 富文本 / 公式结果对象
  const obj = v as Record<string, unknown>
  if (Array.isArray(obj)) return obj.map(cellText).filter(Boolean).join('')
  if (typeof obj.v !== 'undefined') return cellText(obj.v)
  if (typeof obj.t !== 'undefined') return String(obj.t)
  return ''
}

/**
 * SheetJS 富文本 runs → 样式线索文本（2026-12-04 用户补充：效果图局部加粗/颜色有些 Excel 里已带）。
 * 单元格对象形如 { t:'s', v:'300+ indicators', r:[{t:'300+',s:{b:1,color:{rgb:'FFCF131F'}}},{t:' indicators'}] }。
 * 只输出有样式标记的 run（粗体/斜体/下划线/颜色），紧凑拼接防 token 失控；无富文本返回 undefined。
 */
export function richTextStyleHint(v: unknown): string | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const runs = (v as Record<string, unknown>)['r']
  if (!Array.isArray(runs) || !runs.length) return undefined
  const parts: string[] = []
  for (const run of runs) {
    if (!run || typeof run !== 'object') continue
    const r = run as Record<string, unknown>
    const text = String(r['t'] ?? '')
    const s = r['s']
    if (!s || typeof s !== 'object' || !text) continue
    const style = s as Record<string, unknown>
    const marks: string[] = []
    if (style['b']) marks.push('粗体')
    if (style['i']) marks.push('斜体')
    if (style['u']) marks.push('下划线')
    const color = style['color']
    if (color && typeof color === 'object') {
      const rgb = (color as Record<string, unknown>)['rgb']
      if (typeof rgb === 'string' && rgb.length >= 6) marks.push(`色#${rgb.slice(-6)}`)
    }
    if (marks.length) parts.push(`${marks.join('+')}:'${text}'`)
  }
  return parts.length ? parts.join('；') : undefined
}

/** A1 坐标 → 0 基行列号（如 B3 → row=2, col=1） */
export function a1ToRowCol(ref: string): { row: number; col: number } {
  const m = /^([A-Z]+)(\d+)$/.exec(String(ref ?? '').toUpperCase())
  if (!m) return { row: -1, col: -1 }
  let col = 0
  for (const ch of m[1]!) col = col * 26 + (ch.charCodeAt(0) - 64)
  return { row: Number(m[2]!) - 1, col: col - 1 }
}

/**
 * 解析整本工作簿。cells 只含非空单元格，按行列排序；
 * headers 取首行的非空值，供人工核对 / LLM 映射提示。
 */
export function parseExcelBook(raw: RawWorkbook, name: string): ExcelBook {
  const sheets: ExcelSheet[] = []
  for (const sheetName of raw.SheetNames ?? []) {
    const sheet = raw.Sheets?.[sheetName]
    if (!sheet) continue
    const cells: ExcelCell[] = []
    let maxRow = -1
    let maxCol = -1
    for (const [key, v] of Object.entries(sheet)) {
      if (key.startsWith('!')) continue
      const { row, col } = a1ToRowCol(key)
      if (row < 0 || col < 0) continue
      const text = cellText(v)
      if (!text.trim()) continue
      // 富文本样式线索（2026-12-04 用户补充）：局部加粗/颜色有些 Excel 里已带（如 300+ 红色加粗），
      // 与效果图互为佐证；value 仍是纯文本原文，本字段只喂给回填 LLM 辅助还原样式。
      const styles = richTextStyleHint(v)
      // 超链接提取（2026-12-04 用户需求）：SheetJS 把单元格超链接解析到 cell.l.Target；
      // 锚点 # 开头是表内跳转，不是外链，忽略。链接地址是 EDM 回填（按钮跳转/查看原文）的关键素材。
      let link: string | undefined
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const l = (v as Record<string, unknown>)['l'] as Record<string, unknown> | undefined
        if (l && typeof l['Target'] === 'string' && l['Target'] && !l['Target'].startsWith('#')) link = l['Target']
      }
      const cell: ExcelCell = { ref: key.toUpperCase(), row, col, value: text }
      if (link) cell.link = link
      if (styles) cell.styles = styles
      cells.push(cell)
      maxRow = Math.max(maxRow, row)
      maxCol = Math.max(maxCol, col)
    }
    cells.sort((a, b) => a.row - b.row || a.col - b.col)
    const headers = [...new Set(
      cells.filter((c) => c.row === 0).sort((a, b) => a.col - b.col).map((c) => c.value.trim()),
    )].filter(Boolean)
    // 合并单元格（SheetJS !merges，{s:{r,c},e:{r,c}} 0 基）：内容恒在左上角格；
    // 跨行/跨列 ≥2 才算合并事实（单格无意义）
    const rawMerges = Array.isArray(sheet['!merges']) ? (sheet['!merges'] as { s?: { r?: unknown; c?: unknown }; e?: { r?: unknown; c?: unknown } }[]) : []
    const merges: ExcelMerge[] = []
    for (const m of rawMerges) {
      const sr = Number(m?.s?.r), sc = Number(m?.s?.c), er = Number(m?.e?.r), ec = Number(m?.e?.c)
      if (![sr, sc, er, ec].every(Number.isFinite) || sr < 0 || sc < 0) continue
      const rowSpan = er - sr + 1, colSpan = ec - sc + 1
      if (rowSpan < 2 && colSpan < 2) continue
      merges.push({ ref: `${colLetter(sc)}${sr + 1}`, row: sr, col: sc, rowSpan, colSpan })
    }
    merges.sort((a, b) => a.row - b.row || a.col - b.col)
    sheets.push({
      name: sheetName,
      ref: sheet['!ref'] ? String(sheet['!ref']) : '',
      rows: maxRow + 1,
      cols: maxCol + 1,
      cells,
      headers,
      merges,
    })
  }
  return { name, sheets }
}

/** 0 基列号 → A1 列字母（0→A, 25→Z, 26→AA） */
function colLetter(col: number): string {
  let s = ''
  for (let n = col; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode((n % 26) + 65) + s
  return s
}
