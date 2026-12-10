import path from 'node:path'
import { registerErrorClassifier } from './ipc-wrap'
import {
  uploadErrorClassifier,
  UploadService,
  LocalUploadProvider,
  RemoteUploadProvider,
  CloudUploadProvider } from '@sshk/upload-core'
import type {
  UploadedImageInfo,
  UploadedImagePage,
  UploadContext,
  UploadFile,
  UploadOverrides,
  UploadProgress,
  UploadResult,
  UploadTargetType,
  UploadValidation,
} from '@sshk/upload-core'
import { AppError,
  readFsTransferSettings,
  type FileKind,
  normalizeFileKind, } from '@sshk/shared'
import { resolveLocalDirOverride } from './upload-local-dir-core'
import {
  listUploadProfiles,
  normalizeUploadConfig,
  pickCloudProfile,
  pickRemoteProfile,
  resolveUploadTool,
  uploadVendorMeta,
  type UploadCloudProfile,
  type UploadGlobalConfig,
  type UploadProfileOption,
  type UploadRemoteProfile,
} from '@sshk/upload-core/types'
import type { AppServices } from './services'

// B16（P0-4）：云 SDK 错误归类器注册制——upload-core 自我申报，ipc-wrap 只调度
registerErrorClassifier(uploadErrorClassifier)

/**
 * R26 应用级上传运行时（宿主 main 进程持有，工具经 IPC 只传文件与工具级覆盖项）。
 *
 * - 全局 profile 连接信息从 `app.upload` 读；密钥默认只留在 safeStorage；
 *   仅当用户主动点「查看」时才按 id 下发（复用 llm:getApiKey 范式）。
 * - 每次调用重建 Service/Provider（成本极低），保证改配置后无需重启即生效。
 * - 校验：全局默认传给 Service，工具级 ctx.validation 由 mergeValidation 收紧（不能放宽）。
 */
// 密钥命名空间已提升为应用级 app:upload:<pid>（2026-11-19 用户拍板，见 secret-ids.ts uploadSecretId）
const DATA_URL_RE = /^data:[^;,]*;base64,([\s\S]+)$/
const PROFILE_ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/

export interface UploadRequest {
  /** 工具 id；用于读取 tools.<id>.upload 的覆盖项，省略则只用全局配置 */
  toolId?: string
  name: string
  size: number
  mime?: string
  /** 本地绝对路径（来自 os.pickFile） */
  source?: string
  /** data URL（来自 <input type=file> / 富文本 File） */
  dataUrl?: string
  /** 请求级覆盖：富文本「图片库」等场景显式指定来源；缺省回落工具级配置 */
  targetType?: UploadTargetType
  profileId?: string
  overrides?: UploadOverrides
}

/** 图库/文件库列取请求：只读，不需要文件内容 */
export interface UploadListRequest {
  toolId?: string
  targetType?: UploadTargetType
  profileId?: string
  overrides?: UploadOverrides
  limit?: number
  /** 列取翻页游标：传上次返回的 nextCursor 续拉 */
  cursor?: string
  /** 内容类别：image 只列图片（历史默认）、document 文档、code 代码、all 列全部文件；历史值 'file' 归一为 all */
  kind?: FileKind
}

/** 列图/列文件：历史值 'file' 兼容归一为 'all'，其余交由 Service/Provider 缺省（image）兜底 */
function normalizeListKind(kind: FileKind | string | undefined): FileKind | undefined {
  return normalizeFileKind(kind)
}

/** B 类判重探测请求：与列取同构（toolId/来源/覆盖项），外加待探测的文件名（存储名） */
export interface UploadExistsRequest {
  toolId?: string
  targetType?: UploadTargetType
  profileId?: string
  overrides?: UploadOverrides
  /** 待探测的存储名（hash 名下同名=同内容） */
  name: string
}

export interface UploadTestRequest {
  type: 'remote' | 'cloud'
  /** 配置页当前表单值（可能尚未保存）；复用 normalizeUploadConfig 做容错清洗 */
  profile: Record<string, unknown>
  /** 表单里临时填的密钥，只用于本次探测，不落盘、不进配置 */
  secret?: string
}

export interface UploadRuntimeOptions {
  services: AppServices
  onProgress: (p: UploadProgress) => void
}

interface Prepared {
  service: UploadService
  ctx: UploadContext
  file: UploadFile
}

function toUploadFile(req: UploadRequest): UploadFile {
  const name = path.basename(String(req?.name ?? '')).trim()
  if (!name) throw new AppError('上传文件名不能为空', 'io')
  const file: UploadFile = { name, size: Number(req.size) || 0, mime: req.mime }
  if (req.source) file.source = String(req.source)
  const matched = req.dataUrl ? DATA_URL_RE.exec(String(req.dataUrl)) : null
  if (matched) file.data = Buffer.from(matched[1] ?? '', 'base64')
  if (!file.source && !file.data) throw new AppError(`上传请求缺少文件内容：${name}`, 'io')
  if (file.size === 0 && file.data) file.size = file.data.byteLength
  return file
}

/** J-01（2026-11-22 复核）：Provider 装配字段映射单一实现——prepare/readonlyList/probe
 *  三处此前各写一份逐字相同（仅密钥来源不同）的构造载荷 */
function buildRemoteProviderOpts(p: UploadRemoteProfile, password: string) {
  return {
    protocol: p.protocol,
    host: p.host,
    port: p.port,
    username: p.username,
    password,
    remoteDir: p.remoteDir,
    passive: p.passive,
    baseUrl: p.baseUrl,
  }
}

function buildCloudProviderOpts(p: UploadCloudProfile, accessKeySecret: string, transfer: { requestTimeoutMs: number; multipart: { enabled: boolean; thresholdMb: number; partSizeMb: number; partsConcurrency: number } }) {
  return {
    provider: p.provider,
    sdk: uploadVendorMeta(p.provider).sdk,
    region: p.region,
    endpoint: p.endpoint,
    bucket: p.bucket,
    accessKeyId: p.accessKeyId,
    accessKeySecret,
    baseUrl: p.baseUrl,
    ...transfer,
  }
}

export class UploadRuntime {
  constructor(private readonly opts: UploadRuntimeOptions) {}

  /** J-01：按 ctx.targetType 装配 remote/cloud Provider（pickProfile + 密钥 + 回写 ctx.profileId），
   *  prepare 与 readonlyList 共用；probe 走 build*ProviderOpts 直连版本 */
  private registerTargetProvider(service: InstanceType<typeof UploadService>, global: UploadGlobalConfig, ctx: { targetType: UploadTargetType; profileId?: string }): void {
    if (ctx.targetType === 'remote') {
      const p = pickRemoteProfile(global, ctx.profileId)
      if (!p) throw new AppError('未找到远程上传 profile：请先在「文件管理」中添加并选择', 'io')
      service.register(new RemoteUploadProvider(buildRemoteProviderOpts(p, this.opts.services.getUploadSecret(p.id))))
      ctx.profileId = p.id
      return
    }
    if (ctx.targetType === 'cloud') {
      const p = pickCloudProfile(global, ctx.profileId)
      if (!p) throw new AppError('未找到云上传 profile：请先在「文件管理」中添加并选择', 'io')
      service.register(new CloudUploadProvider(buildCloudProviderOpts(p, this.opts.services.getUploadSecret(p.id), this.cloudTransferOpts())))
      ctx.profileId = p.id
    }
  }

  private globalConfig(): UploadGlobalConfig {
    return normalizeUploadConfig(this.opts.services.config.get('app.upload'))
  }

  /** 图片库上传注入的传输设置（与文件系统共用同一份 app.fs.multipart.* 配置，单一事实源） */
  private cloudTransferOpts(): { requestTimeoutMs: number; multipart: { enabled: boolean; thresholdMb: number; partSizeMb: number; partsConcurrency: number } } {
    const s = readFsTransferSettings((k) => this.opts.services.config.get(k))
    return {
      requestTimeoutMs: s.requestTimeoutSec * 1000,
      multipart: { enabled: s.enabled, thresholdMb: s.thresholdMb, partSizeMb: s.partSizeMb, partsConcurrency: s.partsConcurrency },
    }
  }

  private prepare(req: UploadRequest, global: UploadGlobalConfig): Prepared {
    const services = this.opts.services
    const toolId = String(req.toolId ?? '').trim()
    const tool = resolveUploadTool(toolId ? services.config.get(`tools.${toolId}.upload`) : undefined)

    // 请求级显式指定（富文本图片库选了某个远程/云 profile）优先，其次工具级配置
    const reqTarget = req.targetType
    const targetType: UploadTargetType =
      reqTarget === 'local' || reqTarget === 'remote' || reqTarget === 'cloud' ? reqTarget : tool.targetType
    const profileId = req.profileId || tool.profileId
    const ov = req.overrides ?? {}
    const overrides: UploadOverrides = {
      // 2026-12-10 用户定版：上传目标本地目录带不带 / 都基于通道根（resolveLocalDirOverride）
      localDir: resolveLocalDirOverride(ov.localDir, global.local.defaultDir) || tool.overrides.localDir || undefined,
      remotePath: ov.remotePath || tool.overrides.remotePath || undefined,
      bucket: ov.bucket || tool.overrides.bucket || undefined,
      prefix: ov.prefix || tool.overrides.prefix || undefined,
    }

    // Provider 的分片/byte 级进度经 ctx.onProgress 上报，转成带 name 的事件发到渲染层，
    // 供文件选择弹框逐项显示真实进度；service 的头尾 0/100 事件仍由 options.onProgress 负责。
    const progressName = path.basename(String(req.name ?? '')).trim()
    const ctx: UploadContext = {
      targetType,
      profileId: profileId || undefined,
      overrides,
      // plans/13 A2：工具级 validation 已删——校验收敛为应用级 app.upload.validation 单一来源
      onProgress: (percent) => this.opts.onProgress({ name: progressName, percent, status: 'uploading' }),
    }
    const globalValidation: UploadValidation = {
      accept: global.validation.accept,
      maxSize: global.validation.maxSize,
    }
    const service = new UploadService({
      validation: globalValidation,
      onProgress: this.opts.onProgress,
    })
    service.register(new LocalUploadProvider({ defaultDir: global.local.defaultDir }))
    this.registerTargetProvider(service, global, ctx)

    return { service, ctx, file: toUploadFile(req) }
  }

  single(req: UploadRequest): Promise<UploadResult> {
    const { service, ctx, file } = this.prepare(req, this.globalConfig())
    return service.upload(file, ctx)
  }

  /** 只读场景（列表/列目录）共用的 service + ctx 组装，避免两处重复且保证口径一致 */
  private readonlyList(req: UploadListRequest): { service: UploadService; ctx: UploadContext } {
    const global = this.globalConfig()
    const toolId = String(req?.toolId ?? '').trim()
    const tool = resolveUploadTool(toolId ? this.opts.services.config.get(`tools.${toolId}.upload`) : undefined)
    const reqTarget = req?.targetType
    const targetType: UploadTargetType =
      reqTarget === 'local' || reqTarget === 'remote' || reqTarget === 'cloud' ? reqTarget : tool.targetType
    const ov = req?.overrides ?? {}
    const ctx: UploadContext = {
      targetType,
      profileId: req?.profileId || tool.profileId || undefined,
      overrides: {
        localDir: resolveLocalDirOverride(ov.localDir, global.local.defaultDir) || tool.overrides.localDir || undefined,
        remotePath: ov.remotePath || tool.overrides.remotePath || undefined,
        bucket: ov.bucket || tool.overrides.bucket || undefined,
        prefix: ov.prefix || tool.overrides.prefix || undefined,
      },
    }
    const service = new UploadService({})
    service.register(new LocalUploadProvider({ defaultDir: global.local.defaultDir }))
    this.registerTargetProvider(service, global, ctx)
    return { service, ctx }
  }

  /** 图库/文件库：按请求级来源列出已有文件（只读，不需要文件）；返回分页与游标供大目录续拉 */
  async listImages(req: UploadListRequest): Promise<UploadedImagePage> {
    const { service, ctx } = this.readonlyList(req)
    return service.listImages({ ...ctx, limit: req?.limit, cursor: req?.cursor, kind: normalizeListKind(req?.kind) })
  }

  /** 图库/文件库：按来源列出真实目录（只读）；失败原样抛出，由前端降级并提示原因 */
  async listDirectories(req: UploadListRequest): Promise<string[]> {
    const { service, ctx } = this.readonlyList(req)
    return service.listDirectories(ctx)
  }

  /** B 类判重：探测目标位置是否已有同名文件（只读）；Service 内部对失败降级为「不存在」 */
  async exists(req: UploadExistsRequest): Promise<UploadedImageInfo | null> {
    const { service, ctx } = this.readonlyList(req)
    return service.exists(req.name, ctx)
  }

  /** 批量共用第一个请求解析出的工具级配置（同一批文件应属同一工具） */
  batch(reqs: UploadRequest[]): Promise<UploadResult[]> {
    const head: UploadRequest | undefined = Array.isArray(reqs) ? reqs[0] : undefined
    if (!head) return Promise.resolve([])
    const first = this.prepare(head, this.globalConfig())
    const files = [first.file, ...reqs.slice(1).map((r) => toUploadFile(r))]
    return first.service.uploadBatch(files, first.ctx)
  }

  getConfig(): UploadGlobalConfig {
    return this.globalConfig()
  }

  setConfig(raw: unknown): UploadGlobalConfig {
    const normalized = normalizeUploadConfig(raw)
    this.opts.services.config.set('app.upload', normalized)
    return normalized
  }

  profiles(type?: 'remote' | 'cloud'): UploadProfileOption[] {
    return listUploadProfiles(this.globalConfig(), type)
  }

  /** 密钥只写入 safeStorage；空串表示清除。F-02（2026-11-22 复核）：await 落盘成功才返回 true */
  async setSecret(profileId: string, value: string): Promise<boolean> {
    const id = String(profileId ?? '').trim()
    if (!PROFILE_ID_RE.test(id)) throw new AppError(`非法上传 profile ID：${id}`)
    await this.opts.services.setUploadSecret(id, String(value ?? ''))
    return true
  }

  /** 列表只回「是否已配置」，绝不回明文 */
  secretState(): Record<string, boolean> {
    const cfg = this.globalConfig()
    const state: Record<string, boolean> = {}
    for (const p of [...cfg.remote.profiles, ...cfg.cloud.profiles]) {
      state[p.id] = Boolean(this.opts.services.getUploadSecret(p.id))
    }
    return state
  }

  /** N3：用户主动点「查看」时才按 id 回传明文（复用 llm:getApiKey 范式），不随列表下发 */
  getSecret(profileId: string): string {
    const id = String(profileId ?? '').trim()
    if (!PROFILE_ID_RE.test(id)) throw new AppError(`非法上传 profile ID：${id}`)
    return this.opts.services.getUploadSecret(id)
  }

  /**
   * N4 / N11：每个 remote / cloud profile 独立测试；密钥可用表单临时值，不落盘。
   * 一律返回结构化结果，绝不 reject —— 校验不通过 / 连不上是**预期内用户输入结果**，
   * 若抛给 ipcMain.handle，Electron 会往主进程终端打印
   * "Error occurred in handler for 'upload:test'" 堆栈，污染控制台。
   */
  async test(req: UploadTestRequest): Promise<{ ok: boolean; message: string }> {
    try {
      return { ok: true, message: await this.probe(req) }
    } catch (err) {
      return { ok: false, message: (err as Error).message || String(err) }
    }
  }

  private async probe(req: UploadTestRequest): Promise<string> {
    const type = req?.type === 'cloud' ? 'cloud' : 'remote'
    const raw: unknown = req?.profile
    const obj = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
    const id = String(obj['id'] ?? '').trim()
    const secret = typeof req?.secret === 'string' && req.secret
      ? req.secret
      : (id ? this.opts.services.getUploadSecret(id) : '')
    // 复用归一化，既校验必填项，也把厂商 / 字段收敛到合法值
    const cfg = normalizeUploadConfig({
      remote: { profiles: type === 'remote' ? [obj] : [], defaultId: id },
      cloud: { profiles: type === 'cloud' ? [obj] : [], defaultId: id },
    })
    if (type === 'remote') {
      const p = pickRemoteProfile(cfg, id)
      if (!p) throw new AppError('远程配置不完整：名称 / ID / 主机不能为空')
      return await new RemoteUploadProvider(buildRemoteProviderOpts(p, secret)).testConnection()
    }
    const p = pickCloudProfile(cfg, id)
    if (!p) throw new AppError('云配置不完整：ID / Bucket 不能为空')
    return await new CloudUploadProvider(buildCloudProviderOpts(p, secret, this.cloudTransferOpts())).testConnection()
  }
}
