import { describe, expect, it } from 'vitest'
import { ReadCoordinator } from './read-coordinator-core'

describe('ReadCoordinator（长读代次作废）', () => {
  it('新 profile 代次为 0，begin 返回当前快照', () => {
    const c = new ReadCoordinator()
    expect(c.generation('p1')).toBe(0)
    expect(c.begin('p1')).toBe(0)
  })

  it('bump 后代次递增，在途快照失效', () => {
    const c = new ReadCoordinator()
    const started = c.begin('p1')
    expect(c.isValid('p1', started)).toBe(true)
    expect(c.bump('p1')).toBe(1)
    expect(c.isValid('p1', started)).toBe(false)
    const started2 = c.begin('p1')
    expect(c.isValid('p1', started2)).toBe(true)
  })

  it('不同 profile 代次互相隔离', () => {
    const c = new ReadCoordinator()
    const a = c.begin('p1')
    const b = c.begin('p2')
    c.bump('p1')
    expect(c.isValid('p1', a)).toBe(false)
    expect(c.isValid('p2', b)).toBe(true)
  })

  it('多次 bump 累加', () => {
    const c = new ReadCoordinator()
    expect(c.bump('p1')).toBe(1)
    expect(c.bump('p1')).toBe(2)
    expect(c.bump('p1')).toBe(3)
  })

  it('remove 清代次', () => {
    const c = new ReadCoordinator()
    c.bump('p1')
    expect(c.size).toBe(1)
    c.remove('p1')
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
