import { describe, expect, it } from 'vitest'
import { FRAGMENT_SIGNATURES, fieldSplitRules, fragmentSignatureText } from './fragment-signatures'
import { AI_HINT_GEN_PROMPT, extraSplitRules, extraStyleRules, parseAiHint, resolveSignatures, type FragmentHintCandidate } from './ai-hint'

const summaryBase = FRAGMENT_SIGNATURES.find((s) => s.family === 'summary')!

function cand(family: string, opts: Partial<FragmentHintCandidate> = {}): FragmentHintCandidate {
  return { family, name: family, skeleton: [], aiHint: null, ...opts }
}

describe('parseAiHint', () => {
  it('只接受对象，字段类型不对一律忽略（坏数据不进 prompt）', () => {
    expect(parseAiHint(null)).toBeNull()
    expect(parseAiHint('x')).toBeNull()
    expect(parseAiHint([])).toBeNull()
    expect(parseAiHint({ anchors: '不是数组', name: 123, avoid: '  ' })).toBeNull()
  })

  it('合法字段透传并 trim；数组内非字符串剔除', () => {
    const hint = parseAiHint({
      name: '  摘要信息  ',
      anchors: [' A study published ', 42, ''],
      excelLabel: ' A study published|learn about ',
      avoid: ' 没有封面图 ',
      splitRules: [' summaryLists：逐条拆 '],
    })
    expect(hint).toEqual({
      name: '摘要信息',
      anchors: ['A study published'],
      excelLabel: 'A study published|learn about',
      avoid: '没有封面图',
      splitRules: ['summaryLists：逐条拆'],
    })
  })
})

describe('resolveSignatures（准确度红线：内置基线只增不减）', () => {
  it('无 aiHint、无动态字段时内置族逐字等于基线（行为零变化）', () => {
    const out = resolveSignatures([cand('summary'), cand('banner'), cand('literature')])
    expect(out.find((s) => s.family === 'summary')).toEqual(summaryBase)
    expect(fragmentSignatureText(out)).toContain('字段=[summaryLists,buttonLink,buttonText,backgroundColor]')
  })

  it('字段骨架来自运行时真实 fields——改字段名后签名自动跟随，无需改提示词', () => {
    const out = resolveSignatures([cand('summary', { skeleton: ['newLists(repeater)[value]', 'ctaUrl(url)'] })])
    const s = out.find((x) => x.family === 'summary')!
    expect(s.fields).toEqual(['newLists', 'ctaUrl'])
    expect(s.fields).not.toContain('summaryLists')
  })

  it('aiHint 的锚点/标签/排除/拆分追加到基线，基线内容全部保留', () => {
    const out = resolveSignatures([cand('summary', {
      aiHint: {
        name: '摘要信息（自定义）',
        anchors: ['新锚点 A'],
        excelLabel: '新标签X',
        avoid: '新排除：遇到 Y 不要选',
        splitRules: ['summaryLists：按效果图逐条拆'],
      },
    })])
    const s = out.find((x) => x.family === 'summary')!
    // 基线锚点/排除/标签一个不少
    for (const a of summaryBase.anchors) expect(s.anchors).toContain(a)
    expect(s.anchors).toContain('新锚点 A')
    expect(s.avoid).toContain(summaryBase.avoid)
    expect(s.avoid).toContain('遇到 Y 不要选')
    expect(s.excelLabel).toContain(summaryBase.excelLabel)
    expect(s.excelLabel).toContain('新标签X')
    expect(s.name).toBe('摘要信息（自定义）')
    expect(extraSplitRules([cand('summary', { aiHint: { splitRules: ['summaryLists：按效果图逐条拆'] } })])[0])
      .toContain('summary：summaryLists')
  })

  it('新族（不在内置表）靠 aiHint + 动态字段形成可用判据，锚点为空也有兜底文案', () => {
    const out = resolveSignatures([cand('recommended-events', {
      name: '活动推荐',
      skeleton: ['eventLists(repeater)[title,date]'],
      aiHint: { anchors: ['第 N 期活动'], avoid: '无活动日期不选' },
    })])
    const s = out.find((x) => x.family === 'recommended-events')!
    expect(s.fields).toEqual(['eventLists'])
    expect(s.anchors).toContain('第 N 期活动')
    expect(s.name).toBe('活动推荐')
    expect(fragmentSignatureText(out)).toMatch(/recommended-events[^\n]*第 N 期活动/)
    const empty = resolveSignatures([cand('brand-new')])
    expect(fragmentSignatureText(empty)).toContain('（未提供，按效果图逐块核对）')
  })

  it('候选里没出现的族不进判据（选片候选面收敛）', () => {
    const out = resolveSignatures([cand('summary')])
    expect(out).toHaveLength(1)
    expect(fragmentSignatureText(out)).not.toContain('literature（')
  })

  it('空骨架回落内置字段（单版本折叠 meta 缺失时不退化）', () => {
    const out = resolveSignatures([cand('banner', { skeleton: [] })])
    expect(out.find((s) => s.family === 'banner')!.fields).toEqual(['image', 'link'])
  })
})

describe('AI_HINT_GEN_PROMPT', () => {
  it('明确禁止写 fields、要求 YAML、锚点可逐条核对、行数由效果图决定', () => {
    expect(AI_HINT_GEN_PROMPT).toContain('不要输出 fields')
    expect(AI_HINT_GEN_PROMPT).toContain('只输出一段 YAML')
    expect(AI_HINT_GEN_PROMPT).toContain('逐条指认')
    expect(AI_HINT_GEN_PROMPT).toContain('效果图实际记录数')
    expect(AI_HINT_GEN_PROMPT).toContain('英文 key')
  })

  it('fieldSplitRules 不传 extra 时与基线一致', () => {
    expect(fieldSplitRules()).toContain('行数由效果图实际记录数决定')
  })
})

describe('aiHint.styleRules（族特定样式还原细则，2026-12-04 用户补充）', () => {
  it('parseAiHint 解析 styleRules，非法类型忽略', () => {
    const h = parseAiHint({ styleRules: ['词云每行 color 取该词字色', '  '], anchors: 42 })
    expect(h?.styleRules).toEqual(['词云每行 color 取该词字色'])
  })
  it('无 styleRules 时不影响其它字段解析', () => {
    expect(parseAiHint({ name: 'x' })).toEqual({ name: 'x' })
  })
  it('extraStyleRules 按族名标注并去重', () => {
    const out = extraStyleRules([
      cand('new-arrivals', { aiHint: { styleRules: ['词云 color 逐词取色'] } }),
      cand('summary', { aiHint: { styleRules: ['数字标红加粗', '词云 color 逐词取色'] } }),
      cand('banner', { aiHint: null }),
    ])
    expect(out).toContain('new-arrivals：词云 color 逐词取色')
    expect(out).toContain('summary：数字标红加粗')
    expect(out).toContain('summary：词云 color 逐词取色') // 不同族前缀是不同规则，不去重
    expect(out).toHaveLength(3)
  })
  it('生成模板含 styleRules 引导与两级落点说明', () => {
    expect(AI_HINT_GEN_PROMPT).toContain('styleRules:')
    expect(AI_HINT_GEN_PROMPT).toContain('<sup>')
    expect(AI_HINT_GEN_PROMPT).toContain('版本级 aiHint')
  })
  it('版本级 aiHint 以「族/版本」前缀追加进回填细则，但不进选片判据', () => {
    const family = cand('summary', { aiHint: { styleRules: ['族通用：数字标红'] } })
    const version = cand('summary/v2', { aiHint: {
      styleRules: ['v2 特有：summaryLists 结构不同'],
      splitRules: ['v2 按 children 拆'],
    } })
    expect(extraStyleRules([family, version])).toContain('summary：族通用：数字标红')
    expect(extraStyleRules([family, version])).toContain('summary/v2：v2 特有：summaryLists 结构不同')
    expect(extraSplitRules([family, version])).toContain('summary/v2：v2 按 children 拆')
    // 选片侧只传族候选——版本级细则不会变成新族签名干扰选片
    const sig = resolveSignatures([family])
    expect(sig).toHaveLength(1)
    expect(sig[0]!.family).toBe('summary')
  })
})
