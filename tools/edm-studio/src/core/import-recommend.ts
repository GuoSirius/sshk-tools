/**
 * plans/15 §六 P1-7：三层推荐（品牌 / 模板 / 片段）。
 * 口径：只从 edm:catalog 并集候选里选，不自造片段；基于 meta.ai 段（scenes/blocks/intent/slot/orderHint）
 * 与输入线索（效果图区块类型、Excel 表头）做打分，给出 Top-N 候选 + 理由。
 */
import type { CatalogBrand, CatalogFamily, CatalogVersion } from './catalog-union.js'

export interface RecommendInput {
  /** 用户已选品牌 code（空 = 全部候选） */
  brandCode?: string
  /** 效果图识别出的区块类型（如 cover / literature / product-gallery） */
  blocks?: string[]
  /** Excel 表头 / 关键词 */
  keywords?: string[]
  /** 已选模板版本的 ai.blocks（模板预期组成）：片段推导的主信号——用户修正模板后按它重推片段（2026-12-03 定版交互） */
  templateBlocks?: string[]
}

export interface RecommendHit<T> {
  item: T
  score: number
  reason: string
}

export interface RecommendResult {
  brands: RecommendHit<CatalogBrand>[]
  templates: RecommendHit<{ brand: CatalogBrand; family: CatalogFamily; version: CatalogVersion }>[]
  fragments: RecommendHit<{ brand: CatalogBrand; family: CatalogFamily; version: CatalogVersion }>[]
  /**
   * 所选品牌下无任何模板/片段资产时（如只有 meta.yaml 的空自定义品牌），
   * 推荐回退为跨品牌扫描并置此字段，UI 据此提示「推荐来自全部品牌」。
   */
  fellBackToAllBrands?: string
}

function aiOf(meta: Record<string, unknown>): Record<string, unknown> {
  return (meta?.['ai'] as Record<string, unknown> | undefined) ?? {}
}

function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => String(x).toLowerCase()) : []
}

/**
 * 线索→候选语义计分（2026-12-03 定版：tag 子串反向命中）。
 * 此前为「hints 集合 ∩ tags 集合」精确匹配——但向导喂的线索是整段 Excel 文本/完整文件名（自由文本），
 * 与受控词表逐字相等的概率≈0，导致推荐恒空（用户实锤「下一步是空的」）。
 * 中文无分词，唯一可行口径是反向：候选标签是否作为子串出现在线索池中。
 * 标签 trim 后 <2 字符不参与，防单字误命中；命中即 +1 并列 reason。
 */
function scoreSemantic(hints: string[], tags: string[]): { score: number; reason: string } {
  const pool = hints.join('\n').toLowerCase()
  const hit = tags.filter((t) => {
    const tag = t.toLowerCase().trim()
    return tag.length >= 2 && pool.includes(tag)
  })
  return { score: hit.length, reason: hit.length ? `语义命中：${hit.join('、')}` : '' }
}

/** 品牌推荐：直接命中（code/name/tags）+ 该品牌名下模板/片段资产的语义命中聚合。
 * 品牌名多为英文（elabscience/procell），中文 Excel 线索很难直接命中品牌名，
 * 但其资产（文献/banner 片段）命中可以聚合上来——这是 plans/15「品牌推导」的主要信号。 */
function recommendBrands(brands: CatalogBrand[], input: RecommendInput): RecommendHit<CatalogBrand>[] {
  const hints = [...(input.keywords ?? []), ...(input.blocks ?? [])]
  return brands.map((b) => {
    const tags = [b.code, b.name, ...strArray(b.meta['tags']), ...strArray(b.meta['description'] ? [b.meta['description'] as string] : [])]
    const direct = scoreSemantic(hints, tags)
    let famScore = 0
    const famReasons: string[] = []
    for (const fam of [...b.templates, ...b.fragments]) {
      for (const ver of fam.versions) {
        const ai = aiOf(ver.meta)
        const vTags = [
          fam.code, ...strArray(ai['blocks']), ...strArray(ai['scenes']),
          ...strArray(ai['keywords']), String(ai['intent'] ?? ''), String(ai['slot'] ?? ''),
        ].filter(Boolean)
        const r = scoreSemantic(hints, vTags)
        if (r.score > 0) { famScore += r.score; if (r.reason) famReasons.push(r.reason) }
      }
    }
    const chosen = input.brandCode === b.code
    const score = direct.score + famScore + (chosen ? 100 : 0)
    const reason = chosen ? '用户已选品牌' : [...new Set(famReasons)].join('；') || direct.reason
    return { item: b, score, reason }
  }).sort((a, b) => b.score - a.score).slice(0, 5)
}

interface FamilyHit {
  brand: CatalogBrand
  family: CatalogFamily
  version: CatalogVersion
}

function recommendFamilies(brands: CatalogBrand[], input: RecommendInput, kind: 'template' | 'fragment', brandCode?: string): RecommendHit<FamilyHit>[] {
  const hints = [...(input.blocks ?? []), ...(input.keywords ?? [])]
  // 片段推导主信号 = 已选模板的预期组成（ai.blocks），权重 ×2 高于输入线索
  const tmplBlocks = kind === 'fragment' ? (input.templateBlocks ?? []) : []
  const hits: RecommendHit<FamilyHit>[] = []
  for (const brand of brands) {
    if (brandCode && brand.code !== brandCode) continue
    const families = kind === 'template' ? brand.templates : brand.fragments
    for (const fam of families) {
      for (const ver of fam.versions) {
        const ai = aiOf(ver.meta)
        const tags = [
          fam.code, ...strArray(ai['blocks']), ...strArray(ai['scenes']),
          ...strArray(ai['keywords']), String(ai['intent'] ?? ''), String(ai['slot'] ?? ''),
        ].filter(Boolean)
        const base = scoreSemantic(hints, tags)
        const tmpl = tmplBlocks.length ? scoreSemantic(tmplBlocks, tags) : { score: 0, reason: '' }
        const score = base.score + tmpl.score * 2
        if (score === 0) continue
        // orderHint 作为同分时的稳定次序（小值在前：header → body → footer）
        const order = typeof ai['orderHint'] === 'number' ? ai['orderHint'] : 50
        const reason = [
          tmpl.reason && `模板组成命中：${tmpl.reason}`,
          base.reason,
        ].filter(Boolean).join('；')
        hits.push({ item: { brand, family: fam, version: ver }, score: score * 10 - order / 100, reason })
      }
    }
  }
  // 品牌内低置信候选补尾（2026-12-03 用户反馈「推荐的片段有遗漏、要有入口手动补选」）：
  // 语义/模板命中的排前，所选品牌内未命中的片段排后并标低置信——页头/页尾等零命中资产也有卡片可点选；
  // 只补卡片不自动选中（选中由向导 autoSelect 按模板组成决定），总量仍受上限约束。
  if (brandCode) {
    const brand = brands.find((b) => b.code === brandCode)
    const families = brand ? (kind === 'template' ? brand.templates : brand.fragments) : []
    for (const fam of families) {
      for (const ver of fam.versions) {
        if (hits.some((h) => h.item.version.path === ver.path)) continue
        hits.push({ item: { brand: brand!, family: fam, version: ver }, score: 0, reason: '低置信：语义未命中，品牌内候选（可手动补选）' })
      }
    }
  }
  // 片段候选放宽到 12（用户反馈「不知道怎么添加片段」：页头/页尾漏推时要在卡片列表里手动补选）
  return hits.sort((a, b) => b.score - a.score).slice(0, kind === 'fragment' ? 12 : 6)
}

/** 所选品牌下是否有任何模板/片段版本（空自定义品牌只有 meta.yaml，没有任何族） */
function brandHasAssets(brand: CatalogBrand): boolean {
  return brand.templates.some((f) => f.versions.length) || brand.fragments.some((f) => f.versions.length)
}

/**
 * 三层推荐入口。只消费 catalog 候选，不生成任何新族/版本；
 * 缺失项判定由 import-skeleton 负责（本函数返回空候选即代表需要新建建议）。
 * 所选品牌下无资产时跨品牌回退（用户实锤：默认选中只有 meta.yaml 的 demo 品牌 → 第二步恒空）。
 */
export function recommendFromCatalog(catalog: { brands: CatalogBrand[] }, input: RecommendInput): RecommendResult {
  const chosen = catalog.brands.find((b) => b.code === input.brandCode)
  // 默认品牌兜底：所选 code 不存在或无资产时，改扫「第一个有资产的品牌」及全部候选
  const effectiveBrand = chosen && brandHasAssets(chosen) ? input.brandCode : undefined
  const fellBack = effectiveBrand !== input.brandCode && !!input.brandCode
  return {
    brands: recommendBrands(catalog.brands, input),
    templates: recommendFamilies(catalog.brands, input, 'template', effectiveBrand),
    fragments: recommendFamilies(catalog.brands, input, 'fragment', effectiveBrand),
    ...(fellBack ? { fellBackToAllBrands: chosen?.name ?? input.brandCode } : {}),
  }
}
