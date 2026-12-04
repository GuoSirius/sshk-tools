/**
 * plans/15 v7 §9.3：sample.webp 路径规则单测（狼哥 2026-12-04 定稿口径）。
 * dev 全取版本目录；build·custom 取版本目录；build·system 优先 userData 镜像回退版本目录。
 */
import { describe, expect, it } from 'vitest'
import {
  sampleShotMirrorRel,
  sampleShotReadCandidates,
  sampleShotWriteTarget,
  versionSampleShotPath,
} from './sample-shot.js'

const sel = { brandCode: 'elabscience', kind: 'fragment', familyCode: 'literature', versionDir: 'default' }
const folded = { brandCode: 'procell', kind: 'fragment', familyCode: 'recommended-events', versionDir: '' }

describe('sample-shot 路径规则（v7 定稿）', () => {
  it('版本目录 sample.webp：普通版本带版本段，折叠族落在族目录', () => {
    expect(versionSampleShotPath('/sys', sel)).toBe('/sys/elabscience/fragment/literature/default/sample.webp')
    expect(versionSampleShotPath('/sys', folded)).toBe('/sys/procell/fragment/recommended-events/sample.webp')
  })

  it('userData 镜像相对路径：折叠族用族 code 兜底', () => {
    expect(sampleShotMirrorRel(sel)).toBe('elabscience/fragment/literature/default.webp')
    expect(sampleShotMirrorRel(folded)).toBe('procell/fragment/recommended-events/recommended-events.webp')
  })

  it('读取候选：dev 全取版本目录（system/custom 一致）', () => {
    const dev = { source: 'system' as const, isDev: true, systemRoot: '/sys', customRoot: '/cus', samplesRoot: '/ud/samples', sel }
    expect(sampleShotReadCandidates(dev)).toEqual(['/sys/elabscience/fragment/literature/default/sample.webp'])
    expect(sampleShotReadCandidates({ ...dev, source: 'custom' as const })).toEqual(['/cus/elabscience/fragment/literature/default/sample.webp'])
  })

  it('读取候选：build·custom 取版本目录；build·system 优先 userData 镜像回退版本目录', () => {
    const build = { source: 'system' as const, isDev: false, systemRoot: '/sys', customRoot: '/cus', samplesRoot: '/ud/samples', sel }
    expect(sampleShotReadCandidates(build)).toEqual([
      '/ud/samples/elabscience/fragment/literature/default.webp',
      '/sys/elabscience/fragment/literature/default/sample.webp',
    ])
    expect(sampleShotReadCandidates({ ...build, source: 'custom' as const })).toEqual([
      '/cus/elabscience/fragment/literature/default/sample.webp',
    ])
  })

  it('写入目标：custom / dev·system 落版本目录，build·system 落 userData 镜像', () => {
    const base = { systemRoot: '/sys', customRoot: '/cus', samplesRoot: '/ud/samples', sel }
    expect(sampleShotWriteTarget({ ...base, source: 'custom', isDev: false })).toEqual({
      abs: '/cus/elabscience/fragment/literature/default/sample.webp', inUserData: false,
    })
    expect(sampleShotWriteTarget({ ...base, source: 'system', isDev: true })).toEqual({
      abs: '/sys/elabscience/fragment/literature/default/sample.webp', inUserData: false,
    })
    expect(sampleShotWriteTarget({ ...base, source: 'system', isDev: false })).toEqual({
      abs: '/ud/samples/elabscience/fragment/literature/default.webp', inUserData: true,
    })
  })
})
