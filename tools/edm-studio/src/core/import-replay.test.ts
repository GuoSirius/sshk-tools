/**
 * plans/15 §六 P2-10：59 个历史需求的推荐回放（资产检索层回归）。
 *
 * 口径（说清楚，避免自证循环）：
 * - 回放的是「资产检索层」——给定正确的需求类型画像，推荐器能否从 catalog 选中对应片段族。
 *   这验证 meta.ai 语义段是否充分、推荐打分是否把对的片段排到 Top-N，可复现、CI 可跑。
 * - 输入理解层（多模态看效果图 / Excel→关键词）是 LLM 职责，回放无法模拟；其误差由
 *   向导「逐字段人工确认 + 预览」闸门兜底（设计 §3.4），不在本测试覆盖。
 * - 基准来自 D:\workspace\resource\EDM模板 下 59 个日期目录的真实目录名（内置为 fixture，
 *   不依赖外部盘符）。类型→期望主片段族映射沿用设计 §2.2 的盘点结论。
 */
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadEdmModel } from '../main/edm-manifest.js'
import { unionEdmCatalog } from './catalog-union.js'
import { recommendFromCatalog } from './import-recommend.js'
import type { EdmCatalog } from './catalog-union.js'
import type { BrandNode } from './edm-types.js'

const EDM_ROOT = fileURLToPath(new URL('../../assets/edm', import.meta.url))

/** 59 个历史需求目录名（去掉 agent/footer/我的模板库 3 个非需求目录） */
const LEGACY_DEMAND_DIRS = [
  '20260319-3月推送-2月高分文献分享EDM',
  '20260324-Elabcom 4月初上新 EDM 需求',
  '20260327-Procell 4月营销EDM-Neurobasal Media',
  '20260330-磁珠分选促销活动 主题 EDM',
  '20260407-Elabcom 4月运营主题 EDM（Cancer + AACR 2026 展会）',
  '20260409-4月营销EDM-神经细胞培养解决方案',
  '20260417-Procell 4月基础培养基（液体&粉末）EDM',
  '20260421-Procell 4月高分文献EDM',
  '20260422-Elabcom 4月文献 EDM 需求',
  '20260423-Elabcom 5月运营主题EDM需求（重组蛋白+纯抗+兔单抗）',
  '20260506-Elabcom 上新 EDM (一氧化氮检测新品)',
  '20260507-Elabcom 5月运营主题EDM (ELISA 产线推广)',
  '20260507-Procell 5月培养基定制服务营销EDM',
  '20260514-Procell 5月间充质干细胞相关产品营销EDM',
  '20260514-Procell 5月高分文献EDM',
  '20260520-Elabcom 6月上新EDM (流式)',
  '20260521-Elabcom 5月文献EDM',
  '20260521-更新EDM页头',
  '20260525-Elabcom 6月运营主题EDM (细胞凋亡)',
  '20260526-Elabcom 第5期Webinar EDM 需求（Cell Death）',
  '20260612-Procell 6月文献 EDM',
  '20260615-未包被 ELISA 运营主题 EDM (ELISA)',
  '20260618-Elabcom 6月文献EDM',
  '20260626-ELabcom 7月上新EDM (细胞代谢)',
  '20260708-Elabcom 上新EDM需求（细胞分选）',
  '20260713-Procell 7月文献 EDM',
  '20260715-Elabcom 7月文献EDM需求',
  '20260715-Elabcom 上新EDM需求（流式抗体）',
  '20260720-Elabcom 第6期 Webinar EDM 需求 (CAR-T Cell Engineering)',
  '20260727-Elabcom 运营主题 EDM 需求 （肿瘤免疫册子和多产线推广）',
  '20260811-Procell 8月文献 EDM',
  '20260812-Elabcom 第7期 Webinar EDM 需求 (immune cell isolation)',
  '20260814-Elabcom 8月文献 EDM',
  '20260820-2026 第四季季度代谢促销15% off活动EDM',
  '20260826-T Cell Research 册子推广EDM',
  '20260831-Procell外贸第四季度细胞系双促销活动推广',
  '20260904-2026第四季度重组抗体买二送一的促销EDM',
  '20260908-Procell 9月文献 EDM',
  '20260914-Elabcom 9月文献 EDM',
  '20260916-Elabcom 上新 EDM 需求 （流式抗体）',
  '20260918-Elabcom 食品安全 产品和册子推广 EDM',
  '20260928-Elabcom 3个细胞代谢册子&产品推广EDM需求 （细胞代谢）',
  '20260929-Elabcom 上新 EDM 需求 （细胞代谢）',
  '20261010-Procell 9月高分文献EDM',
  '20261014-Procell 10月粉末培养基营销EDM',
  '20261015-Elabcom 10月文献 EDM',
  '20261026-Elabcom 上新 EDM 需求 （细胞分选）',
  '20261027-Elabcom 糖尿病 册子推广 EDM 需求',
  '20261028-Procell 11月血清推广EDM',
  '20261102-Elabcom CAR-T册子和流式产品推广EDM',
  '20261102-Procell 11月诱导分化培养基推广EDM',
  '20261106-Procell 10月高分文献EDM',
  '20261110-Procell 11月外泌体提取试剂盒EDM',
  '20261112-Elabcom 上新 EDM 需求 （流式抗体）',
  '20261112-Elabcom 文献 EDM 需求',
  '20261112-Procell 12月营销EDM-解离试剂',
  '20261116-Elabcom ELISA 产线推广 EDM (ELISA)',
  '20261118-Procell 12月营销EDM-无血清培养基',
  '20261203-文献解读文章推广EDM (细胞代谢)',
]

type DemandType = 'literature' | 'new-arrivals' | 'webinar' | 'operation'

/** 目录名 → 需求类型（沿用设计 §2.2 盘点口径） */
function classify(name: string): DemandType | null {
  if (/页头/.test(name)) return null // 20260521 只更新页头，非完整需求
  if (/webinar/i.test(name)) return 'webinar'
  if (/文献/.test(name)) return 'literature'
  if (/上新/.test(name)) return 'new-arrivals'
  if (/运营|营销|促销|推广|册子|活动|培养基|试剂|血清|抗体|elisa|试剂盒|定制|细胞|产品|分选/.test(name)) return 'operation'
  return null
}

/** 目录名 → 品牌 code */
function brandOf(name: string): string {
  return /procell/i.test(name) ? 'procell' : 'elabscience'
}

/** 需求类型 → 期望主片段族 + 理想画像语义标签（模拟输入理解层产出的 blocks/keywords） */
const PROFILE: Record<DemandType, { family: string; hints: string[] }> = {
  literature: { family: 'literature', hints: ['literature', 'cover', 'abstract', 'cited-products'] },
  'new-arrivals': { family: 'new-arrivals', hints: ['new-arrivals', 'product', 'product-gallery'] },
  webinar: { family: 'webinar', hints: ['webinar', 'event', 'schedule'] },
  operation: { family: 'banner', hints: ['banner', 'promotion', 'summary', 'image-card'] },
}

describe('P2-10 历史需求推荐回放（59 期，片段组合一致率 ≥80%）', () => {
  it('真实 assets/edm 作为候选：各类型期望主片段族进入推荐 Top-3 的一致率 ≥80%', async () => {
    const model = await loadEdmModel(EDM_ROOT)
    const catalog: EdmCatalog = unionEdmCatalog(model, { root: '', topCss: [], brands: [] })

    let total = 0
    let hit = 0
    const misses: string[] = []
    for (const name of LEGACY_DEMAND_DIRS) {
      const type = classify(name)
      if (!type) continue
      total++
      const profile = PROFILE[type]
      const result = recommendFromCatalog(catalog, {
        brandCode: brandOf(name),
        blocks: profile.hints,
        keywords: [],
      })
      const top3 = result.fragments.slice(0, 3).map((h) => h.item.family.code)
      if (top3.includes(profile.family)) hit++
      else misses.push(`${name} → 期望 ${profile.family}, 实际 ${top3.join('/') || '(空)'}`)
    }

    const rate = hit / total
    // 当前基线：58/58 = 100%（2026-12-03 首跑）。未命中时输出诊断清单便于回归定位。
    if (misses.length) console.info(`[命中率] ${hit}/${total} = ${(rate * 100).toFixed(1)}%\n[回放未命中]\n` + misses.join('\n'))
    expect(total).toBe(58) // 59 期 - 1 个页头更新
    expect(rate).toBeGreaterThanOrEqual(0.8)
  }, 30000)

  /**
   * 真实链路回归（2026-12-03 用户实锤「下一步是空的」）：
   * 线索是 20261203-文献解读 文献需求 Excel 的原样自由文本（整段单元格值 + 完整文件名），
   * 不是理想画像标签——打分必须走 tag 子串反向命中，精确集合匹配在这类输入下恒为 0 分。
   */
  it('自由文本线索（整段 Excel 单元格 + 中文文件名）能命中文献/_banner 族，推荐不空', async () => {
    const model = await loadEdmModel(EDM_ROOT)
    const catalog: EdmCatalog = unionEdmCatalog(model, { root: '', topCss: [], brands: [] })
    const result = recommendFromCatalog(catalog, {
      brandCode: 'elabscience',
      blocks: ['文献解读文章推广 EDM.jpg'],
      keywords: [
        'EDM 头部', 'banner 文案（元素：睡眠、外周血细胞、大脑、脂质代谢等元素）',
        'banner 加链接：https://www.elabscience.com/resources/application-insights/2646',
        'A study published in Nature reveals an unexpected link between sleep, peripheral immune cells, and brain lipid metabolism.',
        'Related Reading & Research Tools',
      ],
    })
    const fams = result.fragments.slice(0, 3).map((h) => h.item.family.code)
    expect(fams.length).toBeGreaterThan(0) // 恒空即本次用户报障复现
    expect(fams).toContain('literature')
  }, 30000)

  /**
   * 品牌推导回归（2026-12-03 用户实锤 + 追问「品牌不是应该推导吗」）：
   * ① 空壳品牌（只有 meta.yaml 的 demo）即使被默认选中，品牌推荐也不能让它霸榜——
   *    品牌分 = 直接命中 + 名下资产语义命中聚合，壳品牌无资产分恒低；
   * ② 中文自由文献线索下，推导出的品牌必须是「有资产的 Top1」（elabscience/procell），而非壳品牌。
   */
  it('品牌推荐聚合名下资产命中：壳品牌垫底，有资产品牌可被中文线索推导', async () => {
    const model = await loadEdmModel(EDM_ROOT)
    // 模拟运行时并集：demo 为只有 meta.yaml 的空自定义品牌（custom 根实况）
    const emptyBrand: BrandNode = {
      code: 'demo', path: '', meta: { code: 'demo', name: 'demo' },
      css: [], fragmentCss: [], templateCss: [],
      fragmentMeta: null, templateMeta: null, fragments: [], templates: [],
    }
    const catalog: EdmCatalog = unionEdmCatalog(model, { root: '', topCss: [], brands: [emptyBrand] })
    const result = recommendFromCatalog(catalog, {
      brandCode: 'demo', // 向导默认选中的壳品牌
      blocks: ['文献解读文章推广 EDM.jpg'],
      keywords: ['banner 文案', '文献解读', 'A study published in Nature', 'Related Reading'],
    })
    // 模板/片段：壳品牌下必空 → 跨品牌回退兜底（不出现死胡同）
    expect(result.fellBackToAllBrands).toBe('demo')
    expect(result.templates.length + result.fragments.length).toBeGreaterThan(0)
    // 品牌排名：demo 靠 +100 已选置顶，但紧随其后的有资产品牌分数必须 > 0（可推导）
    const assetBrand = result.brands.find((h) => h.item.code === 'elabscience' || h.item.code === 'procell')
    expect(assetBrand?.score).toBeGreaterThan(0)
    expect(assetBrand?.reason).not.toBe('')
  }, 30000)

  /**
   * 模板→片段联动回归（2026-12-03 用户定版交互：修正模板后按模板预期组成重推片段）：
   * 线索贫瘠（无语义命中）时，传入 literature 模板的 ai.blocks 预期组成，
   * 片段推荐必须以 literature 族置顶（模板组成信号 ×2 权重）。
   */
  it('templateBlocks 主信号：文献模板预期组成把 literature 片段推到 Top-1', async () => {
    const model = await loadEdmModel(EDM_ROOT)
    const catalog: EdmCatalog = unionEdmCatalog(model, { root: '', topCss: [], brands: [] })
    const result = recommendFromCatalog(catalog, {
      brandCode: 'elabscience',
      blocks: [], keywords: [], // 无输入线索
      templateBlocks: ['cover', 'literature', 'abstract', 'cited-products', 'title'],
    })
    expect(result.fragments.length).toBeGreaterThan(0)
    expect(result.fragments[0]!.item.family.code).toBe('literature')
    expect(result.fragments[0]!.reason).toContain('模板组成命中')
  }, 30000)
})
