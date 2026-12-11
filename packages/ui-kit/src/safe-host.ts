/**
 * 兼容再导出（A3 · 2026-12-11）：实现已下沉 @sshk/shared（纯逻辑、零 element-plus 依赖）。
 * 外部消费者从 @sshk/ui-kit 具名导入不变，本文件仅保留桥接，避免 breaking change。
 */
export { createSafeHost } from '@sshk/shared'
export type { SafeHostChannelMap } from '@sshk/shared'
