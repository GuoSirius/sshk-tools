import { describe, expect, it } from 'vitest'
import { pickRenameHashName, planRenameHashName, type RenameHashPlan } from './hash-name-core'

const HASH = 'a'.repeat(64)
const P32 = HASH.slice(0, 32)

function plan(input: { inputName?: string; originalName?: string; fullHash?: string }): RenameHashPlan {
  return planRenameHashName({
    inputName: input.inputName ?? 'photo.jpg',
    originalName: input.originalName ?? 'photo.jpg',
    fullHash: input.fullHash ?? HASH,
  })
}

function pick(p: RenameHashPlan, existing: string[] = []) {
  return pickRenameHashName(p, (n) => existing.includes(n))
}

describe('planRenameHashName 候选名规划', () => {
  it('默认：原名 + hash32 + 原后缀', () => {
    const p = plan({})
    expect(p.name32).toBe(`photo-${P32}.jpg`)
    expect(p.name64).toBe(`photo-${HASH}.jpg`)
    expect(p.extChanged).toBe(false)
    expect(p.usedExt).toBe('.jpg')
    expect(p.originalExt).toBe('.jpg')
  })

  it('输入框没带后缀：沿用原文件后缀', () => {
    const p = plan({ inputName: 'holiday' })
    expect(p.name32).toBe(`holiday-${P32}.jpg`)
    expect(p.extChanged).toBe(false)
  })

  it('带了不同后缀：用输入的后缀并标记 extChanged', () => {
    const p = plan({ inputName: 'photo.png' })
    expect(p.name32).toBe(`photo-${P32}.png`)
    expect(p.extChanged).toBe(true)
    expect(p.usedExt).toBe('.png')
    expect(p.originalExt).toBe('.jpg')
  })

  it('后缀仅大小写不同：视为一致，不提示，保留输入大小写', () => {
    const p = plan({ inputName: 'photo.JPG' })
    expect(p.name32).toBe(`photo-${P32}.JPG`)
    expect(p.extChanged).toBe(false)
  })

  it('输入框为空：回退到原文件名', () => {
    expect(plan({ inputName: '   ' }).name32).toBe(`photo-${P32}.jpg`)
  })

  it('点开头文件也插 hash（与 B 类上传的例外刻意不同）', () => {
    expect(plan({ inputName: '.gitignore', originalName: '.gitignore' }).name32).toBe(`.gitignore-${P32}`)
    expect(plan({ inputName: '.env.local', originalName: '.env.local' }).name32).toBe(`.env-${P32}.local`)
  })

  it('已是本文件自证的 hash 名：幂等，不重复插一层', () => {
    const existing = `photo-${P32}.jpg`
    expect(plan({ inputName: existing }).name32).toBe(existing)
    expect(plan({ inputName: `photo-${HASH}.jpg` }).name32).toBe(`photo-${HASH}.jpg`)
  })

  it('形似 hash 名但内容不自证：正常再插一层', () => {
    const fakeHash = 'b'.repeat(32)
    expect(plan({ inputName: `photo-${fakeHash}.jpg` }).name32).toBe(`photo-${fakeHash}-${P32}.jpg`)
  })
})

describe('pickRenameHashName 冲突裁决', () => {
  it('无冲突：用 32 位名', () => {
    expect(pick(plan({})).name).toBe(`photo-${P32}.jpg`)
  })

  it('32 位撞名 → 升级全量 64 位', () => {
    const p = plan({})
    const r = pick(p, [p.name32])
    expect(r.name).toBe(`photo-${HASH}.jpg`)
    expect(r.conflict).toBe(false)
  })

  it('32/64 都撞名 → conflict，不自动填名', () => {
    const p = plan({})
    const r = pick(p, [p.name32, p.name64])
    expect(r.name).toBe('')
    expect(r.conflict).toBe(true)
  })

  it('候选命中原名：视为可用，不因「命中自己」误升级', () => {
    const hashed = `photo-${P32}.jpg`
    const p = plan({ inputName: hashed, originalName: hashed })
    expect(pick(p, [p.name32]).name).toBe(hashed)
  })

  it('后缀决策字段原样透传', () => {
    const r = pick(plan({ inputName: 'photo.png' }), [])
    expect(r.extChanged).toBe(true)
    expect(r.usedExt).toBe('.png')
  })
})
