/**
 * 颜色值纯函数（2026-12-03 台账 #45）：color 控件的值仍是**单个 CSS 颜色字符串**，
 * 不引入结构化对象，存量数据/模板/导出零迁移。支持：
 * - HEX：#RGB / #RGBA / #RRGGBB / #RRGGBBAA（8 位即带透明度）
 * - RGB：rgb(r, g, b) / rgba(r, g, b, a)，兼容现代 `rgb(r g b / a)` 与百分比通道
 * - HSL：hsl(h, s%, l%) / hsla(h, s%, l%, a)，兼容现代 `hsl(h s% l% / a)`
 * - 关键字：transparent
 *
 * 所有解析失败一律返回 null（调用方决定回退/报错），不抛异常，便于前端红字提示与后端校验共用。
 */
export type ColorFormat = 'hex' | 'rgb' | 'hsl'

export interface RgbaColor {
  /** 0-255 */
  r: number
  /** 0-255 */
  g: number
  /** 0-255 */
  b: number
  /** 0-1 */
  a: number
}

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n))

/** 通道：百分比按 0-100 映射到 0-max；数字直接取，NaN/Infinity 视为非法 */
function parseChannel(raw: string, max: number): number | null {
  const s = raw.trim()
  if (!s) return null
  if (s.endsWith('%')) {
    const n = Number(s.slice(0, -1))
    return Number.isFinite(n) ? clamp((n / 100) * max, 0, max) : null
  }
  const n = Number(s)
  return Number.isFinite(n) ? clamp(n, 0, max) : null
}

/** alpha：百分比或 0-1 小数；传统 rgba(..., 50) 友好归一为 0.5 */
function parseAlpha(raw: string): number {
  const s = raw.trim()
  if (!s) return 1
  if (s.endsWith('%')) return clamp(Number(s.slice(0, -1)) / 100, 0, 1) || 0
  const n = Number(s)
  if (!Number.isFinite(n)) return 1
  return clamp(n > 1 ? n / 100 : n, 0, 1)
}

/** 色相：deg / turn / rad / grad，无单位按 deg，归一到 0-360 */
function parseHue(raw: string): number | null {
  const s = raw.trim().toLowerCase()
  const m = /^(-?(?:\d+\.?\d*|\.\d+))(deg|turn|rad|grad)?$/.exec(s)
  if (!m) return null
  const n = Number(m[1])
  const unit = m[2] ?? 'deg'
  const deg = unit === 'turn' ? n * 360 : unit === 'rad' ? (n * 180) / Math.PI : unit === 'grad' ? n * 0.9 : n
  return ((deg % 360) + 360) % 360
}

/** 拆函数参数：兼容逗号写法与空格 + `/` 斜杠写法（如 `rgb(1 2 3 / 50%)`） */
function splitArgs(body: string): string[] {
  const [head, ...rest] = body.split('/')
  const parts = (head ?? '').includes(',')
    ? (head ?? '').split(',').map((s) => s.trim())
    : (head ?? '').trim().split(/\s+/).filter(Boolean)
  if (rest.length) parts.push(rest.join('/').trim())
  return parts
}

/** HSL → RGB（h:0-360, s/l:0-100） */
function hslToRgb(h: number, s: number, l: number): Pick<RgbaColor, 'r' | 'g' | 'b'> {
  const sn = s / 100
  const ln = l / 100
  const c = (1 - Math.abs(2 * ln - 1)) * sn
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = ln - c / 2
  const sextant = Math.floor(h / 60) % 6
  const table: Array<[number, number, number]> = [
    [c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x],
  ]
  const [r, g, b] = table[sextant]!
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) }
}

/** RGB → HSL（输出 h:0-360, s/l:0-100） */
function rgbToHsl({ r, g, b }: RgbaColor): { h: number; s: number; l: number } {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const d = max - min
  const l = ((max + min) / 2) * 100
  if (d === 0) return { h: 0, s: 0, l }
  const s = (d / (1 - Math.abs(2 * (max + min) / 2 - 1))) * 100
  let h = 0
  if (max === rn) h = ((gn - bn) / d) % 6
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  return { h: ((h * 60) % 360 + 360) % 360, s, l }
}

/** 解析任意受支持的 CSS 颜色字符串；非法返回 null */
export function parseCssColor(input: unknown): RgbaColor | null {
  if (typeof input !== 'string') return null
  const s = input.trim()
  if (!s) return null
  if (/^transparent$/i.test(s)) return { r: 0, g: 0, b: 0, a: 0 }

  const hex = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(s)
  if (hex) {
    let h = hex[1]!
    if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('')
    const r = parseInt(h.slice(0, 2), 16)
    const g = parseInt(h.slice(2, 4), 16)
    const b = parseInt(h.slice(4, 6), 16)
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
    return { r, g, b, a }
  }

  const rgb = /^rgba?\(([\s\S]*)\)$/i.exec(s)
  if (rgb) {
    const parts = splitArgs(rgb[1] ?? '')
    if (parts.length < 3 || parts.length > 4) return null
    const r = parseChannel(parts[0]!, 255)
    const g = parseChannel(parts[1]!, 255)
    const b = parseChannel(parts[2]!, 255)
    if (r === null || g === null || b === null) return null
    return { r, g, b, a: parts[3] === undefined ? 1 : parseAlpha(parts[3]!) }
  }

  const hsl = /^hsla?\(([\s\S]*)\)$/i.exec(s)
  if (hsl) {
    const parts = splitArgs(hsl[1] ?? '')
    if (parts.length < 3 || parts.length > 4) return null
    const h = parseHue(parts[0]!)
    const sat = parseChannel(parts[1]!, 100)
    const light = parseChannel(parts[2]!, 100)
    if (h === null || sat === null || light === null) return null
    return { ...hslToRgb(h, sat, light), a: parts[3] === undefined ? 1 : parseAlpha(parts[3]!) }
  }
  return null
}

function fmtAlpha(a: number): string {
  return String(Number(a.toFixed(3)))
}

/** 按目标格式输出；alpha < 1 时 HEX 输出 8 位、RGB/HSL 输出 rgba()/hsla()，信息不丢失 */
export function formatCssColor(c: RgbaColor, format: ColorFormat): string {
  const a = clamp(c.a, 0, 1)
  const hex2 = (n: number): string => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0').toUpperCase()
  if (format === 'hex') return `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${a < 1 ? hex2(a * 255) : ''}`
  if (format === 'rgb') {
    const base = `${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}`
    return a < 1 ? `rgba(${base}, ${fmtAlpha(a)})` : `rgb(${base})`
  }
  const { h, s, l } = rgbToHsl(c)
  const base = `${Math.round(h)}, ${Math.round(s)}%, ${Math.round(l)}%`
  return a < 1 ? `hsla(${base}, ${fmtAlpha(a)})` : `hsl(${base})`
}

/** 从现有值推断下拉应显示的格式；空/非法值返回 null（调用方默认 HEX） */
export function inferColorFormat(input: string): ColorFormat | null {
  const s = input.trim()
  if (s.startsWith('#')) return 'hex'
  if (/^hsla?\(/i.test(s)) return 'hsl'
  if (/^rgba?\(/i.test(s)) return 'rgb'
  return null
}

export function isValidCssColor(input: unknown): boolean {
  return parseCssColor(input) !== null
}

/** 常用色快捷色板（#46）：点击后按当前字段格式写入；透明用 CSS 关键字，全部通过合法性校验。
 * 26 色来自通用 8 + EDM 品牌 8 + 备选 7 + 补齐 3（后者均由 assets/edm 全量用色统计、
 * 按 ΔE<5 去相近色的 43 色族中挑选，补齐后每色系 ≥5 色）；按色系规整为 5 组，
 * 组内由浅到深；`group` 供 UI 分组标题使用。 */
export interface QuickColor {
  label: string
  value: string
  /** 色系分组名，连续同值在色板中合并为一个标题 */
  group: string
}

/** 色系分组顺序（真相源，避免 UI 各自硬编码） */
export const QUICK_COLOR_GROUPS: readonly string[] = ['中性色', '蓝色系', '青绿色系', '橙黄色系', '红色系']

export const QUICK_COLORS: readonly QuickColor[] = [
  // 中性色
  { label: '透明', value: 'transparent', group: '中性色' },
  { label: '白色', value: '#FFFFFF', group: '中性色' },
  { label: '浅灰', value: '#F5F7FA', group: '中性色' },
  { label: '边框灰', value: '#DEDEDE', group: '中性色' },
  { label: '正文深灰', value: '#2C2C2C', group: '中性色' },
  { label: '黑色', value: '#000000', group: '中性色' },
  // 蓝色系（浅 → 深）
  { label: '浅蓝底', value: '#EFF7FF', group: '蓝色系' },
  { label: '冰蓝', value: '#8AD2FF', group: '蓝色系' },
  { label: '主蓝', value: '#409EFF', group: '蓝色系' },
  { label: '亮蓝', value: '#3A82DB', group: '蓝色系' },
  { label: '品牌蓝', value: '#006DB8', group: '蓝色系' },
  // 青绿色系（浅 → 深）
  { label: '成功绿', value: '#67C23A', group: '青绿色系' },
  { label: '青绿', value: '#18C0B0', group: '青绿色系' },
  { label: 'Procell 青', value: '#32AFB4', group: '青绿色系' },
  { label: '边框青', value: '#5AAFA9', group: '青绿色系' },
  { label: '翠绿', value: '#00BF54', group: '青绿色系' },
  // 橙黄色系（浅 → 深）
  { label: '金黄', value: '#FAC228', group: '橙黄色系' },
  { label: '琥珀黄', value: '#FFB100', group: '橙黄色系' },
  { label: '警告橙', value: '#E6A23C', group: '橙黄色系' },
  { label: '活力橙', value: '#F7750B', group: '橙黄色系' },
  { label: 'Procell 橙', value: '#FD8B37', group: '橙黄色系' },
  // 红色系（浅 → 深）
  { label: '危险红', value: '#F56C6C', group: '红色系' },
  { label: '朱红', value: '#ED4B26', group: '红色系' },
  { label: '暗红', value: '#CF1322', group: '红色系' },
  { label: '正红', value: '#FF0207', group: '红色系' },
  { label: '深红', value: '#B10202', group: '红色系' },
]
