/**
 * 图片查看器工具栏中文 tooltip 映射（纯函数，零外部依赖，可 Node 单测）。
 * viewer.js 无内置 locale，按钮 title 由 shown 回调按 data-viewer-action 改写。
 */
export const VIEWER_TOOLTIP_ZH: Record<string, string> = {
  'zoom-in': '放大',
  'zoom-out': '缩小',
  'one-to-one': '原始大小',
  reset: '复位',
  prev: '上一张',
  play: '幻灯片',
  next: '下一张',
  'rotate-left': '向左旋转',
  'rotate-right': '向右旋转',
  'flip-horizontal': '水平翻转',
  'flip-vertical': '垂直翻转',
}

/** 把 viewer 工具栏按钮的 title 改为中文（viewer 模态挂 body，全局查询） */
export function localizeViewerTooltips(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLElement>('.viewer-toolbar li[data-viewer-action]')) {
    const text = VIEWER_TOOLTIP_ZH[el.dataset.viewerAction ?? '']
    if (text) el.title = text
  }
  const close = root.querySelector<HTMLElement>('.viewer-button')
  if (close) close.title = '关闭'
}
