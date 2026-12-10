import os from 'node:os'
import path from 'node:path'
import { MIME_BY_EXT, TOOL_IDS, parseByteRange } from '@sshk/shared'
import { normalizeUploadConfig, resolveUploadTool } from '@sshk/upload-core/types'

/**
 * localres:// 白名单纯逻辑（无 electron 依赖，供单测）：
 * 允许根 = 全局本地上传目录 + 各工具 localDir 覆盖 + 媒体临时目录（readMedia 下载落点）；
 * 仅放行图片/音视频扩展名，防目录遍历/任意读。
 * 审计 B1/B4（2026-12-10）：MIME 取值与 Range 解析收口到 @sshk/shared 唯一口径；
 * **放行扩展名清单仍在此处显式维护**（安全白名单不随共享表自动扩大）。
 */
const RES_EXTS = [
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.avif',
  // 音视频（readMedia 流式落盘到媒体临时目录，localres 回放；Range 由 local-res.ts 处理）
  '.mp4', '.m4v', '.webm', '.ogv', '.mp3', '.wav', '.ogg', '.oga', '.m4a', '.flac', '.aac',
] as const

export const RES_MIME_BY_EXT: Record<string, string> = Object.fromEntries(
  RES_EXTS.map((e) => [e, MIME_BY_EXT[e]!]),
)

/** 媒体临时目录（fs.readMedia 下载落点）：精确固定到这一个子目录，不放行整个 tmp */
export const MEDIA_TMP_DIR = path.resolve(os.tmpdir(), 'sshk-media')

/** 缩略图缓存目录（网格视图可配置开启）：同样精确固定单一子目录，24h 启动清理 + 2000 张上限 */
export const THUMB_TMP_DIR = path.resolve(os.tmpdir(), 'sshk-thumbs')

interface ConfigLike {
  get(key: string): unknown
}

export function collectResRoots(config: ConfigLike): string[] {
  const roots: string[] = [MEDIA_TMP_DIR, THUMB_TMP_DIR]
  try {
    const cfg = normalizeUploadConfig(config.get('app.upload'))
    if (cfg.local.defaultDir) roots.push(path.resolve(cfg.local.defaultDir))
  } catch {
    // 配置缺失/损坏时忽略，剩余根目录继续生效
  }
  for (const id of Object.values(TOOL_IDS)) {
    try {
      const tool = resolveUploadTool(config.get(`tools.${id}.upload`))
      if (tool.overrides.localDir) roots.push(path.resolve(tool.overrides.localDir))
    } catch {
      // 工具未配置上传通道时忽略
    }
  }
  return [...new Set(roots)]
}

export function isAllowedResPath(p: string, roots: string[]): boolean {
  if (!RES_MIME_BY_EXT[path.extname(p).toLowerCase()]) return false
  return roots.some((root) => p === root || p.startsWith(root + path.sep))
}

export { parseByteRange }
