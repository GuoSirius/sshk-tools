import { webcrypto } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { contentName, ensureContentName, fingerprintKey, hashFile, isNameCollision, resolveUploadName } from './upload-dedupe'

const subtle = webcrypto.subtle as unknown as SubtleCrypto
const blob = (s: string): Blob => new Blob([s])

describe('fingerprintKey', () => {
  const base = { scope: 'cloud-1|bucket-a|img/', name: 'a.png', size: 123, hash: 'abc123' }

  it('相同维度得到相同 key', () => {
    expect(fingerprintKey(base)).toBe(fingerprintKey({ ...base }))
  })

  it('hash 相同但文件名不同，视为不同文件（同内容复制多份改名，都允许上传）', () => {
    expect(fingerprintKey(base)).not.toBe(fingerprintKey({ ...base, name: 'renamed.png' }))
  })

  it('源文件名带后缀不同即视为不同（a.png / a.jpg 不去重）', () => {
    expect(fingerprintKey(base)).not.toBe(fingerprintKey({ ...base, name: 'a.jpg' }))
  })

  it('目标位置不同则 key 不同（同名同内容传到不同目录允许各传一份）', () => {
    expect(fingerprintKey(base)).not.toBe(fingerprintKey({ ...base, scope: 'cloud-1|bucket-a|other/' }))
    expect(fingerprintKey(base)).not.toBe(fingerprintKey({ ...base, scope: 'cloud-2|bucket-a|img/' }))
  })

  it('hash 不同则 key 不同（内容不同）', () => {
    expect(fingerprintKey(base)).not.toBe(fingerprintKey({ ...base, hash: 'xyz999' }))
  })

  it('无 hash 时降级为文件名+大小+位置', () => {
    const noHash = { ...base, hash: '' }
    expect(fingerprintKey(noHash)).toBe(fingerprintKey({ ...noHash }))
    expect(fingerprintKey(noHash)).not.toBe(fingerprintKey({ ...noHash, name: 'b.png' }))
    expect(fingerprintKey(noHash)).not.toBe(fingerprintKey({ ...noHash, size: 456 }))
    // 降级路径下 hash 不参与（两张不同 hash 但无可用的 hash 时仍靠 name+size）
    expect(fingerprintKey(noHash)).toBe(fingerprintKey({ ...noHash, hash: '' }))
  })

  it('有 hash 与无 hash 的路径不会碰撞', () => {
    expect(fingerprintKey(base)).not.toBe(fingerprintKey({ ...base, hash: '' }))
  })

  it('降级路径下文件名含分隔符/竖线也不碰撞', () => {
    const noHash = { ...base, hash: '' }
    const a = fingerprintKey({ ...noHash, name: 'x|y.png' })
    const b = fingerprintKey({ ...noHash, name: 'x' })
    const c = fingerprintKey({ ...noHash, name: 'y.png' })
    expect(a).not.toBe(b)
    expect(a).not.toBe(c)
  })
})

describe('contentName', () => {
  const hash = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'
  const full = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90'

  it('普通文件名：原名-hash前32位.后缀', () => {
    expect(contentName('banner.webp', hash)).toBe('banner-a1b2c3d4e5f60718293a4b5c6d7e8f90.webp')
  })

  it('撞名升级：hashLen 传全量长度得 64 位名', () => {
    expect(contentName('banner.webp', full, full.length)).toBe(`banner-${full}.webp`)
  })

  it('多级路径只改最后一段文件名', () => {
    expect(contentName('img/2024/banner.png', hash)).toBe('img/2024/banner-a1b2c3d4e5f60718293a4b5c6d7e8f90.png')
  })

  it('同名不同内容得到不同存储名（并存不覆盖）', () => {
    const other = 'ffeeddccbbaa99887766554433221100'
    const a = contentName('banner.png', hash)
    const b = contentName('banner.png', other)
    expect(a).not.toBe(b)
  })

  it('同名同内容得到相同存储名（幂等）', () => {
    expect(contentName('banner.png', hash)).toBe(contentName('banner.png', hash))
  })

  it('无后缀、多点文件名正常处理', () => {
    expect(contentName('README', hash)).toBe('README-a1b2c3d4e5f60718293a4b5c6d7e8f90')
    expect(contentName('photo.v2.final.png', hash)).toBe('photo.v2.final-a1b2c3d4e5f60718293a4b5c6d7e8f90.png')
  })

  it('点开头文件保持原名，不破坏工具识别（.gitignore/.env/.env.local）', () => {
    expect(contentName('.gitignore', hash)).toBe('.gitignore')
    expect(contentName('.env', hash)).toBe('.env')
    expect(contentName('.env.local', hash)).toBe('.env.local')
    // 带扩展名的点文件也保持原名（避免 .gitignore.png 这类被改名后识别失效）
    expect(contentName('.hidden.png', hash)).toBe('.hidden.png')
  })

  it('hash 不可用时退回原名', () => {
    expect(contentName('banner.png', '')).toBe('banner.png')
  })
})

describe('ensureContentName（B 类统一兜底改名）', () => {
  const asFile = (name: string, content = 'hello'): File => new File([content], name)

  it('原始文件名 → 内容寻址名 xxx-<hash32>.ext', async () => {
    expect(await ensureContentName(asFile('banner.png'), subtle)).toMatch(/^banner-[0-9a-f]{32}\.png$/)
    expect(await ensureContentName(asFile('README'), subtle)).toMatch(/^README-[0-9a-f]{32}$/)
  })

  it('已是 hash 名（32/64 位）且内容自证通过的原样透传，不二次改名', async () => {
    const f = asFile('banner.png')
    const real = await hashFile(f, subtle)
    expect(await ensureContentName(new File(['hello'], contentName('banner.png', real)), subtle)).toBe(contentName('banner.png', real))
    // 撞名升级产物（全量 64 hex）同样透传
    expect(await ensureContentName(new File(['hello'], contentName('banner.png', real, real.length)), subtle)).toBe(contentName('banner.png', real, real.length))
  })

  it('存量 8 位 hash 名内容自证通过仍透传（旧文件判重兼容）', async () => {
    const f = asFile('banner.png')
    const legacy = `banner-${(await hashFile(f, subtle)).slice(0, 8)}.png`
    expect(await ensureContentName(new File(['hello'], legacy), subtle)).toBe(legacy)
  })

  it('形似 hash 名但内容自证不过 → 正常改名（a-1234567a.txt 只是碰巧撞格式）', async () => {
    const out = await ensureContentName(asFile('a-1234567a.txt'), subtle)
    const real = await hashFile(asFile('a-1234567a.txt'), subtle)
    expect(out).toBe(`a-1234567a-${real.slice(0, 32)}.txt`)
    expect(out).not.toBe('a-1234567a.txt')
  })

  it('同名不同内容的两个撞名文件，自证后得到不同存储名，不互相覆盖', async () => {
    const a = await ensureContentName(asFile('a-1234567a.txt', 'content-one'), subtle)
    const b = await ensureContentName(asFile('a-1234567a.txt', 'content-two'), subtle)
    expect(a).not.toBe(b)
  })

  it('点开头文件保持原名（工具识别依赖完整文件名）', async () => {
    expect(await ensureContentName(asFile('.gitignore'), subtle)).toBe('.gitignore')
  })

  it('同内容同名恒得同一存储名，与源/桶/目录无关（判重仍由 scope 单独承担）', async () => {
    const a = await ensureContentName(asFile('banner.png'), subtle)
    const b = await ensureContentName(asFile('banner.png'), subtle)
    expect(a).toBe(b)
  })

  it('hash 不可用时退回原名，不阻断上传', async () => {
    expect(await ensureContentName(asFile('banner.png'), null)).toBe('banner.png')
  })
})

describe('resolveUploadName', () => {
  const hash = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'

  it('naming=hash（默认）：内容寻址名，同名不同内容并存', () => {
    expect(resolveUploadName('banner.png', hash)).toBe('banner-a1b2c3d4e5f60718293a4b5c6d7e8f90.png')
    expect(resolveUploadName('banner.png', hash, 'hash')).toBe('banner-a1b2c3d4e5f60718293a4b5c6d7e8f90.png')
  })

  it('naming=original + conflict=hash：同名不同内容仍追加 -hash32，不覆盖', () => {
    expect(resolveUploadName('报告.pdf', hash, 'original', 'hash')).toBe('报告-a1b2c3d4e5f60718293a4b5c6d7e8f90.pdf')
  })

  it('naming=original + conflict=overwrite：保留原文件名', () => {
    expect(resolveUploadName('报告.pdf', hash, 'original', 'overwrite')).toBe('报告.pdf')
  })

  it('naming=hash 时 conflict 不生效（hash 名天然不冲突）', () => {
    expect(resolveUploadName('banner.png', hash, 'hash', 'overwrite')).toBe('banner-a1b2c3d4e5f60718293a4b5c6d7e8f90.png')
  })
})

describe('isNameCollision（探测命中后的撞名裁决）', () => {
  it('size 可比对且不一致 = 撞名，须升级全量名', () => {
    expect(isNameCollision(123, 456)).toBe(true)
  })

  it('size 一致或不可比对（缺省/0）信任 32 位前缀，不升级', () => {
    expect(isNameCollision(123, 123)).toBe(false)
    expect(isNameCollision(undefined, 123)).toBe(false)
    expect(isNameCollision(0, 123)).toBe(false)
  })
})

describe('hashFile', () => {
  it('相同内容得到相同 SHA-256', async () => {
    const h1 = await hashFile(blob('same-content'), subtle)
    const h2 = await hashFile(blob('same-content'), subtle)
    expect(h1).toBe(h2)
    expect(h1).toMatch(/^[0-9a-f]{64}$/)
  })

  it('不同内容 hash 不同', async () => {
    const h1 = await hashFile(blob('content-a'), subtle)
    const h2 = await hashFile(blob('content-b'), subtle)
    expect(h1).not.toBe(h2)
  })

  it('Web Crypto 不可用时降级返回空串，不抛错', async () => {
    await expect(hashFile(blob('x'), null)).resolves.toBe('')
  })
})
