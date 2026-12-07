/**
 * Excel 版面 HTML 渲染（2026-12-07「看 Excel」优化）：把已解析的 sheet 渲染成表格版式 HTML，
 * 经主进程离屏截图（captureHtmlToWebp）变成「Excel 版面图」——无整体效果图时作为选片视觉佐证：
 * 合并单元格直接呈现区块分组（合并范围=标签管辖范围）、区块顺序与内容排布一览可见。
 *
 * 定位（用户口径）：版面图是素材清单的视觉形态，不是邮件效果图——文案取值仍以 Excel 原文为准，
 * prompt 侧明令禁止把它与片段示例拼图做邮件布局比对。
 *
 * 纯函数无 DOM（主/渲染层均可引用）；数据来自 parseExcelBook 产物，不重读 xlsx。
 */
import type { ExcelCell, ExcelMerge } from './import-excel.js'

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export interface SheetGridInput {
  rows: number
  cols: number
  cells: ExcelCell[]
  merges?: ExcelMerge[]
}

/**
 * sheet → 表格版式 HTML（完整 <html>，样式内联；空 sheet 返回空字符串）。
 * - 合并单元格：左上角格 rowspan/colspan，被覆盖格不输出（与 Excel 视觉一致）；
 * - 单元格文本 HTML 转义、换行转 <br>；空行/空列照常占位保持位置事实。
 */
export function sheetToHtml(sheet: SheetGridInput, title = ''): string {
  const rows = Math.max(1, sheet.rows)
  const cols = Math.max(1, sheet.cols)
  if (!sheet.cells.length) return ''
  const valueByPos = new Map(sheet.cells.map((c) => [`${c.row}:${c.col}`, c.value]))
  // merge 占据矩阵：0=自由格；左上角=1（输出 rowspan/colspan）；其它=2（被覆盖跳过）
  const mark = Array.from({ length: rows }, () => Array.from({ length: cols }, () => 0))
  for (const m of sheet.merges ?? []) {
    for (let r = m.row; r < Math.min(m.row + m.rowSpan, rows); r++) {
      for (let c = m.col; c < Math.min(m.col + m.colSpan, cols); c++) {
        mark[r]![c] = r === m.row && c === m.col ? 1 : 2
      }
    }
  }
  const trs: string[] = []
  for (let r = 0; r < rows; r++) {
    const tds: string[] = []
    for (let c = 0; c < cols; c++) {
      const mk = mark[r]![c]!
      if (mk === 2) continue
      const attrs: string[] = []
      if (mk === 1) {
        const m = (sheet.merges ?? []).find((x) => x.row === r && x.col === c)!
        const spanR = Math.min(m.rowSpan, rows - r)
        const spanC = Math.min(m.colSpan, cols - c)
        if (spanR > 1) attrs.push(`rowspan="${spanR}"`)
        if (spanC > 1) attrs.push(`colspan="${spanC}"`)
      }
      const v = valueByPos.get(`${r}:${c}`) ?? ''
      tds.push(`<td ${attrs.join(' ')}>${escapeHtml(v).replace(/\n/g, '<br>')}</td>`)
    }
    trs.push(`<tr>${tds.join('')}</tr>`)
  }
  const caption = title ? `<caption>${escapeHtml(title)}</caption>` : ''
  return [
    '<!DOCTYPE html><html><head><meta charset="utf-8"><style>',
    'body{margin:0;padding:12px;background:#fff;font-family:"Segoe UI",sans-serif;color:#222}',
    'table{border-collapse:collapse;table-layout:auto}',
    'td{border:1px solid #bbb;padding:6px 10px;vertical-align:top;font-size:13px;line-height:1.5;',
    'word-break:break-word;max-width:320px;min-width:40px;text-align:left}',
    'caption{font-size:14px;font-weight:600;padding:4px 0;text-align:left}',
    '</style></head><body><table>',
    caption,
    trs.join(''),
    '</table></body></html>',
  ].join('')
}
