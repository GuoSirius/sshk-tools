/** 工具配置 / 插件契约 / LLM 能力类型（A5+F4 拆分） */

export type ThemeMode = 'dark' | 'light' | 'system'
export type Origin = 'system' | 'custom'
export type EntityStatus = 'draft' | 'previewed' | 'generated' | 'archived'
export type DatasourceKind = 'image' | 'xlsx' | 'csv' | 'json'

/** 工具配置项类型：工具级配置页按 schema 自动生成表单；textarea 独占整行（plans/01） */
export type ToolConfigFieldType = 'boolean' | 'number' | 'string' | 'textarea' | 'select' | 'dir' | 'file'

export interface ToolConfigField {
  /** 必填项：配置页红星标注，保存时空值拦截 */
  required?: boolean
  /** 仅开发环境展示（协助调试的配置项，发布版隐藏但保留其值） */
  devOnly?: boolean
  /** 独占整行（plans/01 F2 全局表单规范）：长控件/路径类/大组件声明后渲染层不再凑列 */
  full?: boolean
  /** 值为空时展示该配置键的当前值（如 defaultProviderId ← app.llm.activeProviderId） */
  fallbackKey?: string
  /** 值为空时的默认值（工具配置标准姿势，2026-11-20：配置页下拉直接回显默认，不显示空白）。
   *  number 形态供数字字段（原 manifest 「"default": 50」原样；P4-8c 页内声明分组同样使用） */
  default?: string | number
  /** 相对 `tools.<toolId>` 的点路径，如 `render.strict` */
  key: string
  label: string
  type: ToolConfigFieldType
  options?: { label: string; value: string }[]
  /** 动态选项源：从宿主能力实时拉取（应用级 Provider 清单 / 指定 Provider 的远端模型列表），避免 manifest 写死 */
  optionsSource?: 'llm:providers' | 'llm:providerModels'
  /** 动态选项依赖字段（optionsSource=llm:providerModels 时必填）：同组内该字段（如 ai.providerId）
   *  的当前值决定拉取参数；依赖字段变化时本字段选项自动重拉（SettingsPage 接线） */
  optionsDep?: string
  /** 代码编辑器渲染（Monaco，css 高亮）：替代裸 textarea，适合 CSS 覆盖类配置 */
  codeEditor?: boolean
  min?: number
  max?: number
  hint?: string
}

export interface ToolConfigGroup {
  /** 分组 id；形态 2 下由 configPages.groups 引用，形态 1 下可直接作为 section 定位值 */
  id: string
  label: string
  /** 可选图标（SVG path d），挂成二级菜单时显示；缺省用圆点 */
  icon?: string
  fields: ToolConfigField[]
  /** 实时预览卡片（宿主内置实现）：'badge-css' = 角标样式九宫格预览（编辑 CSS 时同步看位置/颜色效果） */
  preview?: string
}

/**
 * 形态 2 的「配置页」：一个二级菜单 = 一个真实页面，页内可放多个 configGroup。
 * id 即二级菜单 id，约定以 `config-` 开头（如 `config-model`），宿主据此识别为配置页。
 * 仅当 configLayout='menu' 时生效；形态 1（single）无需声明。
 */
export interface ToolConfigPage {
  id: string
  label: string
  /** 可选图标（SVG path d），挂成二级菜单时显示；缺省用圆点 */
  icon?: string
  /** 本页包含的分组 id（引用 configGroups[].id），可多个 */
  groups: string[]
}

/** 软配置依赖：本工具会读取另一个工具的配置，仅提示不做硬禁用 */
export interface ToolConfigDependency {
  toolId: string
  key: string
  label: string
}

/** 插件入口声明：路径相对工具包根目录，由宿主构建期自动发现 */
export interface ToolPluginDescriptor {
  /** 主进程 IPC 注册入口（可选；缺省表示只消费宿主能力） */
  main?: string
  /** 渲染层页面入口（可选） */
  renderer?: string
  /** 该工具专属 IPC 通道，插件加载失败时宿主注册统一拒绝 handler */
  channels?: string[]
  /** builtin = 随仓库分发；external = 后期由第三方开发并导入 */
  source?: 'builtin' | 'external'
}

/** 视觉模型消息内容：纯文本或 OpenAI 兼容多模态分片 */
export type ToolVisionContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

export interface ToolVisionMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | ToolVisionContentPart[]
}

export interface ToolHostChatRequest {
  baseURL: string
  model: string
  messages: ToolVisionMessage[]
  apiKey?: string
  temperature?: number
  maxTokens?: number
}

/** 应用级 Provider 的只读视图：工具可以列出与选择，但拿不到任何密钥明文 */
export interface LlmProviderInfo {
  _id: string
  name: string
  kind: 'local' | 'remote'
  baseURL: string
  /** 默认模型名 */
  model: string
  /** 回退模型名：默认模型失败后自动回退再试，可留空 */
  fallbackModel?: string
  /** API 协议形态（缺省 chat）；内联联合避免 shared→llm-gateway 反向依赖 */
  protocol?: 'chat' | 'responses' | 'messages'
  /** 端点能力声明（只读元信息，不含密钥） */
  capabilities?: { vision?: boolean; video?: boolean; tools?: boolean; reasoning?: boolean }
  /** Provider 级请求超时（ms），覆盖全局配置 */
  timeoutMs?: number
  enabled: boolean
  /** 是否已配置密钥（布尔标记，不含明文） */
  hasApiKey: boolean
}

/** 工具按 Provider id 发起模型调用；baseURL / 密钥由主进程裁决注入 */
export interface ToolHostProviderChatRequest {
  providerId: string
  /** 工具自选模型：调用链首位，之后依次为 Provider 默认模型、回退模型 */
  model?: string
  messages: ToolVisionMessage[]
  temperature?: number
  maxTokens?: number
}

/**
 * 宿主提供给工具插件的能力（工具可依赖应用，应用不强依赖工具）：
 * 密钥存 safeStorage、应用级 Provider 共享、云端视觉 chat。
 */
export interface ToolHostCapabilities {
  /** 工具专属密钥；永不进入 settings.json / 渲染层 */
  getToolSecret(toolId: string, name: string): string
  /** 写入成功（加密落盘）才 resolve；失败 reject（IPC 经 handleOk 变错误 toast）。空串=清除 */
  setToolSecret(toolId: string, name: string, value: string): Promise<void>
  /** OpenAI 兼容 /chat/completions，支持 image_url 多模态；返回文本 */
  chat(req: ToolHostChatRequest): Promise<string>
  /** 列出应用级 Provider（不含密钥）；所有工具共用一份配置 */
  listProviders(): LlmProviderInfo[]
  /** 按 Provider id 调用模型；密钥在主进程注入，工具不再自行配置 baseURL / key */
  chatByProvider(req: ToolHostProviderChatRequest): Promise<string>
  /** 按 Provider id 真实查询 /models；密钥同样在主进程注入 */
  listModelsByProvider(providerId: string, apiKey?: string): Promise<string[]>
}

/**
 * 运行时导入包（.sshktool）契约。
 * builtin 工具不填，默认按 main 加载；外部包必须填，由宿主在安装时校验。
 * 本轮只定字段，不实现安装 / utilityProcess（见 docs 路线图）。
 */
export interface ToolPackageContract {
  /** manifest 结构版本；高于宿主 TOOL_PACKAGE_SCHEMA_VERSION 直接拒绝安装 */
  schemaVersion: number
  /** 包自身版本（安装目录与升级判断用） */
  version: string
  requiresHost: {
    /** 宿主能力 API 版本范围，如 ^1.0 */
    api: string
    /**
     * SSHK 桥最低版本 floor（T1 · D-A）：如 '>=1.0.0' / '^1.0'。
     * 语义 = 最低要求（宿主桥版本 ≥ floor 即放行），非相等校验；缺省视为无要求。
     */
    ui?: string
    /** 需要的宿主能力名，与 ToolHostCapabilities 一一对应 */
    capabilities: string[]
  }
  /** main = 主进程插件同等权限；utility = 独立进程 + IPC 白名单（外部包默认） */
  sandbox: 'main' | 'utility'
  /** 允许注册的 IPC 通道；utility 下由主进程强制执行，外部包不得注册任意通道 */
  ipcAllowlist: string[]
  /** 包级签名（安装时校验，不由渲染层裁决） */
  signature?: { algorithm: 'ed25519'; keyId: string; value: string }
}

export interface ToolDescriptor {
  id: string
  name: string
  description: string
  /** 主分类；一个工具可跨属多类，直接写数组即可 */
  category: string | string[]
  /** 附加标签，与 category 合并为 categories[] */
  tags?: string[]
  /** `auto` = 用工具包内 assets/icon.svg；也可填 http(s) URL / data URI / 内置 key */
  icon: string
  entryRoute: string
  enabled: boolean
  /** 工具内左侧功能菜单（需求 8：所有菜单功能都在左侧） */
  menus: ToolMenu[]
  /**
   * 工具配置形态（两种，由工具包按复杂度决定）：
   * single = 单个「工具配置」菜单，进去左右布局（默认）；
   * menu   = 「工具配置」展开二级菜单，每个二级菜单一个真实页面，页内复用左右布局。
   * 历史值 tabs 已归并入 single，仅供旧清单读取兼容。
   */
  configLayout?: 'single' | 'menu' | 'tabs'
  /** 插件入口声明（宿主按此清单加载） */
  plugin?: ToolPluginDescriptor
  /** 运行时包契约；构建期内置工具缺省，外部导入包必填 */
  package?: ToolPackageContract
  /** 硬依赖：依赖工具不可用时本工具一并隐藏；运行时可由配置覆盖 */
  dependsOn?: string[]
  /** 权限 grant；运行时可由 `tools.<id>.requiredGrant` 覆盖 */
  requiredGrant?: string
  /** 工具形态（两类四态）：implicit=隐式基座（永不上桌面、不进权限列表，仅被依赖）；
   *  hidden=显式但配置隐藏（同 implicit 可见性，仍有独立启停）；managed=显式受控（默认
   *  不上桌面、出现在权限列表，用户开启后上桌面）；desktop=默认上桌面。缺省 desktop */
  visibility?: 'implicit' | 'hidden' | 'managed' | 'desktop'
  /** 工具自有配置声明（左侧「工具配置」按此生成表单） */
  configGroups?: ToolConfigGroup[]
  /** 形态 2 的配置页：把 configGroups 分成多个二级页，每页可含多组；仅 configLayout=menu 生效 */
  configPages?: ToolConfigPage[]
  /** 软配置依赖（只读展示 + 缺失预警）；默认工具之间零依赖 */
  configDeps?: ToolConfigDependency[]
  /** 工具自带的默认配置，宿主启动时自动合并进 settings.json 默认值 */
  defaults?: Record<string, unknown>
}

export interface ToolMenu {
  /** 菜单 ID，传给工具页做视图切换 */
  id: string
  label: string
  /** 可选菜单图标（SVG path d，24×24 视窗）；缺省回退宿主内置图标集 */
  icon?: string
  /** 可选子菜单，支持任意层级（后台管理系统风格） */
  children?: ToolMenu[]
  /** 隐藏（2026-11-22）：异常/暂不开放的菜单不渲染；分组下全部子级隐藏时该分组一并隐藏，
   *  「默认落点」跳过隐藏项取第一个有效可见页（应用管理壳页 APP_MENUS 消费） */
  hidden?: boolean
}

/** 工具元数据覆盖（应用级配置，便于分发定制） */
export interface ToolOverrides {
  name?: string
  description?: string
  /** 逗号分隔字符串或数组；覆盖后作为该工具的全部分类 */
  category?: string | string[]
  icon?: string
}

/** 主进程插件加载结果：单个插件失败不影响宿主与其它工具 */
export interface ToolPluginStatus {
  loaded: boolean
  error?: string
}

/** 主进程裁决后下发给渲染层的工具状态；不含任何密钥明文 */
export interface ToolRuntimeState {
  id: string
  name: string
  description: string
  /** 主分类（首个），兼容既有展示 */
  category: string
  /** 全部分类 / 标签（category + tags 去重），卡片与搜索用 */
  categories: string[]
  icon: string
  menus: ToolMenu[]
  entryRoute: string
  /** catalog 归一后恒为 'single' | 'menu'（manifest 写 'tabs' 归一为 'single'） */
  configLayout: 'single' | 'menu'
  enabled: boolean
  /** 桌面可见（隐式基座与配置隐藏的工具恒 false） */
  visible: boolean
  /** 是否出现在「应用设置 → 工具与权限」列表（隐式基座与配置隐藏恒 false） */
  manageable: boolean
  /** 能力可用（启停 / 插件 / 分发 / 密钥都满足）；硬依赖链按它传播，基座工具可被依赖 */
  serviceable: boolean
  /** 工具形态回传（UI 展示用） */
  visibility: 'implicit' | 'hidden' | 'managed' | 'desktop'
  /** 插件是否成功加载（加载失败只影响本工具） */
  available: boolean
  /** 运行时安装包（渲染层走 Blob URL 动态组件） */
  runtime: boolean
  pluginError?: string
  /** 不可见原因：已禁用 / 缺依赖 / 需密钥 / 未分发 / 插件加载失败 */
  reason?: string
  /** 非致命提示 */
  warnings: string[]
  dependsOn: string[]
  requiredGrant?: string
  configGroups: ToolConfigGroup[]
  configPages: ToolConfigPage[]
  configDeps: ToolConfigDependency[]
}

export interface ToolCatalogPayload {
  tools: ToolRuntimeState[]
  orphans: string[]
  hasAccessKey: boolean
  grants: string[]
  includeTools: string[] | null
  pluginStatus: Record<string, ToolPluginStatus>
  /** 开发者功能总开关（D-2 · P0-2）：主进程用 isDevFeaturesEnabled 统一裁决后下发，渲染层不再散拼 */
  devFeatures: boolean
}

export type SettingsShape = Record<string, Record<string, unknown>>
