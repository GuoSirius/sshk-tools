/** 分享中心 / 内容 / 表单 / 用量统计类型（A5+F4 拆分） */

/** D-Q1 模型用量记录（只记元数据，绝不记 messages 内容；跨 IPC 下发渲染层用） */
export interface UsageRow {
  _id: string
  createdAt: string
  providerId: string
  providerName: string
  model: string
  /** console = 对话调试 / tool = 工具调用 / vision = 视觉识别 */
  purpose: string
  streamed: boolean
  promptTokens?: number
  completionTokens?: number
  durationMs: number
  ok: boolean
  error?: string
}

/** D-Q1 分组汇总行（按 provider+model） */
export interface UsageGroup {
  providerId: string
  providerName: string
  model: string
  calls: number
  okCalls: number
  failCalls: number
  promptTokens: number
  completionTokens: number
  totalMs: number
}

/** D-Q1 用量页 payload：分组汇总 + 最近明细 */
export interface UsageStatsPayload {
  since: string | null
  groups: UsageGroup[]
  totalCalls: number
  /** 最近明细（上限 200 条，时间倒序） */
  records: UsageRow[]
}

// ─────────────────────────────────────────────────────────────────────────────
// ShareHub 常驻分享服务（plans/09）：多租户只读路由。类型真相源，preload / 渲染层 / 内核共用
// ─────────────────────────────────────────────────────────────────────────────

/** ShareHub 挂载目录（应用设置逐项配置，别名直达；用户 2026-11-18 定版）。
 *  配置键 app.shareHub.mounts 为权威持久化，内核 setMounts 即时生效，无需重启。 */
export interface ShareHubMount {
  /** 稳定 id（新增时生成，编辑/保存不重生成） */
  id: string
  /** 本地目录绝对路径 */
  dir: string
  /** 访问别名：URL 形如 http://ip:port/{alias}/；新增时自动生成，用户可改，留空保存时随机生成并持久化 */
  alias: string
  /** 是否启用该挂载（关 = 整目录 404，链接不可用） */
  enabled: boolean
  /** 是否允许浏览目录列表（用户 2026-11-18 拆分：默认 true；关 = 具体文件路径可达、目录列表 404） */
  allowIndex?: boolean
  /** 访问密钥（accessKey）：非空时访客链接需带 ?ak= 才能访问；留空 = 不设密钥 */
  password?: string
}

/** ShareHub 代理规则（用户 2026-11-18 定版）：URL 命中路径前缀 → 全方法反向代理到目标地址。
 *  配置键 app.shareHub.proxies 为权威持久化，内核 setProxies 即时生效，无需重启。 */
export interface ShareHubProxy {
  /** 稳定 id（新增时生成，编辑/保存不重生成） */
  id: string
  /** 匹配前缀：URL 第一段路径（如 api → /api/... 全部命中），规则同挂载点（小写 [a-z0-9-_]） */
  prefix: string
  /** 目标地址（不限网络）：http/https origin，可带基础路径（如 http://192.168.1.10:8080/base） */
  target: string
  /** 转发时保留原始 Host（默认 false → Host 改为目标地址的 host） */
  keepHost?: boolean
  /** 是否启用该规则（关 = 不代理，访问 404） */
  enabled: boolean
}

/** 创建一条分享路由的入参 */
/** 内容状态机（plans/11 §五 + 2026-11-19 新增定时发布）：草稿/已发布/已下线/定时发布；删除走独立 archived 位 */
export type ContentStatus = 'draft' | 'published' | 'retracted' | 'scheduled'

/** 文章内容记录（渲染层视图，plans/11） */
export interface ContentRecord {
  _id: string
  name: string
  html: string
  summary?: string
  description?: string
  tags?: string[]
  status: ContentStatus
  /** 定时发布时刻（status==='scheduled' 时有效）：北京时间 ISO 字符串；已发布/到期后由主进程清空，此处 undefined */
  publishAt?: string
  wordCount: number
  createdAt: string
  updatedAt: string
  archived: boolean
}

/** 新建/保存内容请求（plans/11）：_id 缺省=新建；wordCount/summary 由主进程算好入库 */
export interface ContentSaveInput {
  _id?: string
  name: string
  html: string
  summary?: string
  description?: string
  tags?: string[]
  status?: ContentStatus
  /** 定时发布时刻（status==='scheduled' 时必填）：北京时间 ISO 字符串 */
  publishAt?: string
}

/** 表单定义记录（plans/13 表单设计模块）：fields 存 design-time 树，复合控件为 controlKey 占位节点 */
export interface FormRecord {
  _id: string
  name: string
  description?: string
  /** 每次编辑 +1 */
  version: number
  /** design-time 字段树（宽松结构，渲染层按 @sshk/form-schema FieldDef 解释） */
  fields: unknown[]
  /** 引用的复合控件 key 集合（主进程保存时重算） */
  controlsUsed: string[]
  sampleModel?: Record<string, unknown>
  createdAt: string
  updatedAt: string
  archived: boolean
}

/** 新建/保存表单请求：_id 缺省=新建；version/controlsUsed 由主进程算好入库 */
export interface FormSaveInput {
  _id?: string
  name: string
  description?: string
  fields?: unknown[]
  sampleModel?: Record<string, unknown>
}

/** 复合控件记录：builtin=系统播种只读；自定义=控件管理页 CRUD */
export interface ControlRecord {
  _id: string
  /** 引用键，跨集合唯一 */
  key: string
  label: string
  icon?: string
  description?: string
  version: number
  builtin: boolean
  /** 容器型根字段（type ∈ list/repeater/table），itemFields 可含 controlKey 引用节点 */
  root: unknown
  createdAt: string
  updatedAt: string
  archived: boolean
}

/** 新建/保存复合控件请求：key/label/root 必填；builtin 行禁改（主进程拦截） */
export interface ControlSaveInput {
  _id?: string
  key: string
  label: string
  icon?: string
  description?: string
  root?: unknown
}

/** 分享路由种类（plans/11 方案 B）：file=静态文件（默认）；content=文章内容（resolver 动态渲染阅读页） */
export type ShareRouteKind = 'file' | 'content'

/** 内容 resolver 返回（plans/11）：宿主注入读库回调，core 不依赖 repository；null=文章不存在→404 */
export interface ShareContentResolverResult {
  title: string
  /** toDisplayHtml 处理过的展示态 HTML（图片协议已转换） */
  html: string
  /** 摘要，可选 */
  summary?: string
  /** 定时发布时刻（status==='scheduled' 时展示）：ISO 字符串 */
  publishAt?: string
  /** 最后更新时间：ISO 字符串（详情页与发布时间并列展示） */
  updatedAt?: string
}

export interface ShareRouteInput {
  /** 归属工具 id（'badge-studio' | 'edm-studio' | 'file-manager' | …）；按此记账鉴权 */
  toolId: string
  /** 展示名（如「海报：产品A」） */
  label: string
  /** 允许被访问的根目录（绝对路径，主进程校验存在）；content kind 用虚拟根标记 */
  root: string
  /** 入口相对路径（缺省 = 目录列表页） */
  entry?: string
  /** 路由种类，缺省 file（plans/11 方案 B） */
  kind?: ShareRouteKind
  /** content kind 的内容 id（cnt_*），由宿主注入的 resolver 按此读库 */
  contentId?: string
  /** 有效期小时数，默认 72；0.01 可用于测试 */
  ttlHours?: number
  /** 是否允许浏览目录列表（缺省由宿主注入应用级默认 app.shareHub.allowIndex，默认不允许）；直接文件路径不受影响 */
  allowIndex?: boolean
  /** 可选访问密钥 accessKey（链接带 ?ak= 轻量校验）；留空则继承同 root 最近祖先路由的密钥 */
  password?: string
}

/** 创建/续期成功后返回的分享凭证 */
export interface ShareRouteTicket {
  id: string
  token: string
  /** 基于「展示 IP」生成的链接（展示 IP 排第一，其余有效候选兜底） */
  urls: string[]
  expiresAt: number
}

/** 路由列表行（宿主路由管理 tab / 工具内本工具路由） */
export interface ShareRouteInfo {
  id: string
  toolId: string
  label: string
  entry: string
  /** 分享根路径（2026-11-19 补暴露：工具按 ticket.id 反查路由做凭证缓存迁移需要四元组） */
  root: string
  ttlHours: number
  expiresAt: number
  createdAt: number
  /** 最近一次变更时刻（ms）：create=createdAt，renew/patch/重新生成刷新；hits 访问不刷新。必填，不兼容旧数据（plans/12 20:12） */
  updatedAt: number
  /** 访问/下载命中计数 */
  hits: number
  /** 访问密钥 accessKey（空串=无）；工具拼「前缀+路径」直达链接时需保留链接自带的 ?ak= 才能通过校验 */
  password?: string
  /** 是否允许浏览目录列表（旧路由缺省视为允许） */
  allowIndex?: boolean
  /** 路由种类，缺省 file（plans/11 方案 B） */
  kind?: ShareRouteKind
  /** content kind 的内容 id */
  contentId?: string
}

/** 一个候选展示 IP（供设置 tab 下拉展示） */
export interface ShareIpInfo {
  ip: string
  /** 网卡名（以太网 / WLAN / vEthernet…） */
  nic: string
  /** 是否虚拟机/虚拟网卡（置灰但可选） */
  virtual: boolean
}

/** 单条访问日志（持久化到 NeDB shareLogs，plans/12）：id=写入时自生成 UUID，作为删除/批量勾选的稳定键 */
export interface ShareAccessLog {
  id: string
  at: number
  ip: string
  path: string
  status: number
  routeId: string
}

/** 日志查询条件（shareHub:logs / exportLogs）：时间范围为毫秒时间戳，UI 层组好再传内核 */
export interface ShareLogsQuery {
  from?: number
  to?: number
  ip?: string
  path?: string
  statusGroup?: '2xx' | '3xx' | '4xx' | '5xx'
  toolId?: string
  routeId?: string
  limit?: number
  offset?: number
}

/** 日志查询结果 */
export interface ShareLogsResult {
  rows: ShareAccessLog[]
  total: number
}

/** 服务状态快照（status() 返回，已移除 logs——日志走 shareHub:logs 独立通道） */
export interface HubStatus {
  running: boolean
  port: number
  /** 当前生效的展示 IP（自动优选或用户指定） */
  displayIp: string
  /** 本机候选 IP（供设置页下拉 / ShareDialog 多 IP 切换） */
  ips: ShareIpInfo[]
  routes: ShareRouteInfo[]
}
