import { AppError } from '@sshk/shared'
import type { ChatRequest, ChatResponse, HealthResult, LlmProvider } from './types.js'

/** 网关默认超时（与 app.modules.modelManager.chatTimeoutMs 默认值一致） */
export const DEFAULT_CHAT_TIMEOUT_MS = 30_000
/** 配置面板 min/max（module-config-groups.ts）在此收口，非法值回落默认而非让请求裸奔 */
const MIN_CHAT_TIMEOUT_MS = 1_000
const MAX_CHAT_TIMEOUT_MS = 120_000

/** 配置值归一化：非数字/越界一律回落默认，避免坏配置让请求立刻超时或永久挂起 */
export function resolveChatTimeoutMs(raw: unknown): number {
  const n = Number(raw)
  if (!Number.isFinite(n)) return DEFAULT_CHAT_TIMEOUT_MS
  return Math.min(MAX_CHAT_TIMEOUT_MS, Math.max(MIN_CHAT_TIMEOUT_MS, Math.floor(n)))
}

function trimBase(url: string): string {
  return url.replace(/\/+$/, '')
}

/**
 * Node fetch 把 ETIMEDOUT / ECONNREFUSED 放在 `cause`（还是 AggregateError），
 * 顶层 message 只有 "fetch failed"——只匹配顶层会漏判并被当成「未预期异常」刷堆栈。
 * 逐层展开 err → cause → cause.cause，取错误码与非泛化描述。
 */
function networkReason(err: unknown): string {
  const parts: string[] = []
  let cur: unknown = err
  for (let depth = 0; depth < 4 && cur != null; depth++) {
    const rec = cur as { code?: unknown; message?: unknown; cause?: unknown }
    const code = typeof rec.code === 'string' ? rec.code : ''
    if (code && !parts.includes(code)) parts.push(code)
    const msg = cur instanceof Error ? cur.message : typeof rec.message === 'string' ? rec.message : ''
    if (msg && !/^(fetch failed|timeout|aborted)$/i.test(msg) && !parts.includes(msg)) parts.push(msg)
    cur = rec.cause
  }
  return parts.join(' / ') || (err instanceof Error ? err.message : String(err))
}

function headers(apiKey?: string): Record<string, string> {
  const h: Record<string, string> = { 'content-type': 'application/json' }
  if (apiKey) h['authorization'] = `Bearer ${apiKey}`
  return h
}

/** OpenAI 兼容 /v1/chat/completions；onDelta 存在时走 SSE 流式。
 *  模型优先级：req.model（工具自选）> provider.model（默认）> provider.fallbackModel（回退，
 *  由 chatWithFallback 展开为模型链依次尝试）。 */
export async function chat(req: ChatRequest): Promise<ChatResponse> {
  const { provider, messages, apiKey, temperature, maxTokens, onDelta, signal } = req
  const model = req.model?.trim() || provider.model
  const stream = typeof onDelta === 'function'
  // 单次请求硬超时：配置侧已做 1000~120000 校验，这里只防御非正数并允许单测用小值
  const timeoutMs = Number.isFinite(req.timeoutMs) ? Math.max(1, Math.floor(req.timeoutMs as number)) : DEFAULT_CHAT_TIMEOUT_MS
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const activeSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
  const url = `${trimBase(provider.baseURL)}/chat/completions`
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: headers(apiKey),
      signal: activeSignal,
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
        stream,
      }),
    })
  } catch (err) {
    const reason = networkReason(err)
    const timedOut = timeoutSignal.aborted || /ETIMEDOUT|TIMEOUT|abort/i.test(reason)
    const hint = timedOut
      ? `请求超过 ${timeoutMs}ms；请检查网络连通性，或在「模型管理 > 工具配置」调大「请求超时」`
      : '请检查端点地址、网络与代理设置'
    throw new AppError(`无法连接模型端点 ${url}（模型 ${model}）：${reason}。${hint}`, 'timeout')
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`模型请求失败 HTTP ${res.status}: ${text.slice(0, 300)}`)
  }

  if (!stream) {
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[]
      model?: string
      usage?: { prompt_tokens?: number; completion_tokens?: number }
    }
    return {
      content: json.choices?.[0]?.message?.content ?? '',
      model: json.model ?? model,
      usage: {
        promptTokens: json.usage?.prompt_tokens,
        completionTokens: json.usage?.completion_tokens,
      },
    }
  }

  // D-V3：端点不支持 SSE 时（请求了 stream 但 content-type 是 JSON）降级为整包解析，
  // 避免 JSON 文本进 SSE 行解析后 content 为空导致回复空白；streamed=false 供 UI 标注
  const contentType = res.headers.get('content-type') ?? ''
  if (!contentType.includes('text/event-stream')) {
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[]
      model?: string
      usage?: { prompt_tokens?: number; completion_tokens?: number }
    }
    return {
      content: json.choices?.[0]?.message?.content ?? '',
      model: json.model ?? model,
      usage: {
        promptTokens: json.usage?.prompt_tokens,
        completionTokens: json.usage?.completion_tokens,
      },
      streamed: false,
    }
  }

  // SSE：data: {...} 行解析，[DONE] 结束
  const body = res.body
  if (!body) throw new Error('模型响应无内容流')
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let idx: number
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim()
      buffer = buffer.slice(idx + 1)
      if (!line.startsWith('data:')) continue
      const payload = line.slice(5).trim()
      if (payload === '[DONE]') continue
      try {
        const chunk = JSON.parse(payload) as { choices?: { delta?: { content?: string } }[] }
        const delta = chunk.choices?.[0]?.delta?.content
        if (delta) {
          content += delta
          onDelta?.(delta)
        }
      } catch {
        // 非 JSON 心跳行，忽略
      }
    }
  }
  return { content, model }
}

/**
 * 模型链回退调用：按 models 依次尝试（去重去空），每个模型失败后额外重试 retries 次；
 * 全部耗尽后抛最后一个错误，由上层进入正常异常流程。
 * 优先级示例（badge 视觉识别）：工具自选模型 → Provider 默认模型 → 回退模型。
 * 安全约束：流式调用且 delta 已输出过时立即抛错——回退/重试会重放整段内容导致重复。
 */
export async function chatWithFallback(
  req: ChatRequest,
  models: string[],
  retries = 0,
): Promise<ChatResponse> {
  const chain = [...new Set(models.map((m) => (m ?? '').trim()).filter(Boolean))]
  if (chain.length === 0) throw new Error('模型链为空：请先在 Provider 配置默认模型名')
  const maxAttempts = Math.max(1, Math.floor(retries) + 1)
  const onDelta = req.onDelta
  let emitted = false
  const wrapped = onDelta
    ? (delta: string): void => {
        emitted = true
        onDelta(delta)
      }
    : undefined
  let lastErr: unknown
  for (const model of chain) {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await chat({ ...req, model, onDelta: wrapped })
      } catch (err) {
        lastErr = err
        if (emitted) throw err
        // 网络/超时类失败：换模型或重试走的是同一条链路，立即失败避免多模型×重试叠加挂死
        if (err instanceof AppError && err.code === 'timeout') throw err
        // attempt < maxAttempts 时重试同一模型；耗尽后跳出进入链上下一个模型
        if (attempt >= maxAttempts) break
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr))
}

/** /v1/models 列表 */
export async function listModels(provider: LlmProvider, apiKey?: string): Promise<string[]> {
  let res: Response
  try {
    res = await fetch(`${trimBase(provider.baseURL)}/models`, {
      headers: headers(apiKey),
      signal: AbortSignal.timeout(8000),
    })
  } catch (err) {
    throw new Error(`无法连接 ${provider.baseURL}/models：${(err as Error).message}；可手动输入模型名`)
  }
  if (!res.ok) {
    const hint = res.status === 401 || res.status === 403
      ? '（API Key 无效 / 未配置 / 无权限）'
      : res.status === 404
        ? '（该端点不支持 /models）'
        : ''
    throw new Error(`获取模型列表失败 HTTP ${res.status}${hint}；可手动输入模型名，不影响保存`)
  }
  const json = (await res.json()) as { data?: { id?: string }[] }
  return (json.data ?? []).map((m) => m.id ?? '').filter(Boolean)
}

/** 健康检查：models 或 chat 轻探测，返回时延 */
export async function healthCheck(provider: LlmProvider, apiKey?: string): Promise<HealthResult> {
  const started = performance.now()
  try {
    const res = await fetch(`${trimBase(provider.baseURL)}/models`, {
      headers: headers(apiKey),
      signal: AbortSignal.timeout(8000),
    })
    const latencyMs = Math.round(performance.now() - started)
    if (!res.ok) return { ok: false, message: `HTTP ${res.status}`, latencyMs }
    return { ok: true, message: `连接正常（${latencyMs}ms）`, latencyMs }
  } catch (err) {
    return { ok: false, message: (err as Error).message }
  }
}
