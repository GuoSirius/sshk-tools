import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { isThumbableImage, thumbCacheName, thumbCachePath } from './thumbnail-core'

describe('thumbnail-core 缩略图缓存纯逻辑', () => {
  it('可缩略图片：常见图片格式放行，svg / 非图片 / 大小写扩展名按规则判定', () => {
    expect(isThumbableImage('a.png')).toBe(true)
    expect(isThumbableImage('b.JPG')).toBe(true)
    expect(isThumbableImage('c.webp')).toBe(true)
    expect(isThumbableImage('d.svg')).toBe(false) // nativeImage 不渲染 svg
    expect(isThumbableImage('e.mp4')).toBe(false)
    expect(isThumbableImage('noext')).toBe(false)
  })

  it('缓存 key 稳定：同 profile+路径+mtime 恒等，任一变化即换 key（源文件改了不显示旧图）', () => {
    const a = thumbCacheName('local', '/a/b.png', 123)
    expect(thumbCacheName('local', '/a/b.png', 123)).toBe(a)
    expect(thumbCacheName('local', '/a/b.png', 456)).not.toBe(a)
    expect(thumbCacheName('cloud', '/a/b.png', 123)).not.toBe(a)
    expect(thumbCacheName('local', '/a/c.png', 123)).not.toBe(a)
    expect(a).toMatch(/^[0-9a-f]{32}\.jpg$/)
  })

  it('缓存路径落在指定目录内', () => {
    const dir = path.join('tmp', 'sshk-thumbs')
    expect(thumbCachePath(dir, 'local', '/a.png', 1)).toBe(path.join(dir, thumbCacheName('local', '/a.png', 1)))
  })
})
