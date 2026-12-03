import { describe, expect, it } from 'vitest'
import { formatCssColor, inferColorFormat, isValidCssColor, parseCssColor, QUICK_COLORS, QUICK_COLOR_GROUPS } from './color'

describe('parseCssColor（#45 颜色控件 CSS 颜色解析）', () => {
  it('HEX 3/4/6/8 位与 transparent', () => {
    expect(parseCssColor('#f00')).toEqual({ r: 255, g: 0, b: 0, a: 1 })
    expect(parseCssColor('#F008')).toEqual({ r: 255, g: 0, b: 0, a: 136 / 255 })
    expect(parseCssColor('#409EFF')).toEqual({ r: 64, g: 158, b: 255, a: 1 })
    expect(parseCssColor('#409EFF80')?.a).toBeCloseTo(128 / 255, 3)
    expect(parseCssColor(' TRANSPARENT ')).toEqual({ r: 0, g: 0, b: 0, a: 0 })
  })

  it('rgb/rgba：逗号写法、现代斜杠写法、百分比通道与 alpha', () => {
    expect(parseCssColor('rgb(64, 158, 255)')).toEqual({ r: 64, g: 158, b: 255, a: 1 })
    expect(parseCssColor('rgba(64, 158, 255, 0.5)')).toEqual({ r: 64, g: 158, b: 255, a: 0.5 })
    expect(parseCssColor('rgb(64 158 255 / 50%)')).toEqual({ r: 64, g: 158, b: 255, a: 0.5 })
    expect(parseCssColor('rgb(100% 0% 0%)')).toEqual({ r: 255, g: 0, b: 0, a: 1 })
    expect(parseCssColor('rgba(1, 2, 3, 50)')?.a).toBe(0.5) // 传统 0-100 alpha 友好归一
  })

  it('hsl/hsla：色相单位、现代斜杠写法，转 RGB 正确', () => {
    expect(parseCssColor('hsl(0, 100%, 50%)')).toEqual({ r: 255, g: 0, b: 0, a: 1 })
    expect(parseCssColor('hsl(120deg 100% 50%)')).toEqual({ r: 0, g: 255, b: 0, a: 1 })
    expect(parseCssColor('hsla(240, 100%, 50%, 0.25)')).toEqual({ r: 0, g: 0, b: 255, a: 0.25 })
    expect(parseCssColor('hsl(0.5turn 100% 50%)')).toEqual({ r: 0, g: 255, b: 255, a: 1 }) // 180° 青
  })

  it('非法/空值一律 null，不抛异常', () => {
    for (const bad of ['', '  ', '#12', '#gggggg', 'red', 'rgb(1,2)', 'rgb(a,b,c)', 'hsl(999%,1,1)', 42, null, undefined, {}]) {
      expect(parseCssColor(bad)).toBeNull()
      expect(isValidCssColor(bad)).toBe(false)
    }
  })
})

describe('formatCssColor（输出格式与透明度不丢信息）', () => {
  const c = { r: 64, g: 158, b: 255, a: 1 }

  it('不透明时输出标准 6 位 HEX / rgb() / hsl()', () => {
    expect(formatCssColor(c, 'hex')).toBe('#409EFF')
    expect(formatCssColor(c, 'rgb')).toBe('rgb(64, 158, 255)')
    expect(formatCssColor({ r: 255, g: 0, b: 0, a: 1 }, 'hsl')).toBe('hsl(0, 100%, 50%)')
  })

  it('半透明时 HEX 输出 8 位、RGB/HSL 输出 rgba()/hsla()', () => {
    const half = { ...c, a: 0.5 }
    expect(formatCssColor(half, 'hex')).toBe('#409EFF80')
    expect(formatCssColor(half, 'rgb')).toBe('rgba(64, 158, 255, 0.5)')
    expect(formatCssColor(half, 'hsl')).toBe('hsla(210, 100%, 63%, 0.5)')
  })

  it('三格式往返：色值与 alpha 均保持（HEX 受 1/255 量化限制）', () => {
    for (const fmt of ['hex', 'rgb', 'hsl'] as const) {
      const out = formatCssColor({ r: 12, g: 34, b: 56, a: 0.4 }, fmt)
      const back = parseCssColor(out)!
      expect(Math.abs(back.r - 12)).toBeLessThanOrEqual(2) // HSL 经百分比取整有 ±1~2 量化误差
      expect(Math.abs(back.g - 34)).toBeLessThanOrEqual(2)
      expect(Math.abs(back.b - 56)).toBeLessThanOrEqual(2)
      expect(back.a).toBeCloseTo(0.4, 2)
    }
  })

  it('inferColorFormat 从现有值推断下拉选项', () => {
    expect(inferColorFormat('#409EFF')).toBe('hex')
    expect(inferColorFormat('rgba(1,2,3,.5)')).toBe('rgb')
    expect(inferColorFormat('hsl(0,100%,50%)')).toBe('hsl')
    expect(inferColorFormat('')).toBeNull()
    expect(inferColorFormat('garbage')).toBeNull()
  })
})

describe('QUICK_COLORS 常用色快捷色板（#46）', () => {
  it('含透明色且每个色值都合法、不重复，可直接被校验层接受', () => {
    expect(QUICK_COLORS[0]).toEqual({ label: '透明', value: 'transparent', group: '中性色' })
    expect(QUICK_COLORS).toHaveLength(26)
    expect(new Set(QUICK_COLORS.map((qc) => qc.value)).size).toBe(QUICK_COLORS.length)
    for (const qc of QUICK_COLORS) expect(isValidCssColor(qc.value)).toBe(true)
  })

  it('按 QUICK_COLOR_GROUPS 规整为 5 组，组内连续不穿插', () => {
    expect(QUICK_COLOR_GROUPS).toEqual(['中性色', '蓝色系', '青绿色系', '橙黄色系', '红色系'])
    expect(QUICK_COLORS.map((qc) => qc.group)).toEqual(QUICK_COLOR_GROUPS.flatMap((g) => QUICK_COLORS.filter((qc) => qc.group === g).map(() => g)))
    for (const g of QUICK_COLOR_GROUPS) expect(QUICK_COLORS.filter((qc) => qc.group === g).length).toBeGreaterThanOrEqual(5)
  })

  it('点选色块按当前格式输出，透明色保持 transparent', () => {
    const blue = QUICK_COLORS.find((q) => q.label === '主蓝')!
    for (const fmt of ['hex', 'rgb', 'hsl'] as const) {
      const out = formatCssColor(parseCssColor(blue.value)!, fmt)
      expect(isValidCssColor(out)).toBe(true)
      expect(parseCssColor(out)!.a).toBe(1)
    }
    expect(parseCssColor(QUICK_COLORS[0]!.value)).toEqual({ r: 0, g: 0, b: 0, a: 0 })
  })
})
