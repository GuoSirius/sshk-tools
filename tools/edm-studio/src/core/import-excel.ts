/**
 * plans/15 §六 P1-6：Excel 全单元格 + 坐标解析（纯函数，主进程读文件后喂进来）。
 * - 每个 sheet 全量单元格，保留 A1 坐标与行列序号，供向导并排核对与 LLM 字段映射引用；
 * - 跳过 ~$ 临时文件由选择侧负责（见 import:pickExcel）；
 * - 不上传 Excel 本身，只在本地解析。
 */

/** 单个单元格：值 + A1 坐标 + 行列号（0 基） */
export interface ExcelCell {
  ref: string
  row: number
  col: number
  value: string
  /** 单元格超链接目标（SheetJS cell.l.Target，锚点 # 开头的内部跳转忽略）；纯文本 URL 不在此列 */
  link?: string
}

export interface ExcelSheet {
  name: string
  /** 有效区域（含数据的最大行/列，0 基） */
  ref: string
  rows: number
  cols: number
  cells: ExcelCell[]
  /** 首行作为表头时的候选列名（去重、过滤空） */
  headers: string[]
}

export interface ExcelBook {
  name: string
  sheets: ExcelSheet[]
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
      // 超链接提取（2026-12-04 用户需求）：SheetJS 把单元格超链接解析到 cell.l.Target；
      // 锚点 # 开头是表内跳转，不是外链，忽略。链接地址是 EDM 回填（按钮跳转/查看原文）的关键素材。
      let link: string | undefined
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const l = (v as Record<string, unknown>)['l'] as Record<string, unknown> | undefined
        if (l && typeof l['Target'] === 'string' && l['Target'] && !l['Target'].startsWith('#')) link = l['Target']
      }
      cells.push(link ? { ref: key.toUpperCase(), row, col, value: text, link } : { ref: key.toUpperCase(), row, col, value: text })
      maxRow = Math.max(maxRow, row)
      maxCol = Math.max(maxCol, col)
    }
    cells.sort((a, b) => a.row - b.row || a.col - b.col)
    const headers = [...new Set(
      cells.filter((c) => c.row === 0).sort((a, b) => a.col - b.col).map((c) => c.value.trim()),
    )].filter(Boolean)
    sheets.push({
      name: sheetName,
      ref: sheet['!ref'] ? String(sheet['!ref']) : '',
      rows: maxRow + 1,
      cols: maxCol + 1,
      cells,
      headers,
    })
  }
  return { name, sheets }
}
