import { describe, expect, it } from 'vitest'
import { sheetColumns } from './sample-sheet.js'

describe('contact sheet 网格列数', () => {
  it('≤4 列封顶，单张占 1 列，空值兜底 1', () => {
    expect(sheetColumns(0)).toBe(1)
    expect(sheetColumns(1)).toBe(1)
    expect(sheetColumns(3)).toBe(3)
    expect(sheetColumns(4)).toBe(4)
    expect(sheetColumns(9)).toBe(4)
    expect(sheetColumns(20)).toBe(4)
  })
})
