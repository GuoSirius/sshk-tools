/**
 * 通用「宿主上传能力」图片/文件库桥接（plans/11 §七 S2：单一实现，三处共用）。
 * file-picker 不依赖 upload-core / 任何工具的 host；这里定义最小宿主接口，由工具把
 * createSafeHost 的 upload 通道注入进来（EDM / 模板工具 / 内容管理共用本实现）。
 * 密钥与 profile 解析全在 main 进程，渲染层只拿 profile 概要与上传结果。
 */
import { readAsDataUrl } from '@sshk/shared'
import { contentName, ensureContentName, hashFile, isNameCollision } from './upload-dedupe'
import type {
  FilePickerLibrary,
  FilePickerSource,
  FilePickerTarget,
  FilePickerItem,
  FilePickerPage,
  FilePickerKind,
  FilePickerUploadProgressHook,
} from './types'

const LOCAL_SOURCE_ID = '__local__'

/** 工具注入的最小宿主上传接口（对应各工具 createSafeHost 的 upload 段） */
export interface HostUploadBridge {
  profiles(): Promise<unknown>
  single(req: Record<string, unknown>): Promise<unknown>
  listImages(req: Record<string, unknown>): Promise<unknown>
  listDirectories(req: Record<string, unknown>): Promise<unknown>
  /** B 类判重：按存储名探测目标位置是否已有同名文件（可选；未注入时跳过判重，行为同旧版） */
  exists?(req: Record<string, unknown>): Promise<unknown>
  /** 进度事件订阅（事件订阅类直通，无 invoke 语义）；可选，未注入时退化为 0/100 两端进度 */
  onProgress?(callback: (p: { name: string; percent: number; status: string; error?: string }) => void): void
}

/**
 * B 类判重命中：目标位置已有同内容文件（内容寻址名相同），按 plans/15 §一约定跳过而非覆盖。
 * code='duplicate' 供 EDM 批量导入等入口识别并计入 skipped；url 为已有文件的可访问地址
 * （调用方应把该 url 计入产物清单——文件实际存在于目标位置，引用它不会断链）。
 */
export class UploadSkippedError extends Error {
  readonly code = 'duplicate'
  constructor(readonly storageName: string, readonly url: string) {
    super(`目标位置已有相同内容：${storageName}`)
    this.name = 'UploadSkippedError'
  }
}

/**
 * 按文件名聚合的进度订阅：main 的分片/byte 进度以事件广播到渲染层，此处按 name 分发给
 * 本次 upload 调用注入的 onProgress。同名并发上传（罕见）按注册顺序分发给全部监听者，各自取最大值即可。
 */
const progressHooks = new Map<string, Set<FilePickerUploadProgressHook>>()
let progressSubscribed = false
function subscribeProgressOnce(upload: HostUploadBridge): void {
  if (progressSubscribed || !upload.onProgress) return
  progressSubscribed = true
  upload.onProgress((p) => {
    const hooks = progressHooks.get(p.name)
    if (!hooks) return
    for (const hook of hooks) {
      if (p.status === 'success') hook({ percent: 100, status: 'success' })
      else if (p.status !== 'failed') hook({ percent: Math.min(100, Math.max(0, p.percent)), status: 'uploading' })
    }
  })
}

interface ProfileOption {
  id: string
  name?: string
  targetType: 'local' | 'remote' | 'cloud'
  label?: string
}

export interface HostImageLibraryOptions {
  /** 是否把 local 型 profile 也列为独立来源（EDM 历史行为=yes；模板工具=no）。缺省 false */
  includeLocalProfiles?: boolean
}

/** 单一桥接实现：来源 = 本地默认 + 已配置远程/云 profile；上传/列图/列目录均透传宿主。 */
export function createHostImageLibrary(
  toolId: string,
  upload: HostUploadBridge,
  opts: HostImageLibraryOptions = {},
): FilePickerLibrary {
  const requestOf = (source: FilePickerSource, target?: FilePickerTarget) => ({
    toolId,
    targetType: source.type,
    profileId: source.type === 'local' ? undefined : source.id,
    overrides: {
      localDir: target?.localDir || undefined,
      remotePath: target?.remotePath || undefined,
      bucket: target?.bucket || undefined,
      prefix: target?.prefix || undefined,
    },
  })

  return {
    async sources(): Promise<FilePickerSource[]> {
      const profiles = (await upload.profiles()) as ProfileOption[]
      return [
        { id: LOCAL_SOURCE_ID, type: 'local', label: '本地（应用默认上传目录）' },
        ...profiles
          .filter((p) => opts.includeLocalProfiles || p.targetType !== 'local')
          .map((p) => ({ id: p.id, type: p.targetType, label: p.label || p.name || p.id })),
      ]
    },
    async upload(file, source, target, onProgress) {
      // B 类统一兜底改名：FilePicker 弹框传来的 hash 名原样透传；富文本粘贴、内联转存、
      // EDM 切图等入口只传原 File，统一在这里改成内容寻址名（不引入第二套 hash 算法）。
      let uploadName = await ensureContentName(file)
      // B 类跨会话判重（plans/15 §1.2「跳过」）：内容寻址名下同名=同内容，目标位置已有
      // 该存储名即视为重复，抛 UploadSkippedError 跳过。单文件探测（HEAD/stat/单 key 前缀列取）
      // 不列全目录，目录里有几万个文件开销也恒定。best-effort：桥未注入 exists 或探测失败
      // 都按「不存在」继续上传（宁重复不误跳）。
      if (upload.exists) {
        try {
          const hit = await upload.exists({ ...requestOf(source, target ?? {}), name: uploadName }) as { url?: string; size?: number } | null
          if (hit?.url) {
            // 撞名兜底（2026-12-05 狼哥拍板）：命中但 size 可比对且不一致 = 同前缀不同内容，
            // 升级为全量 64 hex 存储名重传——绝不跳过（会引用到碰撞的错误内容）也绝不覆盖。
            if (isNameCollision(hit.size, file.size)) {
              const fullHash = await hashFile(file)
              const escalated = contentName(file.name, fullHash, fullHash.length)
              if (escalated !== uploadName) uploadName = escalated
            } else {
              throw new UploadSkippedError(uploadName, hit.url)
            }
          }
        } catch (err) {
          if (err instanceof UploadSkippedError) throw err
          console.warn(`[file-picker] 同名存在性探测失败（${uploadName}），继续上传：${(err as Error).message}`)
        }
      }
      // 进度按【实际提交的存储名】注册：main 的进度事件 name = req.name，用改名前的原名永远匹配不到。
      subscribeProgressOnce(upload)
      let hooks: Set<FilePickerUploadProgressHook> | undefined
      if (onProgress && upload.onProgress) {
        hooks = progressHooks.get(uploadName) ?? new Set()
        hooks.add(onProgress)
        progressHooks.set(uploadName, hooks)
      }
      const unregister = () => {
        if (!hooks) return
        hooks.delete(onProgress!)
        if (hooks.size === 0) progressHooks.delete(uploadName)
      }
      onProgress?.({ percent: 0, status: 'uploading' })
      try {
        // 用原 File 读 dataURL（内容不变），只把 name 换成存储名，不复制第二份数据。
        const dataUrl = await readAsDataUrl(file)
        const result = await upload.single({
          ...requestOf(source, target ?? {}),
          name: uploadName,
          size: file.size,
          mime: file.type,
          dataUrl,
        }) as { url: string }
        onProgress?.({ percent: 100, status: 'success' })
        return result.url
      } catch (err) {
        throw err
      } finally {
        unregister()
      }
    },
    async list(source, target, listOpts?: { limit?: number; cursor?: string; kind?: FilePickerKind }): Promise<FilePickerPage> {
      const page = await upload.listImages({
        ...requestOf(source, target ?? {}),
        limit: listOpts?.limit,
        cursor: listOpts?.cursor,
        kind: listOpts?.kind,
      }) as {
        items: { url: string; name?: string; key?: string; size?: number; modified?: number }[]
        nextCursor?: string | null
      }
      const items: FilePickerItem[] = page.items.map((i) => ({
        url: i.url, name: i.name, size: i.size, modified: i.modified, key: i.key,
      }))
      return { items, nextCursor: page.nextCursor ?? null }
    },
    async listDirectories(source, target) {
      return (await upload.listDirectories(requestOf(source, target ?? {}))) as string[]
    },
  }
}
