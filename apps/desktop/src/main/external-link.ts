/**
 * 外链导航判定（台账 #251）：主窗口任何 http(s) 外链必须交给系统浏览器，
 * 不能在 Electron 窗口内导航覆盖当前应用（对话调试的 markdown 链接曾把整个页面跳走）。
 * 纯函数、零 Electron 依赖，便于单测覆盖协议白名单与同源前缀绕过。
 */
type NavigationDecision =
  | { kind: 'allow' }
  | { kind: 'external'; url: string }
  | { kind: 'block' }

/**
 * 判定一次主窗口导航/新窗口请求的处理方式：
 * - allow：应用自身入口（app://renderer、dev server 同源、localres:// 本地预览、about:blank）；
 * - external：http(s) 外链 → shell.openExternal；
 * - block：file:// / javascript: / 畸形 URL → 阻止并记日志。
 *
 * @param url 待导航的地址
 * @param entryUrl 当前主窗口加载入口（dev server URL 或 APP_RENDERER_URL）
 */
export function classifyNavigation(url: string, entryUrl: string): NavigationDecision {
  const raw = String(url ?? '').trim()
  if (!raw || /^about:blank$/i.test(raw)) return { kind: 'allow' }
  // localres:// 是 opaque 协议（见 renderer-protocol.ts），不用 URL 解析，前缀放行
  if (/^localres:\/\//i.test(raw)) return { kind: 'allow' }

  let target: URL
  let entry: URL
  try {
    target = new URL(raw)
    entry = new URL(entryUrl)
  } catch {
    return { kind: 'block' }
  }

  // app:// 在 Node URL 里 origin 为 null，必须按协议+host 比，否则 app://evil 也会被当内部
  if (target.protocol === 'app:' && entry.protocol === 'app:'
    && target.hostname.toLowerCase() === entry.hostname.toLowerCase()) {
    return { kind: 'allow' }
  }
  // dev server 用 origin 比，避免 http://localhost:5173.evil.com 这类前缀绕过
  if ((target.protocol === 'http:' || target.protocol === 'https:')
    && target.origin === entry.origin) {
    return { kind: 'allow' }
  }
  // 只把 http(s) 交给系统浏览器；file/javascript/data 等一律拒绝（防本地文件与脚本注入）
  if (target.protocol === 'http:' || target.protocol === 'https:') {
    return { kind: 'external', url: target.href }
  }
  return { kind: 'block' }
}
