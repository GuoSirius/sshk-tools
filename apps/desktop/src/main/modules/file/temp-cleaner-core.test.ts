import { describe, expect, it } from 'vitest'
import { pruneTempList, type TempFileInfo } from './temp-cleaner-core'

const DAY = 24 * 3600 * 1000
const now = 10 * DAY

function f(p: string, ageMs: number): TempFileInfo {
  return { path: p, mtimeMs: now - ageMs }
}

describe('pruneTempList · 临时目录定时清理纯逻辑', () => {
  it('TTL 过期 + 超上限淘汰最旧，保留新鲜且在限额内的', () => {
    const files = [
      f('/tmp/old.jpg', 48 * 3600 * 1000),   // 过期
      f('/tmp/f1.jpg', 1000),
      f('/tmp/f2.jpg', 2000),
      f('/tmp/f3.jpg', 3000),                // 新鲜里最旧
    ]
    // maxCount=2：old 过期；f3 超量淘汰；保留 f1/f2
    expect(pruneTempList(files, now, DAY, 2)).toEqual(['/tmp/old.jpg', '/tmp/f3.jpg'])
  })

  it('保护集（在途媒体）中的文件即使过期也不删', () => {
    const files = [f('/tmp/playing.mp4', 3 * DAY), f('/tmp/stale.mp4', 3 * DAY)]
    const protectedPaths = new Set(['/tmp/playing.mp4'])
    expect(pruneTempList(files, now, DAY, 100, protectedPaths)).toEqual(['/tmp/stale.mp4'])
  })

  it('受保护文件不占数量上限：剩余文件按上限正常淘汰', () => {
    const files = [
      f('/tmp/playing.mp4', 1000),  // 受保护、最新
      f('/tmp/a.jpg', 5000),
      f('/tmp/b.jpg', 2000),
    ]
    // maxCount=1：protected 排除后 a/b 两个新鲜，淘汰最旧 a（age 5000 > 2000），留 b
    expect(pruneTempList(files, now, DAY, 1, new Set(['/tmp/playing.mp4']))).toEqual(['/tmp/a.jpg'])
  })

  it('未过期且未超上限 → 空；maxCount=-1 表示不限数量，只按 TTL', () => {
    expect(pruneTempList([f('/tmp/a.jpg', 1000)], now, DAY, 10)).toEqual([])
    expect(pruneTempList([f('/tmp/a.jpg', 1000), f('/tmp/b.jpg', 2000)], now, DAY, -1)).toEqual([])
    expect(pruneTempList([f('/tmp/old.jpg', 2 * DAY)], now, DAY, -1)).toEqual(['/tmp/old.jpg'])
  })

  it('空目录返回空', () => {
    expect(pruneTempList([], now, DAY, 2000)).toEqual([])
  })
})
