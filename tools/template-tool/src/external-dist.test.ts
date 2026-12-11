import { describe, expect, it } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * T1 P0 spike 固化（2026-12-11 A 案 · 复核推翻「bundler helper 破坏 Blob 纯 ESM」裁决）：
 * dist/page.js 是 Blob URL 动态 import 的产物，本测试用 data: URL（Node ESM 加载器与
 * Chromium blob: 同为标准 ESM 语义）实测三点：组件默认导出 / window.SSHK 桥 / 零裸 import。
 *
 * dist 由 check:external 门禁保证与 src 新鲜（字节级比对）；dist 缺失（fresh clone 未构建）
 * 时跳过——新鲜度由 check:external 负责，本测试只负责「产物可被 Blob 加载」。
 */
const DIST = join(fileURLToPath(new URL('../dist/', import.meta.url)))
const pageFile = join(DIST, 'page.js')

async function loadPageJs(code: string): Promise<Record<string, unknown>> {
  // window.SSHK 用真实 vue（桥共享语义：组件编译产物与宿主共享同一 vue 实例）
  const vue = await import('vue')
  const channelProxy = new Proxy({}, {
    get: (_t, k: string) => (typeof k === 'string' ? `mock:${k}` : undefined),
  })
  ;(globalThis as unknown as { window: unknown }).window = {
    SSHK: {
      ...vue,
      ep: { ElMessage: { error: () => undefined } },
      uiKit: { ToolPageLayout: {}, FormHint: {} },
      shared: { IPC_CHANNELS: channelProxy, format: () => '', createSafeHost: (m: unknown) => m },
      richText: {}, richTextPure: {}, filePicker: {}, dayjs: () => undefined,
    },
    api: { ipc: { invoke: async () => [] }, config: { get: async () => ({}) } },
  }
  const b64 = Buffer.from(code, 'utf8').toString('base64')
  return await import(`data:text/javascript;base64,${b64}`) as Record<string, unknown>
}

describe('外部产物 Blob 加载（T1 P0 spike 固化）', () => {
  it.skipIf(!existsSync(pageFile))('dist/page.js 经 data:URL（=Blob 语义）动态 import 可加载且默认导出组件', async () => {
    const code = readFileSync(pageFile, 'utf8')
    const mod = await loadPageJs(code)
    const comp = mod.default as { props?: string[]; setup?: unknown } | undefined
    expect(comp, '默认导出组件').toBeTruthy()
    expect(typeof comp?.setup).toBe('function')
    // 渲染壳 props 契约：menu / toolId 由宿主注入
    expect(Object.keys(comp?.props ?? {})).toEqual(expect.arrayContaining(['menu', 'toolId']))
  })

  it.skipIf(!existsSync(pageFile))('dist/page.js 零裸 import（Blob URL 无法解析裸导入）', () => {
    const code = readFileSync(pageFile, 'utf8')
    const bare = code.split(/\r?\n/).filter((l) => /^\s*(?:import\s[\s\S]*?from\s*['"][^./]|import\s*\(|require\s*\()/.test(l))
    expect(bare, `残留裸 import：${bare.slice(0, 3).join(' / ')}`).toHaveLength(0)
  })

  it.skipIf(!existsSync(join(DIST, 'main.js')))('dist/main.js 默认导出 (deps) => void 外部契约，仅 node:/electron 外置', async () => {
    const code = readFileSync(join(DIST, 'main.js'), 'utf8')
    const b64 = Buffer.from(code, 'utf8').toString('base64')
    const mod = await import(`data:text/javascript;base64,${b64}`) as { default?: unknown }
    expect(typeof mod.default).toBe('function')
    // 外部契约冒烟：deps.ipcMain 假对象注册 6 能力通道，deps.toolId 前缀来自宿主注入
    const handles = new Map<string, unknown>()
    ;(mod.default as (deps: unknown) => void)({
      toolId: 'template-tool',
      ipcMain: { handle: (ch: string, fn: unknown) => void handles.set(ch, fn) },
      host: new Proxy({}, { get: () => async () => 'ok' }),
      repository: {}, outputRoot: '',
    })
    expect(handles.size).toBe(6)
    expect([...handles.keys()].every((k) => k.startsWith('template-tool:'))).toBe(true)
  })
})
