import { chatWithFallback, healthCheck, listModels, probe, resolveChatTimeoutMs, type LlmProvider } from '@sshk/llm-gateway'
import { AppError, IPC_CHANNELS } from '@sshk/shared'
import { handleOk } from '../ipc-wrap'
import { logger } from '../logger'
import { recordUsage } from '../usage'
import { MODEL_MANAGER_PRESETS } from '../modules/llm/presets-data'
import type { IpcContext } from './context'

/** LLM（P3-1 registerIpc 拆分：宿主能力，工具可依赖，应用不依赖工具） */
export function registerLlmIpc(ctx: IpcContext): void {
  // 快速预设：永远下发代码内默认清单，不读 app.modules.modelManager.modelPresets
  // （老安装持久化的旧数组会覆盖新默认值，导致已替换的端点仍在下拉出现；台账#255）
  handleOk(IPC_CHANNELS.llmPresets, () => MODEL_MANAGER_PRESETS)
  handleOk(IPC_CHANNELS.llmChat, (_event, provider: LlmProvider, messages: unknown, options?: { onDelta?: boolean; model?: string }) => {
    const p = ctx.readProvider(_event, provider)
    // 禁用拦截（2026-11-18）：应用级 Provider 被禁用后，即使渲染层缓存了元数据直连调用也拒绝
    const stored = ctx.services.host.listProviders().find((s) => s._id === p._id)
    if (stored && stored.enabled === false) {
      throw new AppError(`Provider「${stored.name}」已禁用，请先在「模型管理」启用后再调用`)
    }
    const apiKey = ctx.services.getApiKey(p._id)
    // 模型链优先级：options.model（工具自选）→ provider.model（默认）→ provider.fallbackModel（回退）
    const toolModel = typeof options?.model === 'string' && options.model.trim() ? options.model.trim() : ''
    const models = [...new Set([toolModel, p.model, p.fallbackModel ?? ''].map((m) => m.trim()).filter(Boolean))]
    const retries = Math.max(0, Math.min(5, Math.floor(Number(p.maxRetries) || 0)))
    // 网关偏好里已配置的「请求超时」此前无任何消费点，这里接通；非法值由 resolveChatTimeoutMs 回落默认
    // 台账#256 补：Provider 级超时优先于全局配置（与工具链 llm-service 同口径）
    const timeoutMs = p.timeoutMs
      ? resolveChatTimeoutMs(p.timeoutMs)
      : resolveChatTimeoutMs(ctx.services.config.get('app.modules.modelManager.chatTimeoutMs'))
    // H3-3 埋点：chat 开始/完成/失败（模型链 + 耗时，不含任何密钥）
    const started = Date.now()
    let chunkNo = 0
    let lastAt = 0
    logger.info('llm', `chat start models=${models.join('→')} endpoint=${p.baseURL}${options?.onDelta ? '（流式）' : ''}${retries ? ` retries=${retries}` : ''} timeout=${timeoutMs}ms`)
    const streaming = Boolean(options?.onDelta) && Boolean(ctx.getMainWindow())
    const call = chatWithFallback(
      {
        provider: p,
        apiKey,
        messages: messages as never,
        timeoutMs,
        // D-V3-1：delta 到达埋点（chunk 序号/大小/间隔），dev 控制台 + 日志落盘，
        // 用于核查「一下子输出」是端点聚合大分片还是非流式整包
        ...(streaming
          ? {
              onDelta: (delta: string) => {
                const at = Date.now()
                chunkNo++
                const gap = lastAt ? at - lastAt : 0
                logger.debug('llm', `chunk#${chunkNo} size=${delta.length} gap=${gap}ms`)
                if (ctx.isDev) console.log(`[llm] chunk#${chunkNo} size=${delta.length} gap=${gap}ms`)
                lastAt = at
                ctx.getMainWindow()?.webContents.send(IPC_CHANNELS.llmChat, { delta })
              },
            }
          : {}),
      },
      models,
      retries,
    )
    return call.then(
      (res) => {
        logger.info('llm', `chat done ${Date.now() - started}ms`)
        // D-Q1 用量记录（console 调试）：流式无 usage 时按内容长度估算 completion tokens
        recordUsage(ctx.services.repository, {
          providerId: p._id,
          providerName: p.name,
          model: res.model,
          purpose: 'console',
          streamed: Boolean(options?.onDelta) && res.streamed !== false,
          contentLength: res.content.length,
          promptTokens: res.usage?.promptTokens,
          completionTokens: res.usage?.completionTokens,
          durationMs: Date.now() - started,
          ok: true,
        })
        return res
      },
      (err) => {
        logger.error('llm', `chat failed ${Date.now() - started}ms models=${models.join('→')} endpoint=${p.baseURL}：${(err as Error).message}`)
        recordUsage(ctx.services.repository, {
          providerId: p._id,
          providerName: p.name,
          model: models[0] ?? p.model,
          purpose: 'console',
          streamed: Boolean(options?.onDelta),
          durationMs: Date.now() - started,
          ok: false,
          error: (err as Error).message,
        })
        throw err
      },
    )
  })
  // 渲染层可临时带 apiKey 做「保存前探测」；不传则读 safeStorage 中已存的密钥。
  // 临时 key 只在这一次 IPC 里使用，不落盘、不进配置。
  handleOk(IPC_CHANNELS.llmListModels, (_event, provider: LlmProvider, apiKey?: string) =>
    listModels(
      ctx.readProvider(_event, provider),
      typeof apiKey === 'string' && apiKey ? apiKey : ctx.services.getApiKey(provider?._id ?? ''),
    ))
  handleOk(IPC_CHANNELS.llmHealthCheck, (_event, provider: LlmProvider, apiKey?: string) =>
    healthCheck(
      ctx.readProvider(_event, provider),
      typeof apiKey === 'string' && apiKey ? apiKey : ctx.services.getApiKey(provider?._id ?? ''),
    ))
  // 弹框「测试连接」（台账#254 P0）：表单临时 Key 只在这次调用内存活，绝不落盘、不进日志；
  // 日志只记密钥来源（表单临时/已存）与探测结论，不记明文。probe 不抛错，失败以结构化结果返回页面。
  handleOk(IPC_CHANNELS.llmTest, async (_event, provider: LlmProvider, apiKey?: string, model?: string) => {
    const p = ctx.readProvider(_event, provider)
    const fromForm = typeof apiKey === 'string' && apiKey.length > 0
    const key = fromForm ? (apiKey as string) : ctx.services.getApiKey(p._id ?? '')
    // 台账#256：测试与真实调用同口径——Provider 级超时优先，留空用全局「请求超时」配置
    const timeout = p.timeoutMs
      ? resolveChatTimeoutMs(p.timeoutMs)
      : resolveChatTimeoutMs(ctx.services.config.get('app.modules.modelManager.chatTimeoutMs'))
    const started = Date.now()
    const result = await probe(p, key, typeof model === 'string' ? model : p.model, timeout)
    logger.info('llm', `test name=${p.name} endpoint=${p.baseURL} ok=${result.ok} ${Date.now() - started}ms key=${fromForm ? '表单临时' : '已存'}`)
    return result
  })
  handleOk(IPC_CHANNELS.llmSetApiKey, async (_event, providerId: string, apiKey: string) => {
    // F-02（2026-11-22 复核）：await 密钥落盘成功才返回——此前 fire-and-forget，失败被静默吞掉
    await ctx.services.setApiKey(providerId, String(apiKey ?? ''))
    return true
  })
  // 编辑时按需查看已存密钥：用户主动点击才下发，绝不随列表默认下发
  handleOk(IPC_CHANNELS.llmGetApiKey, async (_event, providerId: string) => {
    await ctx.services.ensureSecrets()
    return ctx.services.getApiKey(String(providerId ?? ''))
  })
  // 应用级 Provider 共享：所有工具列同一份清单、按 id 复用密钥，禁止各自重复配置
  handleOk(IPC_CHANNELS.llmProviders, () => ctx.services.host.listProviders())
  handleOk(IPC_CHANNELS.llmProviderModels, (_event, providerId: string, apiKey?: string) =>
    ctx.services.host.listModelsByProvider(
      String(providerId ?? ''),
      typeof apiKey === 'string' && apiKey ? apiKey : undefined,
    ))
}
