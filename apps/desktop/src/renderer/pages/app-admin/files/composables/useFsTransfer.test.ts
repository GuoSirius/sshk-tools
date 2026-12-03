import { describe, expect, it } from 'vitest'
import { isInPageDragTypes } from './dragGuard'

describe('isInPageDragTypes（拖拽上传与应用内排序的判定）', () => {
  it('应用内元素拖拽（SortableJS 控件排序）静默放行，不弹上传警告', () => {
    expect(isInPageDragTypes(['text/plain'])).toBe(true)
    expect(isInPageDragTypes(['text/plain', 'text/html'])).toBe(true)
    expect(isInPageDragTypes(['application/x-sortablejs'])).toBe(true)
  })

  it('文件拖拽（含 Files）走原上传链路，即便 files 为空仍给诊断提示', () => {
    expect(isInPageDragTypes(['Files'])).toBe(false)
    expect(isInPageDragTypes(['Files', 'text/uri-list'])).toBe(false)
  })

  it('types 为空或缺失（系统拦截场景）走原诊断提示，不静默吞掉', () => {
    expect(isInPageDragTypes([])).toBe(false)
    expect(isInPageDragTypes(null)).toBe(false)
    expect(isInPageDragTypes(undefined)).toBe(false)
  })
})
