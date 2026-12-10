import { describe, expect, it } from 'vitest'
import { parseByteRange, parseByteRangeDetailed } from './http-range'

describe('shared/http-range 解析唯一口径', () => {
  const SIZE = 1000

  it('无头 / 非法 / 空 size → none（200 全量）', () => {
    expect(parseByteRangeDetailed(null, SIZE).kind).toBe('none')
    expect(parseByteRangeDetailed('', SIZE).kind).toBe('none')
    expect(parseByteRangeDetailed('bytes=abc', SIZE).kind).toBe('none')
    expect(parseByteRangeDetailed('bytes=-', SIZE).kind).toBe('none')
    expect(parseByteRangeDetailed('bytes=0-9', 0).kind).toBe('none')
    expect(parseByteRangeDetailed('items=0-9', SIZE).kind).toBe('none')
  })

  it('常规区间与开尾区间，end 钳制到 size-1', () => {
    expect(parseByteRangeDetailed('bytes=0-99', SIZE)).toEqual({ kind: 'ok', start: 0, end: 99 })
    expect(parseByteRangeDetailed('bytes=500-', SIZE)).toEqual({ kind: 'ok', start: 500, end: 999 })
    expect(parseByteRangeDetailed('bytes=500-99999', SIZE)).toEqual({ kind: 'ok', start: 500, end: 999 })
    expect(parseByteRangeDetailed('bytes=999-', SIZE)).toEqual({ kind: 'ok', start: 999, end: 999 })
  })

  it('suffix-range：bytes=-N 取末尾 N 字节（F-09 口径）', () => {
    expect(parseByteRangeDetailed('bytes=-100', SIZE)).toEqual({ kind: 'ok', start: 900, end: 999 })
    expect(parseByteRangeDetailed('bytes=-9999', SIZE)).toEqual({ kind: 'ok', start: 0, end: 999 })
  })

  it('不可满足 → unsatisfiable（416）：越界起点 / bytes=-0 / 空区间', () => {
    expect(parseByteRangeDetailed('bytes=1000-', SIZE).kind).toBe('unsatisfiable')
    expect(parseByteRangeDetailed('bytes=-0', SIZE).kind).toBe('unsatisfiable')
    expect(parseByteRangeDetailed('bytes=900-899', SIZE).kind).toBe('unsatisfiable')
  })

  it('便捷版：ok → 区间；none/unsatisfiable → null（localres 语义）', () => {
    expect(parseByteRange('bytes=0-9', SIZE)).toEqual({ start: 0, end: 9 })
    expect(parseByteRange('bytes=-50', SIZE)).toEqual({ start: 950, end: 999 })
    expect(parseByteRange('junk', SIZE)).toBeNull()
    expect(parseByteRange('bytes=1000-', SIZE)).toBeNull()
  })
})
