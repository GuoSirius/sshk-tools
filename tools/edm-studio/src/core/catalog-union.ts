/**
 * plans/15 §三：EDM 目录并集（system + custom），供「文件导入 → 选择品牌/模板/片段」向导使用。
 * 文件是真相源（两边各自 loadEdmModel 解析），本模块只做合并与去重，不读 DB、不碰 main。
 *
 * 合并口径：
 * - 品牌按 code 去重，ID 统一 `brd_<code>`（与 edm-brand-identity 一致）；
 * - 自定义优先（同名同族版本以自定义为准），但系统来源不可被标成可编辑；
 * - 模板族/片段族按 code 合并，版本按 dir 合并；每个节点带 origin 供 UI 区分「系统 / 自定义」。
 */
import type { BrandNode, EdmModel, FragmentFamilyNode, TemplateFamilyNode, VersionNode } from './edm-types.js'
import {
  fragmentVersionEntityId,
  templateVersionEntityId,
  type EdmOrigin,
} from './entity-ids.js'

export type CatalogOrigin = EdmOrigin

export interface CatalogBrand {
  code: string
  id: string
  name: string
  meta: BrandNode['meta']
  origins: CatalogOrigin[]
  /** 自定义存在时允许编辑（系统 origin 不可编辑） */
  editable: boolean
  templates: CatalogFamily[]
  fragments: CatalogFamily[]
}

export interface CatalogVersion {
  dir: string
  path: string
  meta: Record<string, unknown>
  source: string
  sample: Record<string, unknown> | null
  origin: CatalogOrigin
  /** 该版本在哪个文件根（用于渲染/写入的 source 参数） */
  sourceRoot: CatalogOrigin
  /** plans/15：播种时写入 DB 的确定性实体 id（mail:save 的 templateVersionId/fragmentVersionId 用它） */
  entityId: string
  /** plans/15：实体类别，供向导构造 bindings 时区分模板/片段 */
  kind: 'template' | 'fragment'
}

export interface CatalogFamily {
  code: string
  path: string
  meta: Record<string, unknown>
  origin: CatalogOrigin
  origins: CatalogOrigin[]
  versions: CatalogVersion[]
}

export interface EdmCatalog {
  brands: CatalogBrand[]
}

/** 品牌 ID 统一口径（与 edm-brand-identity.ts 的 brd_<code> 一致） */
export function brandId(code: string): string {
  return `brd_${code}`
}

function pickOrigin(a: CatalogOrigin, b: CatalogOrigin): CatalogOrigin {
  return a === 'custom' || b === 'custom' ? 'custom' : 'system'
}

function uniqueOrigins(a: CatalogOrigin[], b: CatalogOrigin[]): CatalogOrigin[] {
  return [...new Set([...a, ...b])]
}

/** kind 决定 DB id 前缀（tplv_ / frgv_），brandCode/famCode 来自直接父节点 */
function versionOf<T>(
  v: VersionNode<T>,
  origin: CatalogOrigin,
  kind: CatalogVersion['kind'],
  brandCode: string,
  famCode: string,
): CatalogVersion {
  return {
    dir: v.dir,
    path: v.path,
    meta: v.meta as unknown as Record<string, unknown>,
    source: v.source,
    sample: v.sample,
    origin,
    sourceRoot: origin,
    entityId: kind === 'template'
      ? templateVersionEntityId(brandCode, famCode, v.dir, origin)
      : fragmentVersionEntityId(brandCode, famCode, v.dir, origin),
    kind,
  }
}

type Family = FragmentFamilyNode | TemplateFamilyNode

/** 把一批族（同一来源）并进目标 Map；同 code 的版本按 dir 合并，自定义优先覆盖 */
function mergeInto(
  target: Map<string, CatalogFamily>,
  families: Family[],
  origin: CatalogOrigin,
  kind: CatalogVersion['kind'],
  brandCode: string,
): void {
  for (const fam of families) {
    const cur = target.get(fam.code)
    const versions = fam.versions.map((v) => versionOf(v, origin, kind, brandCode, fam.code))
    if (!cur) {
      target.set(fam.code, {
        code: fam.code,
        path: fam.path,
        meta: fam.meta as unknown as Record<string, unknown>,
        origin,
        origins: [origin],
        versions,
      })
      continue
    }
    const byDir = new Map(cur.versions.map((v) => [v.dir, v]))
    for (const v of versions) {
      const prev = byDir.get(v.dir)
      if (!prev || v.origin === 'custom') byDir.set(v.dir, v) // 自定义优先
    }
    cur.versions = [...byDir.values()]
    cur.origins = uniqueOrigins(cur.origins, [origin])
    cur.origin = pickOrigin(cur.origin, origin)
    // 自定义族元信息覆盖系统族（用户可改的是自定义副本）
    if (origin === 'custom') {
      cur.meta = fam.meta as unknown as Record<string, unknown>
      cur.path = fam.path
    }
  }
}

function mergedFamilies(
  sys: Family[],
  cus: Family[],
  kind: CatalogVersion['kind'],
  brandCode: string,
): CatalogFamily[] {
  const map = new Map<string, CatalogFamily>()
  mergeInto(map, sys, 'system', kind, brandCode)
  mergeInto(map, cus, 'custom', kind, brandCode)
  return [...map.values()].sort((a, b) => a.code.localeCompare(b.code))
}

/**
 * 合并两个来源的 EdmModel。返回的品牌 id 恒为 brd_<code>，可用于向导选择器。
 * system 先落、custom 后覆盖，保证自定义优先；origins 同时记录两边来源供 UI 标「系统 / 自定义」。
 */
export function unionEdmCatalog(system: EdmModel, custom: EdmModel): EdmCatalog {
  const out = new Map<string, CatalogBrand>()
  const addBrand = (model: EdmModel, origin: CatalogOrigin) => {
    for (const b of model.brands) {
      const cur = out.get(b.code)
      if (!cur) {
        out.set(b.code, {
          code: b.code,
          id: brandId(b.code),
          name: b.meta.name || b.code,
          meta: b.meta,
          origins: [origin],
          editable: origin === 'custom',
          templates: mergedFamilies(b.templates, [], 'template', b.code),
          fragments: mergedFamilies(b.fragments, [], 'fragment', b.code),
        })
        continue
      }
      cur.origins = uniqueOrigins(cur.origins, [origin])
      cur.editable = cur.editable || origin === 'custom'
      if (origin === 'custom') { cur.meta = b.meta; cur.name = b.meta.name || b.code }
      // 同名族的版本继续合并（自定义优先）
      for (const [key, list] of [['templates', b.templates], ['fragments', b.fragments]] as const) {
        const kind: CatalogVersion['kind'] = key === 'templates' ? 'template' : 'fragment'
        cur[key] = mergedFamilies(
          cur[key] as unknown as Family[],
          list as unknown as Family[],
          kind,
          b.code,
        )
      }
    }
  }
  addBrand(system, 'system')
  addBrand(custom, 'custom')
  return { brands: [...out.values()].sort((a, b) => a.code.localeCompare(b.code)) }
}
