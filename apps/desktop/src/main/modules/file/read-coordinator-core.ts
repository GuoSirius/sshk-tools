/**
 * 云/远程读操作的「代次协调」纯逻辑（E3/F1 · 2026-12-11）。
 *
 * 问题：renderer 的 fs:hashName / fs:thumbnail 是 request-response，切目录/切 profile 后
 * 无法取消已发出的 IPC；底层长读（云全量下载）返回时结果已无意义，还会污染缓存、占用内存。
 *
 * 方案（两层，2026-12-11 拍板「贯穿 signal，支持的彻底取消，不支持的保留现状」）：
 * 1. 代次（generation）：长读开始记快照，返回后比对——变了即用户已切走，丢弃结果。
 *    对所有通道生效（OSS/FTP 等 SDK 无 signal 的兜底）。
 * 2. AbortController 注册表：begin 时签发 signal 并登记，bump 时 abort 全部在途——
 *    支持的驱动（S3 abortSignal / SFTP stream.destroy）随之真中断，不再浪费流量。
 */

export interface ReadTicket {
  /** 签发时的代次快照（返回后用 isValid 比对） */
  readonly gen: number
  /** 取消信号：传入 driver.readBuffer({ signal })；支持的驱动真中断 */
  readonly signal: AbortSignal
  /** 读结束（成功/失败）必须调用：从注册表摘除本 ticket */
  release(): void
}

export class ReadCoordinator {
  private readonly gens = new Map<string, number>()
  private readonly inflight = new Map<string, Set<AbortController>>()

  /** 当前代次（不存在视为 0） */
  generation(profileId: string): number {
    return this.gens.get(profileId) ?? 0
  }

  /** 开始一次长读：签发 signal + 登记在途；返回 ticket（结束须 release） */
  acquire(profileId: string): ReadTicket {
    const gen = this.generation(profileId)
    const ac = new AbortController()
    let set = this.inflight.get(profileId)
    if (!set) {
      set = new Set()
      this.inflight.set(profileId, set)
    }
    set.add(ac)
    return {
      gen,
      signal: ac.signal,
      release: (): void => { set!.delete(ac) },
    }
  }

  /** 切目录/切 profile/显式取消：代次 +1，并 abort 全部在途 signal（支持的驱动真中断） */
  bump(profileId: string): number {
    const next = this.generation(profileId) + 1
    this.gens.set(profileId, next)
    const set = this.inflight.get(profileId)
    if (set) {
      for (const ac of set) ac.abort()
      set.clear()
    }
    return next
  }

  /** 结果是否仍有效（未被 cancel 作废） */
  isValid(profileId: string, startedAt: number): boolean {
    return this.generation(profileId) === startedAt
  }

  /** 清某个 profile 的代次与在途（移除 profile 时） */
  remove(profileId: string): void {
    this.gens.delete(profileId)
    const set = this.inflight.get(profileId)
    if (set) {
      for (const ac of set) ac.abort()
      set.clear()
      this.inflight.delete(profileId)
    }
  }

  /** 所有已知 profile id（无参 cancel 时批量 bump） */
  allIds(): string[] { return [...this.gens.keys()] }

  get size(): number { return this.gens.size }
}
