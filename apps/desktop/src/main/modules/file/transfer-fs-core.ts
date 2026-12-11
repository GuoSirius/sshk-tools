/**
 * fs 传输队列的纯文件逻辑（A6 · 2026-12-11 审计方案B 拆分）：
 * 检查点/区间元数据的 JSON 读写、原子写、源文件分片读、服务端分片比对——
 * 无 electron / 无引擎状态（this.tasks 等），可用临时目录单测覆盖。
 * 引擎 FsTransferEngine 仅保留状态机（队列/并发/暂停取消/进度），调用本模块处理文件副作用。
 */
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import fsPromises from 'node:fs/promises'

/** 分片上传检查点（`userData/fs-transfer/checkpoints/<taskId>.json`） */
export interface MultipartCheckpoint {
  type: 'multipart'
  uploadId: string
  key: string
  localPath: string
  size: number
  mtimeMs: number
  partSize: number
  parts: { partNumber: number; size: number; etag: string }[]
}

/** 下载区间元数据（源指纹变更即废弃） */
export interface RangeMeta {
  size: number
  fingerprint: string
  partSize: number
  ranges: { start: number; end: number }[]
}

/** 本地文件分片读（上传 multipart 用；读 [start,end) 区段） */
export async function readSlice(localPath: string, start: number, end: number): Promise<Buffer> {
  const len = Math.max(0, end - start)
  if (len === 0) return Buffer.alloc(0)
  const fh = await fsPromises.open(localPath, 'r')
  try {
    const buf = Buffer.alloc(len)
    const { bytesRead } = await fh.read(buf, 0, len, start)
    return bytesRead === len ? buf : buf.subarray(0, bytesRead)
  } finally {
    await fh.close()
  }
}

/** 安全读取 JSON（损坏/格式不符返回 null，不抛） */
export function readJsonChecked<T>(file: string, isValid: (raw: unknown) => raw is T): T | null {
  try {
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
    return isValid(raw) ? raw : null
  } catch {
    return null
  }
}

/** tmp+rename 原子写（崩溃/断电不落半截；失败清 tmp 并回调告警） */
export function atomicWriteJson(file: string, data: unknown, onWarn?: (msg: string) => void): void {
  const tmp = `${file}.tmp`
  try {
    writeFileSync(tmp, JSON.stringify(data), 'utf8')
    renameSync(tmp, file)
  } catch (err) {
    onWarn?.((err as Error).message)
    try { rmSync(tmp, { force: true }) } catch { /* 忽略 */ }
  }
}

/** 检查点判别式 */
export function isMultipartCheckpoint(raw: unknown): raw is MultipartCheckpoint {
  if (!raw || typeof raw !== 'object') return false
  const c = raw as Partial<MultipartCheckpoint>
  return c.type === 'multipart' && typeof c.uploadId === 'string' && Array.isArray(c.parts)
}

/** 区间元数据判别式（字段类型校验 + ranges 元素过滤由 readRangeMeta 完成） */
function isRangeMeta(raw: unknown): raw is RangeMeta {
  if (!raw || typeof raw !== 'object') return false
  const m = raw as Partial<RangeMeta>
  return typeof m.fingerprint === 'string' && Array.isArray(m.ranges)
}

/** 读取区间元数据（字段类型过滤，损坏返回 null） */
export function readRangeMeta(file: string): RangeMeta | null {
  return readJsonChecked(file, (raw): raw is RangeMeta => {
    if (!isRangeMeta(raw)) return false
    raw.size = Number(raw.size) || 0
    raw.partSize = Number(raw.partSize) || 0
    raw.ranges = raw.ranges.filter((r) => Number.isFinite(r?.start) && Number.isFinite(r?.end))
    return true
  })
}

/** 检查点是否与当前源文件匹配（path/size/mtime 任一不符即废弃重开） */
export function checkpointMatches(
  cp: MultipartCheckpoint,
  cur: { key: string; localPath: string; size: number; mtimeMs: number },
): boolean {
  return cp.key === cur.key && cp.localPath === cur.localPath && cp.size === cur.size && cp.mtimeMs === cur.mtimeMs
}

/** 服务端分片比对：只保留服务端确实存在且大小一致的片（重试/重启续传正确性） */
export function reconcileCheckpointParts(
  cp: MultipartCheckpoint,
  serverParts: { partNumber: number; size: number }[],
): void {
  const serverMap = new Map(serverParts.map((p) => [p.partNumber, p]))
  cp.parts = cp.parts.filter((p) => {
    const s = serverMap.get(p.partNumber)
    return s != null && s.size === p.size
  })
}

/** 删除文件（force，忽略不存在/权限错误） */
export function rmForce(file: string): void {
  try { rmSync(file, { force: true }) } catch { /* 忽略 */ }
}
