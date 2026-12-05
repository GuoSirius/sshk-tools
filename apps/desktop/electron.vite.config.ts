import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import UnoCSS from 'unocss/vite'

// UnoCSS 配置显式钉死为绝对路径：插件工厂被 knip 等工具链在任意 cwd 下执行时
// 也能命中配置，不再刷 "Config file not found ... - loading default config"（dev/build 的 cwd
// 本就是 apps/desktop 不受影响，此处只是消除 verify 日志噪音并让解析与 cwd 解耦）。
const UNO_CONFIG_FILE = fileURLToPath(new URL('./uno.config.ts', import.meta.url))
// Vue DevTools（用户 2026-11-18 需求）：dev 期内置调试面板（组件树/状态/路由/Pinia），
// Alt+Shift+D 或底栏齿轮唤起；该插件仅在 dev server 下注入，build 产物零影响
import VueDevTools from 'vite-plugin-vue-devtools'
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Alias, Plugin } from 'vite'
import { config as loadDotenv, parse as parseDotenv } from 'dotenv'
import { collectBuiltinToolInfo, resolveBuiltinSelectionFromEnv } from './src/main/builtin-selection'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const pkg = (rel: string): string => fileURLToPath(new URL(`../../${rel}`, import.meta.url))

// 构建期加载仓库根 .env（真实环境变量优先，dotenv 默认不覆盖）：
// SSHK_BUILD_* / SSHK_APP_* 等构建旋钮由此进入 process.env——
// 此前只在主进程 env-load.ts 加载，pnpm dist 打包期读不到导致裁剪/禁更全部失效（2026-11-17 用户实测）。
if (existsSync(join(ROOT, '.env'))) loadDotenv({ path: join(ROOT, '.env'), quiet: true })

/** 构建期注入 git 短 commit（关于页「运行环境」展示）；非仓库环境回退 dev */
function gitCommit(): string {
  try { return execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim() } catch { return 'dev' }
}
const APP_COMMIT_DEFINE = { __APP_COMMIT__: JSON.stringify(gitCommit()) }

/**
 * X5-A 构建裁剪（用户 2026-11-16 拍板）：
 * SSHK_BUILD_TOOLS=edm-studio,badge-studio → 只把这些工具打进安装包，
 * 依赖闭包自动补齐（c 被 a 依赖则 c 搭进去）；不设置 / all / * = 全量（默认零变化）。
 * 三路生效：① define 注入发现逻辑（清单/加载器/图标按名单过滤）；
 * ② stub 插件把未选工具的全部模块替换为空导出（真实代码不进 bundle）；
 * ③ 结果落盘 .build-selection.json，electron-builder.config.cjs 据此裁 extraResources。
 */
const BUILTIN = (() => {
  const sel = resolveBuiltinSelectionFromEnv(process.env.SSHK_BUILD_TOOLS, collectBuiltinToolInfo(ROOT))
  if (sel.mode === 'list') {
    console.log(
      `[sshk] 内建裁剪：${sel.ids?.join('、')}` +
      (sel.pulledIn.length ? `（依赖闭包拉入：${sel.pulledIn.join('、')}）` : '') +
      (sel.excluded.length ? `；排除：${sel.excluded.join('、')}` : ''),
    )
  }
  // 落盘给 electron-builder（mode 也写：覆盖上一轮 list 模式残留）
  writeFileSync(
    fileURLToPath(new URL('./.build-selection.json', import.meta.url)),
    JSON.stringify({ mode: sel.mode, ids: sel.ids, pulledIn: sel.pulledIn, excluded: sel.excluded }, null, 2),
  )
  return sel
})()
const BUILTIN_DEFINE = { __SSHK_BUILD_TOOLS__: JSON.stringify({ mode: BUILTIN.mode, ids: BUILTIN.ids, pulledIn: BUILTIN.pulledIn }) }

/**
 * 分发期固定旋钮：打包版没有 .env（env-load 静默跳过），运行时读不到构建时的
 * SSHK_APP_AUTO_UPDATE——构建期读一次并注入产物，SSHK_APP_AUTO_UPDATE=0 打包后立即生效。
 * 语义同 shared getEnvBool（'0'/'false' 显式关）：此处内联实现，配置文件不依赖运行时模块。
 */
const AUTO_UPDATE_DEFINE = {
  __SSHK_AUTO_UPDATE_DISABLED__: JSON.stringify(
    ['0', 'false'].includes(String(process.env.SSHK_APP_AUTO_UPDATE ?? '').trim().toLowerCase()),
  ),
}

/**
 * dev 判据唯一化（P0-1 · D55 终审）：`__SSHK_DEV__` 注入 main/preload/renderer 三端，
 * 全仓判 dev 只认它（shared/src/dev-flag.ts 的 SSHK_DEV 是唯一运行时消费形态）。
 * 终审 C-1 定值：dev 与 preview 都算 dev —— electron-vite dev 实际 mode='development'，
 * preview 走专链 `electron-vite preview --mode preview`（apps/desktop package.json）。
 */
function sshkDevDefine(mode: string) {
  return { __SSHK_DEV__: JSON.stringify(mode === 'development' || mode === 'dev' || mode === 'preview') }
}

/**
 * 构建期烤入 env（用户 2026-11-18 拍板；CR-20/CR-47/E4 完善批 · C-9 保持机制只修 bug）：
 * 键集合 = .env 声明的 SSHK_* ∪ 本机 process.env 的 SSHK_*（真实环境优先），
 * 整批注入 __SSHK_BAKED_ENV__ 字面量（主进程），打包版没有 .env 也能读到构建时取值。
 * 默认不允许本机环境变量覆盖，SSHK_APP_OVERRIDABLE 列出可覆盖的键（语义见 shared/baked-env.ts）。
 * 只注入主进程：渲染层没有本机 env 可言，且避免把敏感值打进渲染 bundle。
 * 专用前缀不烤入（CR-47/E5 对齐契约）：SSHK_BUILD_*（构建旋钮，进产物等于泄漏）、
 * SSHK_DEV_*（仅 dev 生效的调试键，烤入等于把 dev 行为带进安装版）。
 */
const BAKED_ENV_DENY_PREFIXES = ['SSHK_BUILD_', 'SSHK_DEV_']
const BAKED_ENV = (() => {
  const envFile = existsSync(join(ROOT, '.env')) ? parseDotenv(readFileSync(join(ROOT, '.env'))) : {}
  const keys = new Set([...Object.keys(envFile), ...Object.keys(process.env)])
  const out: Record<string, string> = {}
  for (const key of keys) {
    if (!key.startsWith('SSHK_')) continue
    if (BAKED_ENV_DENY_PREFIXES.some((p) => key.startsWith(p))) continue
    const value = process.env[key] ?? envFile[key]
    if (value !== undefined && value !== '') out[key] = String(value)
  }
  return out
})()
const BAKED_ENV_DEFINE = { __SSHK_BAKED_ENV__: JSON.stringify(BAKED_ENV) }

/** 未选工具的所有模块替换为空导出：eager 清单/图标/懒加载页面/主进程入口都不进 bundle */
function builtinStubPlugin(excluded: readonly string[]): Plugin {
  const set = new Set(excluded)
  if (!set.size) return { name: 'sshk-builtin-stub' }
  return {
    name: 'sshk-builtin-stub',
    enforce: 'pre',
    load(id) {
      const clean = (id.replace(/^\0/, '').split('?')[0] ?? '').replace(/\\/g, '/')
      const hit = /\/tools\/([^/]+)\//.exec(clean)?.[1]
      if (!hit || !set.has(hit)) return null
      // 各类插件都会对 stub 内容再做一次解析，必须按类型给出合法载荷：
      // .json → builtin:vite-json 自行 JSON.parse；.vue → SFC 解析要求至少一个 template/script
      if (clean.endsWith('.json')) return 'null'
      if (clean.endsWith('.vue')) return '<template><div /></template>'
      return 'export default null'
    },
  }
}

/**
 * dev watch 重建产物 GC（2026-12-04 二次迭代，配合主进程 emptyOutDir:false）：
 * - 重建窗口期保留旧 chunk，修「旧进程懒加载必 ERR_MODULE_NOT_FOUND」竞态（见 main.build 注释）；
 * - 每轮 closeBundle（新产物已完整落盘，electron-vite 紧随其后杀旧进程拉新进程）3 秒后，
 *   删除 out/main 中不在本轮 bundle 清单内的残留文件：目录不积累垃圾；若 Windows 下旧进程
 *   未被杀干净而残留（跑的是旧内存代码），3 秒后其懒加载 chunk 即报错——恢复「响亮失败可
 *   排查、重启即好」口径，杜绝「静默用旧代码、误以为新功能没实现」的隐蔽问题（用户拍板口径）。
 * - epoch 守卫：快速连续重建时新一轮已开始则本轮 GC 跳过，由新一轮 closeBundle 重新调度，
 *   防止误删下一轮刚写出的 chunk。generateBundle/closeBundle 与 electron-vite 自家 bytecode
 *   插件同款钩子，rolldown-vite 下可用性已验证。
 */
function staleChunkGcPlugin(): Plugin {
  const OUT_DIR = fileURLToPath(new URL('./out/main', import.meta.url))
  let epoch = 0
  let keep = new Set<string>()
  const gc = (dir: string, files: Set<string>): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) { gc(p, files); continue }
      const rel = p.slice(OUT_DIR.length + 1).replace(/\\/g, '/')
      if (!files.has(rel)) { try { rmSync(p) } catch { /* 被占用等瞬时错误，下轮重建后重试 */ } }
    }
  }
  return {
    name: 'sshk-dev-stale-chunk-gc',
    buildStart() { epoch++ },
    generateBundle(_opts, bundle) {
      keep = new Set(Object.values(bundle).map((f) => f.fileName))
    },
    closeBundle() {
      const at = epoch
      const files = keep
      setTimeout(() => {
        if (at !== epoch) return
        try { gc(OUT_DIR, files) } catch { /* 目录不存在/首个构建前，忽略 */ }
      }, 3000)
    },
  }
}

/**
 * 构建期动态发现 workspace 包：扫描 packages/* 与 tools/* 的 package.json。
 * 新增工具包放进 tools/ 后，别名与 externalize 白名单自动生效，宿主零改动。
 */
const WORKSPACE_PKGS: string[] = []
const sshkAlias: Alias[] = [
  // 包内聚子入口（B6 · P0-5）：upload-core 零依赖类型真相源（shared re-export 指向此处）
  { find: /^@sshk\/upload-core\/types$/, replacement: pkg('packages/upload-core/src/upload-types.ts') },
  // 包内聚子入口（B10 · P5-3/C-4）：ShareDialog/share-ticket 渲染子入口（ui-kit 零业务收口）
  { find: /^@sshk\/share-core\/ui$/, replacement: pkg('packages/share-core/src/ui/index.ts') },
  // 包内聚子入口（plans/13 · B0）：表单设计器/递归渲染器组件子入口
  { find: /^@sshk\/form-schema\/ui$/, replacement: pkg('packages/form-schema/src/ui/index.ts') },
  // 包内聚子入口（D49/D56）：骨架生成单一事实源迁入 shared，app 以子入口引入
  { find: /^@sshk\/shared\/tool-skeleton$/, replacement: pkg('packages/shared/src/tool-skeleton/index.ts') },
  // D56（2026-11-23）：app 内部跨目录别名——禁止 ≥3 级 ../ 相对引入（check-boundaries.mjs 卡）
  { find: /^@main\//, replacement: `${join(ROOT, 'apps/desktop/src/main')}/` },
  { find: /^@renderer\//, replacement: `${join(ROOT, 'apps/desktop/src/renderer')}/` },
  { find: /^@app\//, replacement: `${join(ROOT, 'apps/desktop/src')}/` },
  { find: /^@build\//, replacement: `${join(ROOT, 'apps/desktop/build')}/` },
]
for (const layer of ['packages', 'tools']) {
  const dir = join(ROOT, layer)
  if (!existsSync(dir)) continue
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const manifestPath = join(dir, entry.name, 'package.json')
    const sourceEntry = join(dir, entry.name, 'src/index.ts')
    if (!existsSync(manifestPath) || !existsSync(sourceEntry)) continue
    const name: unknown = (JSON.parse(readFileSync(manifestPath, 'utf8')) as { name?: unknown }).name
    if (typeof name !== 'string' || !name.startsWith('@sshk/')) continue
    WORKSPACE_PKGS.push(name)
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    sshkAlias.push({ find: new RegExp(`^${escaped}$`), replacement: sourceEntry })
  }
}

// 沙箱 preload：只能 require electron，任何裸包 require 都会 module not found。
// @sshk/shared 的 index 会带 dayjs（time.ts），preload 只需 IPC 通道常量 + IpcResult 判别
//（H1 解包）——映射到纯常量聚合文件，产物零外部依赖、单一真相源不变。
const preloadAlias: Alias[] = [
  { find: /^@sshk\/shared$/, replacement: pkg('packages/shared/src/preload-shared.ts') },
]

// 运行时依赖保持 dependencies（语义正确），但主进程要内联打进产物：
// 配合 electron-builder files 的 '!node_modules/**'，安装包零 node_modules，
// 构建期原生二进制（@oxc-parser 等）因此永远进不了包（mac universal 曾因此失败）。
// marked/turndown：@sshk/rich-text/pure 的 Markdown 互转依赖。主进程经 pure 入口引入，
// 若被 externalize 会残留裸 import，在零 node_modules 的安装包里触发 ERR_MODULE_NOT_FOUND。
// @unocss/core + @unocss/preset-wind3：EDM 原子类在 main 进程运行时 createGenerator 生成
// （tools/edm-studio/src/core/css-bundle.ts）。这三者是动态 import，若被 externalize 会在
// 打包版（files 全量排除 node_modules）静默降级为空 css，dev 有原子类、install 版全丢——
// 必须内联打进 out/main，否则 juice 无样式可内联（plans/14 迁移后 dev/build 一致性硬要求）。
const BUNDLED_RUNTIME_DEPS = [
  'dayjs', 'fflate', 'iconv-lite', 'electron-updater', 'marked', 'turndown',
  '@unocss/core', '@unocss/preset-wind3',
  // normalize.css：EDM css 汇集的框架重置自动注入（?raw 内联 + 运行时回退读包路径，css-bundle.normalizeResetCss）
  'normalize.css',
]

/**
 * ssh2 的 optional 原生加速模块 cpu-features 在打包环境没有编译产物（allowBuilds:false），
 * 而 ssh2/lib/protocol/constants.js 用 try/catch 包裹 require('cpu-features')()，
 * 属可选探测。用构建期 shim 替换包名，让 rolldown 不再静态解析缺失的 .node 文件，
 * 运行时由 ssh2 自己回退纯 JS 探测（SFTP 能力不受影响）。
 */
const cpuFeaturesStub = fileURLToPath(new URL('./src/main/stubs/cpu-features.cjs', import.meta.url))

export default defineConfig(({ mode }) => {
  const DEV_DEFINE = sshkDevDefine(mode)
  return {
  main: {
    plugins: [
      builtinStubPlugin(BUILTIN.excluded),
      externalizeDepsPlugin({ exclude: [...WORKSPACE_PKGS, ...BUNDLED_RUNTIME_DEPS] }),
      // 仅 dev watch 启用：3 秒后 GC 上一轮残留 chunk（见 staleChunkGcPlugin 注释）
      ...(mode === 'development' ? [staleChunkGcPlugin()] : []),
    ],
    resolve: { alias: [...sshkAlias, { find: /^cpu-features$/, replacement: cpuFeaturesStub }] },
    define: { ...DEV_DEFINE, ...APP_COMMIT_DEFINE, ...BUILTIN_DEFINE, ...AUTO_UPDATE_DEFINE, ...BAKED_ENV_DEFINE },
    build: {
      // dev watch 重建竞态修复（2026-12-04 用户反馈「主进程改码后偶发 import 异常、重启多次才行」）：
      // vite:prepare-out-dir 插件在每次 watch 重建的 renderStart 就清空 out/main，重建窗口
      // （本仓主包重建常达数秒）内仍在运行的旧主进程一旦懒加载 chunk（云 SDK import() 等）
      // 必 ERR_MODULE_NOT_FOUND，且旧进程引用的是旧 hash 文件、重试永远等不回来，只能重启。
      // dev 下改为不清空 + staleChunkGcPlugin 在每轮重建完成 3 秒后 GC 非当前产物文件：
      // 正常流程旧进程已被 electron-vite 重启钩子杀掉、GC 无感；残留旧进程则很快响亮报错，
      // 不会出现「静默跑旧代码、误以为新功能没实现」的隐蔽问题（2026-12-04 用户二次拍板）。
      // 旧文件仅存在于重建窗口的数秒内，build/preview 模式保持默认清空。
      emptyOutDir: mode === 'development' ? false : undefined,
      rollupOptions: {
        // 显式声明主进程入口：index 是 Electron 主进程；utility-host-entry 是
        // utilityProcess 沙箱子进程的加载器（加载外部包 main）。两者都需独立产物。
        input: {
          index: fileURLToPath(new URL('./src/main/index.ts', import.meta.url)),
          'utility-host-entry': fileURLToPath(new URL('./src/main/utility-host-entry.ts', import.meta.url)),
        },
        // ESM 优先：主进程产物 .mjs。
        // 旧配置固定 'index.mjs'，第二入口 utility-host-entry 会覆盖它造成碰撞；
        // 改为函数：index 仍输出 index.mjs，其余入口按 [name].mjs 输出。
        output: {
          format: 'es',
          entryFileNames: (chunk) => (chunk.name === 'index' ? 'index.mjs' : `${chunk.name}.mjs`),
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@sshk/shared'] })],
    resolve: { alias: preloadAlias },
    define: { ...DEV_DEFINE },
    build: {
      rollupOptions: {
        // sandbox: true 下 preload 必须是 CommonJS，产物固定 .cjs
        output: { format: 'cjs', entryFileNames: 'index.cjs' },
      },
    },
  },
  renderer: {
    // electron-vite 6 / Vite 8 要求显式指定 root 与 input，否则会在 src/renderer 下找 index.html
    root: fileURLToPath(new URL('.', import.meta.url)),
    // 局域网可访问（手机 / 其他设备调试分享页）；仅 dev 生效
    server: { host: true },
    plugins: [builtinStubPlugin(BUILTIN.excluded), vue(), UnoCSS({ configFile: UNO_CONFIG_FILE }), VueDevTools()],
    resolve: { alias: sshkAlias },
    define: { ...DEV_DEFINE, ...BUILTIN_DEFINE, ...AUTO_UPDATE_DEFINE },
    build: {
      rollupOptions: {
        input: fileURLToPath(new URL('./index.html', import.meta.url)),
      },
    },
  },
  }
})
