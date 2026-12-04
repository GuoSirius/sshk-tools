import { describe, expect, it } from 'vitest'
import { CUT_SCAN_MAX_DEPTH, cutDepthAllowed, cutFirstSubDir, cutRelDepth, deriveCutTarget, joinUploadDir } from './import-cut.js'

describe('切图扫描深度（本级 + 一级子目录）', () => {
  it('默认最大深度为 1', () => {
    expect(CUT_SCAN_MAX_DEPTH).toBe(1)
  })

  it('cutRelDepth：相对路径层级', () => {
    expect(cutRelDepth('a.png')).toBe(0)
    expect(cutRelDepth('sub/a.png')).toBe(1)
    expect(cutRelDepth('sub/x/b.png')).toBe(2)
    expect(cutRelDepth('')).toBe(0)
    expect(cutRelDepth('a/b/c/d.png')).toBe(3)
  })

  it('cutDepthAllowed：0/1 放行，2 及以上不扫', () => {
    expect(cutDepthAllowed(0)).toBe(true)
    expect(cutDepthAllowed(1)).toBe(true)
    expect(cutDepthAllowed(2)).toBe(false)
    expect(cutDepthAllowed(3)).toBe(false)
    expect(cutDepthAllowed(-1)).toBe(false)
    expect(cutDepthAllowed(1.5)).toBe(false)
  })

  it('cutDepthAllowed 支持自定义上限', () => {
    expect(cutDepthAllowed(2, 2)).toBe(true)
    expect(cutDepthAllowed(3, 2)).toBe(false)
    expect(cutDepthAllowed(0, 0)).toBe(true)
    expect(cutDepthAllowed(1, 0)).toBe(false)
  })
})

describe('切图一级子目录上传（2026-12-04 用户要求：子目录图片落到目标下同名子目录）', () => {
  it('cutFirstSubDir：只取第一级子目录', () => {
    expect(cutFirstSubDir('a.png')).toBe('')
    expect(cutFirstSubDir('sub/a.png')).toBe('sub')
    expect(cutFirstSubDir('sub/x/a.png')).toBe('sub') // 更深层级不扫，这里也只取一级
    expect(cutFirstSubDir('')).toBe('')
  })

  it('joinUploadDir cloud/remote：恒 /a/b 口径', () => {
    expect(joinUploadDir('', 'sub', 'cloud')).toBe('/sub')
    expect(joinUploadDir('/', 'sub', 'cloud')).toBe('/sub')
    expect(joinUploadDir('/edm/mail', 'banner', 'cloud')).toBe('/edm/mail/banner')
    expect(joinUploadDir('edm/mail/', 'banner', 'remote')).toBe('/edm/mail/banner')
    expect(joinUploadDir('/edm', 'a\\b', 'cloud')).toBe('/edm/a/b') // 反斜杠归一
  })

  it('joinUploadDir local：保留盘符/分隔符风格', () => {
    expect(joinUploadDir('D:\\edm\\mail', 'banner', 'local')).toBe('D:\\edm\\mail\\banner')
    expect(joinUploadDir('/home/edm', 'banner', 'local')).toBe('/home/edm/banner')
    expect(joinUploadDir('', 'banner', 'local')).toBe('banner')
    expect(joinUploadDir('D:\\edm\\', 'banner', 'local')).toBe('D:\\edm\\banner')
  })

  it('deriveCutTarget：本级图片原样，子目录图片改对应目录字段、bucket 保留', () => {
    expect(deriveCutTarget({ bucket: 'b', prefix: '/edm' }, '', 'cloud')).toEqual({ bucket: 'b', prefix: '/edm' })
    expect(deriveCutTarget({ bucket: 'b', prefix: '/edm' }, 'banner', 'cloud'))
      .toEqual({ bucket: 'b', prefix: '/edm/banner' })
    expect(deriveCutTarget({ remotePath: '/edm' }, 'banner', 'remote')).toEqual({ remotePath: '/edm/banner' })
    expect(deriveCutTarget({ localDir: 'D:\\edm' }, 'banner', 'local')).toEqual({ localDir: 'D:\\edm\\banner' })
  })
})
