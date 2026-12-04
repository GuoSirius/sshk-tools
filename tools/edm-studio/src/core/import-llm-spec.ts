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

/** LLM 字段规格节点：容器字段带 itemFields/columns 子结构 */
export interface LlmFieldSpec {
  key: string
  label: string
  type: string
  required?: boolean
  placeholder?: string
  /** repeater/table 子字段（一层平铺足够；更深层级由模型按同类结构递归理解） */
  itemFields?: { key: string; label: string; type: string }[]
  columns?: { key: string; label: string; cellType: string }[]
  minRows?: number
  maxRows?: number
}

/** 字段声明 → LLM 规格（section 分隔条剔除；容器字段展开子结构） */
export function fieldSpecOf(fields: FieldDef[]): LlmFieldSpec[] {
  return fields
    .filter((f) => f.type !== 'section')
    .map((f) => ({
      key: f.key,
      label: f.label,
      type: f.type,
      required: f.required || undefined,
      placeholder: f.placeholder || undefined,
      itemFields: f.itemFields
        ?.filter((s) => s.type !== 'section')
        .map((s) => ({ key: s.key, label: s.label, type: s.type })),
      columns: f.columns?.map((c) => ({ key: c.key, label: c.label, cellType: c.cellType })),
      minRows: f.minRows,
      maxRows: f.maxRows,
    }))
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
