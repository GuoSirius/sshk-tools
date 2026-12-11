/**
 * 工具发现共享纯逻辑（审计 B6 · 2026-12-11）：main/discovery.ts 与 renderer/discovery.ts
 * 原本逐字重复 toolIdOf / builtinIncluded 两份，收口到宿主内部纯函数层（app-shared，非 packages/shared——
 * 仅宿主消费且依赖构建裁剪入参，按 §1.3 能力归属判据不上提公共包）。
 * 构建期常量 __SSHK_BUILD_TOOLS__ 不作为模块级状态，改为显式传参，main/renderer 各自读注入值传入。
 */

export interface BuildToolsSelection {
  mode: 'all' | 'list'
  ids: string[] | null
  pulledIn: string[] | null
}

/** 从 tools/<id>/... 的 glob 路径取目录名（= manifest.id）；反斜杠按 POSIX 处理 */
export function toolIdOf(path: string): string {
  return path.replace(/\\/g, '/').match(/\/tools\/([^/]+)\//)?.[1] ?? ''
}

/** X5-A 构建裁剪：该工具 id 是否随本次构建纳入 */
export function builtinIncluded(builtin: BuildToolsSelection, id: string): boolean {
  return builtin.mode === 'all' || (builtin.ids ?? []).includes(id)
}
