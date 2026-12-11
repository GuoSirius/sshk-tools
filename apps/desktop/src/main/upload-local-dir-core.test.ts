import { describe, expect, it } from 'vitest'
import { resolveLocalDirOverride } from './upload-local-dir-core'

describe('resolveLocalDirOverride 上传本地目录根语义（2026-12-10 用户定版）', () => {
  const ROOT = 'D:/uploads'

  // 下列断言 Windows 语义，显式固定 platform='win32'：
  // CI 跑在 Linux 上，默认 process.platform='linux' 会把 /a/b 判绝对、把盘符路径判相对
  it('相对输入（带或不带 /）一律基于通道根，正斜杠返回', () => {
    expect(resolveLocalDirOverride('a/b', ROOT, 'win32')).toBe('D:/uploads/a/b')
    expect(resolveLocalDirOverride('/a/b', ROOT, 'win32')).toBe('D:/uploads/a/b')
    expect(resolveLocalDirOverride('./a/b/', ROOT, 'win32')).toBe('D:/uploads/a/b')
  })

  it('Windows 盘符/UNC 绝对路径原样（级联选择的是绝对路径）', () => {
    expect(resolveLocalDirOverride('D:/uploads/x', ROOT, 'win32')).toBe('D:/uploads/x')
    expect(resolveLocalDirOverride('D:\\pics\\img', ROOT, 'win32')).toBe('D:/pics/img')
    expect(resolveLocalDirOverride('//nas/share', ROOT, 'win32')).toBe('//nas/share')
  })

  it('含 .. 段直接抛错（宁可失败不静默传错位置）', () => {
    expect(() => resolveLocalDirOverride('a/../b', ROOT, 'win32')).toThrow('".."')
  })

  it('空 / 纯点段返回 undefined（无覆盖，走 defaultDir 缺省行为）', () => {
    expect(resolveLocalDirOverride('', ROOT, 'win32')).toBeUndefined()
    expect(resolveLocalDirOverride('.', ROOT, 'win32')).toBeUndefined()
    expect(resolveLocalDirOverride('/', ROOT, 'win32')).toBeUndefined()
  })

  it('通道根未配置：相对输入无锚点回落 undefined', () => {
    expect(resolveLocalDirOverride('a/b', '', 'win32')).toBeUndefined()
  })

  it('POSIX 平台：/ 开头是本机绝对路径', () => {
    expect(resolveLocalDirOverride('/srv/uploads/x', '/srv/uploads', 'linux')).toBe('/srv/uploads/x')
    expect(resolveLocalDirOverride('a/b', '/srv/uploads', 'linux')).toBe('/srv/uploads/a/b')
  })
})
