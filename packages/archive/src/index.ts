import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { unzipSync, zipSync, type Zippable } from 'fflate'

/**
 * zip 归档唯一口径（审计 B2，2026-12-10 收口）：
 * 此前 7 处各自调 fflate（backup×2 / diagnostics / badge / edm / fs archive），
 * `level: 6` 魔法数字散布 4 处、Buffer↔Uint8Array 转换各自手写。
 * 这里是 Node 侧唯一入口（依赖 node:fs，**不得下沉 @sshk/shared**——shared 零 Node 依赖纪律）。
 * 浏览器侧（export-core 前端导出）保留各自 zipSync——环境不同不并。
 */

/** 统一压缩级别（原各处 level: 6 的收口常量） */
export const ZIP_LEVEL = 6

/** Zippable 条目（fflate 类型直通，调用方自行构建条目表） */
export type ZipEntries = Zippable

/** 压缩为 Uint8Array（内存型；调用方自行写盘或传输） */
export function zipToBytes(entries: ZipEntries): Uint8Array {
  return zipSync(entries, { level: ZIP_LEVEL })
}

/** 压缩并写盘（自动建父目录），返回产物字节数 */
export function zipToFile(entries: ZipEntries, outPath: string): number {
  const data = zipToBytes(entries)
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, data)
  return data.length
}

/** 解压为条目表（内存型；调用方自行安全检查与落盘） */
export function unzipOf(data: Uint8Array): Record<string, Uint8Array> {
  return unzipSync(data)
}
