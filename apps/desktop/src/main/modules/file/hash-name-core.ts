/**
 * 重命名「生成 hash 名」纯逻辑（2026-12-10 用户需求；2026-12-10 统一到共享骨架）。
 *
 * 命名骨架委托 @sshk/shared 的 contentAddressName / splitNameExt（与 B 类上传同一口径），
 * 本层只处理重命名特有的三件事：
 * 1. 点开头文件也插 hash（dotfile:'hash'）——用户主动操作，完整接受其意图；
 * 2. 基于输入框当前值生成，后缀按决策规则补齐/沿用/提示；
 * 3. 幂等自证：已是本文件 hash 名时不重复插层、不降级位数。
 *
 * 分两层：plan（纯同步，产出候选名 + 后缀决策）→ pick（同步裁决，exists 由调用方注入）。
 * 主进程用 driver.stat 异步探测后把结果喂给 pick，保持纯逻辑可单测。
 */

import { CONTENT_HASH_LEN, contentAddressName, splitNameExt } from '@sshk/shared'

/** 全量 SHA-256 hex 长度 */
const FULL_HASH_LEN = 64
/** 形似 hash 名的尾部段（8=存量兼容；32=现行；64=撞名升级） */
const HASHED_TAIL_RE = /^(.*)-([0-9a-f]{8,64})$/i

export interface RenameHashPlan {
  /** 首选候选名（通常 32 位；幂等时保留原有位数） */
  name32: string
  /** 全量 64 位候选名 */
  name64: string
  /** 原文件名（用于幂等：候选命中自己视为可用） */
  originalName: string
  /** 输入后缀与原件不同（大小写不敏感视为一致） */
  extChanged: boolean
  /** 实际采用的后缀（含前导点；可能为空） */
  usedExt: string
  /** 原文件后缀 */
  originalExt: string
}

/** 判断尾部 hex 段是否被本文件真实 hash 自证，返回其位数（0=不自证） */
function selfProvedLen(base: string, hash: string): number {
  const m = HASHED_TAIL_RE.exec(base)
  if (!m?.[2]) return 0
  return hash.startsWith(m[2].toLowerCase()) ? m[2].length : 0
}

/**
 * 规划候选名（纯同步）：处理后缀决策与幂等自证，不触碰任何 IO。
 */
export function planRenameHashName(input: {
  /** 输入框当前值（已 trim；空串按原文件名处理） */
  inputName: string
  /** 原文件名（后缀回退来源 + 幂等自比对） */
  originalName: string
  /** 完整 SHA-256 hex（64 位） */
  fullHash: string
}): RenameHashPlan {
  const hash = String(input.fullHash ?? '').toLowerCase()
  const originalName = String(input.originalName ?? '')
  const typed = String(input.inputName ?? '').trim() || originalName

  const originalExt = splitNameExt(originalName).ext
  const typedParts = splitNameExt(typed)

  // 后缀决策：没带 → 沿用原件；带了不一致（大小写不敏感）→ 用输入的并标记提示
  const extChanged = Boolean(typedParts.ext) &&
    typedParts.ext.toLowerCase() !== originalExt.toLowerCase()
  const usedExt = typedParts.ext || originalExt

  // 幂等：主名尾部 hex 已被本文件真实 hash 自证 → 去掉旧 hash 段取干净的 stem，
  // 并保留原位数（32/64/存量 8 位），避免重复插层或把全量名降级成 32 位。
  const provedLen = selfProvedLen(typedParts.base, hash)
  const stem = provedLen ? typedParts.base.slice(0, typedParts.base.lastIndexOf('-')) : typedParts.base
  const nameWith = (len: number): string => contentAddressName(`${stem}${usedExt}`, hash, {
    dotfile: 'hash', hashLen: len,
  })
  const primaryLen = provedLen || CONTENT_HASH_LEN

  return {
    name32: nameWith(primaryLen),
    name64: nameWith(FULL_HASH_LEN),
    originalName,
    extChanged,
    usedExt,
    originalExt,
  }
}

/** 裁决结果（name 为空 = 冲突到底需用户自定义） */
export interface RenameHashPick {
  name: string
  conflict: boolean
  extChanged: boolean
  usedExt: string
  originalExt: string
}

/**
 * 同步裁决：首选名未被占用 → 用它；占用 → 全量 64；都占用 → conflict。
 * exists 由调用方注入（主进程用 driver.stat），候选命中原名视为可用（幂等）。
 */
export function pickRenameHashName(
  plan: RenameHashPlan,
  exists: (name: string) => boolean,
): RenameHashPick {
  const common = {
    extChanged: plan.extChanged,
    usedExt: plan.usedExt,
    originalExt: plan.originalExt,
  }
  if (plan.name32 === plan.originalName || !exists(plan.name32)) {
    return { ...common, name: plan.name32, conflict: false }
  }
  if (plan.name64 === plan.originalName || !exists(plan.name64)) {
    return { ...common, name: plan.name64, conflict: false }
  }
  return { ...common, name: '', conflict: true }
}
