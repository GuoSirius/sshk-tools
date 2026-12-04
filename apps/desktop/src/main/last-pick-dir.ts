import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * 全局「上次选择停留目录」记忆（2026-12-04 用户需求）：
 * 任何文件/目录选择对话框，打开时默认落在上一次用户确认停留的目录，
 * 免去每次逐层点选。进程内缓存 + userData 持久化（重启保留）。
 *
 * 更新口径：一次「成功选择」记一个目录——目录与文件统一记其**父目录**（2026-12-04 用户实测：
 * 记自身会越选越深）；取消不更新。使用前校验目录仍存在（盘符移除/目录删除时静默回落空）。
 * 所有 OS 选择入口统一接此模块：os.ts 三通道 + fs browser 的 pickUpload。
 */

const FILE_NAME = 'last-pick-dir'

/** 进程内缓存（null=未读盘） */
let cache: string | null = null

function fileOf(root: string): string {
  return join(root, FILE_NAME)
}

/** 上次停留目录（无效/不存在/盘符缺失 → ''） */
export function readLastPickDir(root: string): string {
  if (cache !== null) return cache
  try {
    const raw = readFileSync(fileOf(root), 'utf8').trim()
    cache = raw && existsSync(raw) && statSync(raw).isDirectory() ? raw : ''
  } catch {
    cache = ''
  }
  return cache
}

/**
 * 记住一次成功选择：统一记所选路径的**父目录**（2026-12-04 用户实测定版）——
 * 选文件记所在目录；选目录记父目录（记自身会导致下次打开站在原目录里再往里选，越选越深）；
 * 多选取第一个有效路径。原子写（tmp + rename）；写盘失败只影响下次启动的记忆，进程内缓存仍然生效。
 */
export function rememberPick(root: string, picked: readonly string[]): void {
  let dir = ''
  for (const p of picked ?? []) {
    if (typeof p !== 'string' || !p.trim()) continue
    try {
      statSync(p) // 只验证存在；目录与文件统一记父目录
      dir = dirname(p)
      break // 第一个 stat 成功的路径生效
    } catch {
      continue // 已选路径失效（罕见）：尝试下一个
    }
  }
  if (!dir || dir === cache) return
  cache = dir
  try {
    const file = fileOf(root)
    const tmp = `${file}.tmp`
    writeFileSync(tmp, dir, 'utf8')
    renameSync(tmp, file)
  } catch {
    /* 落盘失败不影响本次会话记忆 */
  }
}

/** 测试用：清空进程内缓存 */
export function resetLastPickDirCacheForTest(): void {
  cache = null
}
