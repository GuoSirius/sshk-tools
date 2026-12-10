/**
 * 图片预览直链决策（2026-12-10 · 双击预览性能修复）：
 * 本地通道走 localres:/// 绝对路径（白名单已放行 defaultDir/工具 localDir），
 * 云/远程通道走 baseUrl + 签名模板。直链交给 <img> 由 Chromium 原生加载，
 * 取代「全量读 → base64 过 IPC → data URI」的慢路径（10MB 图膨胀 13MB 字符串）。
 *
 * 纯逻辑无 DOM/electron 依赖，供单测覆盖三通道决策与路径编码。
 */

/**
 * 本地绝对路径 → localres:/// URL。
 * 逐段 encodeURIComponent（空格/中文/# 等），保留盘符冒号（D:）；
 * 主进程 local-res.ts 会 decodeURIComponent(pathname) 后 path.resolve，编码段可正确还原。
 */
export function localImageUrl(root: string, relPath: string): string {
  const base = String(root ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '')
  const rel = String(relPath ?? '').replace(/\\/g, '/').replace(/^\/+/, '')
  if (!base || !rel) return ''
  const abs = `${base}/${rel}`
  const encoded = abs.split('/').map((seg) => (seg ? encodeURIComponent(seg).replace(/%3A/gi, ':') : '')).join('/')
  // 主进程 handler 只剥一个前导 /（pathname.replace(/^\//,'')）再 path.resolve：
  // Windows 盘符段（D:/...）用 3 斜杠即正确；POSIX 绝对路径（/home/...）需额外一个斜杠，
  // 使剥掉一个后仍是绝对路径，故 encoded 自带前导 / 时直接拼接（得到 localres:////home/...）。
  return `localres:///${encoded}`
}

/** 三通道直链选择：本地 = localres 绝对路径；云/远程 = 已解析直链（空串 → 宿主走回退）。 */
export function pickImageDirectUrl(args: {
  type?: string
  localRoot: string
  entryPath: string
  remoteDirectUrl: string
}): string {
  if (args.type === 'local') return localImageUrl(args.localRoot, args.entryPath)
  return String(args.remoteDirectUrl ?? '')
}
