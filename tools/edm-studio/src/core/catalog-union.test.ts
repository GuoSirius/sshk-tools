import { describe, expect, it } from 'vitest'
import type { BrandNode, EdmModel, FragmentFamilyNode, TemplateFamilyNode } from './edm-types.js'
import { brandId, unionEdmCatalog } from './catalog-union.js'

function version(dir: string, name = dir) {
  return {
    dir, path: `/root/brand/fragment/fam/${dir}`, meta: { code: dir, name, version: 1 },
    source: 'fragment.njk', sourcePath: `/root/brand/fragment/fam/${dir}/fragment.njk`,
    sample: null, css: [],
  }
}

function family(code: string, versionDirs: string[]): FragmentFamilyNode {
  return {
    code, path: `/root/brand/fragment/${code}`,
    meta: { code, name: code }, css: [],
    versions: versionDirs.map((d) => version(d)),
  }
}

function brand(code: string, fragments: FragmentFamilyNode[], templates: TemplateFamilyNode[] = []): BrandNode {
  return {
    code, path: `/root/${code}`, meta: { code, name: code },
    css: [], fragmentCss: [], templateCss: [], fragmentMeta: null, templateMeta: null,
    fragments, templates,
  }
}

function model(brands: BrandNode[]): EdmModel {
  return { root: '/root', topCss: [], brands }
}

describe('unionEdmCatalog（plans/15 §三 system+custom 并集）', () => {
  it('品牌按 code 去重，ID 统一 brd_<code>，origins 标记来源', () => {
    const cat = unionEdmCatalog(
      model([brand('elabscience', [family('banner', ['default'])])]),
      model([brand('custombrand', [family('banner', ['default'])])]),
    )
    expect(cat.brands.map((b) => b.code)).toEqual(['custombrand', 'elabscience'])
    expect(cat.brands.find((b) => b.code === 'elabscience')?.id).toBe(brandId('elabscience'))
    expect(cat.brands.find((b) => b.code === 'elabscience')?.origins).toEqual(['system'])
    expect(cat.brands.find((b) => b.code === 'custombrand')?.editable).toBe(true)
  })

  it('同品牌同族同版本：自定义优先覆盖，系统版本保留，origins 含两边', () => {
    const sys = model([brand('elabscience', [family('banner', ['default', 'v1'])])])
    const cus = model([brand('elabscience', [family('banner', ['default', 'v2'])])])
    const cat = unionEdmCatalog(sys, cus)
    const b = cat.brands[0]!
    expect(b.origins).toEqual(['system', 'custom'])
    expect(b.editable).toBe(true)
    expect(b.fragments).toHaveLength(1)
    const fam = b.fragments[0]!
    expect(fam.versions.map((v) => v.dir).sort()).toEqual(['default', 'v1', 'v2'])
    expect(fam.versions.find((v) => v.dir === 'default')?.origin).toBe('custom')
    expect(fam.versions.find((v) => v.dir === 'v1')?.origin).toBe('system')
    expect(fam.origins).toEqual(['system', 'custom'])
    expect(fam.origin).toBe('custom')
  })

  it('自定义族元信息覆盖系统族，系统 origin 版本仍带 sourceRoot=system', () => {
    const sysFam = family('literature', ['default'])
    sysFam.meta.description = '系统描述'
    const cusFam = family('literature', ['default'])
    cusFam.meta.description = '自定义描述'
    const cat = unionEdmCatalog(
      model([brand('procell', [sysFam])]),
      model([brand('procell', [cusFam])]),
    )
    const fam = cat.brands[0]!.fragments[0]!
    expect(fam.meta.description).toBe('自定义描述')
    expect(fam.versions.find((v) => v.dir === 'default')?.sourceRoot).toBe('custom')
  })

  it('仅系统品牌不可编辑，模板族与片段族分别合并', () => {
    const sysTpl: TemplateFamilyNode = {
      code: 'standard', path: '/root/elabscience/template/standard',
      meta: { code: 'standard', name: '标准' }, css: [], versions: [version('default')],
    }
    const cat = unionEdmCatalog(model([brand('elabscience', [family('banner', ['default'])], [sysTpl])]), model([]))
    const b = cat.brands[0]!
    expect(b.editable).toBe(false)
    expect(b.templates.map((f) => f.code)).toEqual(['standard'])
    expect(b.fragments.map((f) => f.code)).toEqual(['banner'])
  })
})
