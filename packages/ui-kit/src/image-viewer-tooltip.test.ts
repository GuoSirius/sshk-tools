import { describe, expect, it } from 'vitest'
import { VIEWER_TOOLTIP_ZH, localizeViewerTooltips } from './image-viewer-tooltip'

describe('图片查看器工具栏中文 tooltip', () => {
  it('覆盖缩放/平移外的全部 viewer.js 按钮', () => {
    for (const key of ['zoom-in', 'zoom-out', 'one-to-one', 'reset', 'prev', 'play', 'next', 'rotate-left', 'rotate-right', 'flip-horizontal', 'flip-vertical']) {
      expect(VIEWER_TOOLTIP_ZH[key]).toBeTruthy()
    }
  })

  it('按 data-viewer-action 改写 title，未知 action 与关闭按钮一并处理', () => {
    const items = ['zoom-in', 'rotate-right', 'unknown'].map((action) => ({
      dataset: { viewerAction: action },
      title: `Viewer ${action}`,
    }))
    const close = { title: 'Close' }
    const root = {
      querySelectorAll: () => items,
      querySelector: (sel: string) => (sel === '.viewer-button' ? close : null),
    } as unknown as ParentNode
    localizeViewerTooltips(root)
    expect(items.map((i) => i.title)).toEqual(['放大', '向右旋转', 'Viewer unknown'])
    expect(close.title).toBe('关闭')
  })
})
