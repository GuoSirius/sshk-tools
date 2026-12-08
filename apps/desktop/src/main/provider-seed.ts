import { shouldSeedDefaultProviders } from '@sshk/shared'
import { DEFAULT_PROVIDER_SEEDS } from './modules/llm/presets-data'
import { logger } from './logger'
import type { AppServices } from './services'

/**
 * 一次性端点迁移（台账#252）：默认 Provider 只播种一次，老安装的 `app.llm.providers`
 * 仍指向已不可达的旧端点，改名/改预设默认值都不会回写存量数据。这里只把**仍精确指向旧端点**
 * 的条目换成新默认地址；用户自定义端点一律不动。旧地址仅在此作识别依据，不再是任何默认值。
 */
const LEGACY_AGNES_BASE_URL = 'https://apihub.agnes-ai.com/v1'
const AGNES_BASE_URL = DEFAULT_PROVIDER_SEEDS[0]!.baseURL
const MIGRATED_KEY = 'app.llm.agnesEndpointMigrated'

function isLegacyAgnesBaseURL(value: unknown): boolean {
  return typeof value === 'string' && value.replace(/\/+$/, '').toLowerCase() === LEGACY_AGNES_BASE_URL
}

export function migrateLegacyAgnesEndpoint(services: AppServices): void {
  const cfg = services.config
  if (cfg.get(MIGRATED_KEY) === true) return
  const providers = cfg.get('app.llm.providers')
  if (Array.isArray(providers)) {
    let changed = 0
    const next = providers.map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return item
      const provider = item as Record<string, unknown>
      if (!isLegacyAgnesBaseURL(provider['baseURL'])) return item
      changed++
      return { ...provider, baseURL: AGNES_BASE_URL }
    })
    if (changed > 0) {
      cfg.set('app.llm.providers', next)
      logger.info('llm', `已迁移 ${changed} 个 Agnes Provider 端点 → ${AGNES_BASE_URL}`)
    }
  }
  cfg.set(MIGRATED_KEY, true)
}

/**
 * 默认 Provider 只播种一次（T4：数据在 app.provider*，逻辑属应用本体）：
 * 公开端点与模型名在应用本体（modules/llm/presets-data.ts，P4-8b 由 model-console
 * manifest defaults 搬家而来，宿主不再依赖工具清单播种）。
 * 密钥不播种，由用户在「模型配置」页填一次；用户删空后重启也不会复活。
 */
export function seedDefaultProviders(services: AppServices): void {
  migrateLegacyAgnesEndpoint(services)
  const cfg = services.config
  const seeds = DEFAULT_PROVIDER_SEEDS
  if (!seeds.length) return
  if (!shouldSeedDefaultProviders(cfg.get('app.llm.providersSeeded'), cfg.get('app.llm.providers'))) return
  cfg.set('app.llm.providers', seeds)
  cfg.set('app.llm.activeProviderId', seeds.find((p) => p.enabled)?._id ?? null)
  cfg.set('app.llm.providersSeeded', true)
}
