import { describe, expect, it } from 'vitest'
import { DEFAULT_PROVIDER_SEEDS } from './modules/llm/presets-data'
import { migrateLegacyAgnesEndpoint, seedDefaultProviders } from './provider-seed'
import type { AppServices } from './services'

function fakeServices(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initial }
  const services = {
    config: {
      get: (key: string) => data[key],
      set: (key: string, value: unknown) => { data[key] = value },
    },
  } as unknown as AppServices
  return { services, data }
}

const legacy = { _id: 'prv_agnesai', name: 'Agnes AI', kind: 'remote', baseURL: 'https://apihub.agnes-ai.com/v1', model: 'agnes-3.0-flash', enabled: true }

describe('Agnes 端点存量迁移（台账#252）', () => {
  it('仅替换仍指向旧端点的地址，保留其余字段与用户自定义端点', () => {
    const { services, data } = fakeServices({
      'app.llm.providers': [
        { ...legacy, baseURL: 'https://apihub.agnes-ai.com/v1/' },
        { _id: 'custom', name: '自定义', baseURL: 'https://my.example.com/v1', model: 'm' },
      ],
    })
    migrateLegacyAgnesEndpoint(services)
    const providers = data['app.llm.providers'] as Record<string, unknown>[]
    expect(providers[0]).toMatchObject({ ...legacy, baseURL: DEFAULT_PROVIDER_SEEDS[0]!.baseURL })
    expect(providers[1]!.baseURL).toBe('https://my.example.com/v1')
    expect(data['app.llm.agnesEndpointMigrated']).toBe(true)
  })

  it('迁移标记存在时不重复写配置', () => {
    const original = [{ ...legacy }]
    const { services, data } = fakeServices({
      'app.llm.providers': original,
      'app.llm.agnesEndpointMigrated': true,
    })
    migrateLegacyAgnesEndpoint(services)
    expect(data['app.llm.providers']).toBe(original)
    expect((data['app.llm.providers'] as Record<string, unknown>[])[0]!.baseURL).toBe(legacy.baseURL)
  })

  it('启动播种链路自动迁移，且未播种的老配置不会复活默认 Provider', () => {
    const { services, data } = fakeServices({
      'app.llm.providers': [{ ...legacy }],
      'app.llm.providersSeeded': true,
    })
    seedDefaultProviders(services)
    const providers = data['app.llm.providers'] as Record<string, unknown>[]
    expect(providers).toHaveLength(1)
    expect(providers[0]!.baseURL).toBe(DEFAULT_PROVIDER_SEEDS[0]!.baseURL)
  })
})
