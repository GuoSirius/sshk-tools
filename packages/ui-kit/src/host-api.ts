/**
 * 兼容再导出（A3 · 2026-12-11）：实现已下沉 @sshk/shared（纯逻辑、零 DOM 框架依赖）。
 * 外部消费者从 @sshk/ui-kit 具名导入不变，本文件仅保留桥接，避免 breaking change。
 */
export {
  hasHostApi,
  hostApiMissing,
  callHostApi,
  reloadHostWindow,
  HOST_API_STALE_HINT,
} from '@sshk/shared'
export type { HostApiSpec } from '@sshk/shared'
