import { describe, expect, it } from 'vitest'
import { ReadCache, readCacheKey } from './hash-cache-core'

describe('readCacheKey（指纹优先级与防碰撞）', () => {
  it('云用 etag 优先于 mtime/size', () => {
    expect(readCacheKey('p1', '/a.png', { etag: '"abc"', modified: 111, size: 9 }))
      .toBe(readCacheKey('p1', '/a.png', { etag: '"abc"', modified: 222, size: 8 }))
  })

  it('无 etag 用 modified，再退 size', () => {
    const byMtime = readCacheKey('p1', '/a', { modified: 111, size: 9 })
    expect(byMtime).toBe(readCacheKey('p1', '/a', { modified: 111, size: 8 }))
    expect(byMtime).not.toBe(readCacheKey('p1', '/a', { modified: 222, size: 9 }))
    const bySize = readCacheKey('p1', '/a', { size: 9 })
    expect(bySize).toBe(readCacheKey('p1', '/a', { size: 9 }))
    expect(bySize).not.toBe(readCacheKey('p1', '/a', { modified: 111 }))
  })

  it('profile/path/指纹任一不同即不同 key（含 | 不碰撞）', () => {
    const base = readCacheKey('p1', '/a|b', { etag: 'e1' })
    expect(base).not.toBe(readCacheKey('p2', '/a|b', { etag: 'e1' }))
    expect(base).not.toBe(readCacheKey('p1', '/ab', { etag: 'e1' }))
    expect(base).not.toBe(readCacheKey('p1', '/a|b', { etag: 'e2' }))
  })
})

describe('ReadCache（LRU + TTL + 容量）', () => {
  it('命中返回值，缺失返回 undefined', () => {
    let clock = 1000
    const c = new ReadCache<string>({ now: () => clock })
    expect(c.get('k')).toBeUndefined()
    c.set('k', 'v')
    expect(c.get('k')).toBe('v')
    expect(c.size).toBe(1)
  })

  it('超过 TTL 视为失效并清理', () => {
    let clock = 1000
    const c = new ReadCache<string>({ now: () => clock, ttlMs: 100 })
    c.set('k', 'v')
    clock += 101
    expect(c.get('k')).toBeUndefined()
    expect(c.size).toBe(0)
  })

  it('命中刷新 LRU 顺序，超容淘汰最旧', () => {
    let clock = 0
    const c = new ReadCache<string>({ max: 2, now: () => clock })
    c.set('a', '1')
    clock = 1
    c.set('b', '2')
    clock = 2
    expect(c.get('a')).toBe('1') // a 挪到队尾，b 变最旧
    clock = 3
    c.set('c', '3') // 淘汰 b
    expect(c.get('b')).toBeUndefined()
    expect(c.get('a')).toBe('1')
    expect(c.get('c')).toBe('3')
    expect(c.size).toBe(2)
  })

  it('delete / clear 显式失效', () => {
    const c = new ReadCache<number>()
    c.set('a', 1)
    c.set('b', 2)
    expect(c.delete('a')).toBe(true)
    expect(c.get('a')).toBeUndefined()
    c.clear()
    expect(c.size).toBe(0)
  })

  it('同 key 重写覆盖不增条目', () => {
    const c = new ReadCache<number>()
    c.set('a', 1)
    c.set('a', 2)
    expect(c.size).toBe(1)
    expect(c.get('a')).toBe(2)
  })
})
