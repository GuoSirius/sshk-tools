/**
 * strict 渲染错误定位（2026-12-04 用户反馈：片段多时看不到缺哪个数据）。
 * nunjucks throwOnUndefined 抛错只带 `(unknown path) [Line N, Column M] attempted to output
 * null or undefined value`，既无模板/片段名也无字段名。本模块从错误文本解析行号，
 * 回源码对应行提取 `{{ field }}` / `{% if field %}` 的变量名，再查 fields 声明取中文 label，
 * 供组合渲染层包装成「模板「X」第 N 行字段「key / 中文名」未填或缺失声明」。
 * 纯函数无 DOM，渲染层/主进程均可引用。
 */

export interface RenderErrorHint {
  line?: number
  /** 源码中定位到的变量名 */
  key?: string
  /** fields 声明里的中文 label（查不到为空） */
  label?: string
  /** 拼好的定位后缀，如「第 21 行字段「subject / 邮件主题」」 */
  detail: string
}

/** 从 fields 声明（宽松 unknown[]）按 key 查 label */
export function fieldLabelOf(fields: readonly unknown[] | undefined, key: string): string | undefined {
  for (const raw of fields ?? []) {
    if (!raw || typeof raw !== 'object') continue
    const f = raw as { key?: unknown; label?: unknown }
    if (f.key === key && typeof f.label === 'string' && f.label) return f.label
  }
  return undefined
}

/**
 * 从 nunjucks 错误 + 渲染源码定位缺失字段。
 * - Line 从 `[Line N, Column M]` 解析（nunjucks 3.2.4 错误对象只有 message 带此信息）；
 * - 优先从 Column 附近找 `{{ field }}`，取不到则整行找；
 * - 找不到变量名时只报行号，不臆测。
 */
export function traceRenderError(source: string, err: unknown, fields?: readonly unknown[]): RenderErrorHint {
  const msg = err instanceof Error ? err.message : String(err)
  const lm = /\[Line (\d+), Column (\d+)\]/.exec(msg)
  const line = lm ? Number(lm[1]) : undefined
  const row = line ? source.split(/\r?\n/)[line - 1] ?? '' : ''
  const col = lm ? Number(lm[2]) : 1
  // col 指向表达式起始附近；先看 col 往前一点到行尾，再退回整行兜底
  const near = row.slice(Math.max(0, col - 4))
  const patterns = [
    /\{\{\s*([A-Za-z_$][\w$]*)/,
    /\{%\s*(?:if|elif|for|set)\s+([A-Za-z_$][\w$]*)/,
  ]
  let key: string | undefined
  for (const re of patterns) {
    const m = re.exec(near) ?? re.exec(row)
    if (m?.[1]) { key = m[1]; break }
  }
  const label = key ? fieldLabelOf(fields, key) : undefined
  const parts: string[] = []
  if (line) parts.push(`第 ${line} 行`)
  if (key) parts.push(`字段「${key}${label ? ` / ${label}` : ''}」`)
  if (!parts.length) parts.push('未知位置（原始错误见控制台）')
  return { line, key, label, detail: parts.join('') }
}

/**
 * 生成用户可读的渲染错误提示（模板层/片段层共用，所有渲染调用点自动受益）：
 * - strict 缺值 → 「模板「X」第 N 行字段「key / 中文名」未填或缺失声明」；
 * - 其它错误（语法错等）→ 「片段「X」渲染失败：<首行原始错误>」，不臆测字段名。
 */
export function renderErrorHint(kind: '模板' | '片段', name: string, source: string, err: unknown, fields?: readonly unknown[]): string {
  const msg = err instanceof Error ? err.message : String(err)
  if (/attempted to output null or undefined/.test(msg)) {
    return `${kind}「${name}」${traceRenderError(source, err, fields).detail}未填或缺失声明`
  }
  return `${kind}「${name}」渲染失败：${msg.split('\n')[0]}`
}
