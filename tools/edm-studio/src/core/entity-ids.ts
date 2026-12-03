/**
 * EDM 实体确定性 ID：文件真相源（品牌/族 code + 版本 dir）→ DB id。
 *
 * 单一真相源：播种（main/edm-seed.ts）与目录并集（core/catalog-union.ts）必须用同一套
 * 规则，否则「文件导入向导」从 catalog 选出的版本无法映射到 mail:save 需要的 DB id
 * （plans/15 端到端断链修复）。
 *
 * 规则（2026-11-23 方案 B，最终口径）：
 * - 品牌：system / custom 统一 `brd_<code>`（不做启动迁移）；
 * - 族 / 版本：保留 sys / custom 前缀，`dir` 为空折叠为 `default`；
 * - 全部为确定性字符串拼接，与 ULID 天然不冲突，幂等播种不重复。
 */

export type EdmOrigin = 'system' | 'custom'

/** 品牌统一 ID（系统 / 自定义同名品牌共用，自定义增量片段可复用系统模板） */
export const unifiedBrandId = (code: string): string => `brd_${code}`

/** 版本目录名：空目录（default 版本的 dir='' 情形）折叠为 default */
const versionDir = (dir: string): string => dir || 'default'

export const fragmentEntityId = (brand: string, fam: string, origin: EdmOrigin): string =>
  origin === 'custom' ? `cus_frg_${brand}_${fam}` : `frg_sys_${brand}_${fam}`

export const fragmentVersionEntityId = (brand: string, fam: string, dir: string, origin: EdmOrigin): string =>
  origin === 'custom'
    ? `cus_frgv_${brand}_${fam}_${versionDir(dir)}`
    : `frgv_sys_${brand}_${fam}_${versionDir(dir)}`

export const templateEntityId = (brand: string, fam: string, origin: EdmOrigin): string =>
  origin === 'custom' ? `cus_tpl_${brand}_${fam}` : `tpl_sys_${brand}_${fam}`

export const templateVersionEntityId = (brand: string, fam: string, dir: string, origin: EdmOrigin): string =>
  origin === 'custom'
    ? `cus_tplv_${brand}_${fam}_${versionDir(dir)}`
    : `tplv_sys_${brand}_${fam}_${versionDir(dir)}`
