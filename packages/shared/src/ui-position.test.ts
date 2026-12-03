import { describe, expect, it } from 'vitest'
import { clampFloatingPosition } from './ui-position'

describe('clampFloatingPosition', () => {
  const viewport = { width: 1000, height: 800 }
  const size = { width: 200, height: 160 }

  it('空间充足时贴鼠标右下，位置不变', () => {
    expect(clampFloatingPosition(300, 400, size, viewport)).toEqual({ x: 300, y: 400 })
  })

  it('底部空间不足时向上翻转（菜单底缘在鼠标上方）', () => {
    // 800 - 780 = 20 < 160 + 4 → 上翻到 780 - 160 - 4 = 616
    expect(clampFloatingPosition(300, 780, size, viewport)).toEqual({ x: 300, y: 616 })
  })

  it('右侧空间不足时向左翻转（菜单右缘在鼠标左侧）', () => {
    // 1000 - 960 = 40 < 200 + 4 → 左翻到 960 - 200 - 4 = 756
    expect(clampFloatingPosition(960, 400, size, viewport)).toEqual({ x: 756, y: 400 })
  })

  it('右下都溢出时双向上/左翻转', () => {
    expect(clampFloatingPosition(960, 780, size, viewport)).toEqual({ x: 756, y: 616 })
  })

  it('翻转后顶部/左侧越界时钳制到 gap', () => {
    expect(clampFloatingPosition(100, 100, { width: 900, height: 700 }, viewport)).toEqual({ x: 4, y: 4 })
  })

  it('视口比浮层还小时钳制到 gap 不产生负坐标', () => {
    expect(clampFloatingPosition(500, 500, { width: 1200, height: 900 }, viewport)).toEqual({ x: 4, y: 4 })
  })
})
