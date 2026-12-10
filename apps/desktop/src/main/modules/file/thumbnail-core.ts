import { createHash } from 'node:crypto'
import path from 'node:path'
import { CONTENT_HASH_LEN } from '@sshk/shared'
import { RES_MIME_BY_EXT } from './local-res-rules'

/**
 * 网格缩略图缓存的纯逻辑（无 electron / 无 fs 副作用，供单测覆盖）：
 * - 缓存文件名 = hash(profileId + 路径 + mtime)，源文件改名/改内容后自动换 key，避免显示旧图；
 * - 图片可缩略判定复用 localres 白名单的 MIME 表（仅放行已知图片扩展名）。
 *
 * 缓存目录固定系统临时目录 sshk-thumbs；默认不开启（app.modules.fileManager.thumbnailCache=false）。
 * 清理策略已统一收敛到 temp-cleaner.ts（定时巡检 + TTL + 数量上限 + 在途保护）。
 */

/** 是否是可生成缩略图的图片（复用 localres 图片 MIME 白名单，svg 排除——nativeImage 不渲染 svg） */
export function isThumbableImage(name: string): boolean {
  const ext = path.extname(String(name ?? '')).toLowerCase()
  const mime = RES_MIME_BY_EXT[ext]
  return !!mime && mime.startsWith('image/') && ext !== '.svg'
}

/** 缓存文件名：sha256(profileId\0path\0modified) 前 32 位 + .jpg（JPEG 比 PNG 小一个量级） */
export function thumbCacheName(profileId: string, entryPath: string, modified?: number): string {
  const raw = `${String(profileId ?? '')}\0${String(entryPath ?? '')}\0${String(modified ?? 0)}`
  return `${createHash('sha256').update(raw).digest('hex').slice(0, CONTENT_HASH_LEN)}.jpg`
}

/** 生成缓存文件路径（dir 为系统临时目录下的 sshk-thumbs） */
export function thumbCachePath(dir: string, profileId: string, entryPath: string, modified?: number): string {
  return path.join(dir, thumbCacheName(profileId, entryPath, modified))
}
