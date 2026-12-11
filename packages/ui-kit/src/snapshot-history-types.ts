/**
 * 产物历史版本（回滚快照）条目结构：ui-kit 弹框与工具侧共用。
 * 不引 repository 类型，避免 ui-kit → repository 反向依赖。
 */
export interface SnapshotHistoryEntry {
  id: string
  toolId: string
  rel: string
  time: string
  sizeBytes: number
}
