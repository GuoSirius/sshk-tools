/**
 * HTTP Range 头解析唯一口径（审计 B4，2026-12-10 收口）：
 * 此前两处实现——localres 协议（parseByteRange，null=回全量）与 share-core 分享服务
 * （内联 regex，区分「头非法→200 全量」与「合法但越界→416」）——语义分叉。
 * 这里统一为三态 detailed 版 + 便捷 null 版，RFC 7233：
 * - `bytes=start-end` / `bytes=start-` / `bytes=-N`（suffix：末尾 N 字节，F-09 口径）
 * - `bytes=-0` 不可满足 → unsatisfiable（416）
 */

export type ByteRangeParse =
  | { kind: 'none' } // 无 Range 头 / 语法非法 → 调用方回 200 全量
  | { kind: 'unsatisfiable' } // 语法合法但不可满足（越界/空区间）→ 调用方回 416
  | { kind: 'ok'; start: number; end: number } // 闭区间，已按 size 钳制

export function parseByteRangeDetailed(range: string | null | undefined, size: number): ByteRangeParse {
  if (!range || size <= 0) return { kind: 'none' }
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
  if (!m || (!m[1] && !m[2])) return { kind: 'none' }
  let start: number
  let end: number
  if (!m[1]) {
    // bytes=-N：末尾 N 字节；N=0 → start=size > end → unsatisfiable
    start = Math.max(0, size - Number(m[2]))
    end = size - 1
  } else {
    start = Number(m[1])
    // RFC 7233：起点 ≥ size 不可满足（416），不得钳到末字节
    if (start >= size) return { kind: 'unsatisfiable' }
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
  }
  if (start > end || start >= size) return { kind: 'unsatisfiable' }
  return { kind: 'ok', start, end }
}

/** 便捷版（localres 语义）：null = 回 200 全量（非法与不可满足同义） */
export function parseByteRange(range: string | null | undefined, size: number): { start: number; end: number } | null {
  const r = parseByteRangeDetailed(range, size)
  return r.kind === 'ok' ? { start: r.start, end: r.end } : null
}
