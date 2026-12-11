import { describe, expect, it } from 'vitest'
import { builtinIncluded, toolIdOf } from './tool-discovery-core'

describe('toolIdOf（审计 B6 收口）', () => {
  it('POSIX 与 Windows 反斜杠都能取 tools/<id>/', () => {
    expect(toolIdOf('../../../../tools/badge-studio/tool.manifest.json')).toBe('badge-studio')
    expect(toolIdOf('..\\..\\tools\\edm-studio\\src\\main\\index.ts')).toBe('edm-studio')
  })
  it('非 tools 路径 / 无尾斜杠返回空串', () => {
    expect(toolIdOf('/apps/desktop/src/main/discovery.ts')).toBe('')
    expect(toolIdOf('/tools/orphan')).toBe('')
  })
})

describe('builtinIncluded（构建裁剪）', () => {
  const all = { mode: 'all' as const, ids: null, pulledIn: null }
  const list = { mode: 'list' as const, ids: ['badge-studio'], pulledIn: ['edm-studio'] }
  it('all 模式全部纳入', () => {
    expect(builtinIncluded(all, 'anything')).toBe(true)
  })
  it('list 模式仅 ids 名单纳入，pulledIn 不算显式纳入', () => {
    expect(builtinIncluded(list, 'badge-studio')).toBe(true)
    expect(builtinIncluded(list, 'edm-studio')).toBe(false)
    expect(builtinIncluded(list, 'other')).toBe(false)
  })
})
