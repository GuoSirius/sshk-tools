import { describe, expect, it } from 'vitest'
import { ReadCoordinator } from './read-coordinator-core'

describe('ReadCoordinator（长读代次作废）', () => {
  it('新 profile 代次为 0，acquire 返回当前快照', () => {
    const c = new ReadCoordinator()
    expect(c.generation('p1')).toBe(0)
    const t = c.acquire('p1')
    expect(t.gen).toBe(0)
    expect(t.signal.aborted).toBe(false)
    t.release()
  })

  it('bump 后代次递增，在途快照失效', () => {
    const c = new ReadCoordinator()
    const t = c.acquire('p1')
    expect(c.isValid('p1', t.gen)).toBe(true)
    expect(c.bump('p1')).toBe(1)
    expect(c.isValid('p1', t.gen)).toBe(false)
    const t2 = c.acquire('p1')
    expect(c.isValid('p1', t2.gen)).toBe(true)
    t2.release()
  })

  it('bump abort 全部在途 signal（支持的驱动真中断）', () => {
    const c = new ReadCoordinator()
    const a = c.acquire('p1')
    const b = c.acquire('p1')
    expect(a.signal.aborted).toBe(false)
    expect(b.signal.aborted).toBe(false)
    c.bump('p1')
    expect(a.signal.aborted).toBe(true)
    expect(b.signal.aborted).toBe(true)
    // bump 后新签发的 ticket 不受影响
    const next = c.acquire('p1')
    expect(next.signal.aborted).toBe(false)
    next.release()
  })

  it('release 摘除 ticket，bump 不再波及已释放的 signal', () => {
    const c = new ReadCoordinator()
    const t = c.acquire('p1')
    t.release()
    c.bump('p1')
    expect(t.signal.aborted).toBe(false)
  })

  it('remove abort 在途并清空', () => {
    const c = new ReadCoordinator()
    const t = c.acquire('p1')
    c.bump('p1')
    expect(t.signal.aborted).toBe(true)
    expect(c.size).toBe(1)
    const t2 = c.acquire('p1')
    c.remove('p1')
    expect(t2.signal.aborted).toBe(true)
    expect(c.generation('p1')).toBe(0)
    expect(c.size).toBe(0)
  })

  it('allIds 返回所有已知 profile', () => {
    const c = new ReadCoordinator()
    c.bump('p1')
    c.bump('p2')
    expect(c.allIds().sort()).toEqual(['p1', 'p2'])
  })
})
