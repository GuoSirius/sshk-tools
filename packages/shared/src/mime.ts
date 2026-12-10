/**
 * 扩展名 → MIME 唯一口径（审计 B1，2026-12-10 收口）：
 * 此前 6 处各自手写映射表（share-core 静态服务 / badge 产物内联 / edm Excel 图片 /
 * desktop os 预览 / localres 白名单 / app:// 渲染协议），值与覆盖面互相漂移。
 * 这里是全仓唯一表：**不带 charset**（charset 由 mimeWithCharset 统一追加），
 * 零依赖纯逻辑（shared 准入纪律）。新扩展名只加这一处。
 */

/** 小写、含点扩展名（`.png`）；无扩展名/隐藏文件返回空串 */
export function extOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot).toLowerCase() : ''
}

export const MIME_BY_EXT: Readonly<Record<string, string>> = {
  // 文本 / 网页
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.map': 'application/json',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.xml': 'application/xml',
  '.pdf': 'application/pdf',
  // 图片
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  // 音视频
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
  // 字体 / 二进制
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.wasm': 'application/wasm',
  '.zip': 'application/zip',
}

/** MIME 兜底：未知扩展名一律 octet-stream（下载语义，别猜） */
export const MIME_FALLBACK = 'application/octet-stream'

/** 文件名 → MIME（未知扩展名返回 octet-stream） */
export function mimeOf(name: string): string {
  return MIME_BY_EXT[extOf(name)] ?? MIME_FALLBACK
}

/** 文件名 → MIME；未知扩展名返回 null（调用方自行决定跳过或兜底，如 edm 只支持已知图片格式） */
export function mimeOfOrNull(name: string): string | null {
  return MIME_BY_EXT[extOf(name)] ?? null
}

/**
 * 位图（光栅图）扩展名子集：png/jpg/jpeg/webp/gif/bmp。
 * 收口前 badge（视觉模型入参）与 edm（Excel 内嵌图）的原表白名单完全一致，都是这六种；
 * 统一大表后若直接用 mimeOfOrNull，html/zip/mp4 等也会放行（语义放宽回归），故派生此子集还原原语义。
 * svg/avif/ico 虽属 image/*，但不在此列（矢量/图标非视觉模型可靠识别、Excel media 罕见，维持收口前行为）。
 */
export const RASTER_IMAGE_EXTS: ReadonlySet<string> = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'])

/** 文件名 → 位图 MIME；非位图扩展名（含 svg/avif/ico/html 等）返回 null */
export function rasterImageMimeOfOrNull(name: string): string | null {
  const ext = extOf(name)
  return RASTER_IMAGE_EXTS.has(ext) ? (MIME_BY_EXT[ext] ?? null) : null
}

/**
 * HTTP 响应用 MIME：文本类追加 charset（与 share-core 原表逐值一致）。
 * 规则：`text/*` 与 `application/json` 追加 `; charset=utf-8`，其余原样。
 */
export function mimeWithCharset(name: string): string {
  const mime = mimeOf(name)
  return mime.startsWith('text/') || mime === 'application/json' ? `${mime}; charset=utf-8` : mime
}
