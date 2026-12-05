/**
 * 上传去重指纹与存储命名（自 rich-text upload-dedupe 2026-11-17 迁移泛化）。
 *
 * 重复选择的判定维度：目标位置（源|桶|目录）+ 源文件名（带后缀）+ 内容 SHA-256。
 * - 文件名纳入 key：同一份内容复制多份、改成不同名字，视为不同文件，都允许上传；
 * - 内容 hash 纳入 key：同名但内容不同（改过再存）也算不同文件，不会被误当作已传过；
 * - 两者都相同才算重复（同位置、同名、同内容），不重复上传；
 * - 目标位置纳入 key：同一文件传到不同目录/来源属于不同意图，允许各传一份；
 * - Web Crypto 不可用时降级为「位置 + 文件名 + 大小」——装不上 hash 的环境也不至于完全不去重。
 */

import type { FilePickerConflict, FilePickerNaming } from './types'

export interface UploadFingerprintInput {
  /** 目标位置：sourceId|bucket|目录（与弹框的 scope 一致） */
  scope: string
  name: string
  size: number
  /** 内容 SHA-256 hex；空串表示不可用，触发降级 */
  hash: string
}

/** NUL 分隔符：文件名/目录里几乎不可能出现，避免拼接碰撞 */
const SEP = '\u0000'

/**
 * 构造去重 key = 位置 + 源文件名（带后缀）+ 内容 hash。
 * - 三条都拼进来：同名同内容同位置才算重复；改名或改内容或换位置都不重复。
 * - hash 不可用时降级用 size 顶替 hash 这一维（name 始终参与），仍不阻断上传。
 */
export function fingerprintKey(input: UploadFingerprintInput): string {
  const content = input.hash ? `h${SEP}${input.hash}` : `n${SEP}${input.size}`
  return `${input.scope}${SEP}${input.name}${SEP}${content}`
}

/** 内容寻址名里用的 hash 长度（hex 字符）：32 位 = 128bit，同目录万级同名文件 birthday 碰撞 ~5e-12。
 *  理论碰撞由探测命中后的 size 兜底 + 撞名升级全量 64 hex 名（isNameCollision / host-library）拦住（2026-12-05 狼哥拍板 8→32） */
const NAME_HASH_LEN = 32

/**
 * 内容寻址存储名：原文件名（去后缀）+ '-' + hash 前 hashLen 位 + 原后缀。
 * 例：`banner.png` → `banner-a1b2...（32位）.webp`。
 * - 同名不同内容：hash 不同 → 两个文件并存，不再互相覆盖；
 * - 同名同内容：hash 相同 → 落到同一存储名，天然幂等；
 * - hashLen 可传 hash.length 生成全量名（探测发现撞名时升级用，见 isNameCollision）。
 * hash 不可用时退回原名（此时由上传前去重兜底，仍不产生重复请求）。
 */
export function contentName(name: string, hash: string, hashLen: number = NAME_HASH_LEN): string {
  if (!hash) return name
  // 点开头的文件（.gitignore / .env / .env.local）靠【完整文件名】被工具识别，
  // 插入 hash（.gitignore-a1b2...）会让识别失效——这类文件保持原名，不改名。
  // 代价：同名不同内容的点文件仍会落在同一存储名上（覆盖），但这类文件本就极少作为上传目标。
  if (name.startsWith('.')) return name
  const dot = name.lastIndexOf('.')
  // 无后缀时整段当主名，避免生成 -hash. 的空后缀
  const base = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  return `${base}-${hash.slice(0, hashLen)}${ext}`
}

/** 已是内容寻址名 `xxx-<8~64位hex>[.ext]`（8=存量兼容；32=现行；64=撞名升级全量名；点开头文件例外，其完整名有意义） */
const HASHED_NAME_RE = /^(.*)-([0-9a-f]{8,64})(\.[^.]*)?$/i

/**
 * 探测命中后的撞名裁决（2026-12-05 狼哥拍板）：目标已有同名文件时，
 * - size 无法比对（缺省 / 0 = Provider 解析不出）→ 信任内容寻址名（32 位前缀碰撞 ~1e-31 量级）；
 * - size 可比对且不一致 → 撞名实锤（同前缀不同内容），调用方须升级全量 64 hex 名重传，
 *   绝不跳过（跳过会让邮件引用到碰撞的错误内容）也绝不覆盖。
 */
export function isNameCollision(hitSize: number | undefined, fileSize: number): boolean {
  return typeof hitSize === 'number' && hitSize > 0 && hitSize !== fileSize
}

/**
 * B 类引用类上传的统一兜底命名（plans/15 §一）：
 * - FilePicker 弹框按命名策略改过的 hash 名原样透传，杜绝双重改名；
 * - 其余入口（富文本粘贴 / 内联转存 / EDM 切图）只传原 File，在这里改成内容寻址名；
 * - 点开头文件由 contentName 保持原名（工具识别依赖完整名）。
 *
 * 形似 hash 名（`xxx-<8~64位hex>.ext`）必须「内容自证」后才透传：尾部 hex 段必须等于
 * 本文件真实内容 hash 的同长前缀（32 位现行 / 64 位撞名升级名 / 8 位存量兼容名均适用）。
 * 用户特意起的 `a-1234567a.txt` 只是碰巧撞格式（2026-12-05
 * 狼哥提出），校验不过就正常改名，杜绝误判导致同名不同内容互相覆盖。
 */
export async function ensureContentName(
  file: File,
  subtle: SubtleCrypto | null = globalThis.crypto?.subtle ?? null,
): Promise<string> {
  if (!file.name.startsWith('.') && subtle) {
    const m = HASHED_NAME_RE.exec(file.name)
    const seg = m?.[2]
    if (seg) {
      const hash = await hashFile(file, subtle)
      // 内容自证通过（自家改名产物恒通过：改名就是按同一 hash 生成的，8/32/64 位名通用）→ 原样透传；
      // 自证不过或 hash 不可用 → 走正常改名（contentName 对空 hash 回退原名，不阻断）。
      if (hash && seg === hash.slice(0, seg.length)) return file.name
    }
  }
  return contentName(file.name, await hashFile(file, subtle))
}

/**
 * 按命名/冲突策略解析实际存储名：
 * - naming=hash（默认）：内容寻址名，同名不同内容并存（现状逻辑）；
 * - naming=original + conflict=hash：同名不同内容追加 -hash32，不覆盖已有文件；
 * - naming=original + conflict=overwrite：保留原文件名，同名直接覆盖。
 * 同名同内容在两种命名下都被上传前指纹去重拦下，不会产生重复请求。
 */
export function resolveUploadName(
  name: string,
  hash: string,
  naming: FilePickerNaming = 'hash',
  conflict: FilePickerConflict = 'hash',
): string {
  if (naming === 'original' && conflict === 'overwrite') return name
  return contentName(name, hash)
}

/**
 * 计算文件内容 SHA-256（hex）。
 * 渲染层在安全上下文（dev localhost / 生产 file://）下可用 Web Crypto；
 * 取不到 subtle 或读取失败时返回空串，由 fingerprintKey 降级处理，不阻断上传。
 */
export async function hashFile(
  file: Blob,
  subtle: SubtleCrypto | null = globalThis.crypto?.subtle ?? null,
): Promise<string> {
  if (!subtle) return ''
  try {
    const buf = await file.arrayBuffer()
    const digest = await subtle.digest('SHA-256', buf)
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  } catch {
    return ''
  }
}
