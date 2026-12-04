/**
 * plans/15 §9.1（v7 定稿）：三层推荐降级为「候选排序参考」——
 * 选片真相源已改 sample.webp 视觉比对（P2），本模块**不再自动选中任何片段**（宁缺毋滥）。
 * 排序信号 = 族 code + 族/版本 meta tags + 输入线索（效果图文件名、Excel 表头）子串反向命中；
 * meta `ai:` 段已随 v7 删除，片段插槽归属读版本顶层 `slot`/`order`。
 */
import type { CatalogBrand, CatalogFamily, CatalogVersion } from './catalog-union.js'

export interface RecommendInput {
  /** 用户已选品牌 code（空 = 全部候选） */
  brandCode?: string
  /** 效果图文件名等自由文本线索 */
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
  /**
   * 所选品牌下无任何模板/片段资产时（如只有 meta.yaml 的空自定义品牌），
   * 推荐回退为跨品牌扫描并置此字段，UI 据此提示「推荐来自全部品牌」。
   */
  fellBackToAllBrands?: string
}

function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => String(x).toLowerCase()) : []
}

/**
 * 线索→候选语义计分（tag 子串反向命中，2026-12-03 定版口径不变）：
 * 向导喂的线索是整段 Excel 文本/完整文件名（自由文本），与受控词表逐字相等概率≈0，
 * 唯一可行口径是反向：候选标签是否作为子串出现在线索池中。
 * 标签 trim 后 <2 字符不参与，防单字误命中。
 */
function scoreSemantic(hints: string[], tags: string[]): { score: number; reason: string } {
  const pool = hints.join('\n').toLowerCase()
  const hit = tags.filter((t) => {
    const tag = t.toLowerCase().trim()
    return tag.length >= 2 && pool.includes(tag)
  })
  return { score: hit.length, reason: hit.length ? `语义命中：${hit.join('、')}` : '' }
}

/** 版本排序权重（顶层 order，缺省 100；小值在前：header → body → footer） */
function orderOf(meta: Record<string, unknown>): number {
  const o = meta['order']
  return typeof o === 'number' ? o : 100
}

/** 品牌推荐：直接命中（code/name/tags/description）+ 该品牌名下族 code/tags 语义命中聚合。 */
function recommendBrands(brands: CatalogBrand[], input: RecommendInput): RecommendHit<CatalogBrand>[] {
  const hints = [...(input.keywords ?? []), ...(input.blocks ?? [])]
  return brands.map((b) => {
    const tags = [b.code, b.name, ...strArray(b.meta['tags']), ...strArray(b.meta['description'] ? [b.meta['description'] as string] : [])]
    const direct = scoreSemantic(hints, tags)
    let famScore = 0
    const famReasons: string[] = []
    for (const fam of [...b.templates, ...b.fragments]) {
      const vTags = [fam.code, ...strArray(fam.meta['tags'])].filter(Boolean)
      const r = scoreSemantic(hints, vTags)
      if (r.score > 0) { famScore += r.score; if (r.reason) famReasons.push(r.reason) }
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
  const hits: RecommendHit<FamilyHit>[] = []
  for (const brand of brands) {
    if (brandCode && brand.code !== brandCode) continue
    const families = kind === 'template' ? brand.templates : brand.fragments
    for (const fam of families) {
      for (const ver of fam.versions) {
        const tags = [
          fam.code, ...strArray(fam.meta['tags']), ...strArray(ver.meta['tags']),
        ].filter(Boolean)
        const { score, reason } = scoreSemantic(hints, tags)
        if (score === 0) continue
        // 顶层 order 作为同分时的稳定次序（小值在前：header → body → footer）
        hits.push({ item: { brand, family: fam, version: ver }, score: score * 10 - orderOf(ver.meta) / 100, reason })
      }
    }
  }
  // 品牌内低置信候选补尾：语义命中的排前，未命中的排后标低置信——
  // 只补卡片排序参考，不自动选中（v7 定稿：选片由视觉比对/人工决定）。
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
  // 片段候选放宽到 12：页头/页尾漏推时要在卡片列表里手动补选
  return hits.sort((a, b) => b.score - a.score).slice(0, kind === 'fragment' ? 12 : 6)
}

/** 所选品牌下是否有任何模板/片段版本（空自定义品牌只有 meta.yaml，没有任何族） */
function brandHasAssets(brand: CatalogBrand): boolean {
  return brand.templates.some((f) => f.versions.length) || brand.fragments.some((f) => f.versions.length)
}

/**
 * 三层推荐入口（v7：仅排序参考）。只消费 catalog 候选，不生成任何新族/版本；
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
