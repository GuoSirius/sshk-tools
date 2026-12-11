/**
 * 开发者工具（仅源码开发环境可用）：工具清单编辑、构建、导出分发包、门禁校验。
 *
 * 安全约束：
 *  - 只有能定位到「含 pnpm-workspace.yaml + tools/ 的仓库根目录」时才启用；打包版自动禁用
 *  - 所有工具 id 走 ID_RE 校验，路径由 join(root, 'tools', id) 生成，杜绝路径穿越
 *  - 外部命令均为固定字符串 + 数组参数，不把用户输入拼进 shell
 *  - manifest 写回前做最小契约校验，并用 tmp + rename 原子落盘
 */
import { app } from 'electron'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { AppError, IPC_CHANNELS } from '@sshk/shared'
import { handleOk } from './ipc-wrap'
import { buildSkeletonFiles, type CreateToolRequest } from '@sshk/shared/tool-skeleton'
import type { ToolDescriptor } from '@sshk/shared'
import { MANIFESTS } from './discovery'

const ID_RE = /^[a-z][a-z0-9-]{1,63}$/
const OUTPUT_LIMIT = 12000

export interface DevState {
  available: boolean
  repoRoot: string | null
  reason: string
}

interface DevCommandResult {
  ok: boolean
  output: string
}

function findRepoRoot(): string | null {
  for (const start of [app.getAppPath(), process.cwd()]) {
    let dir = start
    for (let i = 0; i < 8; i++) {
      if (existsSync(join(dir, 'pnpm-workspace.yaml')) && existsSync(join(dir, 'tools'))) return dir
      const parent = dirname(dir)
      if (parent === dir) break
      dir = parent
    }
  }
  return null
}

function run(cmd: string, args: string[], cwd: string): Promise<DevCommandResult> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, shell: process.platform === 'win32', windowsHide: true })
    let output = ''
    const append = (buf: Buffer): void => {
      output += buf.toString()
      if (output.length > OUTPUT_LIMIT * 2) output = output.slice(-OUTPUT_LIMIT)
    }
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    child.on('error', (err) => resolve({ ok: false, output: `${output}\n${err.message}` }))
    child.on('close', (code) => resolve({ ok: code === 0, output: output.slice(-OUTPUT_LIMIT) }))
  })
}

function assertId(raw: unknown): string {
  const value = String(raw ?? '')
  if (!ID_RE.test(value)) throw new AppError(`工具 id 非法：${value}`)
  return value
}

function manifestPath(root: string, id: string): string {
  // T1 单源：清单唯一事实源 = tools/<id>（examples/ 双源轨道已退役删除）
  const file = join(root, 'tools', id, 'tool.manifest.json')
  if (!existsSync(file)) throw new AppError(`未找到工具 ${id} 的 tool.manifest.json（期望 tools/${id}/）`)
  return file
}

/** 写回前的最小契约校验：id 必须等于目录名、必填字段齐全 */
function validateManifest(raw: string, id: string): string {
  let obj: Record<string, unknown>
  try {
    obj = JSON.parse(raw) as Record<string, unknown>
  } catch (err) {
    throw new AppError(`manifest 不是合法 JSON：${(err as Error).message}`)
  }
  if (obj.id !== id) throw new AppError(`manifest.id 必须等于目录名 ${id}（当前 ${String(obj.id)}）`, 'io')
  for (const key of ['name', 'description']) {
    if (typeof obj[key] !== 'string' || !(obj[key] as string).trim()) throw new AppError(`${key} 不能为空`)
  }
  if (!Array.isArray(obj.menus) || obj.menus.length === 0) throw new AppError('menus 至少需要一项')
  return JSON.stringify(obj, null, 2) + '\n'
}

export function registerDevTools(onManifestSaved?: (file: string) => unknown): DevState {
  const root = findRepoRoot()
  const state: DevState = root
    ? { available: true, repoRoot: root, reason: '' }
    : { available: false, repoRoot: null, reason: '当前为打包版或未找到源码仓库，开发者工具不可用' }

  const guard = (): string => {
    if (!root) throw new AppError(state.reason)
    return root
  }

  handleOk(IPC_CHANNELS.devState, () => state)

  // U1-1 L1 提示层（仅源码 dev 可用）：扫描 tools/ 对比当前清单，发现新工具供横幅提示。
  // 只读扫描不改内存清单——渲染层组件走构建期 glob，热载入属 U1-2 单独验证，横幅固定引导重启 dev。
  handleOk(IPC_CHANNELS.devToolScan, () => {
    const repo = guard()
    const known = new Set(MANIFESTS.map((m) => m.id))
    const newTools: { id: string; name: string }[] = []
    try {
      for (const entry of readdirSync(join(repo, 'tools'), { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const file = join(repo, 'tools', entry.name, 'tool.manifest.json')
        if (!existsSync(file)) continue
        try {
          const manifest = JSON.parse(readFileSync(file, 'utf8')) as ToolDescriptor
          if (manifest?.id && manifest.id === entry.name && !known.has(manifest.id)) {
            newTools.push({ id: manifest.id, name: manifest.name ?? manifest.id })
          }
        } catch { /* 单个清单损坏不阻断扫描 */ }
      }
    } catch { /* tools 目录缺失视为无新工具 */ }
    return { newTools }
  })

  handleOk(IPC_CHANNELS.devManifestGet, (_event, rawId: unknown) => {
    const repo = guard()
    return readFileSync(manifestPath(repo, assertId(rawId)), 'utf8')
  })

  handleOk(IPC_CHANNELS.devManifestSet, (_event, rawId: unknown, raw: unknown) => {
    const repo = guard()
    const id = assertId(rawId)
    const file = manifestPath(repo, id)
    const normalized = validateManifest(String(raw ?? ''), id)
    const tmp = `${file}.tmp`
    writeFileSync(tmp, normalized, 'utf8')
    renameSync(tmp, file)
    // 内建工具（tools/）写盘后原地重载内存清单并重建目录，渲染层拿到新 payload 立即刷新；
    // examples/ 外部源码不参与目录，无需重载
    const catalog = /[/\\]tools[/\\]/.test(file) && onManifestSaved ? onManifestSaved(file) : undefined
    return { ok: true, output: `已写入 ${file}`, catalog }
  })

  handleOk(IPC_CHANNELS.devVerify, async () => run('pnpm', ['verify'], guard()))

  // 创建工具（仅源码 dev）：表单 → 整套骨架文件落盘 tools/<id>/，目录已存在则拒绝（防覆盖）
  handleOk(IPC_CHANNELS.devToolCreate, (_event, rawReq: unknown) => {
    const repo = guard()
    const req = rawReq as CreateToolRequest
    const dir = join(repo, 'tools', assertId(req?.id))
    if (existsSync(dir)) throw new AppError(`目录已存在，请换一个工具 id：${dir}`, 'io')
    const files = buildSkeletonFiles(req) // 内部做完整契约校验（id / 菜单 / 分组 / 配置页）
    for (const file of files) {
      const target = join(repo, file.path)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, file.content, 'utf8')
    }
    const catalog = onManifestSaved ? onManifestSaved(join(dir, 'tool.manifest.json')) : undefined
    return { ok: true, output: `已创建 ${files.length} 个文件：\n${files.map((f) => f.path).join('\n')}`, catalog }
  })

  handleOk(IPC_CHANNELS.devBuildExternal, async (_event, rawId: unknown) => {
    const repo = guard()
    return run('node', ['scripts/build-external.mjs', assertId(rawId)], repo)
  })

  // 外部产物探测（T1 · #278 改口径）：外部产物一律从 tools/<id> 单源构建（vite lib 打包），
  // 可构建性 = manifest 声明了 plugin.renderer；examples/ 手写作者态轨道已退役删除。
  handleOk(IPC_CHANNELS.devExternalVariant, (_event, rawId: unknown) => {
    const repo = guard()
    const id = assertId(rawId)
    const manifestFile = join(repo, 'tools', id, 'tool.manifest.json')
    if (!existsSync(manifestFile)) return { hasAuthorSrc: false, hasManifest: false }
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as { plugin?: { renderer?: string; main?: string } }
    return {
      hasAuthorSrc: Boolean(manifest.plugin?.renderer),
      hasManifest: true,
      hasDist: existsSync(join(repo, 'tools', id, 'dist', 'page.js')),
    }
  })

  handleOk(IPC_CHANNELS.devPack, async (_event, rawId: unknown, sign: unknown) => {
    const repo = guard()
    const id = assertId(rawId)
    const parts: string[] = []
    if (sign === true) {
      const signed = await run('node', ['scripts/sign-tool.mjs', id], repo)
      parts.push(signed.output)
      if (!signed.ok) return { ok: false, output: parts.join('\n') }
    }
    const packed = await run('node', ['scripts/pack-tool.mjs', id], repo)
    parts.push(packed.output)
    return { ok: packed.ok, output: parts.join('\n') }
  })

  return state
}
