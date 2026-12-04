/**
 * content:reseed（新增资产免重启）：重新播种系统 + 自定义内容索引，
 * 让邮件组装的 frgvVersions（DB 快照）即时看到 assets/edm 新增版本。
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Repository } from '@sshk/repository'
import type { FragmentVersion } from '@sshk/repository'
import { registerContentActions } from './content'
import type { ActionHandler, EdmIpcContext, Payload } from './context'

vi.mock('electron', () => ({ app: { getPath: () => '.' } }))

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeCtx(repo: Repository, systemRoot: string, customRoot: string): EdmIpcContext {
  const str = (p: Payload, key: string): string => String(p[key] ?? '')
  const obj = (p: Payload, key: string): Payload => (p[key] as Payload) ?? {}
  return {
    repo, outputRoot: '', str, obj,
    assertMutable: async () => {},
    systemEditable: () => true,
    assertSystemEditable: () => {},
    confine: (root: string, file: string): string => path.resolve(root, file),
    resolveEdmRoot: () => systemRoot,
    resolveContentRoot: (source: string): string => (source === 'custom' ? customRoot : systemRoot),
    resolveOverrideRoot: () => customRoot,
    resolveSamplesRoot: () => customRoot,
    relOf: (file: string): string => file,
  }
}

/** 造一个最小系统片段版本目录（族 meta + 版本 meta/njk） */
function addFragmentVersion(root: string, family: string, dir: string, name: string): void {
  const base = path.join(root, 'elab', 'fragment', family)
  mkdirSync(path.join(base, dir), { recursive: true })
  writeFileSync(path.join(base, 'meta.yaml'), `code: ${family}\nname: ${family}\n`)
  writeFileSync(path.join(base, dir, 'meta.yaml'), `version: 1\ncode: ${dir}\nname: ${name}\nfields: []\n`)
  writeFileSync(path.join(base, dir, 'fragment.njk'), '<div>ok</div>')
}

describe('content:reseed 重新播种（免重启刷新邮件组装下拉）', () => {
  it('注册了 content:reseed，调用后新增的系统版本进入 DB', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'sshk-reseed-'))
    dirs.push(dir)
    const repo = new Repository(path.join(dir, 'db.json'))
    const systemRoot = path.join(dir, 'edm')
    const customRoot = path.join(dir, 'custom')
    mkdirSync(systemRoot, { recursive: true })

    const handlers = new Map<string, ActionHandler>()
    registerContentActions(makeCtx(repo, systemRoot, customRoot), handlers)
    expect(handlers.has('content:reseed')).toBe(true)

    // 首次播种：只有 v1
    addFragmentVersion(systemRoot, 'card', 'v1', '卡片一')
    await handlers.get('content:reseed')!({})
    let versions = await repo.list<FragmentVersion>('fragmentVersions', { archived: false })
    expect(versions.some((v) => v._id === 'frgv_sys_elab_card_v1')).toBe(true)

    // 新增 v2 后再次 reseed：DB 即时可见（免重启）
    addFragmentVersion(systemRoot, 'card', 'v2', '卡片二')
    await handlers.get('content:reseed')!({})
    versions = await repo.list<FragmentVersion>('fragmentVersions', { archived: false })
    expect(versions.some((v) => v._id === 'frgv_sys_elab_card_v2')).toBe(true)
  })
})
