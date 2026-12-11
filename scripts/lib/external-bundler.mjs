/**
 * T1 完全体构建链（2026-12-11 拍板 A 案 · P1 主战场）：
 * tools/<id> 单一源码 → vite lib 模式打包成「自包含零 import」外部产物。
 *
 * 设计裁决（复核对当年「bundler helper 破坏 Blob 纯 ESM」裁决的推翻）：
 * - Blob URL 动态 import 在 Chromium 下按标准 ESM 语义解析，bundler 输出的合法 ESM
 *   完全可用；当年失败根源是「转译残留裸 import」而非 bundler 本身。
 * - 渲染层裸 import 无法解析 → SSHK 桥虚拟模块：vue / element-plus / ui-kit 等一律
 *   改写为 window.SSHK 取值（A1 桥共享），包体只含业务代码。
 * - main 侧无 window.SSHK：@sshk/* 与依赖全部内联打包，仅 node: 与 electron 保持
 *   external（utilityProcess / 主进程从磁盘按路径加载均可正常解析）。
 * - builtin main 契约 (ipcMain, deps) => void 与外部契约 (deps) => void 的差异
 *   由虚拟包装入口抹平：export default (deps) => register(deps.ipcMain, deps)。
 * - SFC 样式（scoped CSS）无法走宿主全局样式 → build 产物尾部注入 style 标签（幂等，
 *   按 data-sshk-css 去重）；ui-kit / element-plus 样式由宿主 App 全量供给，不打包。
 */
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** 从 apps/desktop 解析依赖（vite / vue / element-plus 与宿主构建同一实例、同一版本） */
const desktopReq = createRequire(new URL('../../apps/desktop/package.json', import.meta.url).href)

/** SSHK 桥映射（A1 桥共享 · D-A 已拍板）：裸 import → window.SSHK 同步命名空间（宿主启动即备好） */
const BRIDGE_MAP = {
  'vue': 'window.SSHK',
  'element-plus': 'window.SSHK.ep',
  '@element-plus/icons-vue': 'window.SSHK.epIcons',
  '@sshk/ui-kit': 'window.SSHK.uiKit',
  '@sshk/shared': 'window.SSHK.shared',
  '@sshk/rich-text': 'window.SSHK.richText',
  '@sshk/rich-text/pure': 'window.SSHK.richTextPure',
  '@sshk/file-picker': 'window.SSHK.filePicker',
  '@sshk/upload-core': 'window.SSHK.uploadCore',
  'vue-router': 'window.SSHK.vueRouter',
  'dayjs': 'window.SSHK.dayjs',
}

/**
 * 异步懒加载桥（重组件专用）：宿主桥暴露 loadXxx() 惰性动态 import（独立 chunk、
 * 不膨胀宿主入口）；工具侧 import 改写为模块顶层 `const { X } = await window.SSHK.loadXxx()`。
 * ESM 顶层 await 保证求值完成前组件模块不就绪——与 Blob 动态 import 语义兼容。
 */
const BRIDGE_ASYNC_MAP = {
  '@sshk/code-editor': 'window.SSHK.loadCodeEditor',
  '@sshk/code-editor/format': 'window.SSHK.loadCodeEditorFormat',
  '@sshk/form-schema': 'window.SSHK.loadFormSchema',
  '@sshk/form-schema/ui': 'window.SSHK.loadFormSchemaUi',
  '@sshk/share-core/ui': 'window.SSHK.loadShareCoreUi',
  'vue-draggable-plus': 'window.SSHK.loadVueDraggable',
  '@zumer/snapdom': 'window.SSHK.loadSnapdom',
  'js-yaml': 'window.SSHK.loadJsYaml',
  'cheerio': 'window.SSHK.loadCheerio',
}

const BRIDGE_IMPORT_RE = /^import\s+(type\s+)?([\s\S]*?)\s*from\s*(['"])([^'"]+)\3\s*;?[ \t]*$/gm

/**
 * SSHK 桥插件（渲染层专用）：
 * 1. transform（enforce:pre）：把工具手写的裸 import 文本改写为 window.SSHK 解构；
 *    import type 整句删除、内联 type 成员剥除，交给后续 esbuild/vite 处理。
 * 2. resolveId+load：接住 vue 编译器自己生成的 import（plugin-vue 编译 render 函数
 *    会注入 import { ... } from 'vue'）——按安装包真实导出面动态生成虚拟模块。
 * 3. 未映射的裸 import 一律响亮报错（fail-fast，绝不残留裸 import 进 Blob）。
 */
function sshkBridgePlugin(toolName) {
  const preloadedExports = new Map()
  function exportNamesOf(specifier) {
    if (preloadedExports.has(specifier)) return preloadedExports.get(specifier)
    // 确定性构建：Object.keys 顺序受包初始化/加载路径影响（UI 构建与终端构建进程不同即产生差异），
    // 排序后生成虚拟模块，保证同样源码任意进程构建出的字节一致（check:external 与 build:external 才可对上）
    const names = Object.keys(desktopReq(specifier)).filter((n) => n !== 'default').sort()
    preloadedExports.set(specifier, names)
    return names
  }
  const VIRTUAL_PREFIX = '\0sshk-bridge:'

  function emitBinding(body, rhs) {
    // * as NS
    const starMatch = /^\*\s+as\s+([\w$]+)$/.exec(body)
    if (starMatch) return `const ${starMatch[1]} = ${rhs};`
    // default, { a, b as c } / { ... } / D
    const namedMatch = /^(?:([\w$]+)\s*,\s*)?\{([\s\S]*)\}$/.exec(body)
    if (namedMatch) {
      const parts = namedMatch[2].split(',').map((p) => p.trim()).filter(Boolean)
      const destructure = []
      for (const p of parts) {
        if (p.startsWith('type ')) continue
        const m = /^([\w$]+)(?:\s+as\s+([\w$]+))?$/.exec(p)
        if (!m) throw new Error(`[sshk-bridge] 无法解析 import 成员：${p}（源码请改用 import type）`)
        destructure.push(m[2] ? `${m[1]}: ${m[2]}` : m[1])
      }
      const out = []
      if (destructure.length) out.push(`const { ${destructure.join(', ')} } = ${rhs};`)
      if (namedMatch[1]) out.push(`const ${namedMatch[1]} = ${rhs};`)
      return out.join('')
    }
    // 纯 default import
    return `const ${body} = ${rhs};`
  }

  function rewriteImport(source) {
    return source.replace(BRIDGE_IMPORT_RE, (full, isType, clause, _q, spec) => {
      if (isType) return '' // 纯类型 import：运行时零意义，整句删除
      if (toolName && spec === toolName) return full // 工具自引用：resolve.alias 指回自身 src/index.ts
      if (Object.hasOwn(BRIDGE_ASYNC_MAP, spec)) {
        // 异步懒加载桥：模块顶层 await（ESM 语义，Blob 动态 import 兼容）
        return emitBinding(clause.trim(), `await ${BRIDGE_ASYNC_MAP[spec]}()`)
      }
      if (!Object.hasOwn(BRIDGE_MAP, spec)) {
        if (spec.startsWith('.') || spec.startsWith('/')) return full // 相对导入保持原样
        throw new Error(`[sshk-bridge] 未映射的裸 import '${spec}'——外部产物必须走 window.SSHK 桥；如确需此依赖请在 scripts/lib/external-bundler.mjs 的 BRIDGE_MAP / BRIDGE_ASYNC_MAP 与宿主桥（apps/desktop/src/renderer/main.ts）中登记`)
      }
      return emitBinding(clause.trim(), BRIDGE_MAP[spec])
    })
  }

  return {
    name: 'sshk-bridge',
    enforce: 'pre',
    transform(code, id) {
      if (id.includes('node_modules')) return null
      if (!BRIDGE_IMPORT_RE.test(code)) return null
      BRIDGE_IMPORT_RE.lastIndex = 0
      return rewriteImport(code)
    },
    resolveId(source) {
      if (source === 'vue' || source === 'element-plus' || source === '@element-plus/icons-vue') {
        return VIRTUAL_PREFIX + source
      }
      return null
    },
    load(id) {
      if (!id.startsWith(VIRTUAL_PREFIX)) return null
      const spec = id.slice(VIRTUAL_PREFIX.length)
      const names = exportNamesOf(spec)
      return [
        `const SSHK_NS = ${BRIDGE_MAP[spec]};`,
        ...names.map((n) => `export const ${n} = SSHK_NS[${JSON.stringify(n)}];`),
        'export default SSHK_NS;',
      ].join('\n')
    },
  }
}

/** SFC 样式注入：dist 产物尾部追加幂等 style 注入代码（Blob URL 下独立 CSS 资产不会被加载） */
function cssInjectPlugin(toolId) {
  return {
    name: 'sshk-css-inject',
    generateBundle(_opts, bundle) {
      const cssText = Object.values(bundle)
        .filter((f) => f.type === 'asset' && f.fileName.endsWith('.css') && typeof f.source === 'string')
        .map((f) => f.source)
        .join('\n')
      for (const f of Object.values(bundle)) {
        if (f.type !== 'chunk' || !f.fileName.endsWith('.js') || typeof f.code !== 'string') continue
        if (cssText) {
          const snippet = `;(function(){if(typeof document==='undefined')return;var d=document;if(d.querySelector('style[data-sshk-css="${toolId}"]'))return;var s=d.createElement('style');s.setAttribute('data-sshk-css','${toolId}');s.textContent=${JSON.stringify(cssText)};d.head.appendChild(s);})();`
          f.code += snippet
        }
        // 删除独立 CSS 资产：包内只留自包含 JS
        for (const k of Object.keys(bundle)) {
          if (bundle[k].type === 'asset' && bundle[k].fileName.endsWith('.css')) delete bundle[k]
        }
        break
      }
    },
  }
}

/** builtin main 契约 (ipcMain, deps) => void → 外部契约 (deps) => void 的包装入口（临时文件，rolldown 不认 \0 虚拟入口） */
function writeMainWrapperEntry(toolDir, mainEntry) {
  const dir = join(toolDir, '.tmp')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'sshk-main-entry.js')
  writeFileSync(file, `import register from ${JSON.stringify(mainEntry)}\nexport default function sshkExternalMain(deps) { register(deps.ipcMain, deps) }\n`, 'utf8')
  return file
}

/** 从内建 manifest 解析外部产物入口（真相源 = tool.manifest.json 的 plugin.renderer / plugin.main） */
function resolveToolEntries(toolDir, manifest) {
  const renderer = manifest.plugin?.renderer
  if (!renderer) throw new Error(`工具 ${manifest.id} 未声明 plugin.renderer，无法构建外部产物`)
  const rendererEntry = join(toolDir, renderer)
  const main = manifest.plugin?.main
  const mainEntry = main ? join(toolDir, main) : null
  return { id: manifest.id, rendererEntry, mainEntry }
}

async function buildOne(opts) {
  const { pathToFileURL } = await import('node:url')
  const { build } = await import(pathToFileURL(desktopReq.resolve('vite')).href)
  const vueModule = await import(pathToFileURL(desktopReq.resolve('@vitejs/plugin-vue')).href)
  const vue = vueModule.default ?? vueModule
  const isRenderer = opts.side === 'renderer'
  const bridge = isRenderer ? [sshkBridgePlugin(opts.toolName), cssInjectPlugin(opts.toolId)] : []
  // 工具自引用（如 badge-studio renderer 引用自身根入口纯函数）：指回单源 src/index.ts
  const alias = opts.toolName && opts.selfEntry
    ? [{ find: new RegExp(`^${opts.toolName.replace(/[.*+?${}()|[\]\\]/g, '\\$&')}$`), replacement: opts.selfEntry }]
    : []
  const result = await build({
    root: opts.toolDir,
    configFile: false,
    logLevel: 'warn',
    plugins: [...bridge, ...(opts.extraPlugins ?? []), isRenderer ? vue() : undefined],
    resolve: { alias },
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      lib: { entry: opts.entry, formats: ['es'], fileName: () => opts.fileName },
      outDir: join(opts.toolDir, 'dist'),
      emptyOutDir: false,
      write: false,
      cssCodeSplit: false,
      minify: false,
      rollupOptions: {
        // 渲染层：单文件自包含（Blob URL 只加载一个 JS）；main：node: 与 electron 保持外置
        external: isRenderer ? [] : [/^node:/, 'electron'],
        output: {
          format: 'es',
          entryFileNames: opts.fileName,
          codeSplitting: false, // rolldown-vite 8 选项；禁分片保证单文件自包含
        },
      },
    },
  })
  // vite 8（rolldown）build() 返回形态不稳：或 { output: RolldownOutputImpl }，或 [RolldownOutputImpl]
  const holders = Array.isArray(result) ? result : [result]
  const outputs = []
  for (const h of holders) {
    if (Array.isArray(h)) outputs.push(...h)
    else if (Array.isArray(h?.output)) outputs.push(...h.output)
    else if (h && typeof h === 'object' && 'fileName' in h) outputs.push(h)
  }
  const chunk = outputs.find((o) => o.fileName === opts.fileName && typeof o.code === 'string')
  if (!chunk) throw new Error(`外部产物构建失败：未产出 ${opts.fileName}（工具 ${opts.toolId} / ${opts.side}）`)
  if (isRenderer) {
    const bare = chunk.code.split(/\r?\n/).filter((l) => /^\s*(?:import\s[\s\S]*?from|import\s*\(|require\s*\()/.test(l))
    if (bare.length) throw new Error(`渲染层产物残留裸 import（Blob URL 无法解析）：\n${bare.slice(0, 5).join('\n')}`)
  }
  return chunk.code
}

/** 构建 tools/<id> 全部外部产物（内存中返回；调用方决定写盘或比对） */
export async function buildToolExternalDist(toolDir, manifest) {
  const { id, rendererEntry, mainEntry } = resolveToolEntries(toolDir, manifest)
  // 工具自引用解析：package.json name → 单源 src/index.ts（与 electron.vite.config 同口径）
  const selfEntry = join(toolDir, 'src', 'index.ts')
  const pkgFile = join(toolDir, 'package.json')
  const toolName = existsSync(pkgFile) && existsSync(selfEntry)
    ? (JSON.parse(readFileSync(pkgFile, 'utf8')).name ?? null)
    : null
  const out = {}
  out['page.js'] = await buildOne({ toolDir, toolId: id, toolName, selfEntry, entry: rendererEntry, fileName: 'page.js', side: 'renderer' })
  if (mainEntry) {
    const wrapper = writeMainWrapperEntry(toolDir, mainEntry)
    try {
      out['main.js'] = await buildOne({ toolDir, toolId: id, toolName, selfEntry, entry: wrapper, fileName: 'main.js', side: 'main' })
    } finally {
      rmSync(wrapper, { force: true })
    }
  }
  return out
}

