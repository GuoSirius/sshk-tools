import path from 'node:path'
import { AppError } from '@sshk/shared'

/**
 * 上传目标本地目录的根语义（2026-12-10 用户定版，纯逻辑供单测）：
 * 上传选择目录不在文件系统界面、没有「当前目录」上下文——**带不带前导 `/` 都基于本地通道根**
 * （app.upload.local.defaultDir）解析；仅本机绝对路径（Windows 盘符/UNC；POSIX 平台 / 开头）原样生效。
 * 此前 localDir 直通 path.resolve——相对输入会落到进程 CWD（不可复现的野路径）。
 * 返回统一正斜杠分隔（Node fs 在 Windows 上同样接受）。
 * @returns 规范化绝对目录；无有效段或无根可依返回 undefined（回落 defaultDir 缺省行为）；
 *          含 `..` 段直接抛错（宁可失败也不静默传错位置）
 */
export function resolveLocalDirOverride(
  input: string | undefined,
  defaultDir: string,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const raw = String(input ?? '').trim().replace(/\\/g, '/')
  if (!raw) return undefined
  const segs = raw.split('/').map((s) => s.trim()).filter(Boolean)
  if (segs.some((s) => s === '..')) throw new AppError('上传目标目录不允许包含 ".." 段', 'validation')
  const cleaned = segs.filter((s) => s !== '.')
  if (!cleaned.length) return undefined
  // 用 platform 参数 picked 出 path 实现，而非运行时的 path.normalize/join：
  // CI 跑在 Linux，path.normalize('//nas/share') 会把 UNC 前导 // 塌成 /；
  // 固定 path.win32/path.posix 后，传入 platform 即完全决定结果，与宿主平台无关。
  const pathImpl = platform === 'win32' ? path.win32 : path.posix
  const isAbs = platform === 'win32'
    ? /^[a-zA-Z]:[\\/]/.test(raw) || /^\/\/[^/]/.test(raw)
    : pathImpl.isAbsolute(raw)
  if (isAbs) {
    // win32.normalize 对 UNC 根会补尾斜杠：统一去掉（裸盘符根保留 'D:/' 形态）
    const norm = pathImpl.normalize(raw).replace(/\\/g, '/')
    return /^[a-zA-Z]:\/?$/.test(norm) ? norm : norm.replace(/\/+$/, '')
  }
  const base = String(defaultDir ?? '').trim()
  if (!base) return undefined
  return pathImpl.join(base, ...cleaned).replace(/\\/g, '/')
}
