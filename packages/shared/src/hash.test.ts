import { describe, expect, it } from 'vitest'
import { CONTENT_HASH_LEN, contentAddressName, sha256Checksum, splitNameExt } from './hash'

const HASH = 'A'.repeat(64)
const L = HASH.toLowerCase()

describe('splitNameExt', () => {
  it('常规文件拆主名与后缀', () => {
    expect(splitNameExt('photo.v2.jpg')).toEqual({ base: 'photo.v2', ext: '.jpg' })
  })
  it('点开头文件：仅单个点靠前时整段为主名', () => {
    expect(splitNameExt('.gitignore')).toEqual({ base: '.gitignore', ext: '' })
  })
  it('点开头带二级后缀：按最后一个点拆（与 path.extname 一致）', () => {
    expect(splitNameExt('.env.local')).toEqual({ base: '.env', ext: '.local' })
  })
  it('无后缀文件', () => {
    expect(splitNameExt('README')).toEqual({ base: 'README', ext: '' })
  })
})

describe('contentAddressName', () => {
  it('默认 32 位 hash，大小写归一由调用方 digest 保证', () => {
    expect(contentAddressName('banner.png', L)).toBe(`banner-${L.slice(0, 32)}.png`)
    expect(CONTENT_HASH_LEN).toBe(32)
  })

  it('hashLen 传全量 64 位用于撞名升级', () => {
    expect(contentAddressName('banner.png', L, { hashLen: 64 })).toBe(`banner-${L}.png`)
  })

  it('dotfile=keep（B 类上传）：点开头文件保持原名', () => {
    expect(contentAddressName('.gitignore', L)).toBe('.gitignore')
    expect(contentAddressName('.env.local', L, { hashLen: 64 })).toBe('.env.local')
  })

  it('dotfile=hash（重命名主动操作）：点开头文件照插', () => {
    expect(contentAddressName('.gitignore', L, { dotfile: 'hash' })).toBe(`.gitignore-${L.slice(0, 32)}`)
    expect(contentAddressName('.env.local', L, { dotfile: 'hash' })).toBe(`.env-${L.slice(0, 32)}.local`)
  })

  it('空 hash 回退原名', () => {
    expect(contentAddressName('banner.png', '')).toBe('banner.png')
  })

  it('无后缀文件直接拼在主名后', () => {
    expect(contentAddressName('README', L)).toBe(`README-${L.slice(0, 32)}`)
  })
})

describe('sha256Checksum', () => {
  it('统一 sha256: 前缀并归一小写', () => {
    expect(sha256Checksum('ABC123')).toBe('sha256:abc123')
  })
  it('空值返回仅前缀，不抛错', () => {
    expect(sha256Checksum('')).toBe('sha256:')
  })
})
