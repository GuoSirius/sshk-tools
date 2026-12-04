import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readLastPickDir, rememberPick, resetLastPickDirCacheForTest } from './last-pick-dir'

/**
 * 全局「上次选择停留目录」记忆（2026-12-04 用户需求）：所有文件/目录选择对话框
 * 打开时默认落上次停留目录。重点回归：文件→所在目录、目录→本身、失效目录回落、重启持久化。
 */
describe('last-pick-dir', () => {
  let root = ''

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'sshk-last-pick-'))
    resetLastPickDirCacheForTest()
  })
  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
    resetLastPickDirCacheForTest()
  })

  it('未记录时返回空串（对话框回落系统默认行为）', () => {
    expect(readLastPickDir(root)).toBe('')
  })

  it('记住目录选择：停在其父目录（2026-12-04 用户实测定版，防越选越深）', () => {
    const dir = path.join(root, 'target')
    mkdirSync(dir)
    rememberPick(root, [dir])
    expect(readLastPickDir(root)).toBe(root)
  })

  it('记住文件选择：停留目录 = 文件所在目录（选目录与文件互通）', () => {
    const dir = path.join(root, 'docs')
    mkdirSync(dir)
    writeFileSync(path.join(dir, 'a.xlsx'), 'x') // 所选文件必须真实存在（stat 防御）
    rememberPick(root, [path.join(dir, 'a.xlsx')])
    expect(readLastPickDir(root)).toBe(dir)
    // 之后选子目录也落在同一停留层（sub 的父 = docs），不会越选越深；多选取第一个有效路径
    mkdirSync(path.join(dir, 'sub'))
    rememberPick(root, [path.join(dir, 'sub'), path.join(dir, 'b.xlsx')])
    expect(readLastPickDir(root)).toBe(dir)
  })

  it('取消（空数组）不更新记忆', () => {
    const dir = path.join(root, 'keep')
    mkdirSync(dir)
    rememberPick(root, [dir]) // 记 keep 的父 = root
    rememberPick(root, [])
    expect(readLastPickDir(root)).toBe(root)
  })

  it('已选路径即刻失效时不更新（stat 抛错防御）', () => {
    rememberPick(root, ['Z:\\不存在的路径\\ghost.bin'])
    expect(readLastPickDir(root)).toBe('')
  })

  it('记忆的目录被删除后回落空串（盘符移除/目录清理）', () => {
    const parent = path.join(root, 'parent')
    mkdirSync(parent)
    rememberPick(root, [path.join(parent, 'gone')]) // 记 parent
    rmSync(parent, { recursive: true })
    resetLastPickDirCacheForTest() // 模拟重启后读盘校验
    expect(readLastPickDir(root)).toBe('')
  })

  it('持久化落盘：新进程（清缓存后）仍可读回上次停留目录', () => {
    const dir = path.join(root, 'persist')
    mkdirSync(dir)
    writeFileSync(path.join(dir, 'f.txt'), 'x')
    rememberPick(root, [path.join(dir, 'f.txt')])
    resetLastPickDirCacheForTest()
    expect(readLastPickDir(root)).toBe(dir)
    expect(existsSync(path.join(root, 'last-pick-dir'))).toBe(true)
    expect(readFileSync(path.join(root, 'last-pick-dir'), 'utf8')).toBe(dir)
  })

  it('原子写不留 tmp 残留；重复写同一目录不重复落盘', () => {
    const dir = path.join(root, 'again')
    mkdirSync(dir)
    rememberPick(root, [dir]) // 记父目录 root
    rememberPick(root, [dir])
    expect(existsSync(path.join(root, 'last-pick-dir.tmp'))).toBe(false)
    expect(readLastPickDir(root)).toBe(root)
  })

  it('记忆文件被手工破坏时按空串处理，不抛错', () => {
    writeFileSync(path.join(root, 'last-pick-dir'), 'Z:\\ghost\\nope', 'utf8')
    expect(readLastPickDir(root)).toBe('')
  })
})
