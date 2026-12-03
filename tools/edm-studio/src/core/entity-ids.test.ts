import { describe, expect, it } from 'vitest'
import {
  fragmentEntityId,
  fragmentVersionEntityId,
  templateEntityId,
  templateVersionEntityId,
  unifiedBrandId,
} from './entity-ids.js'

/**
 * plans/15 端到端修复：这些 id 必须与 main/edm-seed.ts 写入 DB 的确定性 id 完全一致。
 * 单一真相源收口在此模块，seed 和 catalog-union 都调用它，本测试锁死契约防漂移。
 */
describe('entity-ids（seed 与 catalog 共用的确定性 DB id）', () => {
  it('品牌统一 brd_<code>，与 origin 无关', () => {
    expect(unifiedBrandId('elabscience')).toBe('brd_elabscience')
    expect(unifiedBrandId('procell')).toBe('brd_procell')
  })

  it('system 族/版本用 sys 前缀', () => {
    expect(fragmentEntityId('elabscience', 'banner', 'system')).toBe('frg_sys_elabscience_banner')
    expect(fragmentVersionEntityId('elabscience', 'banner', 'default', 'system')).toBe('frgv_sys_elabscience_banner_default')
    expect(fragmentVersionEntityId('elabscience', 'banner', 'v2', 'system')).toBe('frgv_sys_elabscience_banner_v2')
    expect(templateEntityId('procell', 'standard', 'system')).toBe('tpl_sys_procell_standard')
    expect(templateVersionEntityId('procell', 'standard', 'default', 'system')).toBe('tplv_sys_procell_standard_default')
  })

  it('custom 族/版本用 cus_ 前缀', () => {
    expect(fragmentEntityId('elabscience', 'data-gallery', 'custom')).toBe('cus_frg_elabscience_data-gallery')
    expect(fragmentVersionEntityId('elabscience', 'data-gallery', '', 'custom')).toBe('cus_frgv_elabscience_data-gallery_default')
    expect(templateEntityId('brandx', 'landing', 'custom')).toBe('cus_tpl_brandx_landing')
    expect(templateVersionEntityId('brandx', 'landing', 'v1', 'custom')).toBe('cus_tplv_brandx_landing_v1')
  })

  it('空 dir 折叠为 default（与 seed 的 dir || default 一致）', () => {
    expect(fragmentVersionEntityId('b', 'f', '', 'system')).toBe(fragmentVersionEntityId('b', 'f', 'default', 'system'))
    expect(templateVersionEntityId('b', 'f', '', 'custom')).toBe(templateVersionEntityId('b', 'f', 'default', 'custom'))
  })
})
