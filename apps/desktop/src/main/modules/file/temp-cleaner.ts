import { existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { logger } from '@main/logger'
import { MEDIA_TMP_DIR, THUMB_TMP_DIR } from './local-res-rules'
import { isMediaStreaming } from './media-stream'
import { pruneTempList, type TempFileInfo } from './temp-cleaner-core'

/**
 * 临时目录统一清理器（2026-12-10 用户要求）：定时巡检 + 数量/TTL 双上限，避免僵尸文件爆盘。
 *
 * 此前 media/thumb 各自只在 FsRuntime 构造时清一次「24h 前」，运行期长会话里持续生成的
 * 文件无人回收。改为统一巡检器：每 10 分钟（+ 启动立即一次）扫描注册目录，
 * 超 TTL 或超数量上限即淘汰最旧；正在边下边播的文件受保护，绝不误删。
 *
 * 目录清单即真相源；新增临时目录时在此注册即可，无需改各处清理逻辑。
 */

/** 巡检间隔：10 分钟（启动立即一次） */
const SWEEP_INTERVAL_MS = 10 * 60 * 1000

interface DirRule {
  name: string
  dir: string
  ttlMs: number
  maxCount: number
  /** 是否保护在途媒体文件（media 目录 true；缩略图无在途概念 false） */
  protectStreaming: boolean
}

const RULES: DirRule[] = [
  // 媒体落盘文件可能较大，TTL 24h、上限 2000；在途会话受保护
  { name: '媒体', dir: MEDIA_TMP_DIR, ttlMs: 24 * 3600 * 1000, maxCount: 2000, protectStreaming: true },
  // 缩略图单个 10~25KB，TTL 24h、上限 2000（配置关闭时目录为空，扫描零开销）
  { name: '缩略图', dir: THUMB_TMP_DIR, ttlMs: 24 * 3600 * 1000, maxCount: 2000, protectStreaming: false },
]

/** 递归扫描目录内所有普通文件（含子目录如 edm-sample-shot）；单层读失败忽略 */
function scanFiles(dir: string): TempFileInfo[] {
  if (!existsSync(dir)) return []
  const out: TempFileInfo[] = []
  const walk = (d: string, depth: number): void => {
    if (depth > 3) return // 防异常深目录拖死巡检
    let names: string[]
    try { names = readdirSync(d) } catch { return }
    for (const name of names) {
      const p = path.join(d, name)
      try {
        const st = statSync(p)
        if (st.isDirectory()) walk(p, depth + 1)
        else if (st.isFile()) out.push({ path: p, mtimeMs: st.mtimeMs })
      } catch { /* 单文件 stat 失败忽略 */ }
    }
  }
  walk(dir, 0)
  return out
}

/** 单次巡检：返回各目录清理数量（便于日志/测试） */
export function sweepTempDirs(nowMs = Date.now()): Record<string, number> {
  const result: Record<string, number> = {}
  for (const rule of RULES) {
    try {
      const files = scanFiles(rule.dir)
      const protectedPaths = rule.protectStreaming
        ? new Set(files.filter((f) => isMediaStreaming(f.path)).map((f) => f.path))
        : new Set<string>()
      const toDelete = pruneTempList(files, nowMs, rule.ttlMs, rule.maxCount, protectedPaths)
      let deleted = 0
      for (const p of toDelete) {
        try { rmSync(p, { force: true }); deleted++ } catch { /* 单文件删除失败忽略 */ }
      }
      if (deleted) logger.info('upload', `临时目录巡检清理：${rule.name} 删除 ${deleted} 个过期/超限文件`)
      result[rule.name] = deleted
    } catch (err) {
      logger.warn('upload', `临时目录巡检失败：${rule.name} - ${(err as Error).message}`)
      result[rule.name] = 0
    }
  }
  return result
}

let timer: ReturnType<typeof setInterval> | null = null

/** 启动巡检：立即一次 + 每 10 分钟一次（unref 不阻止进程退出） */
export function startTempCleaner(): void {
  if (timer) return
  sweepTempDirs()
  timer = setInterval(() => { sweepTempDirs() }, SWEEP_INTERVAL_MS)
  timer.unref?.()
}

/** 停止巡检（主进程退出/单测） */
export function stopTempCleaner(): void {
  if (timer) clearInterval(timer)
  timer = null
}
