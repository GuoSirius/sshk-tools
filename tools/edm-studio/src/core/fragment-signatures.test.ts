import { describe, expect, it } from 'vitest'
import { FRAGMENT_SIGNATURES, excelLabelRules, fieldSplitRules, fragmentSignatureText, prototypeSectionText } from './fragment-signatures'

describe('FRAGMENT_SIGNATURES', () => {
  it('覆盖四类易混片段且字段结构不同', () => {
    const byFamily = new Map(FRAGMENT_SIGNATURES.map((s) => [s.family, s]))
    const summary = byFamily.get('summary')!
    const literature = byFamily.get('literature')!
    const banner = byFamily.get('banner')!
    expect(summary.fields).toContain('summaryLists')
    expect(literature.fields).toContain('impactFactor')
    expect(literature.fields).toContain('literatureProductLists')
    expect(banner.fields).toEqual(['image', 'link'])
    // 两者字段不重叠（结构签名是硬判据）
    expect(summary.fields.filter((f) => literature.fields.includes(f))).toHaveLength(0)
    expect(byFamily.get('header')!.family).toBe('header')
    expect(byFamily.get('footer')!.family).toBe('footer')
  })

  it('Excel 标签正则能命中真实素材清单用语', () => {
    const label = (family: string) => new RegExp(FRAGMENT_SIGNATURES.find((s) => s.family === family)!.excelLabel, 'i')
    expect(label('banner').test('banner 图 （元素：睡眠） banner 文案：How Does Sleep')).toBe(true)
    expect(label('literature').test('主旨栏： Literature Sharing:【IF 52.7】')).toBe(true)
    expect(label('summary').test('A study published in Nature reveals…')).toBe(true)
    expect(label('image-card').test('Related Reading & Research Tools')).toBe(true)
    expect(label('footer').test('EMD 尾部')).toBe(true)
  })
})

describe('prompt 文本生成', () => {
  it('签名文本含每族名/字段/锚点，且带 summary vs literature 排除说明', () => {
    const text = fragmentSignatureText()
    expect(text).toContain('summaryLists')
    expect(text).toContain('impactFactor')
    expect(text).toMatch(/summary[^\n]*没有封面图/)
    expect(text).toMatch(/literature[^\n]*不是 literature/)
  })

  it('Excel 规则含 banner 说明格拆解与链接对号', () => {
    const text = excelLabelRules()
    expect(text).toContain('元素：')
    expect(text).toContain('加链接')
    expect(text).toContain('summary 与 literature 的硬区分')
  })

  it('拆分细则覆盖四类复合字段，且强调行数由效果图决定', () => {
    const text = fieldSplitRules()
    expect(text).toContain('summaryLists')
    expect(text).toContain('children')
    expect(text).toContain('literatureProductLists')
    expect(text).toContain('detailImageLists')
    expect(text).toContain('buttonText')
    expect(text).toMatch(/行数由效果图实际记录数决定/)
  })

  it('规范原型覆盖 6 类模板，明确 Banner 文案印图与同一张卡不可拆散', () => {
    const text = prototypeSectionText()
    for (const name of ['活动 EDM', '文献 EDM', 'Webinars', '产品上新', '产品组合推广', '册子推广']) {
      expect(text).toContain(name)
    }
    expect(text).toContain('不写入表单')
    expect(text).toContain('不可拆散')
  })
})
