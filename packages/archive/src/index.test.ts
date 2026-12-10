import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { unzipOf, zipToBytes, zipToFile } from './index'

describe('@sshk/archive zip 唯一口径', () => {
  it('zipToBytes/unzipOf 内存往返', () => {
    const bytes = zipToBytes({ 'a.txt': new TextEncoder().encode('hello'), 'sub/b.txt': new TextEncoder().encode('world') })
    const out = unzipOf(bytes)
    expect(new TextDecoder().decode(out['a.txt']!)).toBe('hello')
    expect(new TextDecoder().decode(out['sub/b.txt']!)).toBe('world')
  })

  it('zipToFile 落盘并自动建父目录，返回字节数', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sshk-archive-'))
    try {
      const out = join(dir, 'nested', 'out.zip')
      const size = zipToFile({ 'x.txt': new TextEncoder().encode('hi') }, out)
      expect(existsSync(out)).toBe(true)
      expect(size).toBe(readFileSync(out).byteLength)
      expect(unzipOf(new Uint8Array(readFileSync(out)))['x.txt']).toBeTruthy()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
