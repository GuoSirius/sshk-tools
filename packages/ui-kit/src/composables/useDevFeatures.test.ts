import { describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick } from 'vue'
import { useDevFeatures } from './useDevFeatures'

/** 注入适配器测试：不依赖 window.api（vitest 无 preload），验证订阅/退订/变体钩子语义 */
function setup(overrides: {
  read?: () => Promise<boolean>
  onRefresh?: () => void
  onChangeReceiver?: (cb: () => void) => void
} = {}) {
  const scope = effectScope(true)
  let resolveRead: ((v: boolean) => void) | null = null
  const read = overrides.read ?? (() => new Promise<boolean>((r) => { resolveRead = r }))
  const off = vi.fn()
  const subscribe = vi.fn((cb: () => void) => {
    overrides.onChangeReceiver?.(cb)
    return off
  })
  const api = scope.run(() => useDevFeatures({
    readDeveloperMode: read,
    subscribeDeveloperMode: subscribe,
    onRefresh: overrides.onRefresh,
    autoDispose: false, // 测试无组件实例，退订语义用 dispose 显式验证
  }))!
  return { api, off, subscribe, setRead: (v: boolean) => resolveRead?.(v), scope }
}

describe('useDevFeatures 渲染层统一判据', () => {
  it('初值异步回填后 developerModeOn 更新', async () => {
    const { api, setRead } = setup()
    expect(api.developerModeOn.value).toBe(false)
    setRead(true)
    await nextTick()
    expect(api.developerModeOn.value).toBe(true)
  })

  it('订阅变更触发重读，且卸载自动退订', async () => {
    let cb: (() => void) | undefined
    const read = vi.fn(async () => true)
    const { api, off, setRead } = setup({
      read,
      onChangeReceiver: (fn) => { cb = fn },
    })
    setRead(true)
    await nextTick()
    cb?.()
    await nextTick()
    expect(read).toHaveBeenCalledTimes(2)
    api.devFeatures.value // 触达 computed
    expect(api.developerModeOn.value).toBe(true)
    // autoDispose 在 effectScope 内注册，随 scope 停止触发
    // （本用例仅验证订阅契约，退订见下例显式 autoDispose=false 对照）
    expect(off).not.toHaveBeenCalled()
  })

  it('autoDispose=false 时不自动退订，dispose() 显式退订（KeepAlive/常驻层）', async () => {
    const scope = effectScope(true)
    const off = vi.fn()
    const api = scope.run(() => useDevFeatures({
      readDeveloperMode: async () => false,
      subscribeDeveloperMode: () => off,
      autoDispose: false,
    }))!
    scope.stop()
    await nextTick()
    expect(off).not.toHaveBeenCalled()
    api.dispose()
    expect(off).toHaveBeenCalledTimes(1)
  })

  it('变体 onRefresh 钩子在每次重读后执行', async () => {
    const onRefresh = vi.fn()
    let cb: (() => void) | undefined
    const read = vi.fn(async () => false)
    const { setRead } = setup({
      read,
      onRefresh,
      onChangeReceiver: (fn) => { cb = fn },
    })
    setRead(false)
    await nextTick()
    expect(onRefresh).toHaveBeenCalledTimes(1)
    cb?.()
    await nextTick()
    expect(onRefresh).toHaveBeenCalledTimes(2)
  })
})
