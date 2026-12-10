/**
 * 目标路径输入解析（2026-12-10 用户定版，纯逻辑供单测）：
 * 文件系统内操作（新建目录/新建文件/移动/复制/解压到）手输多级路径的统一语义——
 * - 以 `/` 开头 → 从通道根开始（`/a/b/c`）
 * - 不以 `/` 开头 → 相对当前目录（baseDir）创建/进入（`a/b/c` = 当前目录下 a/b/c）
 * - 多级目录不存在自动创建（mkdir 三驱动均递归；云为隐式目录）
 * - `\` 归一为 `/`；`.` / `..` 段非法
 * 上传选择目录（无文件系统上下文）不适用本模块：一律通道根语义，见主进程 resolveLocalDirOverride。
 * @returns 绝对路径（根 = '/'）；非法输入返回 null
 */
export function resolvePathInput(raw: string, baseDir: string): string | null {
  const s = String(raw ?? '').trim().replace(/\\/g, '/')
  const segs = s.split('/').map((p) => p.trim()).filter(Boolean)
  if (segs.some((p) => p === '.' || p === '..')) return null
  if (!segs.length) return '/' // 空输入 = 根（调用方按场景拒绝或接受）
  const base = baseDir === '/' ? [] : baseDir.split('/').filter(Boolean)
  const full = s.startsWith('/') ? segs : [...base, ...segs]
  return `/${full.join('/')}`
}

/** 路径的父目录（根 = '/'）；`/a` 与 `/` 的父都是根 */
export function parentOf(p: string): string {
  const i = p.lastIndexOf('/')
  return i <= 0 ? '/' : p.slice(0, i)
}
