/**
 * 全项目统一图片查看器（2026-12-10，需求台账 #269）：
 * 底层 viewer.js 1.15.x，提供放大/缩小/拖拽平移/旋转/翻转/键盘/自适应，
 * 全部图片查看入口共用本封装——避免 EP viewer 与自研 dialog 两套交互并存。
 *
 * 为何直接用 viewer.js 而非 v-viewer：v-viewer 5.x 的 useViewer() 依赖 Vue setup 作用域
 * （内部 onScopeDispose/onBeforeUnmount），不适合「任意组件/回调里直接调一次」的工具函数；
 * 其临时容器模式（隐藏 div + img -> new Viewer -> hidden 时 destroy）本就薄薄一层，这里内联实现。
 *
 * 设计要点：
 * - api 式调用，无需渲染 <img>，单图/多图同接口，传 src 数组即可；
 * - toolbar 中文 tooltip：viewer.js 无 locale，shown 回调按 data-viewer-action 写 title（见 image-viewer-tooltip）；
 * - 单图隐藏 prev/next/play/navbar，多图才显示翻页；
 * - hidden 后销毁实例并移除临时 DIV，避免 DOM 泄漏；
 * - 仅渲染层引用（import viewer.js 会触碰 document，主进程禁引）。
 */
import Viewer from 'viewerjs'
import 'viewerjs/dist/viewer.css'
import { localizeViewerTooltips } from './image-viewer-tooltip'

export interface OpenImageViewerOptions {
  /** 图片地址数组：dataURI / http(s) / localres:// / blob: 均可 */
  sources: string[]
  /** 起始下标（多图翻看；越界自动夹到 0） */
  index?: number
  /** 标题回调（默认 false；调用方可传函数显示文件名等） */
  title?: Viewer.TitleRenderer
  /** 查看器关闭后回调（宿主维护「查看器占用中」标志，避免全局快捷键误触发） */
  onHidden?: () => void
}

/** 临时容器：viewer.js 需要一个承载 img 的元素，api 式调用由这里代劳 */
function createGallery(sources: string[]): HTMLElement {
  const holder = document.createElement('div')
  holder.hidden = true
  holder.className = 'sshk-viewer-gallery'
  for (const src of sources) {
    const img = document.createElement('img')
    img.src = src
    holder.appendChild(img)
  }
  document.body.appendChild(holder)
  return holder
}

/**
 * 打开统一图片查看器。空 sources 直接返回 null，不抛错。
 * 返回 Viewer 实例便于高级控制；常规调用无需接收。
 */
export function openImageViewer(options: OpenImageViewerOptions): Viewer | null {
  const sources = options.sources.filter(Boolean)
  if (!sources.length) return null
  const multi = sources.length > 1
  const start = Math.max(0, Math.min(options.index ?? 0, sources.length - 1))
  const holder = createGallery(sources)

  let viewer: Viewer
  try {
    viewer = new Viewer(holder, {
      initialViewIndex: start,
      // 多图才显示翻页/缩略图导航；单图只留查看相关工具
      toolbar: {
        zoomIn: 1,
        zoomOut: 1,
        oneToOne: 1,
        reset: 1,
        prev: multi ? 1 : 0,
        play: 0,
        next: multi ? 1 : 0,
        rotateLeft: 1,
        rotateRight: 1,
        flipHorizontal: 1,
        flipVertical: 1,
      },
      navbar: multi ? 1 : 0,
      title: options.title ?? false,
      tooltip: true,
      keyboard: true,
      movable: true,
      zoomable: true,
      rotatable: true,
      scalable: true,
      transition: true,
      zIndex: 3000,
      shown() { localizeViewerTooltips(document) },
      hidden() {
        viewer.destroy()
        holder.remove()
        options.onHidden?.()
      },
    })
  } catch (err) {
    holder.remove()
    throw err
  }
  return viewer.show()
}
