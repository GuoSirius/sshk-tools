import { describe, expect, it } from 'vitest'
import { buildRefinePrompt, type RefinePromptInput } from './wizard-refine-prompt.js'

function baseInput(over: Partial<RefinePromptInput> = {}): RefinePromptInput {
  return {
    hasEffect: true,
    layoutShot: false,
    embeddedImages: [],
    hasExcel: true,
    fixedBrand: false,
    brandName: 'Procell',
    brandCode: 'procell',
    sheetNo: [{ n: 1, id: 'a/1' }, { n: 2, id: 'b/1' }],
    candMeta: [{ id: 'a/1', slot: 'header', order: 0 }],
    signatureText: 'SIGN',
    versionSkeletons: 'SKELETON',
    excelHint: 'EXCEL-HINT',
    ...over,
  }
}

describe('buildRefinePrompt', () => {
  it('有效果图：视觉比对为主判据，签名/骨架/Excel 佐证齐备', () => {
    const p = buildRefinePrompt(baseInput())
    expect(p).toContain('效果图（成品完整视觉稿）')
    expect(p).toContain('① 主判据=效果图与候选示例图的视觉比对')
    expect(p).toContain('辅助=Excel 结构线索')
    expect(p).toContain('SIGN')
    expect(p).toContain('SKELETON')
    expect(p).toContain('EXCEL-HINT')
    expect(p).toContain('"brandMismatch"')
  })

  it('有效果图+局部推导：不输出 brand 字段', () => {
    const p = buildRefinePrompt(baseInput({ fixedBrand: true }))
    expect(p).toContain('不要输出 brand 字段')
    expect(p).toContain('不要改品牌')
  })

  it('无效果图：切换为 Excel 结构主判据，拼图降为结构参考', () => {
    const p = buildRefinePrompt(baseInput({ hasEffect: false }))
    expect(p).toContain('本次没有整体效果图')
    expect(p).toContain('① 主判据=Excel 结构分析与字段骨架、aiHint 锚点的综合匹配')
    expect(p).toContain('不做视觉比对')
    expect(p).toContain('无效果图时的主判据')
    // 禁止把内嵌素材图当效果图比对 + 文件名线索不出现
    expect(p).not.toContain('文件名')
  })

  it('无效果图但有内嵌图：声明 logo=品牌证据、素材图禁止布局比对', () => {
    const p = buildRefinePrompt(baseInput({
      hasEffect: false,
      embeddedImages: [{ sheet: 'Sheet1', row: 0, col: 0 }, { sheet: 'Sheet1', row: 2, col: 0 }],
    }))
    expect(p).toContain('Excel 内嵌图片')
    expect(p).toContain('品牌识别的主要证据')
    expect(p).toContain('禁止把它们与拼图做布局比对')
    expect(p).toContain('先从 Excel 内嵌图片（logo 横幅）')
  })

  it('无效果图无内嵌图：品牌识别降级为 Excel 全量文本线索', () => {
    const p = buildRefinePrompt(baseInput({ hasEffect: false }))
    expect(p).toContain('从 Excel 全量文本线索（公司名/产品名/栏目文案）认出品牌')
  })

  it('无效果图有版面图：声明版面图定位（看区块分组，禁做邮件布局比对）', () => {
    const p = buildRefinePrompt(baseInput({ hasEffect: false, layoutShot: true }))
    expect(p).toContain('第一张附图是「Excel 版面图」')
    expect(p).toContain('合并范围=区块标签的管辖范围')
    expect(p).toContain('禁止把它与拼图做邮件布局比对')
    expect(p).toContain('版面图只看结构，不读文案')
  })

  it('无 Excel：判定标准声明证据不足宁缺毋滥', () => {
    const p = buildRefinePrompt(baseInput({ hasEffect: false, hasExcel: false }))
    expect(p).toContain('本次没有可解析的 Excel 内容')
  })
})
