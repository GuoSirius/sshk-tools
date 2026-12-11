import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  atomicWriteJson,
  checkpointMatches,
  isMultipartCheckpoint,
  readJsonChecked,
  readRangeMeta,
  readSlice,
  reconcileCheckpointParts,
  rmForce,
  type MultipartCheckpoint,
} from './transfer-fs-core'

let dir = ''
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = '' })

function tmp(): string { dir = mkdtempSync(join(tmpdir(), 'sshk-xfer-core-')); return dir }

function cp(over: Partial<MultipartCheckpoint> = {}): MultipartCheckpoint {
  return {
    type: 'multipart', uploadId: 'up-1', key: '/a.zip', localPath: '/tmp/a.zip',
    size: 100, mtimeMs: 1234, partSize: 50,
    parts: [{ partNumber: 1, size: 50, etag: 'e1' }],
    ...over,
  }
}

describe('readSlice 分片读', () => {
  it('按 [start,end) 读区段，零长度返回空 Buffer', async () => {
    const f = join(tmp(), 'src.bin')
    writeFileSync(f, 'abcdef')
    expect((await readSlice(f, 1, 4)).toString()).toBe('bcd')
    expect((await readSlice(f, 3, 3)).length).toBe(0)
  })
})

describe('JSON 读写判别式', () => {
  it('readJsonChecked：合法通过、损坏/不符返回 null', () => {
    const f = join(tmp(), 'x.json')
    writeFileSync(f, '{"n":1}')
    expect(readJsonChecked(f, (r): r is { n: number } => !!r && typeof (r as { n?: unknown }).n === 'number')).toEqual({ n: 1 })
    writeFileSync(f, 'bad json')
    expect(readJsonChecked(f, (r): r is object => !!r)).toBeNull()
  })

  it('isMultipartCheckpoint 只认 type/uploadId/parts 齐全', () => {
    expect(isMultipartCheckpoint(cp())).toBe(true)
    expect(isMultipartCheckpoint({ type: 'multipart', uploadId: 'u' })).toBe(false)
    expect(isMultipartCheckpoint(null)).toBe(false)
  })

  it('atomicWriteJson 原子落盘且无 .tmp 残留', () => {
    const f = join(tmp(), 'atom.json')
    atomicWriteJson(f, { ok: true })
    expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual({ ok: true })
    let leftover = false
    try { readFileSync(`${f}.tmp`); leftover = true } catch { /* 无残留 */ }
    expect(leftover).toBe(false)
  })

  it('rmForce 幂等（不存在不抛）', () => {
    const f = join(tmp(), 'gone')
    rmForce(f)
    rmForce(f)
    expect(true).toBe(true)
  })
})

describe('readRangeMeta 断点续传元数据', () => {
  it('过滤非有限区间、归一化 size/partSize', () => {
    const f = join(tmp(), 'part.json')
    writeFileSync(f, JSON.stringify({ size: '100', fingerprint: 'fp', partSize: '50', ranges: [{ start: 0, end: 49 }, { start: NaN, end: 10 }] }))
    expect(readRangeMeta(f)).toEqual({ size: 100, fingerprint: 'fp', partSize: 50, ranges: [{ start: 0, end: 49 }] })
  })

  it('损坏/无 fingerprint 返回 null', () => {
    const f = join(tmp(), 'part.json')
    writeFileSync(f, '{bad')
    expect(readRangeMeta(f)).toBeNull()
    writeFileSync(f, '{"ranges":[]}')
    expect(readRangeMeta(f)).toBeNull()
  })
})

describe('checkpointMatches / reconcileCheckpointParts', () => {
  const cur = { key: '/a.zip', localPath: '/tmp/a.zip', size: 100, mtimeMs: 1234 }

  it('源 path/size/mtime 任一不符即 false', () => {
    expect(checkpointMatches(cp(), cur)).toBe(true)
    expect(checkpointMatches(cp(), { ...cur, key: '/b.zip' })).toBe(false)
    expect(checkpointMatches(cp(), { ...cur, size: 999 })).toBe(false)
    expect(checkpointMatches(cp(), { ...cur, mtimeMs: 999 })).toBe(false)
  })

  it('只保留服务端存在且大小一致的片', () => {
    const c = cp({ parts: [
      { partNumber: 1, size: 50, etag: 'e1' },
      { partNumber: 2, size: 50, etag: 'e2' },
    ] })
    reconcileCheckpointParts(c, [{ partNumber: 1, size: 50 }, { partNumber: 2, size: 40 }])
    expect(c.parts.map((p) => p.partNumber)).toEqual([1])
  })
})
