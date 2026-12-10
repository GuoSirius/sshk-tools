import { onBeforeUnmount, onMounted, reactive, ref, type Directive } from 'vue'
import {
  isFsImageName,
  isFsVideoName,
  type FsEntry,
} from '@sshk/shared'
import { fsApi } from './fsHost'
import { pickImageDirectUrl } from './imagePreviewUrl'

/**
 * 网格视图缩略图（2026-12-10 用户需求）：
 * 能显示真实内容的优先显示——图片=缩略图/直连原图，视频=首帧封面（浏览器原生），其余=类型 icon。
 *
 * - 缓存开（app.modules.fileManager.thumbnailCache=true）：图片走主进程 fs:thumbnail 生成小图 localres URL；
 * - 缓存关（默认）：图片直连显示（本地 localres / 云远程签名 URL），零磁盘占用；
 * - 视频：直链 + `#t=0.1` 让 Chromium 解码首帧当封面，不落盘；失败回退 icon；
 * - 懒加载：IntersectionObserver 只解析进入视口的条目，且解析一次后缓存结果；
 * - 失败回退：任何异常/空 URL → 标记该 path 不可用，模板回退类型 icon，不反复重试。
 *
 * config 读写经 deps 注入（页面 .vue 持有 window.api.config，H2 零裸调门禁）。
 */
export interface FsThumbnailDeps {
  profileId: () => string
  channelType: () => string | undefined
  /** 本地通道根绝对路径（activeChannel.detail） */
  localRoot: () => string
  /** 云/远程直链解析（复用媒体直链逻辑） */
  mediaDirectUrl: (entry: FsEntry) => Promise<string>
  /** 列表滚动容器（IntersectionObserver root） */
  listEl: () => HTMLElement | null
  /** 读取缩略图缓存开关（页面用 window.api.config.get 实现） */
  readCacheEnabled: () => Promise<boolean>
  /** 订阅配置变更（页面用 window.api.config.onChanged 实现），返回退订函数 */
  onConfigChanged: (cb: () => void) => () => void
}

/** 条目缩略图形态：image=图片 URL / video=视频首帧 URL / none=回退 icon */
export type ThumbKind = 'image' | 'video' | 'none'

export function useFsThumbnails(deps: FsThumbnailDeps) {
  const cacheEnabled = ref(false)
  /** path → { kind, url }；url 为空表示形态待定（渲染层回退 icon） */
  const resolved = reactive(new Map<string, { kind: ThumbKind; url: string }>())
  /** 已解析失败 / 欠 URL 的 path：视口内不再反复重试 */
  const failed = new Set<string>()
  /** 在途 path：并进入口去重 */
  const pending = new Set<string>()

  let observer: IntersectionObserver | null = null
  const targets = new Map<Element, FsEntry>()
  let offConfig: (() => void) | null = null

  function ensureObserver(): void {
    const root = deps.listEl()
    // 指令 mounted 可能早于父容器 ref 绑定：先按 viewport 建 observer，onMounted 再以真实 root 重建
    if (observer && observer.root === root) return
    const watching = [...targets.keys()]
    observer?.disconnect()
    observer = new IntersectionObserver((records) => {
      for (const r of records) {
        if (!r.isIntersecting) continue
        const entry = targets.get(r.target)
        if (!entry) continue
        // 只观察一次：进入视口后即解绑，后续由 resolved 缓存供渲染
        observer?.unobserve(r.target)
        targets.delete(r.target)
        void resolve(entry)
      }
    }, { root, rootMargin: '160px' })
    for (const el of watching) observer.observe(el)
  }

  /** 异步解析单个条目的缩略图 URL；结果写 resolved（响应式） */
  async function resolve(entry: FsEntry): Promise<void> {
    const key = entry.path
    if (resolved.has(key) || failed.has(key) || pending.has(key)) return
    pending.add(key)
    try {
      if (isFsImageName(entry.name)) {
        const url = await imageUrl(entry)
        resolved.set(key, { kind: url ? 'image' : 'none', url })
        if (!url) failed.add(key)
      } else if (isFsVideoName(entry.name)) {
        // 视频封面走与图片相同的直链决策：本地用 localres（不依赖分享 ticket），云/远程用签名 URL
        const url = await mediaUrl(entry)
        // #t=0.1：Chromium 定位到 0.1s 解码一帧作封面（无需 ffmpeg/落盘）
        const cover = url ? `${url}#t=0.1` : ''
        resolved.set(key, { kind: cover ? 'video' : 'none', url: cover })
        if (!cover) failed.add(key)
      } else {
        resolved.set(key, { kind: 'none', url: '' })
      }
    } catch {
      failed.add(key)
    } finally {
      pending.delete(key)
    }
  }

  /**
   * 图片/视频共用的直链决策：
   * - 本地通道：拼 localres:///（本地文件恒可读，不依赖分享 ticket；视频封面也因此可得）；
   * - 云/远程通道：走 profile 的 baseUrl + 签名模板。
   * 不复用 deps.mediaDirectUrl 的本地分支，是因为那个分支要求文件已分享，未分享文件返回空串。
   */
  async function mediaUrl(entry: FsEntry): Promise<string> {
    if (deps.channelType() === 'local') {
      return pickImageDirectUrl({
        type: 'local',
        localRoot: deps.localRoot(),
        entryPath: entry.path,
        remoteDirectUrl: '',
      })
    }
    return deps.mediaDirectUrl(entry)
  }

  /** 图片 URL：缓存开走主进程缩略图（失败降级直连原图），缓存关直连 */
  async function imageUrl(entry: FsEntry): Promise<string> {
    if (cacheEnabled.value) {
      try {
        const cached = await fsApi.thumbnail({
          profileId: deps.profileId(),
          path: entry.path,
          modified: entry.modified,
        })
        if (cached) return cached
      } catch { /* 缩略图失败静默降级直连 */ }
    }
    return mediaUrl(entry)
  }

  /** 条目缩略图形态（模板用，未进入视口返回 none → icon） */
  function thumbOf(entry: FsEntry): { kind: ThumbKind; url: string } {
    return resolved.get(entry.path) ?? { kind: 'none', url: '' }
  }

  /** 图片/视频加载失败：回退 icon 并记失败，避免重复请求 */
  function onThumbError(entry: FsEntry): void {
    failed.add(entry.path)
    resolved.set(entry.path, { kind: 'none', url: '' })
  }

  /** 自定义指令：挂在卡片图标容器上，进入视口触发解析；卸载解绑 */
  const thumbObserve: Directive<HTMLElement, FsEntry> = {
    mounted(el, binding) {
      ensureObserver()
      targets.set(el, binding.value)
      observer?.observe(el)
    },
    unmounted(el) {
      observer?.unobserve(el)
      targets.delete(el)
    },
  }

  /** 配置变更：清空解析结果并重新解析当前视口条目 */
  function invalidate(): void {
    resolved.clear()
    failed.clear()
    pending.clear()
    for (const entry of targets.values()) void resolve(entry)
  }

  async function refreshConfig(): Promise<void> {
    try { cacheEnabled.value = await deps.readCacheEnabled() } catch { cacheEnabled.value = false }
    invalidate()
  }

  onMounted(() => {
    // 指令 mounted 可能早于父容器 ref 绑定：此时用真实滚动容器重建一次并补挂目标
    ensureObserver()
    void refreshConfig()
    offConfig = deps.onConfigChanged(() => { void refreshConfig() })
  })
  onBeforeUnmount(() => {
    observer?.disconnect()
    observer = null
    offConfig?.()
  })

  // 注意：<script setup> 模板指令 v-thumb-observe 编译后查的是 setup 里的 vThumbObserve，
  // 不是 thumbObserve（编译器实证）。导出名必须匹配，否则指令静默失效、懒加载永不触发。
  return { cacheEnabled, thumbOf, onThumbError, vThumbObserve: thumbObserve }
}
