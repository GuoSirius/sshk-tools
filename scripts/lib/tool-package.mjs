#!/usr/bin/env node
/**
 * 工具包分发链路的唯一口径模块（sign-tool / pack-tool / check-signature 共用）。
 *
 * 关键：签名对象必须与运行时 apps/desktop/src/main/runtime-installer.ts 的 verifySignature
 * 完全一致，否则「签出来的包运行时验不过」。规范定义在 packages/shared/src/trust.ts：
 *
 *   canonicalManifestText(raw) = JSON.parse 后删除 package.signature，再 JSON.stringify(obj, null, 2) + '\n'
 *   payload = canonicalManifestText + '\n' + 其余文件（排除 manifest 自身与 SIGNATURE）的 name:sha256 排序清单
 *
 * 为什么排除 manifest 自身的哈希、且要剔除 package.signature：
 *   签名值最终会被写回 manifest.package.signature，若 manifest 参与哈希清单或原文含签名值，
 *   就构成「签名覆盖签名自身」的循环依赖，数学上永远验不过。
 *   manifest 已由 payload 第一行原文整体覆盖，再列一次哈希只是冗余。
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'

export const ROOT = fileURLToPath(new URL('../../', import.meta.url))
export const MANIFEST_FILE = 'tool.manifest.json'
export const SIGNATURE_FILE = 'SIGNATURE'
/** 不随包分发的目录（源码 / 依赖 / 临时产物） */
const EXCLUDES = new Set(['node_modules', '.git', '.tmp', 'coverage', 'src', 'scripts'])
const isDeniedFile = (name) => name.startsWith('.') || name.endsWith('.log')

/**
 * 解析工具源目录（T1 单源后唯一口径 = tools/<id>）。
 *  - --src 显式指定优先
 *  - 否则 tools/<id>（examples/ 手写作者态轨道已退役删除）
 */
export function resolveToolSrc(arg) {
  if (arg.src) return resolve(ROOT, arg.src)
  const id = arg.id
  if (!id) throw new Error('用法：node scripts/<script>.mjs <id> [--src <dir>]')
  const dir = join(ROOT, 'tools', id)
  if (!existsSync(join(dir, MANIFEST_FILE))) {
    throw new Error(`未找到工具 ${id}（期望 tools/${id}/ 下有 ${MANIFEST_FILE}；examples/ 双源轨道已退役，外部产物一律从 tools/<id> 单源构建）`)
  }
  return dir
}

/** 递归收集待分发文件；与 sign-tool / pack-tool / runtime-installer 的文件口径一致 */
function collectFiles(dir, base = '') {
  const out = []
  for (const name of readdirSync(dir)) {
    if (EXCLUDES.has(name) || isDeniedFile(name)) continue
    const full = join(dir, name)
    const rel = base ? `${base}/${name}` : name
    const st = statSync(full)
    if (st.isDirectory()) out.push(...collectFiles(full, rel))
    else out.push({ rel, full })
  }
  return out
}

export function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

/** SSHK 桥版本 floor 默认值（A1 桥共享 · D-A）：工具用了桥组件就抬高 floor，此处只兜底 */
const DEFAULT_BRIDGE_UI_FLOOR = '>=1.0.0'

/**
 * 外部变体 manifest 自动派生（D-C · T1）：
 * tools/<id>/tool.manifest.json 是唯一事实源；外部包 manifest 不再手写维护，
 * 由本函数确定性派生——plugin 三元组替换为 external/dist，package 契约
 * （ipcAllowlist / capabilities / bridge floor）从内建清单继承或补默认值。
 * 派生必须是纯函数：sign-tool 与 pack-tool 各自调用必须得到字节一致的 manifest。
 */
export function deriveExternalManifest(builtinManifest) {
  const obj = JSON.parse(JSON.stringify(builtinManifest))
  obj.plugin = {
    ...obj.plugin,
    source: 'external',
    renderer: 'dist/page.js',
    main: obj.plugin?.main ? 'dist/main.js' : undefined,
  }
  if (!obj.plugin.main) delete obj.plugin.main
  const pkg = obj.package ?? {}
  obj.package = {
    schemaVersion: 1,
    version: pkg.version ?? '1.0.0',
    requiresHost: {
      api: pkg.requiresHost?.api ?? '^1.0',
      // 最小版本 floor（非相等校验）：宿主实际桥版本 ≥ floor 即放行
      ui: pkg.requiresHost?.ui ?? DEFAULT_BRIDGE_UI_FLOOR,
      capabilities: pkg.requiresHost?.capabilities ?? [],
    },
    sandbox: pkg.sandbox ?? 'utility',
    ipcAllowlist: pkg.ipcAllowlist ?? [],
  }
  return obj
}

/**
 * 外部分发文件清单（单源口径）：派生 manifest + dist 产物 + assets + SIGNATURE。
 * 源码 / 依赖 / 工程文件（src、node_modules、package.json、tsconfig）绝不随包分发。
 */
export function collectExternalPackageFiles(toolDir, { derivedManifest }) {
  const files = [{ rel: MANIFEST_FILE, content: JSON.stringify(derivedManifest, null, 2) + '\n' }]
  const EXTERNAL_EXCLUDES = new Set(['node_modules', '.git', '.tmp', 'coverage', 'src', 'scripts', 'package.json', 'tsconfig.json', MANIFEST_FILE, SIGNATURE_FILE])
  const walk = (dir, base = '') => {
    for (const name of readdirSync(dir)) {
      if (EXTERNAL_EXCLUDES.has(name) || isDeniedFile(name) || name.endsWith('.sshktool') || name.endsWith('.test.ts')) continue
      const full = join(dir, name)
      const rel = base ? `${base}/${name}` : name
      const st = statSync(full)
      if (st.isDirectory()) walk(full, rel)
      else files.push({ rel, full })
    }
  }
  walk(toolDir)
  // 外部包运行时强依赖产物（与 pack-tool 硬校验同口径）
  const names = new Set(files.map((f) => f.rel))
  const missing = ['dist/page.js'].filter((n) => !names.has(n))
  if (missing.length) throw new Error(`外部包缺少运行时产物：${missing.join('、')}；请先运行 pnpm build:external 构建 dist/`)
  return files
}

/** 规范 manifest 文本：剔除 package.signature（签名值本身），统一 2 空格缩进 + 末尾换行 */
function canonicalManifestText(raw) {
  const obj = JSON.parse(raw)
  if (obj.package) delete obj.package.signature
  return JSON.stringify(obj, null, 2) + '\n'
}

/** 规范签名对象。files 只需传「除 manifest / SIGNATURE 之外」的文件；函数内再做一次防御性过滤 */
export function buildSignaturePayload(raw, files) {
  const covered = new Set([MANIFEST_FILE, SIGNATURE_FILE])
  const listed = files
    .filter((f) => !covered.has(f.name))
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((f) => `${f.name}:${f.sha256}`)
  return [canonicalManifestText(raw), ...listed].join('\n')
}
