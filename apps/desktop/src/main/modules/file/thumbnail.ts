import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { nativeImage } from 'electron'
import { pathToFileURL } from 'node:url'
import { logger } from '@main/logger'
import type { FsCore } from './runtime'
import { THUMB_TMP_DIR } from './local-res-rules'
import { isThumbableImage, thumbCachePath } from './thumbnail-core'

/**
 * 网格视图图片缩略图（2026-12-10 用户需求，可配置 app.modules.fileManager.thumbnailCache）：
 * 缓存开 → 主进程把源图缩到 240×180 JPEG 落临时目录，返回 localres URL（零下载复用）；
 * 缓存关 → 渲染层直连显示原图（本模块不参与）。
 *
 * 三通道统一走 driver.readBuffer（本地/远程/云驱动各有实现），不区分通道类型——
 * 缓存只在用户显式开启时生成，首次下载一次、后续命中零流量。
 * 失败一律返回空串，渲染层回退直链/icon，绝不阻断浏览。
 */

/** 缩略图最长边（保持宽高比，240×180 是网格卡片 140px 宽的 1.7 倍，兼顾清晰与体积） */
const THUMB_EDGE = 240
/** 单张源图读取上限 20MB：更大的图直连浏览器缩放，避免主进程为缩略图读入超大 Buffer */
const THUMB_SOURCE_CAP = 20 * 1024 * 1024

/** 同一图的并发生成去重：key = 缓存绝对路径，value = 在途 Promise */
const inflight = new Map<string, Promise<string>>()

/** 本地缓存文件 → localres URL（与 media.ts 同款转换，localres 白名单已放行 THUMB_TMP_DIR） */
function cacheUrl(file: string): string {
  return pathToFileURL(file).href.replace(/^file:\/\//i, 'localres://')
}

/**
 * 生成/命中缩略图，返回可直接给 <img src> 的 localres URL；任何失败返回 ''（渲染层回退）。
 * req.modified 用 FsEntry.modified（毫秒），源文件变更后缓存 key 自动失效。
 */
export function thumbnail(core: FsCore, req: { profileId: string; path: string; modified?: number }, signal?: AbortSignal): Promise<string> {
  const entryPath = String(req?.path ?? '')
  if (!isThumbableImage(entryPath)) return Promise.resolve('')
  let resolved: ReturnType<FsCore['resolve']>
  let p: string
  try {
    resolved = core.resolve(req?.profileId)
    p = core.assertPath(entryPath)
  } catch {
    return Promise.resolve('')
  }
  if (p === '/') return Promise.resolve('')

  const cacheFile = thumbCachePath(THUMB_TMP_DIR, resolved.channel.id, p, req?.modified)
  if (existsSync(cacheFile)) return Promise.resolve(cacheUrl(cacheFile))

  // 并发去重：同一 key 只生成一次，等待同一个 Promise
  const pending = inflight.get(cacheFile)
  if (pending) return pending

  const task = generate(resolved, p, cacheFile, signal)
  inflight.set(cacheFile, task)
  void task.finally(() => { inflight.delete(cacheFile) })
  return task
}

async function generate(
  resolved: ReturnType<FsCore['resolve']>,
  p: string,
  cacheFile: string,
  signal?: AbortSignal,
): Promise<string> {
  try {
    const stat = await resolved.driver.stat(p)
    if (!stat.exists || stat.isDir) return ''
    if ((stat.size ?? 0) > THUMB_SOURCE_CAP) return ''

    // signal 取消：S3/SFTP 真中断下载；OSS/FTP 忽略（调用方代次校验兜底作废）
    const { data } = await resolved.driver.readBuffer(p, { signal })
    const image = nativeImage.createFromBuffer(data)
    if (image.isEmpty()) return ''

    const resized = image.resize({ width: THUMB_EDGE, height: THUMB_EDGE, quality: 'good' })
    const jpeg = resized.toJPEG(80)
    if (!jpeg?.length) return ''

    mkdirSync(THUMB_TMP_DIR, { recursive: true })
    writeFileSync(cacheFile, jpeg)
    return cacheUrl(cacheFile)
  } catch (err) {
    // 缩略图是增强功能，失败静默回退，不打扰用户、不写 error 日志噪音
    logger.warn('upload', `fs 缩略图生成失败：${resolved.channel.id}/${p} - ${(err as Error).message}`)
    return ''
  }
}
