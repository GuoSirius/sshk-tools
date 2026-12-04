/**
 * 渲染前的数据归一（2026-12-04 用户反馈：富文本删空后编辑器回写 `<p><br></p>`，
 * Nunjucks 把它当非空字符串 → `{% if field %}` 为真，空小节连同留白行一起被渲染）。
 *
 * 口径：视觉为空即假值。用 @sshk/rich-text/pure 的 isEmptyHtml（与字数统计同源），
 * 把「只有空标签/br/实体/零宽字符」的字符串归一为 ''，模板侧无需逐个改写判断，
 * 后续新增片段、存量数据与外部导入数据同样生效。
 *
 * 只动字符串值，undefined/null 原样保留（strict 模式的 throwOnUndefined 仍可定位缺字段）；
 * 递归处理数组/普通对象（repeater 行内的富文本单元格同样归一），遇循环引用原样返回。
 */
import nunjucks from 'nunjucks'
import { isEmptyHtml } from '@sshk/rich-text/pure'

export function normalizeRenderData<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value === 'string') {
    // 只归一「含 HTML 标签且视觉为空」的串；普通文本（含纯空格、脚本片段）原样保留
    return ((/<[a-z][^>]*>/i.test(value) && isEmptyHtml(value)) ? '' : value) as T
  }
  if (value === null || typeof value !== 'object') return value
  if (seen.has(value)) return value
  const isPlain = Array.isArray(value)
    || ((Object.getPrototypeOf(value) as object | null) ?? Object.prototype) === Object.prototype
  // Date / Map / 类实例等非普通对象原样保留，避免被展开成 {}
  if (!isPlain) return value
  seen.add(value)
  if (Array.isArray(value)) return value.map((v) => normalizeRenderData(v, seen)) as T
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value)) out[k] = normalizeRenderData(v, seen)
  return out as T
}

/**
 * njk 模板显式判空函数（用户 2026-12-04 追加需求）：
 *   {% if literatureSummary | hasContent %} … {% endif %}
 *   {% if literatureSummary | isBlank %} … {% endif %}
 * 口径与数据层归一同源（isEmptyHtml）：空标签/br/实体/零宽字符算空，图片等媒体算有内容。
 * 数组/对象按长度判空；数字与布尔视为有值（switch 等字段请用原生 {% if field %}）。
 */
export function hasRenderContent(value: unknown): boolean {
  if (value == null) return false
  if (typeof value === 'string') return !isEmptyHtml(value)
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === 'object') return Object.keys(value as object).length > 0
  return true
}

/** 给所有 njk Environment 注册判空 filter（渲染、CSS 结构展开、slot 提取同口径） */
export function registerRenderFilters(env: nunjucks.Environment): void {
  env.addFilter('hasContent', hasRenderContent)
  env.addFilter('isBlank', (value: unknown) => !hasRenderContent(value))
}
