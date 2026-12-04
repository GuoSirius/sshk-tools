import { describe, expect, it } from 'vitest'
import type { FieldDef } from '@sshk/form-schema'
import type { ExcelCell } from './import-excel.js'
import { fieldSpecOf, groupExcelRows } from './import-llm-spec.js'

describe('fieldSpecOf', () => {
  it('普通字段只带 key/label/type；容器字段展开 itemFields/columns 子结构', () => {
    const fields: FieldDef[] = [
      { key: 'title', label: '标题', type: 'input', required: true, placeholder: '请输入' },
      { key: 'sep', label: '分组', type: 'section' },
      {
        key: 'lists', label: '列表', type: 'repeater', minRows: 1, maxRows: 6,
        itemFields: [
          { key: 'title', label: '条目标题', type: 'input' },
          { key: 'url', label: '链接', type: 'url' },
          { key: 'sep2', label: 'x', type: 'section' },
        ],
      },
      {
        key: 'grid', label: '表格', type: 'table',
        columns: [{ key: 'name', label: '名称', cellType: 'input' }, { key: 'link', label: '链接', cellType: 'url' }],
      },
    ]
    const spec = fieldSpecOf(fields)
    expect(spec).toHaveLength(3) // section 剔除
    expect(spec[0]).toEqual({ key: 'title', label: '标题', type: 'input', required: true, placeholder: '请输入' })
    const rep = spec[1]!
    expect(rep.type).toBe('repeater')
    expect(rep.itemFields).toEqual([
      { key: 'title', label: '条目标题', type: 'input' },
      { key: 'url', label: '链接', type: 'url' },
    ])
    expect(spec[2]!.columns).toEqual([
      { key: 'name', label: '名称', cellType: 'input' },
      { key: 'link', label: '链接', cellType: 'url' },
    ])
  })

  it('无 itemFields/columns 的字段输出 undefined（不给模型噪音）', () => {
    const spec = fieldSpecOf([{ key: 'img', label: '图', type: 'image' }])
    expect(spec[0]).toEqual({ key: 'img', label: '图', type: 'image' })
  })
})

describe('groupExcelRows', () => {
  const cell = (ref: string, row: number, col: number, value: string, link?: string): ExcelCell =>
    link ? { ref, row, col, value, link } : { ref, row, col, value }

  it('按行分组（row 转 1 基），单元格保留坐标与超链接', () => {
    const rows = groupExcelRows([
      cell('A1', 0, 0, '标题'),
      cell('B1', 0, 1, '链接'),
      cell('A2', 1, 0, '文献A'),
      cell('B2', 1, 1, '文献A标题', 'https://x.test/a'),
    ])
    expect(rows).toEqual([
      { row: 1, cells: [{ ref: 'A1', value: '标题' }, { ref: 'B1', value: '链接' }] },
      { row: 2, cells: [{ ref: 'A2', value: '文献A' }, { ref: 'B2', value: '文献A标题', link: 'https://x.test/a' }] },
    ])
  })

  it('maxCells 截断且行序稳定', () => {
    const cells: ExcelCell[] = []
    for (let r = 0; r < 10; r++) cells.push(cell(`A${r + 1}`, r, 0, `v${r}`))
    const rows = groupExcelRows(cells, 3)
    expect(rows).toHaveLength(3)
    expect(rows.map((r) => r.row)).toEqual([1, 2, 3])
  })

  it('空输入返回空数组', () => {
    expect(groupExcelRows([])).toEqual([])
  })
})
