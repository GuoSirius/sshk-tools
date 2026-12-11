/**
 * 全项目统一图片查看器（2026-12-10，需求台账 #269）：
 * 底层 viewer.js 1.15.x，提供放大/缩小/拖拽平移/旋转/翻转/键盘/自适应，
 * 全部图片查看入口共用本封装——避免 EP viewer 与自研 dialog 两套交互并存。
 *
 * 为何直接用 viewer.js 而非 v-viewer：v-viewer 5.x 的 useViewer() 依赖 Vue setup 作用域
 * （内部 onScopeDispose/onBeforeUnmount），不适合「任意组件/回调里直接调一次」的工具函数；
 * 其 api 模式（$viewerApi：临时容器 + img -> new Viewer -> hidden 时 destroy）本就薄薄一层，这里内联实现。
 *
 * v-viewer 对齐（2026-12-11 用户拍板「参数/属性尽量跟 v-viewer 对齐」）：
 * - images      ↔ v-viewer api 模式 $viewerApi({ images, options }) 的 images（旧参数名 sources 继续兼容）
 * - options     ↔ v-viewer 的 options prop = viewer.js 原生 Options 全量透传（与内置默认合并，调用方优先）
 * - index       ↔ viewer.js initialViewIndex 选项
 * - title       ↔ viewer.js title 选项（函数形态简写；options.title 显式传参优先）
 * - ready/shown/hidden/view/viewed 等事件钩子 → 经 options 透传（shown/hidden 与内置逻辑自动串联）
 * - onHidden / onImageError / closeOnError 为本封装扩展（v-viewer 无对应物）
 *
 * 失败语义（2026-12-11 用户拍板）：默认任一图片加载失败**不销毁**查看器——源图换成内联
 * SVG 破损占位（viewer.js 在 view 时读 originalImage.src，翻到该图即占位；正查看的图直接补换画布），
 * 多图翻看不被坏图中断；onImageError 仅作通知。closeOnError=true 保留旧行为
 * （失败即 destroy 并回调），供宿主自管「失败后重开回退源」场景（文件管理直链→流式回退）。
 *
 * 其它设计要点：
 * - toolbar 中文 tooltip：viewer.js 无 locale，shown 回调按 data-viewer-action 写 title（见 image-viewer-tooltip）；
 * - 单图隐藏 prev/next/play/navbar，多图才显示翻页；
 * - hidden 后销毁实例并移除临时 DIV，避免 DOM 泄漏；
 * - 仅渲染层引用（import viewer.js 会触碰 document，主进程禁引）。
 */
import Viewer from 'viewerjs'
import 'viewerjs/dist/viewer.css'
import { localizeViewerTooltips } from './image-viewer-tooltip'

/** 破损占位图（内联 SVG）：中灰卡片在深/浅底色上都可辨，替代 viewer 画布上的空白/裂图 */
const BROKEN_PLACEHOLDER_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240" viewBox="0 0 320 240">',
  '<rect width="320" height="240" rx="14" fill="#43474f"/>',
  '<g fill="none" stroke="#9aa1ab" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">',
  '<rect x="110" y="62" width="100" height="84" rx="10"/>',
  '<circle cx="138" cy="90" r="9"/>',
  '<path d="M120 132 148 108 166 124 178 114 200 132"/>',
  '<path d="M112 62 208 146"/>',
  '</g>',
  '<text x="160" y="196" text-anchor="middle" font-family="sans-serif" font-size="22" fill="#9aa1ab">图片不可用</text>',
  '</svg>',
].join('')
const BROKEN_PLACEHOLDER = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(BROKEN_PLACEHOLDER_SVG)}`

export interface OpenImageViewerOptions {
  /** 图片地址数组：dataURI / http(s) / localres:// / blob: 均可（v-viewer api 对齐主名） */
  images?: string[]
  /** 兼容旧参数名（= images）；images 与 sources 同时给出时 images 优先 */
  sources?: string[]
  /** 起始下标（多图翻看；越界自动夹到 0）= viewer.js initialViewIndex；options.initialViewIndex 优先 */
  index?: number
  /** viewer.js 原生选项全量透传（对齐 v-viewer options prop）：与内置默认合并，调用方优先 */
  options?: Viewer.Options
  /** 标题回调（默认 false；viewer.js title 选项的函数形态简写，options.title 显式传参优先） */
  title?: Viewer.TitleRenderer
  /** 查看器关闭后回调（宿主维护「查看器占用中」标志，避免全局快捷键误触发）——本封装扩展 */
  onHidden?: () => void
  /**
   * 某张图加载失败时回调（直链过期/403/网络失败）：默认仅通知，查看器保持打开、该图显示破损占位；
   * closeOnError=true 时在实例销毁后触发，宿主可据此回退到其它源重开。——本封装扩展
   */
  onImageError?: (index: number, src: string) => void
  /** 任一图加载失败即销毁整个查看器（宿主自管失败重开场景用）；缺省 false = 破损占位不销毁。——本封装扩展 */
  closeOnError?: boolean
}

/** 内置默认选项（多图才显示翻页/缩略图导航，单图只留查看相关工具；调用方 options 逐项覆盖） */
const DEFAULT_VIEWER_OPTIONS: Viewer.Options = {
  toolbar: {
    zoomIn: 1,
    zoomOut: 1,
    oneToOne: 1,
    reset: 1,
    prev: 1,
    play: 0,
    next: 1,
    rotateLeft: 1,
    rotateRight: 1,
    flipHorizontal: 1,
    flipVertical: 1,
  },
  navbar: 1,
  title: false,
  tooltip: true,
  keyboard: true,
  movable: true,
  zoomable: true,
  rotatable: true,
  scalable: true,
  transition: true,
  zIndex: 3000,
}

/** 临时容器：viewer.js 需要一个承载 img 的元素，api 式调用由这里代劳 */
function createGallery(
  sources: string[],
  onBroken: (index: number, img: HTMLImageElement, src: string) => void,
): HTMLElement {
  const holder = document.createElement('div')
  holder.hidden = true
  holder.className = 'sshk-viewer-gallery'
  sources.forEach((src, index) => {
    const img = document.createElement('img')
    // viewer.js 无公开 error 事件；临时 img 自身 error 即加载失败信号。
    // once：单张图只报一次，避免重复通知/重复回退。
    img.addEventListener('error', () => onBroken(index, img, src), { once: true })
    img.src = src
    holder.appendChild(img)
  })
  document.body.appendChild(holder)
  return holder
}

/**
 * 打开统一图片查看器。空 images 直接返回 null，不抛错。
 * 返回 Viewer 实例便于高级控制；常规调用无需接收。
 */
export function openImageViewer(rawOptions: OpenImageViewerOptions): Viewer | null {
  const options = rawOptions ?? {}
  const sources = (options.images ?? options.sources ?? []).filter(Boolean)
  if (!sources.length) return null
  const multi = sources.length > 1
  const user = options.options ?? {}
  const start = Math.max(0, Math.min(user.initialViewIndex ?? options.index ?? 0, sources.length - 1))
  /** closeOnError 模式的失败清理标志：onImageError 触发时置位，避免随后 show/hidden 把宿主「占用中」标志误清 */
  let failed = false
  let holder: HTMLElement
  let viewer: Viewer

  // 默认（closeOnError=false）：查看器保持打开，源图换破损占位——viewer.js 在 view 时读
  // originalImage.src（dist 内 `image.src = getImageURL(originalImage) || originalImage.src`），
  // 换源后翻到该图即占位；若该图正是当前查看中的图，直接补换查看器画布上的 img。
  const handleImageError = (index: number, img: HTMLImageElement, src: string): void => {
    options.onImageError?.(index, src)
    if (options.closeOnError) {
      if (failed) return
      failed = true
      try { viewer?.destroy() } catch { /* show 前失败：实例可能未就绪 */ }
      holder?.remove()
      return
    }
    if (img.dataset.sshkBroken) return
    img.dataset.sshkBroken = '1'
    img.src = BROKEN_PLACEHOLDER
    // 当前正查看的图失败：viewer 内部展示元素（实例属性 image）仍持失效 src，直接补换占位
    try {
      const shown = (viewer as unknown as { image?: HTMLImageElement } | undefined)?.image
      if (shown && shown.complete && shown.naturalWidth === 0) shown.src = BROKEN_PLACEHOLDER
    } catch { /* 实例未就绪：忽略，翻回该图时会读到占位 src */ }
  }
  holder = createGallery(sources, handleImageError)

  try {
    viewer = new Viewer(holder, {
      ...DEFAULT_VIEWER_OPTIONS,
      navbar: multi ? DEFAULT_VIEWER_OPTIONS.navbar : 0,
      ...user,
      initialViewIndex: start,
      title: user.title ?? options.title ?? false,
      shown(event) { localizeViewerTooltips(document); user.shown?.(event) },
      hidden(event) {
        user.hidden?.(event)
        if (failed) return // closeOnError 失败路径已销毁，不能再通知宿主关闭（宿主可能已重开新实例）
        viewer.destroy()
        holder.remove()
        options.onHidden?.()
      },
    })
  } catch (err) {
    holder.remove()
    throw err
  }
  // closeOnError：图片 error 可能在 show() 前同步抛出，此时 failed 已置位，不再 show 裂图
  if (failed) return null
  return viewer.show()
}
