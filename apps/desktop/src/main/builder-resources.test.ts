import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const here = dirname(fileURLToPath(import.meta.url))
// src/main → apps/desktop（上溯两级）
const builderConfig = join(here, '..', '..', 'electron-builder.cjs')

type Resource = { from: string; to: string }

describe('打包配置：koffi 原生模块随包分发', () => {
  it('extraResources 同时包含 koffi 主包与 platform-arch 对应的 @koromix native 包', () => {
    const config = require(builderConfig) as { extraResources: Resource[] }
    const koffi = config.extraResources.find((r) => r.to === 'koffi')
    expect(koffi?.from, 'koffi 主包未进 extraResources').toBe('node_modules/koffi')

    const pkg = `koffi-${process.platform}-${process.arch}`
    const native = config.extraResources.find((r) => r.to.endsWith(`/@koromix/${pkg}`))
    expect(native, `缺少 ${pkg} native 包：koffi 运行时将报 Cannot find the native Koffi module`).toBeDefined()
    expect(native!.from).toMatch(/@koromix[\\/]koffi-/)
    expect(existsSync(native!.from), `native 包路径不存在：${native!.from}`).toBe(true)
  })
})
