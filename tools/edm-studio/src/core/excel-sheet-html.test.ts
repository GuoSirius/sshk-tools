import { describe, expect, it } from 'vitest'
import { sheetToHtml } from './excel-sheet-html.js'
import type { ExcelCell, ExcelMerge } from './import-excel.js'

describe('sheetToHtml', () => {
  const cells: ExcelCell[] = [
    { ref: 'B3', row: 2, col: 1, value: '主旨栏' },
    { ref: 'A1', row: 0, col: 0, value: 'logo 横幅' },
    { ref: 'A5', row: 4, col: 0, value: '第1行\n第2行' },
  ]
  const merges: ExcelMerge[] = [{ ref: 'B3', row: 2, col: 1, rowSpan: 1, colSpan: 4 }]

  it('空 cells 返回空字符串（调用方跳过截图）', () => {
    expect(sheetToHtml({ rows: 3, cols: 3, cells: [] })).toBe('')
  })

  it('合并单元格：左上角输出 colspan，被覆盖格跳过', () => {
    const html = sheetToHtml({ rows: 4, cols: 5, cells, merges })
    expect(html).toContain('<td colspan="4">主旨栏</td>')
    // 主旨栏行（row=2）：A 列空格 + B3 合并格，共 2 个 td
    const row3 = (html.split('<tr>')[3] ?? '').split('</tr>')[0] ?? ''
    expect((row3.match(/<td/g) ?? []).length).toBe(2)
    expect(html).not.toContain('rowspan') // 单行合并没有 rowspan
  })

  it('跨行合并同时输出 rowspan 与 colspan，被覆盖格跳过', () => {
    const html = sheetToHtml({
      rows: 5,
      cols: 3,
      cells,
      merges: [{ ref: 'A2', row: 1, col: 0, rowSpan: 3, colSpan: 2 }],
    })
    expect(html).toContain('rowspan="3" colspan="2"')
  })

  it('文本转义 + 换行转 <br>', () => {
    const html = sheetToHtml({ rows: 2, cols: 2, cells: [{ ref: 'A1', row: 0, col: 0, value: 'a<b>&"c\nd' }] })
    expect(html).toContain('a&lt;b&gt;&amp;&quot;c<br>d')
    expect(html).not.toContain('a<b>')
  })

  it('title 进 caption 且转义', () => {
    const html = sheetToHtml({ rows: 1, cols: 1, cells: [{ ref: 'A1', row: 0, col: 0, value: 'x' }] }, 'Sheet<1>')
    expect(html).toContain('<caption>Sheet&lt;1&gt;</caption>')
  })
})
