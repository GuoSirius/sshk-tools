import { createHash } from 'node:crypto'
import { AppError } from '@sshk/shared'
import type { FsCore } from './runtime'
import { pickRenameHashName, planRenameHashName } from './hash-name-core'
import { readCacheKey } from './hash-cache-core'

/**
 * hash 结果缓存（E3/F1 · 2026-12-11 拍板）：云端算 SHA-256 需全量下载，同一文件重复点重复下。
 * key = profileId|路径|etag/mtime，命中跳过下载；500 条/30min 进程内有效，写操作后由调用方失效。
 */
import { hashResultCache } from './hash-cache-instance'

/**
 * 重命名弹窗「生成 hash 名」（2026-12-10 用户需求）：
 * 基于输入框当前值 + 文件内容 SHA-256，按 B 类命名规则生成 `主名-<hash32>.后缀`，
 * 32 位撞名升级全量 64 位，再撞则提示用户自定义（绝不静默覆盖）。
 *
 * hash 在主进程用 driver.readBuffer 读源字节后一次摘要——只回传 64 位 hex 与结果名，
 * 不把文件字节送过 IPC（避免 base64 膨胀）；全通道统一走 driver，云/远程首次需下载。
 */

export interface FsHashNameRequest {
  profileId: string
  /** 源文件内部绝对路径（通道根相对，前导 /） */
  path: string
  /** 输入框当前值（可已改名/改后缀）；渲染层已 trim */
  name: string
}

export interface FsHashNameResult {
  /** 完整 SHA-256 hex（64 位），渲染层展示在输入框下方 */
  hash: string
  /** 最终名字；空串 = 32/64 都冲突，需用户自定义 */
  name: string
  /** 是否被占用到无解 */
  conflict: boolean
  /** 输入后缀与原文件不一致（提示用户） */
  extChanged: boolean
  /** 实际采用的后缀 */
  usedExt: string
  /** 原文件后缀 */
  originalExt: string
}

/**
 * 计算源文件 SHA-256 并生成候选 hash 名；冲突探测经 driver.stat（全通道可用）。
 * 目录直接拒绝（无内容可哈希）；读失败/无权限由 AppError 透传给渲染层提示。
 */
export async function hashName(core: FsCore, req: FsHashNameRequest, signal?: AbortSignal): Promise<FsHashNameResult> {
  const profileId = String(req?.profileId ?? '')
  const entryPath = core.assertPath(req?.path ?? '')
  if (entryPath === '/') throw new AppError('目录无法生成 hash 名', 'validation')

  const typedName = String(req?.name ?? '').trim()
  if (!typedName || /[\\/]/.test(typedName)) throw new AppError('请先输入合法文件名（不含斜杠）', 'validation')

  const { driver } = core.resolve(profileId)
  const stat = await driver.stat(entryPath)
  if (!stat.exists) throw new AppError('源文件不存在（可能已被删除）', 'io')
  if (stat.isDir) throw new AppError('目录无法生成 hash 名', 'validation')

  // 云/远程文件全量下载昂贵：按 etag/mtime 命中缓存则跳过下载；本地文件零成本可直接算，不占缓存
  const ck = readCacheKey(profileId, entryPath, stat)
  const cached = hashResultCache.get(ck)
  let hash: string
  if (cached) {
    hash = cached
  } else {
    // signal 取消：S3/SFTP 真中断下载；OSS/FTP 忽略（调用方代次校验兜底作废）
    const { data } = await driver.readBuffer(entryPath, { signal })
    hash = createHash('sha256').update(data).digest('hex')
    if (stat.etag || stat.modified != null) hashResultCache.set(ck, hash)
  }

  // 原名取路径最后一段（幂等自比对 + 后缀回退参考），输入名是用户当前值
  const originalName = entryPath.slice(entryPath.lastIndexOf('/') + 1)
  const plan = planRenameHashName({ inputName: typedName, originalName, fullHash: hash })

  // 异步探测两个候选名是否占用（并行），再回放给同步裁决函数保持纯逻辑口径
  const parent = core.parentOf(entryPath)
  const fullOf = (name: string): string => (parent === '/' ? `/${name}` : `${parent}/${name}`)
  const exists = async (name: string): Promise<boolean> => {
    try { return (await driver.stat(fullOf(name))).exists } catch { return false }
  }
  const [n32Taken, n64Taken] = await Promise.all([exists(plan.name32), exists(plan.name64)])
  const taken = new Set<string>()
  if (n32Taken) taken.add(plan.name32)
  if (n64Taken) taken.add(plan.name64)

  const picked = pickRenameHashName(plan, (n) => taken.has(n))
  return { hash, ...picked }
}
