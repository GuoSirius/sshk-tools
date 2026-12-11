/**
 * 云/远程文件读结果的进程内缓存核心（纯逻辑，零 Node/SDK 依赖，可单测）。
 *
 * 用途（E3/F1 · 2026-12-11 拍板）：
 * - hashName 生成：云端算 SHA-256 要全量下载，同一文件重复点会重复下；命中缓存跳过下载。
 * - FsReadResult.readBuffer 结果同理可复用（本批仅 hashName 接入，read 保留实时性）。
 *
 * 设计（用户拍板参数）：
 * - key = profileId | 通道根相对路径 | 指纹（云用 etag、远程/本地用 modified mtime，均无则 size 兜底）；
 * - 容量 500 条、TTL 30min，进程内有效、退出即失效（不落盘、不重复造 thumbnail 的磁盘缓存）；
 * - LRU：命中挪到队尾，超时/超容淘汰；abort/失败不写入。
 */

export interface ReadCacheEntry<T> {
  value: T
  /** 写入时刻（Date.now()，由调用方注入以便单测） */
  at: number
}

/** 生成缓存 key：指纹优先 etag（云），其次 modified（远程/本地 mtime），最后 size 兜底 */
export function readCacheKey(
  profileId: string,
  path: string,
  fingerprint: { etag?: string; modified?: number; size?: number },
): string {
  const fp = fingerprint.etag || (fingerprint.modified != null ? String(fingerprint.modified) : '') || (fingerprint.size != null ? `s${fingerprint.size}` : '')
  // 分隔符用 \u0000 避免路径里含 | 造成碰撞
  return `${profileId}\u0000${path}\u0000${fp}`
}

/**
 * 轻量 LRU + TTL 缓存（Map 插入序即 LRU 序；命中 delete+set 移到队尾）。
 * 与具体实现解耦：值类型泛型 T，时钟/容量/TTL 全部参数化，便于单测。
 */
export class ReadCache<T> {
  private readonly store = new Map<string, ReadCacheEntry<T>>()

  constructor(
    private readonly opts: { max?: number; ttlMs?: number; now?: () => number } = {},
  ) {}

  private get max(): number { return this.opts.max ?? 500 }
  private get ttlMs(): number { return this.opts.ttlMs ?? 30 * 60 * 1000 }
  private get now(): number { return this.opts.now?.() ?? Date.now() }

  /** 命中（未过期）返回 value 并刷新 LRU 顺序；过期/缺失返回 undefined 并清理过期项 */
  get(key: string): T | undefined {
    const hit = this.store.get(key)
    if (!hit) return undefined
    if (this.now - hit.at > this.ttlMs) {
      this.store.delete(key)
      return undefined
    }
    this.store.delete(key)
    this.store.set(key, hit)
    return hit.value
  }

  /** 写入；超容淘汰最旧项。返回当前条目数（便于单测/诊断） */
  set(key: string, value: T): number {
    this.store.delete(key)
    this.store.set(key, { value, at: this.now })
    while (this.store.size > this.max) {
      const oldest = this.store.keys().next()
      if (oldest.done) break
      this.store.delete(oldest.value)
    }
    return this.store.size
  }

  /** 显式失效单条（文件内容变更/写操作后由调用方清） */
  delete(key: string): boolean { return this.store.delete(key) }

  /** 清空整个通道的缓存（切 profile / 目录写操作用） */
  clear(): void { this.store.clear() }

  get size(): number { return this.store.size }
}
