/** 浮层（右键菜单等）定位：按实际渲染尺寸自动翻转/钳制到视口内。纯函数、无 DOM 依赖，主进程/渲染进程共用。 */

export interface FloatingSize {
  width: number
  height: number
}

export interface FloatingPosition {
  x: number
  y: number
}

/**
 * 计算浮层在视口内的最终位置。
 * - 默认贴鼠标右下；右侧空间不足则向左翻转（浮层右缘落在鼠标左侧），底部空间不足则向上翻转（浮层底缘落在鼠标上方）。
 * - 翻转后仍越界（或视口比浮层还小）时钳制到 [gap, 视口尺寸 - 浮层尺寸 - gap]。
 */
export function clampFloatingPosition(
  x: number,
  y: number,
  size: FloatingSize,
  viewport: FloatingSize,
  gap = 4,
): FloatingPosition {
  const nextX = x + size.width + gap > viewport.width ? x - size.width - gap : x
  const nextY = y + size.height + gap > viewport.height ? y - size.height - gap : y
  const maxX = Math.max(gap, viewport.width - size.width - gap)
  const maxY = Math.max(gap, viewport.height - size.height - gap)
  return {
    x: Math.min(Math.max(gap, nextX), maxX),
    y: Math.min(Math.max(gap, nextY), maxY),
  }
}
