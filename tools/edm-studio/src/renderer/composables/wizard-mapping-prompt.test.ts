import { describe, expect, it } from 'vitest'
import { buildMappingPrompt, type MappingPromptInput } from './wizard-mapping-prompt.js'

function baseInput(over: Partial<MappingPromptInput> = {}): MappingPromptInput {
  return {
    fieldSpec: '[{"key":"title","label":"标题","type":"input"}]',
    headers: [],
    excelCells: '[{"row":3,"cells":[{"ref":"B3","value":"主旨栏"}]}]',
    versionSkeletons: 'SKELETON',
    styleRules: [],
    hintCandidates: [],
    cutItems: [],
    hasEffect: true,
    mergeFacts: '',
    ...over,
  }
}

describe('buildMappingPrompt', () => {
  it('有效果图：视觉归属 + Excel 为主 OCR 为辅（原判据保留）', () => {
    const p = buildMappingPrompt(baseInput())
    expect(p).toContain('附图是目标邮件的效果图')
    expect(p).toContain('Excel 为主，效果图 OCR 为辅')
    expect(p).toContain('把每张切图与效果图对比')
    expect(p).toContain('效果图 OCR 识别文字内容')
  })

  it('无效果图：区块归属走 Excel 区块标签，Excel 为唯一文案来源', () => {
    const p = buildMappingPrompt(baseInput({ hasEffect: false }))
    expect(p).toContain('本次没有整体效果图')
    expect(p).toContain('区块标签/制作说明与各片段的字段结构为准')
    expect(p).toContain('Excel 是唯一文案来源')
    expect(p).toContain('Excel 缺失的字段一律留空字符串')
    expect(p).not.toContain('效果图 OCR')
  })

  it('无效果图有切图：按 Excel 图片说明行对号，文件名不作判据', () => {
    const p = buildMappingPrompt(baseInput({
      hasEffect: false,
      cutItems: [{ name: '164210.png', url: 'https://x.test/a.png' }],
    }))
    expect(p).toContain('按 Excel 里图片说明行的顺序与内容描述对号')
    expect(p).toContain('文件名随机无规律，不作判据')
    expect(p).toContain('https://x.test/a.png')
  })

  it('只有 Excel：无切图时图片字段留空声明仍在', () => {
    const p = buildMappingPrompt(baseInput({ hasEffect: false }))
    expect(p).toContain('（本次没有已上传切图，图片字段留空）')
  })

  it('无效果图：颜色只取 Excel styles 线索', () => {
    const p = buildMappingPrompt(baseInput({ hasEffect: false }))
    expect(p).toContain('颜色只取 Excel 单元格 styles 线索')
  })

  it('⑧ 商标符号=实体+上标，与效果图无关的硬规则（2026-12-11 实锤：® 未加 sup）', () => {
    for (const hasEffect of [true, false]) {
      const p = buildMappingPrompt(baseInput({ hasEffect }))
      expect(p).toContain('硬性规则（最高优先级，与效果图无关）')
      expect(p).toContain('写成对应 HTML 实体并包上标')
      expect(p).toContain('Bio<sup>&reg;</sup>')
      expect(p).toContain('绝不允许输出裸符号/裸实体')
      expect(p).toContain('repeater 每行的文本同样遵守')
    }
  })
})
