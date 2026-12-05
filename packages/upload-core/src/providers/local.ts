import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { byNewestFirst } from '../image-files'
import { isKindFileName } from '@sshk/shared'
import { MAX_DIRECTORIES, MAX_LIST_DEPTH, MAX_LIST_FILES } from '../directories'
import type { UploadedImageInfo, UploadedImagePage, UploadContext, UploadFile, UploadListQuery, UploadProvider, UploadResult } from '../types'

/** T3：本地目录 Provider（最快打通的链路）。全局默认目录 + 工具级 localDir 覆盖 */
export interface LocalProviderOptions {
  defaultDir: string
}

export class LocalUploadProvider implements UploadProvider {
  readonly type = 'local' as const

  constructor(private readonly options: LocalProviderOptions) {}

  async upload(file: UploadFile, ctx: UploadContext): Promise<UploadResult> {
    const dir = path.resolve(ctx.overrides?.localDir || this.options.defaultDir || '.')
    mkdirSync(dir, { recursive: true })
    const name = path.basename(file.name)
    const target = path.join(dir, name)
    if (file.source && existsSync(file.source)) copyFileSync(file.source, target)
    else writeFileSync(target, file.data ?? Buffer.alloc(0))
    return { url: pathToFileURL(target).href, key: name, name: file.name }
  }

  /** B 类判重：本地 stat 单文件探测，零网络开销；目录不存在或目标不是文件均视为未命中 */
  async exists(name: string, ctx: UploadContext): Promise<UploadedImageInfo | null> {
    const dir = path.resolve(ctx.overrides?.localDir || this.options.defaultDir || '.')
    const target = path.join(dir, path.basename(name))
    let st: { isFile(): boolean; size: number; mtimeMs: number }
    try {
      st = statSync(target)
    } catch {
      return null
    }
    if (!st.isFile()) return null
    return { url: pathToFileURL(target).href, key: path.basename(name), name: path.basename(name), size: st.size, modified: st.mtimeMs }
  }

  /**
   * 递归列出目录（含全部子目录）下的已有文件（新在前）；目录不存在视为空库。
   * 与云来源的前缀列举语义一致：选中父目录 = 看到自己 + 所有层级子目录的文件。
   * cursor 为上一页返回的偏移量（字符串数字），大目录由调用方按页续拉。
   * kind=image（缺省）只列图片；document/code 按白名单，all 列全部文件。
   */
  async listImages(ctx: UploadListQuery): Promise<UploadedImagePage> {
    const dir = path.resolve(ctx.overrides?.localDir || this.options.defaultDir || '.')
    if (!existsSync(dir)) return { items: [] }
    const all: UploadedImageInfo[] = []
    const kind = ctx.kind ?? 'image'
    const fileOk = (name: string): boolean => isKindFileName(kind, name)
    const walk = (cur: string, depth: number): void => {
      if (depth > MAX_LIST_DEPTH || all.length >= MAX_LIST_FILES) return
      let entries: { name: string; isFile(): boolean; isDirectory(): boolean }[]
      try {
        entries = readdirSync(cur, { withFileTypes: true }) as unknown as {
          name: string
          isFile(): boolean
          isDirectory(): boolean
        }[]
      } catch {
        return
      }
      for (const entry of entries) {
        if (all.length >= MAX_LIST_FILES) return
        if (entry.name.startsWith('.')) continue
        const full = path.join(cur, entry.name)
        if (entry.isDirectory()) {
          walk(full, depth + 1)
        } else if (entry.isFile() && fileOk(entry.name)) {
          let size = 0
          let modified = 0
          try {
            const st = statSync(full)
            size = st.size
            modified = st.mtimeMs
          } catch {
            continue
          }
          all.push({ url: pathToFileURL(full).href, key: entry.name, name: entry.name, size, modified })
        }
      }
    }
    walk(dir, 0)
    all.sort(byNewestFirst)
    const limit = ctx.limit ?? 500
    const offset = Math.max(0, Math.floor(Number(ctx.cursor) || 0))
    const items = all.slice(offset, offset + limit)
    const nextCursor = offset + limit < all.length ? String(offset + limit) : null
    return { items, nextCursor }
  }

  /** 列出某目录下的直接子目录（单级，配合前端懒加载逐级下钻）；返回绝对文件系统路径 */
  async listDirectories(ctx: UploadContext): Promise<string[]> {
    const dir = path.resolve(ctx.overrides?.localDir || this.options.defaultDir || '.')
    if (!existsSync(dir)) return []
    let entries: { name: string; isDirectory(): boolean }[]
    try {
      entries = readdirSync(dir, { withFileTypes: true }) as unknown as { name: string; isDirectory(): boolean }[]
    } catch {
      return []
    }
    return entries
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => path.join(dir, e.name))
      .sort((a, b) => a.localeCompare(b))
      .slice(0, MAX_DIRECTORIES)
  }
}
