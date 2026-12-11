/**
 * 云/远程读操作的「代次协调」纯逻辑（E3/F1 · 2026-12-11）。
 *
 * 问题：renderer 的 fs:hashName / fs:thumbnail 是 request-response，切目录/切 profile 后
 * 无法取消已发出的 IPC；底层长读（云全量下载）返回时结果已无意义，还会污染缓存、占用内存。
 *
 * 方案：每个 profile 维护一个 generation（代次）。长读开始记 gen，SDK 返回后比对——
 * 代次变了说明用户已切走，丢弃结果（不写缓存、抛「已取消」）。切目录时 bump 即"取消在途"。
 *
 * 注意：这是「结果作废 + 及时返回」级取消，不强制中断底层 SDK 下载（ali-oss get 无 signal
 * 支持）；对本地/瞬时读零影响。真正省流量需各 SDK 层 signal，另立需求。
 */

export class ReadCoordinator {
  private readonly gens = new Map<string, number>()

  /** 当前代次（不存在视为 0） */
  generation(profileId: string): number {
    return this.gens.get(profileId) ?? 0
  }

  /** 开始一次长读：返回开始时的代次快照 */
  begin(profileId: string): number {
    return this.generation(profileId)
  }

  /** 切目录/切 profile/显式取消：代次 +1，使在途读的结果作废 */
  bump(profileId: string): number {
    const next = this.generation(profileId) + 1
    this.gens.set(profileId, next)
    return next
  }

  /** 结果是否仍有效（未被 cancel 作废） */
  isValid(profileId: string, startedAt: number): boolean {
    return this.generation(profileId) === startedAt
  }

  /** 清某个 profile 的代次（移除 profile 时） */
  remove(profileId: string): void { this.gens.delete(profileId) }

  /** 所有已知 profile id（无参 cancel 时批量 bump） */
  allIds(): string[] { return [...this.gens.keys()] }

  get size(): number { return this.gens.size }
}
