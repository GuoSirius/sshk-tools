import { describe, expect, it } from 'vitest'
import type { RawWorkbook } from './import-excel.js'
import { a1ToRowCol, parseExcelBook, richTextStyleHint } from './import-excel.js'

describe('a1ToRowCol', () => {
  it('A1/B3/AA10 正确换算为 0 基行列', () => {
    expect(a1ToRowCol('A1')).toEqual({ row: 0, col: 0 })
    expect(a1ToRowCol('B3')).toEqual({ row: 2, col: 1 })
    expect(a1ToRowCol('AA10')).toEqual({ row: 9, col: 26 })
  })
  it('非法坐标返回 -1', () => {
    expect(a1ToRowCol('')).toEqual({ row: -1, col: -1 })
    expect(a1ToRowCol('!ref')).toEqual({ row: -1, col: -1 })
  })
})

describe('parseExcelBook', () => {
  const raw: RawWorkbook = {
    SheetNames: ['需求', '空表'],
    Sheets: {
      '需求': {
        '!ref': 'A1:C3',
        A1: '名称', B1: '货号', C1: '链接',
        A2: '文献A', B2: 'CAT-001', C2: 'https://x.test/a',
        A3: { v: '文献B' }, B3: 123,
      },
      '空表': { '!ref': 'A1', A1: '' },
    },
  }

  it('全单元格带坐标、排序、跳过空值', () => {
    const book = parseExcelBook(raw, '需求.xlsx')
    expect(book.name).toBe('需求.xlsx')
    expect(book.sheets).toHaveLength(2)
    const s = book.sheets[0]!
    expect(s.ref).toBe('A1:C3')
    expect(s.rows).toBe(3)
    expect(s.cols).toBe(3)
    expect(s.cells.map((c) => c.ref)).toEqual(['A1', 'B1', 'C1', 'A2', 'B2', 'C2', 'A3', 'B3'])
    expect(s.cells.find((c) => c.ref === 'B3')?.value).toBe('123')
    expect(s.cells.find((c) => c.ref === 'A3')?.value).toBe('文献B')
  })

  it('首行提取表头候选（去重、过滤空）', () => {
    const s = parseExcelBook(raw, 'x').sheets[0]!
    expect(s.headers).toEqual(['名称', '货号', '链接'])
  })

  it('空表不报错，cells 为空', () => {
    const s = parseExcelBook(raw, 'x').sheets[1]!
    expect(s.cells).toEqual([])
    expect(s.headers).toEqual([])
  })

  it('超链接提取：cell.l.Target 透出到 link，锚点内部跳转忽略（2026-12-04）', () => {
    const wb: RawWorkbook = {
      SheetNames: ['S'],
      Sheets: {
        'S': {
          '!ref': 'A1:B3',
          A1: '标题', B1: '链接',
          A2: { v: '文献A', l: { Target: 'https://x.test/a' } },
          B2: 'https://plain.test/b',
          A3: { v: '锚点', l: { Target: '#Sheet2!A1' } },
        },
      },
    }
    const s = parseExcelBook(wb, 'x').sheets[0]!
    const a2 = s.cells.find((c) => c.ref === 'A2')!
    expect(a2.value).toBe('文献A')
    expect(a2.link).toBe('https://x.test/a')
    // 纯文本 URL 不带 link（模型按 value 前缀识别）
    expect(s.cells.find((c) => c.ref === 'B2')?.link).toBeUndefined()
    // 表内锚点不算外链
    expect(s.cells.find((c) => c.ref === 'A3')?.link).toBeUndefined()
  })
})

describe('richTextStyleHint（Excel 富文本样式线索，2026-12-04 用户补充）', () => {
  it('从 SheetJS 富文本 runs 提取粗体/颜色片段', () => {
    const cell = {
      t: 's', v: '300+ indicators and 180+',
      r: [
        { t: '300+', s: { b: 1, color: { rgb: 'FFCF131F' } } },
        { t: ' indicators and ' },
        { t: '180+', s: { b: 1, color: { rgb: 'FFCF131F' } } },
      ],
    }
    expect(richTextStyleHint(cell)).toBe("粗体+色#CF131F:'300+'；粗体+色#CF131F:'180+'")
  })
  it('斜体/下划线也识别', () => {
    expect(richTextStyleHint({ r: [{ t: 'CD26', s: { i: 1, u: 1 } }] })).toBe("斜体+下划线:'CD26'")
  })
  it('无样式 run / 纯文本返回 undefined', () => {
    expect(richTextStyleHint({ r: [{ t: 'plain' }] })).toBeUndefined()
    expect(richTextStyleHint('plain string')).toBeUndefined()
    expect(richTextStyleHint(null)).toBeUndefined()
  })
  it('parseExcelBook 把样式线索挂到 cell.styles，value 仍是纯文本', () => {
    const raw: RawWorkbook = {
      SheetNames: ['S'],
      Sheets: {
        S: {
          '!ref': 'A1',
          A1: { t: 's', v: '300+ new', r: [{ t: '300+', s: { b: 1, color: { rgb: 'FFCF131F' } } }, { t: ' new' }] },
        },
      },
    }
    const book = parseExcelBook(raw, 'x.xlsx')
    const cell = book.sheets[0]!.cells[0]!
    expect(cell.value).toBe('300+ new')
    expect(cell.styles).toBe("粗体+色#CF131F:'300+'")
  })
})

describe('parseExcelBook 合并单元格', () => {
  const raw = {
    SheetNames: ['S'],
    Sheets: {
      S: {
        '!ref': 'E6',
        B3: '主旨栏',
        '!merges': [
          { s: { r: 2, c: 1 }, e: { r: 2, c: 4 } },  // B3:E3 横跨 4 列（B/C/D/E）
          { s: { r: 5, c: 0 }, e: { r: 5, c: 0 } },  // 单格：无意义，剔除
          { s: { r: 9, c: 0 }, e: { r: 11, c: 1 } }, // A10:B12 跨行跨列
          { s: {}, e: {} },                           // 非法：剔除
        ],
      },
    },
  }
  it('解析合并范围：左上角 ref + 行列跨度，单格与非剔除', () => {
    const sheet = parseExcelBook(raw as unknown as RawWorkbook, 'x.xlsx').sheets[0]!
    expect(sheet.merges).toHaveLength(2)
    expect(sheet.merges[0]).toEqual({ ref: 'B3', row: 2, col: 1, rowSpan: 1, colSpan: 4 })
    expect(sheet.merges[1]).toEqual({ ref: 'A10', row: 9, col: 0, rowSpan: 3, colSpan: 2 })
  })
  it('无 !merges 的 sheet 输出空数组', () => {
    const book = parseExcelBook({ SheetNames: ['S'], Sheets: { S: { '!ref': 'A1', A1: 'x' } } }, 'x.xlsx')
    expect(book.sheets[0]!.merges).toEqual([])
  })
})
