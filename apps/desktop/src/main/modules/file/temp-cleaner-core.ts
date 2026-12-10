/**
 * 临时目录清理的通用纯逻辑（无 electron / 无 fs 副作用，供单测覆盖）：
 * 对任意「文件列表 + 当前时间」算出该删哪些——TTL 过期 + 超数量上限淘汰最旧。
 *
 * 治理对象（2026-12-10 用户要求：定时清理 + 限量，避免僵尸文件爆盘）：
 * - sshk-media（媒体边下边播落盘；含 edm-sample-shot 子目录，用完即删但纳入兜底）
 * - sshk-thumbs（网格缩略图缓存，可配置开启）
 *
 * 保护集 protectedPaths：正在边下边播的文件绝不能被清理（localres 会话还会读）。
 * 清理是增强能力：任何单项失败都只删单个文件，不影响其它、不影响功能。
 */

export interface TempFileInfo {
  /** 绝对路径（用于与保护集比对 + 删除） */
  path: string
  /** 修改时间（毫秒） */
  mtimeMs: number
}

/**
 * 算出待清理文件：TTL 过期 + 超上限的最旧，跳过保护集。
 * @param files 文件列表（调用方递归扫描得到）
 * @param nowMs 当前时间（毫秒，注入便于单测）
 * @param ttlMs 过期阈值
 * @param maxCount 数量上限（按剩余新鲜文件计；负数=不限）
 * @param protectedPaths 受保护绝对路径集合（在途媒体）
 */
export function pruneTempList(
  files: readonly TempFileInfo[],
  nowMs: number,
  ttlMs: number,
  maxCount: number,
  protectedPaths: ReadonlySet<string> = new Set(),
): string[] {
  const candidates = files.filter((f) => !protectedPaths.has(f.path))
  const expired = candidates.filter((f) => nowMs - f.mtimeMs >= ttlMs).map((f) => f.path)
  const alive = candidates
    .filter((f) => nowMs - f.mtimeMs < ttlMs)
    .sort((a, b) => a.mtimeMs - b.mtimeMs) // 最旧在前
  const overflow = maxCount >= 0 && alive.length > maxCount
    ? alive.slice(0, alive.length - maxCount).map((f) => f.path)
    : []
  return [...expired, ...overflow]
}
