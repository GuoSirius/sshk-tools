/**
 * 开发者功能总开关 · 渲染层统一订阅（D-新4 · 2026-12-05）。
 *
 * 两层模型（判据唯一真相源 = @sshk/shared dev-flag.ts）：
 *   1) 判据纯函数 `isDevFeaturesEnabled(isDev, developerMode)` —— dev 恒 true；打包版看开关。
 *      主进程 / 工具主进程同步读配置后直接调它（catalog.ts、edm ipc/context.ts 已在用）。
 *   2) 本 composable —— 渲染层把「读 app.developerMode + 订阅 config.onChanged + 退订」
 *      这段样板收敛为单一实现，应用本体与工具渲染层共用；判据仍回调 1) 的纯函数。
 *
 * H2 零裸调：默认适配器读 `window.api.config`，与窗口内 preload 桥接同形（工具与应用同窗口，
 * 见 tool-api.ts sshkApi()）。工具侧若已封装 host.config，可注入 read/subscribe 覆盖默认，
 * 无需在本 composable 内散写 window.api（ui-kit 层不归 H2 门禁范围，但保持同一纪律）。
 *
 * 变体语义（EDM 内容管理 KeepAlive 页 #190）：开关变更后需重查主进程 system:canEdit API
 * （主进程每次实时裁决），传 onRefresh 钩子即可；本 composable 只负责订阅与退订时机。
 */
import { computed, onBeforeUnmount, ref, type ComputedRef, type Ref } from 'vue'
import { isDevFeaturesEnabled, SSHK_DEV } from '@sshk/shared'

export interface UseDevFeaturesOptions {
  /** 读取 app.developerMode；默认 window.api.config.get('app.developerMode') */
  readDeveloperMode?: () => Promise<boolean>
  /** 订阅配置变更并回调（仅 app.developerMode 变化触发）；默认 window.api.config.onChanged，返回退订函数 */
  subscribeDeveloperMode?: (onChange: () => void) => () => void
  /** 开关变更时的附加刷新（变体语义：重查主进程 API），在判据刷新后执行 */
  onRefresh?: () => void | Promise<void>
  /** 组件卸载时是否自动退订（默认 true；常驻宿主层传 false 自行管理） */
  autoDispose?: boolean
}

export interface UseDevFeaturesReturn {
  /** 开发者功能总开关唯一口径：dev 恒 true；打包版由 app.developerMode 决定 */
  devFeatures: ComputedRef<boolean>
  /** 打包版开关当前值（设置页展示/开关绑定用） */
  developerModeOn: Ref<boolean>
  /** 主动刷新（onActivated 变体场景可复用；含 onRefresh 钩子） */
  refresh: () => Promise<void>
  /** 显式退订（autoDispose=false 的常驻/KeepAlive 层在 onUnmounted 调用） */
  dispose: () => void
}

export function useDevFeatures(options: UseDevFeaturesOptions = {}): UseDevFeaturesReturn {
  const developerModeOn = ref(false)

  async function refresh(): Promise<void> {
    const read = options.readDeveloperMode
      ?? (() => (window as unknown as { api: { config: { get: (key: string) => Promise<unknown> } } }).api.config.get('app.developerMode').then(Boolean))
    developerModeOn.value = await read()
    if (options.onRefresh) await options.onRefresh()
  }

  void refresh()

  const subscribe = options.subscribeDeveloperMode
    ?? ((onChange: () => void) => (window as unknown as { api: { config: { onChanged: (cb: (p: { namespace: string; key: string }) => void) => () => void } } }).api.config.onChanged((payload) => {
      if (payload.namespace === 'app' && payload.key === 'developerMode') onChange()
    }))

  const off = subscribe(() => { void refresh() })
  if (options.autoDispose !== false) onBeforeUnmount(off)

  const devFeatures = computed(() => isDevFeaturesEnabled(SSHK_DEV, developerModeOn.value))
  return { devFeatures, developerModeOn, refresh, dispose: off }
}
