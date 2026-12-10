import { describe, expect, it } from 'vitest'
import { resolveLocalDirOverride } from './upload-local-dir-core'

describe('resolveLocalDirOverride 上传本地目录根语义（2026-12-10 用户定版）', () => {
  const ROOT = 'D:/uploads'

  it('相对输入（带或不带 /）一律基于通道根，正斜杠返回', () => {
    expect(resolveLocalDirOverride('a/b', ROOT)).toBe('D:/uploads/a/b')
    expect(resolveLocalDirOverride('/a/b', ROOT)).toBe('D:/uploads/a/b')
    expect(resolveLocalDirOverride('./a/b/', ROOT)).toBe('D:/uploads/a/b')
  })

  it('Windows 盘符/UNC 绝对路径原样（级联选择的是绝对路径）', () => {
    expect(resolveLocalDirOverride('D:/uploads/x', ROOT)).toBe('D:/uploads/x')
    expect(resolveLocalDirOverride('D:\\pics\\img', ROOT)).toBe('D:/pics/img')
    expect(resolveLocalDirOverride('//nas/share', ROOT)).toBe('//nas/share')
  })

  it('含 .. 段直接抛错（宁可失败不静默传错位置）', () => {
    expect(() => resolveLocalDirOverride('a/../b', ROOT)).toThrow('".."')
  })

  it('空 / 纯点段返回 undefined（无覆盖，走 defaultDir 缺省行为）', () => {
    expect(resolveLocalDirOverride('', ROOT)).toBeUndefined()
    expect(resolveLocalDirOverride('.', ROOT)).toBeUndefined()
    expect(resolveLocalDirOverride('/', ROOT)).toBeUndefined()
  })

  it('通道根未配置：相对输入无锚点回落 undefined', () => {
    expect(resolveLocalDirOverride('a/b', '')).toBeUndefined()
  })

  it('POSIX 平台：/ 开头是本机绝对路径', () => {
    expect(resolveLocalDirOverride('/srv/uploads/x', '/srv/uploads', 'linux')).toBe('/srv/uploads/x')
    expect(resolveLocalDirOverride('a/b', '/srv/uploads', 'linux')).toBe('/srv/uploads/a/b')
  })
})
