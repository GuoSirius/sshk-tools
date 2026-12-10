import { describe, expect, it } from 'vitest'
import { parentOf, resolvePathInput } from './fsPathInput'

describe('resolvePathInput 目标路径语义（2026-12-10 用户定版）', () => {
  it('不带 / → 相对当前目录', () => {
    expect(resolvePathInput('a/b/c', '/work')).toBe('/work/a/b/c')
    expect(resolvePathInput('single', '/work')).toBe('/work/single')
    expect(resolvePathInput('a', '/')).toBe('/a')
  })

  it('带 / → 从根开始', () => {
    expect(resolvePathInput('/a/b', '/work')).toBe('/a/b')
    expect(resolvePathInput('/x', '/work')).toBe('/x')
  })

  it('尾随斜杠与反斜杠归一', () => {
    expect(resolvePathInput('a/b/', '/w')).toBe('/w/a/b')
    expect(resolvePathInput('a\\b', '/w')).toBe('/w/a/b')
    expect(resolvePathInput('/a\\b/', '/w')).toBe('/a/b')
  })

  it('. / .. 段非法 → null', () => {
    expect(resolvePathInput('a/../b', '/w')).toBeNull()
    expect(resolvePathInput('.', '/w')).toBeNull()
    expect(resolvePathInput('/a/..', '/w')).toBeNull()
  })

  it('空输入 → 根', () => {
    expect(resolvePathInput('', '/work')).toBe('/')
    expect(resolvePathInput('/', '/work')).toBe('/')
  })

  it('parentOf', () => {
    expect(parentOf('/a/b/c')).toBe('/a/b')
    expect(parentOf('/a')).toBe('/')
    expect(parentOf('/')).toBe('/')
  })
})
