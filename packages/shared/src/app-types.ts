/** 应用通用类型：收藏链接 / 片段策略 / 诊断 / 工具健康度（A5+F4 拆分） */

/** 四种上传来源统一归一后的点击统计行 */
export interface LinkStat {
  url: string
  normalizedUrl: string
  clicks: number
  totalClicks: number
  sourceFile?: string
}

/** 片段版本的可用范围策略：黑名单优先，白名单为空表示不限制 */
export interface FragmentPolicy {
  blacklist: string[]
  whitelist: string[]
}

/** 模板版本声明的槽位 */
export interface TemplateSlot {
  key: string
  type: string
  required: boolean
  multiple: boolean
  defaultFragmentVersionId?: string
  locked?: boolean
}

/** 目录迁移预检结果 */
export interface DirValidation {
  writable: boolean
  freeBytes: number
  requiredBytes: number
  isSubdirOfOld: boolean
  isSystemDir: boolean
  isNetworkDrive: boolean
  warnings: string[]
}

/**
 * 运行时工具包安装前预览结果（写盘前裁决，供 UI 征求用户意见）。
 * 定义在 shared 而非 apps/desktop：渲染层与预加载层都要用，分层只允许 apps → packages 单向依赖。
 * - builtin-conflict：该 id 已作为内置工具随应用分发，禁止重复安装外部包
 * - downgrade：新版本低于已装版本，需用户显式抉择
 */
export type InstallPreview =
  | { status: 'fresh'; id: string; newVersion: string }
  | { status: 'reinstall'; id: string; newVersion: string; installedVersion: string }
  | { status: 'upgrade'; id: string; newVersion: string; installedVersion: string }
  | { status: 'downgrade'; id: string; newVersion: string; installedVersion: string }
  | { status: 'builtin-conflict'; id: string }

/** N1 诊断报告 · 单工具健康行（无敏感信息） */
export interface DiagnosisToolRow {
  id: string
  name: string
  enabled: boolean
  visible: boolean
  visibility: string
  grant: string
  /** 主进程插件状态：无 / 已加载 / 失败原因 */
  plugin: string
  dependsOn: string[]
  warnings: string[]
}

/**
 * N1 一键诊断数据（plans/04）：只含布尔状态、变量名、计数与目录占用，
 * 绝不含 env 值 / 密钥明文 / 口令内容，渲染层可直接预览确认。
 */
export interface DiagnosisData {
  generatedAt: string
  app: { version: string; packaged: boolean; electron: string; node: string; locale: string }
  platform: { os: string; arch: string; release: string; memoryGB: string; displays: { w: number; h: number; scale: number }[] }
  /** env 只列「变量名 + 是否已设置」，值永不采集 */
  env: { name: string; set: boolean }[]
  secrets: {
    /** 应用访问密钥（settings 里是否有 sha256 摘要） */
    accessKey: boolean
    /** 开发者工具口令（settings 哈希 或 env 默认） */
    devtoolsKey: boolean
    providers: { id: string; name: string; hasApiKey: boolean }[]
    uploads: { id: string; name: string; hasSecret: boolean }[]
  }
  tools: DiagnosisToolRow[]
  outputs: { root: string; files: number; totalMB: string; largest: { rel: string; kb: number }[] }
  logs: {
    dir: string
    files: { name: string; sizeKB: number; warn: number; error: number }[]
    /** 最近 20 条 error 行（落盘时已脱敏） */
    recentErrors: string[]
  }
}

/** N2 工具健康度 · 单工具摘要（主进程聚合；无敏感信息） */
export interface ToolHealthRow {
  id: string
  name: string
  enabled: boolean
  visible: boolean
  /** ok=正常 / warn=有告警 / disabled=已禁用 / plugin-failed=插件加载失败 / dep-missing=硬依赖缺失 */
  state: 'ok' | 'warn' | 'disabled' | 'plugin-failed' | 'dep-missing'
  /** 主进程插件状态文字（无 / 已加载 / 失败：原因） */
  plugin: string
  /** 主进程插件注册的通道数（manifest plugin.channels） */
  channels: number
  /** 缺失的硬依赖（依赖工具已禁用 / 不可见） */
  missingDeps: string[]
  warnings: string[]
  /** 最近日志中与本工具相关的 error 行（时间 + 内容，落盘时已脱敏） */
  lastError: { time: string; text: string } | null
}

/** N2 工具健康度面板 payload（设置抽屉「工具与权限」顶部展示） */
export interface ToolHealthPayload {
  generatedAt: string
  logDir: string
  ok: number
  abnormal: number
  tools: ToolHealthRow[]
}
