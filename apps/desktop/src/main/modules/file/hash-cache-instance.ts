import { ReadCache } from './hash-cache-core'

/**
 * hashName 结果的进程内单例缓存（500 条 / 30min）。
 * 独立于 core 纯逻辑：core 负责算法与单测，本文件负责宿主生命周期（单例 + 失效入口）。
 */
export const hashResultCache = new ReadCache<string>({ max: 500, ttlMs: 30 * 60 * 1000 })
