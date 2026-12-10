import { describe, expect, it } from 'vitest'
import { extOf, MIME_BY_EXT, mimeOf, mimeOfOrNull, mimeWithCharset, rasterImageMimeOfOrNull } from './mime'

describe('shared/mime 扩展名唯一口径', () => {
  it('extOf：小写含点；无扩展名/点开头整段不算后缀', () => {
    expect(extOf('a.PNG')).toBe('.png')
    expect(extOf('a.tar.gz')).toBe('.gz')
    expect(extOf('noext')).toBe('')
    expect(extOf('.gitignore')).toBe('')
  })

  it('mimeOf：跨端统一表 + octet-stream 兜底', () => {
    expect(mimeOf('x.jpg')).toBe('image/jpeg')
    expect(mimeOf('x.MP4')).toBe('video/mp4')
    expect(mimeOf('style.css')).toBe('text/css')
    expect(mimeOf('app.wasm')).toBe('application/wasm')
    expect(mimeOf('x.unknownext')).toBe('application/octet-stream')
    expect(mimeOf('noext')).toBe('application/octet-stream')
  })

  it('mimeOfOrNull：未知扩展名返回 null（edm 只放行已知格式）', () => {
    expect(mimeOfOrNull('xl/media/i1.png')).toBe('image/png')
    expect(mimeOfOrNull('xl/media/i1.emf')).toBeNull()
  })

  it('rasterImageMimeOfOrNull：只放行位图六种，还原 badge/edm 收口前语义', () => {
    for (const e of ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp']) {
      expect(rasterImageMimeOfOrNull(`x.${e}`), e).toBeTruthy()
    }
    // 大表里能取到值但非位图：一律 null（防止统一表放宽语义后 html/zip 等混入图片场景）
    for (const e of ['html', 'svg', 'avif', 'ico', 'zip', 'mp4', 'json']) {
      expect(rasterImageMimeOfOrNull(`x.${e}`), e).toBeNull()
    }
    expect(rasterImageMimeOfOrNull('xl/media/i1.emf')).toBeNull()
    expect(rasterImageMimeOfOrNull('noext')).toBeNull()
  })

  it('mimeWithCharset：text/* 与 json 追加 charset，其余原样（与原 share-core 表逐值一致）', () => {
    expect(mimeWithCharset('a.html')).toBe('text/html; charset=utf-8')
    expect(mimeWithCharset('a.css')).toBe('text/css; charset=utf-8')
    expect(mimeWithCharset('a.js')).toBe('text/javascript; charset=utf-8')
    expect(mimeWithCharset('a.json')).toBe('application/json; charset=utf-8')
    expect(mimeWithCharset('a.md')).toBe('text/markdown; charset=utf-8')
    expect(mimeWithCharset('a.png')).toBe('image/png')
    expect(mimeWithCharset('a.svg')).toBe('image/svg+xml')
    expect(mimeWithCharset('a.mp4')).toBe('video/mp4')
  })

  it('localres 白名单扩展名全部能在共享表取到值', () => {
    const RES_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.avif', '.mp4', '.m4v', '.webm', '.ogv', '.mp3', '.wav', '.ogg', '.oga', '.m4a', '.flac', '.aac']
    for (const e of RES_EXTS) expect(MIME_BY_EXT[e], e).toBeTruthy()
  })
})
