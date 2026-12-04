/**
 * 切图目录扫描深度口径（2026-12-04 用户定版）：
 * 只扫「本级目录 + 第一级子目录」内的图片，递归一级即止，更深层级不扫。
 * 纯函数无 I/O，主进程 walk 与单测共用同一深度判定，防止两处口径漂移。
 */

/** 最大递归深度：0=仅本级；1=本级 + 一级子目录（用户定版） */
export const CUT_SCAN_MAX_DEPTH = 1

/**
 * 当前遍历层级是否允许继续扫描（含文件与子目录）。
 * depth 为相对根目录的层级：根目录=0，一级子目录=1，二级子目录=2…
 */
export function cutDepthAllowed(depth: number, maxDepth = CUT_SCAN_MAX_DEPTH): boolean {
  return Number.isInteger(depth) && depth >= 0 && depth <= maxDepth
}

/**
 * 相对路径的目录层级（POSIX 分隔）：'a.png'→0，'sub/a.png'→1，'sub/x/b.png'→2。
 * 用于 walk 由 rel 反推 depth，供 cutDepthAllowed 判定。
 */
export function cutRelDepth(rel: string): number {
  return Math.max(0, String(rel ?? '').split('/').filter(Boolean).length - 1)
}

/**
 * 切图相对路径 → 一级子目录名（仅一级）：`a.png`→''，`sub/a.png`→'sub'，`sub/x/a.png`→'sub'。
 * 用于把一级子目录内的切图上传到「选定目标下的同名子目录」（2026-12-04 用户要求）。
 */
export function cutFirstSubDir(rel: string): string {
  const seg = String(rel ?? '').split('/').filter(Boolean)
  return seg.length > 1 ? seg[0]! : ''
}

/** 上传目标的最小结构（与 file-picker FilePickerTarget 同形，避免 core 依赖 packages） */
export interface CutUploadTarget {
  localDir?: string
  remotePath?: string
  bucket?: string
  prefix?: string
}

/**
 * 在上传目录下追加子目录（跨平台纯函数）：
 * - local：文件系统路径，保留原分隔符风格（Windows `\` / POSIX `/`），空根直接返回子目录名；
 * - cloud/remote：统一 `/a/b/c` 口径（恒带前导 `/`，根 `/`）。
 */
export function joinUploadDir(baseDir: string, subDir: string, type: 'local' | 'remote' | 'cloud'): string {
  const sub = String(subDir ?? '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  if (!sub) return String(baseDir ?? '')
  if (type === 'local') {
    const root = String(baseDir ?? '').trim().replace(/[\\/]+$/, '')
    if (!root) return sub
    const sep = root.includes('\\') && !root.includes('/') ? '\\' : '/'
    return `${root}${sep}${sub}`
  }
  const seg = String(baseDir ?? '').replace(/\\/g, '/').split('/').filter(Boolean)
  return `/${[...seg, sub].join('/')}`
}

/**
 * 按切图的一级子目录派生上传目标：子目录图片落到「选定目标 / 同名子目录」，本级图片走原目标。
 * 保留 bucket 等其它字段（桶不变，只改目录）。
 */
export function deriveCutTarget(
  base: CutUploadTarget,
  subDir: string,
  type: 'local' | 'remote' | 'cloud',
): CutUploadTarget {
  if (!subDir) return { ...base }
  if (type === 'local') return { ...base, localDir: joinUploadDir(base.localDir ?? '', subDir, 'local') }
  if (type === 'remote') return { ...base, remotePath: joinUploadDir(base.remotePath ?? '', subDir, 'remote') }
  return { ...base, prefix: joinUploadDir(base.prefix ?? '', subDir, 'cloud') }
}
