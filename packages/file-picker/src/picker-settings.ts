import type { FilePickerLibrary, FilePickerSource, FilePickerTarget } from './types'

/**
 * 文件选择弹框设置（自 rich-text 图片库设置 2026-11-17 迁移泛化）：
 * - 默认来源优先级：云 → 远程 → 本地；
 * - 来源与桶/目录等专属项跨页面切换、应用重启回显；
 * - 多实例以 stateKey 隔离（template 双实例页 A/B、EDM 各字段各用独立 key）——
 *   2026-11-23 用户终审：**保留 stateKey 分桶**，上传位置按场景各自存取（推翻同日 D58 全局统一方案）。
 */
export interface FilePickerSettings {
  sourceId: string
  /** 每个来源独立保存专属项：切换来源不会丢掉此前填过的桶/目录 */
  targets: Record<string, FilePickerTarget>
  tab?: 'upload' | 'gallery' | 'selected'
}

const PRIORITY: Record<FilePickerSource['type'], number> = { cloud: 0, remote: 1, local: 2 }

export function sortSourcesByDefault(sources: FilePickerSource[]): FilePickerSource[] {
  return [...sources].sort((a, b) => PRIORITY[a.type] - PRIORITY[b.type])
}

/** 来源不存在（配置变更删除 profile）时回落到优先级最高的可用来源 */
export function defaultSourceId(sources: FilePickerSource[], savedId?: string): string {
  const ordered = sortSourcesByDefault(sources)
  return ordered.find((s) => s.id === savedId)?.id ?? ordered[0]?.id ?? ''
}

export function settingsKey(stateKey: string): string {
  return `sshk:file-picker:${stateKey || 'default'}`
}

/** 旧版 rich-text 图片库的存储键：首次读取从这里迁移，避免老用户丢已选来源/目录 */
const LEGACY_SETTINGS_KEY = (stateKey: string): string => `sshk:rich-text:image-library:${stateKey || 'default'}`

/**
 * 手输目录归一化（plans/15 §1.5 路径统一）：
 * - cloud / remote：收口 `/a/b/c`（恒带前导 `/`、根 `/`），统一正斜杠、压掉重复段与首尾斜杠；
 *   内部存储值与级联回显一致，避免同一目录被当成不同作用域；
 * - local：文件系统路径语义不同（绝对路径 /../、盘符），只 trim，根为 `''`——
 *   绝不能把 local 根改成 `/`，否则 `path.resolve('/')` 绕过 defaultDir、localres 白名单也失配。
 * 例：cloud/remote 的 '/a/b/c'、'a/b/c/'、'//a//b//' → '/a/b/c'，'' → '/'；local 原样 trim。
 */
export function normalizeDirInput(raw: string, type: 'local' | 'remote' | 'cloud' = 'cloud'): string {
  const v = String(raw ?? '')
  if (type === 'local') return v.trim()
  const segments = v.replace(/\\/g, '/').split('/').map((s) => s.trim()).filter(Boolean)
  return segments.length ? `/${segments.join('/')}` : '/'
}

/** 级联根节点的 value：cloud/remote 为 `/`；local 保持 `''`（FS 语义，见 normalizeDirInput） */
export function rootDirValue(type: 'local' | 'remote' | 'cloud'): string {
  return type === 'local' ? '' : '/'
}

/** 是否只选了根：local 为 `''` / 空白；cloud/remote 为 `/`（或空串，兼容历史值） */
export function isRootDir(raw: string, type: 'local' | 'remote' | 'cloud'): boolean {
  const v = String(raw ?? '')
  return type === 'local' ? !v.trim() : !v.trim() || normalizeDirInput(v, type) === '/'
}

/**
 * 目录显示值：cloud/remote 内部值已是 `/a/b/c` 规范格式，显示层恒等（不再补前导 `/`，避免双斜杠）；
 * local 继续原样显示 FS 路径。
 */
export function displayDirPath(raw: string, type: 'local' | 'remote' | 'cloud'): string {
  void type // 参数保留：调用方按来源传参，cloud/remote 恒等口径不再分支
  return String(raw ?? '')
}

function parseSettings(raw: string | null): FilePickerSettings | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<FilePickerSettings>
    if (!parsed || typeof parsed !== 'object') return null
    return {
      sourceId: typeof parsed.sourceId === 'string' ? parsed.sourceId : '',
      targets: parsed.targets && typeof parsed.targets === 'object' ? parsed.targets : {},
      tab: parsed.tab === 'gallery' || parsed.tab === 'upload' || parsed.tab === 'selected' ? parsed.tab : undefined,
    }
  } catch {
    return null
  }
}

/** localStorage 不可用（隐私模式/受限 webview）时静默降级为内存态，不阻断编辑 */
export function loadSettings(store: Storage | null | undefined, stateKey: string): FilePickerSettings | null {
  if (!store) return null
  const direct = parseSettings(store.getItem(settingsKey(stateKey)))
  if (direct) return direct
  // 新键未写入过：回落读旧版 rich-text 图片库键（读取不改写，等首次 saveSettings 自然迁移）
  return parseSettings(store.getItem(LEGACY_SETTINGS_KEY(stateKey)))
}

export function saveSettings(store: Storage | null | undefined, stateKey: string, settings: FilePickerSettings): void {
  if (!store) return
  try {
    store.setItem(settingsKey(stateKey), JSON.stringify(settings))
  } catch {
    // localStorage 满 / 被禁用：不影响主流程
  }
}

/** 安全取 localStorage（隐私模式 / 受限 webview 下静默降级） */
export function safeStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * 读取某 stateKey 的上传目标（source + target），供无交互场景（如富文本内联 data: 图片静默转存）复用。
 * 口径与弹框 useDirPicker.restoreSettings 一致：sourceId 失效时按 云→远程→本地 回落默认源；
 * 无保存记录同样回落默认源。返回 null 仅代表「没有任何可用来源」。
 */
export async function resolveLastUploadTarget(
  library: FilePickerLibrary,
  stateKey: string,
  store: Storage | null | undefined = safeStorage(),
): Promise<{ source: FilePickerSource; target: FilePickerTarget } | null> {
  const saved = loadSettings(store, stateKey)
  const sources = sortSourcesByDefault(await library.sources())
  const id = defaultSourceId(sources, saved?.sourceId)
  const source = sources.find((s) => s.id === id)
  if (!source) return null
  // 存量设置里 cloud/remote 目录可能是无前导的 `a/b`（plans/15 §1.5 前统一口径），
  // 在此入口补一次归一化（local 保持 FS 语义原样），不散落渗透进业务逻辑。
  const raw = saved?.targets[id] ?? {}
  const target: FilePickerTarget = { ...raw }
  if (source.type === 'cloud' && raw.prefix) target.prefix = normalizeDirInput(raw.prefix, 'cloud')
  else if (source.type === 'remote' && raw.remotePath) target.remotePath = normalizeDirInput(raw.remotePath, 'remote')
  return { source, target }
}

export type DirValidationLevel = 'ok' | 'warn' | 'error'
export interface DirValidation {
  level: DirValidationLevel
  /** 可直接展示给用户的中文提示；ok 时为空 */
  message: string
}

/**
 * 手输目录的实时合法性校验（不阻断输入，只给提示）。
 * - 对象存储 / 远程路径：拦截控制字符、'.'/'..' 段；对反斜杠、首尾/重复斜杠、URL 敏感字符给归一化提示；
 * - 本地文件系统路径：平台中立（Windows / Linux / macOS / 鸿蒙），只拦截全平台通用的控制字符，
 *   其余原样交主进程 Node path 模块按运行时平台兜底校验，不写死任一系统的保留字符规则。
 */
export function validateDirInput(raw: string, type: 'local' | 'remote' | 'cloud'): DirValidation {
  const value = String(raw ?? '')
  if (!value.trim()) return { level: 'ok', message: '' }

  // 控制字符（含换行/制表/NUL）：任何来源都不合法
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return { level: 'error', message: '目录不能包含换行或不可见控制字符' }
  }

  if (type === 'local') {
    // 平台中立（plans/15）：本地源可能是 Windows / Linux / macOS / 鸿蒙，
    // Windows 保留字符 < > : " | ? * 在其它系统上都是合法文件名（a*b、q?x、foo:bar），
    // 渲染层不能写死任一平台规则。路径按原样透传，由主进程 Provider 的 Node path 模块
    // （path.resolve / path.join，按运行平台自动选分隔符）与文件系统兜底校验：
    // 非法路径会在 mkdirSync / readdirSync 抛错，经 handleOk 统一 toast。
    // 这里只保留所有平台通用的空格提示（不阻断），控制字符已在上方统一拦截。
    if (/\s/.test(value)) {
      return { level: 'warn', message: '路径含空格，已按当前系统路径规则原样保留' }
    }
    return { level: 'ok', message: '' }
  }

  const segments = value.split(/[\\/]/).filter((s) => s !== '')
  if (segments.includes('.') || segments.includes('..')) {
    return { level: 'error', message: '目录不能包含 . 或 .. 这一级' }
  }
  if (value.includes('\\')) {
    return { level: 'warn', message: '反斜杠会在确认时自动转为 /' }
  }
  if (/[?#]/.test(value)) {
    return { level: 'warn', message: '包含 ? 或 # 可能影响文件访问链接，建议避免使用' }
  }
  // 前导斜杠已是 cloud/remote 的规范格式（plans/15 §1.5），不再提示；只提示尾斜杠/重复斜杠/空格。
  if (value.endsWith('/') || /\/{2,}/.test(value) || /\s/.test(value)) {
    return { level: 'warn', message: '尾斜杠/重复斜杠与空格会在确认时自动清理' }
  }
  return { level: 'ok', message: '' }
}

/**
 * 关键词匹配文件（文件名搜索）：忽略大小写，命中 name / key / url 任一即可。
 */
export function matchFileKeyword<T extends { name?: string; key?: string; url: string }>(
  item: T,
  keyword: string,
): boolean {
  const kw = keyword.trim().toLowerCase()
  if (!kw) return true
  return [item.name, item.key, item.url].some((v) => (v ?? '').toLowerCase().includes(kw))
}
