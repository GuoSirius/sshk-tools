/**
 * hash 相关「格式与命名」唯一口径（2026-12-10 提取统一）。
 *
 * 只放纯字符串逻辑，不引入 node:crypto——本包三端共用（renderer 也 import）。
 * 摘要计算仍由各端本地完成（Node: createHash；渲染层: Web Crypto），但
 * 「怎么把 hash 拼进文件名 / 怎么格式化 checksum」统一在此，杜绝四处分叉。
 *
 * 覆盖范围（已统一）：
 * - 内容寻址命名：file-picker 上传、文件管理重命名生成 hash 名
 * - 校验和格式：backup 导入/导出、badge-studio、edm-studio 的 sha256: 前缀
 *
 * 不在范围：鉴权/密钥指纹（dev-access / ipc-runtime / services）——语义不同，保持各自内联。
 */

/** 内容寻址名默认 hash 长度（hex 字符）：32 = 128bit，现行标准 */
export const CONTENT_HASH_LEN = 32

/** checksum 前缀（备份清单 / 源指纹共用的文本格式） */
export const SHA256_PREFIX = 'sha256:'

/** 拆分主名与后缀（POSIX 语义；点开头文件整段为主名，无后缀） */
export function splitNameExt(name: string): { base: string; ext: string } {
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return { base: name, ext: '' }
  return { base: name.slice(0, dot), ext: name.slice(dot) }
}

/**
 * 内容寻址命名骨架：`主名-<hash>.后缀`。
 * @param dotfile 'keep'（B 类上传：点开头文件保持原名）| 'hash'（重命名：主动操作，照插）
 * @param hashLen 默认 32；撞名升级时传 64（全量）
 */
export function contentAddressName(
  name: string,
  hash: string,
  opts: { dotfile?: 'keep' | 'hash'; hashLen?: number } = {},
): string {
  if (!hash) return name
  const dotfile = opts.dotfile ?? 'keep'
  const hashLen = opts.hashLen ?? CONTENT_HASH_LEN
  if (dotfile === 'keep' && name.startsWith('.')) return name
  const { base, ext } = splitNameExt(name)
  return `${base}-${hash.slice(0, hashLen)}${ext}`
}

/** 校验和文本格式：`sha256:<hex>`（各端传入自己的 digest 结果） */
export function sha256Checksum(hex: string): string {
  return `${SHA256_PREFIX}${String(hex ?? '').toLowerCase()}`
}
