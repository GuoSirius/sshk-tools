#!/usr/bin/env node
/**
 * 外部工具包产物构建（T1 完全体 · 单源双形态，2026-12-11 A 案）：
 * node scripts/build-external.mjs <id> | --check
 *
 * 作者态源码：tools/<id>/src（内建与外部单一源码，SFC + 正常依赖 import）
 * 分发产物　：tools/<id>/dist/{page.js,main.js}（自包含零 import ESM，vite lib 打包）
 *             - page.js：渲染层，Vue/EP/ui-kit 等经 window.SSHK 桥取用（A1 桥共享），
 *               SFC 样式注入尾部；Blob URL 动态 import 默认导出组件。
 *             - main.js：主进程，node: 与 electron 保持 external，其余内联；
 *               builtin 契约 (ipcMain, deps) => void 由虚拟包装入口抹平为 (deps) => void。
 *
 * --check（无 id）：校验所有工具的 dist 与 src 是否新鲜（内存重建字节比对），
 *                   供 pnpm verify 门禁使用——源码变了没重建就打包会被拦下。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { MANIFEST_FILE, ROOT, deriveExternalManifest } from './lib/tool-package.mjs'
import { buildToolExternalDist } from './lib/external-bundler.mjs'

const TOOLS = join(ROOT, 'tools')

function parseArgs(argv) {
  const out = { id: null, check: false }
  for (const a of argv) {
    if (a === '--check') out.check = true
    else if (!a.startsWith('--')) out.id = a
  }
  return out
}

function toolIds() {
  if (!existsSync(TOOLS)) return []
  return readdirSync(TOOLS, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(TOOLS, e.name, MANIFEST_FILE)))
    .map((e) => e.name)
}

async function main() {
  const arg = parseArgs(process.argv.slice(2))
  const ids = arg.id ? [arg.id] : toolIds()
  if (arg.id && !toolIds().includes(arg.id)) {
    throw new Error(`tools/${arg.id} 不存在（T1 单源后外部产物一律从 tools/<id> 构建，examples/ 手写轨道已退役删除）`)
  }
  const errors = []
  console.log(`外部产物构建${arg.check ? '新鲜度检查' : ''}（tools/<id> 单源 → vite lib 自包含 ESM → dist）`)

  for (const id of ids) {
    const dir = join(TOOLS, id)
    const manifestFile = join(dir, MANIFEST_FILE)
    if (!existsSync(manifestFile)) { errors.push(`${id}: 缺少 ${MANIFEST_FILE}`); continue }
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'))
    try {
      // manifest 派生校验顺带执行（D-C）：外部变体契约必须能从内建 manifest 自动派生
      deriveExternalManifest(manifest)
      const expected = await buildToolExternalDist(dir, manifest)
      if (arg.check) {
        const stale = []
        for (const [name, content] of Object.entries(expected)) {
          const target = join(dir, 'dist', name)
          if (!existsSync(target)) stale.push(`dist/${name} 缺失`)
          else if (readFileSync(target, 'utf8') !== content) stale.push(`dist/${name} 与 src 不同步`)
        }
        if (stale.length) errors.push(`${id}: ${stale.join('；')}（运行 pnpm build:external ${id} 重建）`)
        else console.log(`  ${id.padEnd(28)} ✅ dist 新鲜`)
      } else {
        mkdirSync(join(dir, 'dist'), { recursive: true })
        for (const [name, content] of Object.entries(expected)) writeFileSync(join(dir, 'dist', name), content, 'utf8')
        console.log(`  ${id.padEnd(28)} ✅ 已产出 dist/${Object.keys(expected).join('、dist/')}`)
      }
    } catch (err) {
      errors.push(`${id}: ${err.message}`)
    }
  }

  if (errors.length) {
    console.error('\n发现问题：')
    for (const e of errors) console.error(`  ${e}`)
    process.exit(1)
  }
  console.log('  结论：通过')
}

try { void main() } catch (err) { console.error('外部产物构建失败：', err.message); process.exit(1) }
