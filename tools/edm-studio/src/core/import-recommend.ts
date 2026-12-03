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
}

function aiOf(meta: Record<string, unknown>): Record<string, unknown> {
  return (meta?.['ai'] as Record<string, unknown> | undefined) ?? {}
}

function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => String(x).toLowerCase()) : []
}

/** 线索与候选语义标签的交集计分（每个命中 +1，并给 reason） */
function scoreSemantic(hints: string[], tags: string[]): { score: number; reason: string } {
  const h = new Set(hints.map((x) => x.toLowerCase()))
  const hit = tags.filter((t) => h.has(t.toLowerCase()))
  return { score: hit.length, reason: hit.length ? `语义命中：${hit.join('、')}` : '' }
}

/** 品牌推荐：按 code/name/tags 与关键词匹配；用户已选品牌置顶 */
function recommendBrands(brands: CatalogBrand[], input: RecommendInput): RecommendHit<CatalogBrand>[] {
  const hints = [...(input.keywords ?? []), ...(input.blocks ?? [])]
  return brands.map((b) => {
    const tags = [b.code, b.name, ...strArray(b.meta['tags']), ...strArray(b.meta['description'] ? [b.meta['description'] as string] : [])]
    const { score, reason } = scoreSemantic(hints, tags)
    const chosen = input.brandCode === b.code
    return { item: b, score: score + (chosen ? 100 : 0), reason: chosen ? '用户已选品牌' : reason }
  }).sort((a, b) => b.score - a.score).slice(0, 5)
}

interface FamilyHit {
  brand: CatalogBrand
  family: CatalogFamily
  version: CatalogVersion
}

function recommendFamilies(brands: CatalogBrand[], input: RecommendInput, kind: 'template' | 'fragment'): RecommendHit<FamilyHit>[] {
  const hints = [...(input.blocks ?? []), ...(input.keywords ?? [])]
  const hits: RecommendHit<FamilyHit>[] = []
  for (const brand of brands) {
    if (input.brandCode && brand.code !== input.brandCode) continue
    const families = kind === 'template' ? brand.templates : brand.fragments
    for (const fam of families) {
      for (const ver of fam.versions) {
        const ai = aiOf(ver.meta)
        const tags = [
          fam.code, ...strArray(ai['blocks']), ...strArray(ai['scenes']),
          ...strArray(ai['keywords']), String(ai['intent'] ?? ''), String(ai['slot'] ?? ''),
        ].filter(Boolean)
        const { score, reason } = scoreSemantic(hints, tags)
        if (score === 0) continue
        // orderHint 作为同分时的稳定次序（小值在前：header → body → footer）
        const order = typeof ai['orderHint'] === 'number' ? ai['orderHint'] : 50
        hits.push({ item: { brand, family: fam, version: ver }, score: score * 10 - order / 100, reason })
      }
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 6)
}

/**
 * 三层推荐入口。只消费 catalog 候选，不生成任何新族/版本；
 * 缺失项判定由 import-skeleton 负责（本函数返回空候选即代表需要新建建议）。
 */
export function recommendFromCatalog(catalog: { brands: CatalogBrand[] }, input: RecommendInput): RecommendResult {
  return {
    brands: recommendBrands(catalog.brands, input),
    templates: recommendFamilies(catalog.brands, input, 'template'),
    fragments: recommendFamilies(catalog.brands, input, 'fragment'),
  }
}
