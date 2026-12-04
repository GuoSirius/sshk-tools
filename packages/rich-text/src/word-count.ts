/**
 * 富文本底部状态栏的字数统计（用户需求 2026-11-16：类似 Word 的字数显示）。
 *
 * 口径（2026-11-19 用户反馈修正）：
 * - 字数：非空白字符数（CJK / 西文字母 / 数字 / 标点逐字符计 1），对齐中文写作平台直觉；
 *   旧口径把连续西文串当 1 个词，用户输入一串字母时字数显示 2（字符 19），与「输入了很多」不符。
 * - 字符数（计空格）：除换行外全部字符；
 * - 字符数（不计空格）：再扣除空白字符；
 * - 段落数：非空文本行（editor.getText() 以 \n 分块）。
 */

export interface TextStats {
  /** 字数（非空白字符数，中西文逐字符计 1） */
  words: number
  /** 字符数（计空格，不含换行） */
  chars: number
  /** 字符数（不计空格） */
  charsNoSpace: number
  /** 段落数（非空行） */
  paragraphs: number
}

/**
 * HTML → 纯文本（无 DOM，供主进程入库前提纯）。
 * - script/style 整段丢弃；块级标签转换行（保住 countText 的段落口径）；其余标签剥离；
 * - 常见实体解码 + 数字实体（&#123; / &#x1f600;）；中文/西文混排交给 countText 统一口径。
 */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/(p|div|li|br|h[1-6]|blockquote|pre|tr|section|article)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/[ \t]+/g, ' ')
    .trim()
}

/** 保存入库用：HTML → 提纯文本 → 字数（非空白字符数，中西文逐字符计 1）。plans/11 H1 修正：countText 只吃纯文本且返回 TextStats。 */
export function countHtmlWords(html: string | null | undefined): number {
  if (!html) return 0
  return countText(htmlToPlainText(html)).words
}

export function countText(text: string): TextStats {
  const visible = text.replace(/\n/g, '')
  const chars = visible.length
  const charsNoSpace = visible.replace(/\s/g, '').length
  // 字数 = 非空白字符数（中西文均逐字符计），中文写作场景的字数直觉
  const words = charsNoSpace
  const paragraphs = text
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean).length
  return { words, chars, charsNoSpace, paragraphs }
}

/**
 * 富文本是否「视觉上为空」（2026-12-04 用户反馈：删空后编辑器仍回写 `<p><br></p>`，
 * 字符串非空导致 `{% if field %}`、required 校验等把所有空块都渲染出来）。
 *
 * 口径与 htmlToPlainText / countText 同源：可见内容 = 非空白文字 或 可见媒体。
 * - `<p><br></p>`、`<p>&nbsp;</p>`、零宽字符、空 span → 空；
 * - 图片/音视频/嵌入对象（含 `<hr>` 分隔线）本身即内容，即使没有文字也不算空；
 * - script/style 等非富文本结构按「有值」保留，避免异常输入被误判为空后静默清空
 *   （转义与清洗由渲染层 autoEscape / 白名单负责，不在这里丢内容）。
 *
 * 纯函数、无 DOM，主进程与渲染层共用（本包 pure 入口）。
 */
export function isEmptyHtml(html: string | null | undefined): boolean {
  if (html == null) return true
  const s = String(html)
  if (!s.trim()) return true
  if (/<(img|video|audio|picture|source|track|iframe|embed|object|svg|canvas|hr|script|style)\b/i.test(s)) return false
  // htmlToPlainText 已把 nbsp/数字实体解码并 trim；再去掉零宽字符（&#8203; / U+200B~200D / BOM）
  return htmlToPlainText(s).replace(/[\u200B-\u200D\uFEFF]/g, '').length === 0
}
