#!/usr/bin/env node
/**
 * 通用工具包打包（T1 单源）：node scripts/pack-tool.mjs <id> [--out <file>] [--src <dir>]
 *
 * 产出 dist-release/<id>.sshktool（zip 归档），供「设置中心 → 运行时工具包 → 导入安装」。
 *
 * 单源口径（T1 · D-C）：唯一源 = tools/<id>；外部包 manifest 由内建清单自动派生
 * （deriveExternalManifest），文件清单 = 派生 manifest + dist/ + assets/ + SIGNATURE。
 * 源码 / 依赖 / 工程文件（src、node_modules、package.json、tsconfig）绝不随包分发。
 *
 * 硬校验（防交付坏包）：外部包必须含 dist/page.js（声明 main 还须 dist/main.js）；
 * 申请 main 沙箱必须已签名（tools/<id>/SIGNATURE 存在）。
 */
import { createRequire } from 'node:module'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative, resolve } from 'node:path'
import {
  ROOT,
  MANIFEST_FILE,
  SIGNATURE_FILE,
  collectExternalPackageFiles,
  deriveExternalManifest,
  resolveToolSrc,
} from './lib/tool-package.mjs'

const req = createRequire(fileURLToPath(new URL('../apps/desktop/package.json', import.meta.url)))
const { zipSync } = req('fflate')

function parseArgs(argv) {
  const out = { id: null, src: null, out: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--src') out.src = argv[++i]
    else if (a === '--out') out.out = argv[++i]
    else if (!a.startsWith('--')) out.id = a
  }
  return out
}

function main() {
  const arg = parseArgs(process.argv.slice(2))
  const src = resolveToolSrc(arg)
  const manifestPath = join(src, MANIFEST_FILE)
  const builtin = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const id = builtin.id

  // 派生外部 manifest（sign-tool 同一函数、同一结果 → 签名必然验得过）
  const derived = deriveExternalManifest(builtin)

  // SIGNATURE（sign-tool 落盘在 tools/<id>/SIGNATURE）：嵌入包内 + 回写 package.signature
  const sigFile = join(src, SIGNATURE_FILE)
  const hasSignature = existsSync(sigFile)
  if (hasSignature) {
    const [keyId, value] = readFileSync(sigFile, 'utf8').trim().split(/\r?\n/)
    derived.package.signature = { algorithm: 'ed25519', keyId, value }
  }

  const files = collectExternalPackageFiles(src, { derivedManifest: derived })
  const names = new Set(files.map((f) => f.rel))

  // 外部包运行时强依赖产物；缺失时直接拒绝，绝不产出不可安装的包
  const missing = ['dist/page.js', ...(builtin.plugin?.main ? ['dist/main.js'] : [])].filter((n) => !names.has(n))
  if (missing.length) {
    throw new Error(`外部包缺少运行时产物：${missing.join('、')}；请先运行 pnpm build:external ${id} 构建 dist/（拒绝产出不可安装的包）`)
  }
  if (derived.package.sandbox === 'main' && !hasSignature) {
    throw new Error('申请 main 沙箱但 tools/ 下没有 SIGNATURE；请先运行 sign-tool.mjs 签名')
  }

  const entries = {}
  for (const f of files) {
    entries[f.rel] = f.content !== undefined ? Buffer.from(f.content, 'utf8') : readFileSync(f.full)
  }
  if (hasSignature) entries[SIGNATURE_FILE] = readFileSync(sigFile)

  const zip = zipSync(entries)
  const outFile = arg.out ?? join(ROOT, 'dist-release', `${id}.sshktool`)
  mkdirSync(dirname(outFile), { recursive: true })
  writeFileSync(outFile, Buffer.from(zip))
  console.log(`已打包 ${relative(ROOT, outFile)}（${files.length + (hasSignature ? 1 : 0)} 个文件，源自 ${relative(ROOT, src)} 单源派生）`)
  if (!resolve(outFile).startsWith(resolve(ROOT))) {
    // --out 指向仓库外时给个提示，避免产物散落
    console.log('ℹ️ 输出目录在仓库外，请确认产物位置')
  }
}

try {
  main()
} catch (err) {
  console.error('打包失败：', err.message)
  process.exit(1)
}
