import { AppError, type IpcErrorCode } from '@sshk/shared'
import type { ChatMessage, ChatRequest, ChatResponse, ChatTool, ChatToolCall, ChatToolChoice, HealthResult, LlmProtocol, LlmProvider, ProbeResult, ProbeStage } from './types.js'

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

/**
 * HTTP 业务错误统一归类（台账#254 P0）：裸 Error 会被 ipc-wrap 判为 unknown 刷堆栈，
 * 这里按状态码给语义码 + 可读排查建议，让页面提示用户而非当成程序崩溃。
 * 401/403→permission（密钥）、404→validation（端点/模型不存在）、429/5xx→upstream（服务端）、
 * 其余 4xx→validation。响应体截断 300 字，避免把上游长 HTML 塞进提示。
 */
export function httpAppError(status: number, body: string, url: string, model: string): AppError {
  const detail = body.replace(/\s+/g, ' ').trim().slice(0, 300) || '无响应内容'
  let code: IpcErrorCode
  let hint: string
  if (status === 401 || status === 403) {
    code = 'permission'
    hint = 'API Key 无效、缺失或无访问权限；请检查密钥与账户权限'
  } else if (status === 404) {
    code = 'validation'
    hint = '端点地址或模型名不存在；请核对 baseURL 与模型名'
  } else if (status === 429) {
    code = 'upstream'
    hint = '请求被限流，请稍后重试或降低调用频率'
  } else if (status >= 500) {
    code = 'upstream'
    hint = '服务端暂时不可用，请稍后重试'
  } else {
    code = 'validation'
    hint = '请求被拒绝；请检查请求参数与端点配置'
  }
  return new AppError(
    `模型请求失败 HTTP ${status}（${url}${model ? `，模型 ${model}` : ''}）：${detail}。${hint}`,
    code,
  )
}

/** 协议归一：未声明/非法值一律回落 chat，避免坏配置让请求走错端点 */
function protocolOf(provider: LlmProvider): LlmProtocol {
  return provider.protocol === 'responses' || provider.protocol === 'messages' ? provider.protocol : 'chat'
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}
function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}
function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** Chat Completions 消息 → Responses 结构化 input（system 保留 role，图片转 input_image） */
function toResponsesInput(messages: ChatMessage[]): unknown[] {
  return messages.map((m) => ({
    role: m.role,
    content: typeof m.content === 'string'
      ? [{ type: 'input_text', text: m.content }]
      : m.content.map((part) => part.type === 'text'
        ? { type: 'input_text', text: part.text }
        : part.type === 'image_url'
          ? { type: 'input_image', image_url: part.image_url.url }
          : { type: 'input_video', video_url: part.video_url.url }),
  }))
}

/** Chat Completions 消息 → Anthropic Messages（system 抽到顶层，图片走 source.url） */
function toAnthropic(messages: ChatMessage[]): { system?: string; messages: unknown[] } {
  const system = messages
    .filter((m) => m.role === 'system')
    .map((m) => typeof m.content === 'string'
      ? m.content
      : m.content.map((p) => p.type === 'text' ? p.text : '').join(''))
    .filter(Boolean)
    .join('\n')
  const rest = messages.filter((m) => m.role !== 'system').map((m) => ({
    role: m.role === 'assistant' ? 'assistant' : 'user',
    content: typeof m.content === 'string'
      ? m.content
      : m.content.map((part) => part.type === 'text'
        ? { type: 'text', text: part.text }
        : part.type === 'image_url'
          ? { type: 'image', source: { type: 'url', url: part.image_url.url } }
          : { type: 'video', source: { type: 'url', url: part.video_url.url } }),
  }))
  return { ...(system ? { system } : {}), messages: rest }
}

interface BuiltRequest {
  path: string
  headers: Record<string, string>
  body: Record<string, unknown>
}

/** OpenAI tools → Anthropic 工具格式（function 改为 name/description/input_schema） */
function toAnthropicTools(tools: ChatTool[] | undefined): unknown[] | undefined {
  return tools?.map((t) => ({
    name: t.function.name,
    ...(t.function.description ? { description: t.function.description } : {}),
    input_schema: t.function.parameters ?? { type: 'object', properties: {} },
  }))
}

/** OpenAI tool_choice → Anthropic（'required'→'any'，具名→tool） */
function toAnthropicChoice(choice: ChatToolChoice | undefined): unknown | undefined {
  if (!choice) return undefined
  if (typeof choice === 'object') return { type: 'tool', name: choice.function.name }
  return { type: choice === 'required' ? 'any' : 'auto' }
}

/** 按协议拼端点路径、认证头与请求体；三协议共用同一超时/错误/SSE 框架 */
function buildRequest(
  protocol: LlmProtocol,
  apiKey: string | undefined,
  model: string,
  messages: ChatMessage[],
  temperature: number | undefined,
  maxTokens: number | undefined,
  stream: boolean,
  tools?: ChatTool[],
  toolChoice?: ChatToolChoice,
): BuiltRequest {
  const hasTools = Boolean(tools?.length)
  if (protocol === 'responses') {
    return {
      path: '/responses',
      headers: headers(apiKey),
      body: {
        model,
        input: toResponsesInput(messages),
        ...(Number.isFinite(temperature) ? { temperature } : {}),
        ...(maxTokens ? { max_output_tokens: maxTokens } : {}),
        ...(hasTools ? { tools, ...(toolChoice ? { tool_choice: toolChoice } : {}) } : {}),
        ...(stream ? { stream: true } : {}),
      },
    }
  }
  if (protocol === 'messages') {
    const h = headers(apiKey)
    delete h['authorization']
    h['x-api-key'] = apiKey ?? ''
    h['anthropic-version'] = '2023-06-01'
    const choice = toAnthropicChoice(toolChoice)
    return {
      path: '/messages',
      headers: h,
      body: {
        model,
        max_tokens: maxTokens ?? 1024,
        ...toAnthropic(messages),
        ...(Number.isFinite(temperature) ? { temperature } : {}),
        ...(hasTools ? { tools: toAnthropicTools(tools), ...(choice ? { tool_choice: choice } : {}) } : {}),
        ...(stream ? { stream: true } : {}),
      },
    }
  }
  return {
    path: '/chat/completions',
    headers: headers(apiKey),
    body: {
      model,
      messages,
      temperature,
      max_tokens: maxTokens,
      stream,
      ...(hasTools ? { tools, ...(toolChoice ? { tool_choice: toolChoice } : {}) } : {}),
    },
  }
}

/** 三协议工具调用归一：chat tool_calls / responses function_call / messages tool_use */
function toolCallsFrom(parts: unknown[], protocol: LlmProtocol): ChatToolCall[] | undefined {
  const calls: ChatToolCall[] = []
  for (const raw of parts) {
    const rec = asRecord(raw)
    if (!rec) continue
    if (protocol === 'responses') {
      if (rec['type'] !== 'function_call') continue
      calls.push({
        id: asString(rec['call_id']) || asString(rec['id']),
        type: 'function',
        function: { name: asString(rec['name']), arguments: asString(rec['arguments']) },
      })
    } else if (protocol === 'messages') {
      if (rec['type'] !== 'tool_use') continue
      calls.push({
        id: asString(rec['id']),
        type: 'function',
        function: { name: asString(rec['name']), arguments: JSON.stringify(rec['input'] ?? {}) },
      })
    } else {
      if (rec['type'] !== 'function') continue
      const fn = asRecord(rec['function']) ?? {}
      calls.push({
        id: asString(rec['id']),
        type: 'function',
        function: { name: asString(fn['name']), arguments: asString(fn['arguments']) },
      })
    }
  }
  return calls.length ? calls : undefined
}

/** 三协议响应归一：正文 / 模型 / token 双命名 / 思考链 / 工具调用 */
function parseTextResponse(protocol: LlmProtocol, json: unknown, fallbackModel: string): ChatResponse {
  const root = asRecord(json) ?? {}
  const usageRaw = asRecord(root['usage'])
  const usage = usageRaw
    ? {
        promptTokens: typeof usageRaw['prompt_tokens'] === 'number'
          ? usageRaw['prompt_tokens']
          : typeof usageRaw['input_tokens'] === 'number' ? usageRaw['input_tokens'] : undefined,
        completionTokens: typeof usageRaw['completion_tokens'] === 'number'
          ? usageRaw['completion_tokens']
          : typeof usageRaw['output_tokens'] === 'number' ? usageRaw['output_tokens'] : undefined,
      }
    : undefined
  const model = asString(root['model']) || fallbackModel

  if (protocol === 'responses') {
    let content = ''
    let reasoning = ''
    for (const item of asArray(root['output'])) {
      const rec = asRecord(item)
      if (!rec) continue
      if (rec['type'] === 'reasoning') {
        for (const p of asArray(rec['content'])) reasoning += asString(asRecord(p)?.['reasoning_text'])
        for (const s of asArray(rec['summary'])) reasoning += asString(asRecord(s)?.['summary_text'])
      } else if (rec['type'] === 'message') {
        for (const p of asArray(rec['content'])) {
          const part = asRecord(p)
          if (part && part['type'] === 'output_text') content += asString(part['text'])
        }
      }
    }
    return { content, model, usage, reasoning: reasoning || undefined, toolCalls: toolCallsFrom(asArray(root['output']), protocol) }
  }
  if (protocol === 'messages') {
    let content = ''
    for (const p of asArray(root['content'])) {
      const part = asRecord(p)
      if (part && part['type'] === 'text') content += asString(part['text'])
    }
    return { content, model, usage, toolCalls: toolCallsFrom(asArray(root['content']), protocol) }
  }
  const first = asRecord(asArray(root['choices'])[0])
  const message = asRecord(first?.['message']) ?? {}
  const reasoning = message['reasoning_content'] ?? message['reasoning']
  return {
    content: asString(message['content']),
    model,
    usage,
    reasoning: typeof reasoning === 'string' ? reasoning : undefined,
    toolCalls: toolCallsFrom(asArray(message['tool_calls']), protocol),
  }
}

/** chat 流式 tool_calls 增量拼装：按 index 合并分片 id/name/arguments */
function accumulateChatToolCalls(map: Map<string, ChatToolCall>, raw: unknown): void {
  for (const tcRaw of asArray(raw)) {
    const tc = asRecord(tcRaw)
    if (!tc) continue
    const key = String(typeof tc['index'] === 'number' ? tc['index'] : 0)
    const cur = map.get(key) ?? { id: '', type: 'function' as const, function: { name: '', arguments: '' } }
    if (asString(tc['id'])) cur.id = asString(tc['id'])
    const fn = asRecord(tc['function'])
    if (fn) {
      if (asString(fn['name'])) cur.function.name += asString(fn['name'])
      if (asString(fn['arguments'])) cur.function.arguments += asString(fn['arguments'])
    }
    map.set(key, cur)
  }
}

/** 三协议 SSE 增量归一：chat delta.content / responses output_text.delta / messages text_delta */
async function parseSseStream(
  protocol: LlmProtocol,
  body: ReadableStream<Uint8Array>,
  onDelta: ((delta: string) => void) | undefined,
  fallbackModel: string,
): Promise<ChatResponse> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  let model = fallbackModel
  const toolCalls = new Map<string, ChatToolCall>()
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
        const chunk = asRecord(JSON.parse(payload))
        if (!chunk) continue
        if (asString(chunk['model'])) model = asString(chunk['model'])
        let delta = ''
        if (protocol === 'responses') {
          if (chunk['type'] === 'response.output_text.delta') delta = asString(chunk['delta'])
          if (chunk['type'] === 'response.function_call_arguments.delta') {
            const key = asString(chunk['item_id']) || '0'
            const cur = toolCalls.get(key) ?? {
              id: key, type: 'function' as const,
              function: { name: asString(chunk['name']), arguments: '' },
            }
            cur.function.arguments += asString(chunk['delta'])
            if (asString(chunk['name'])) cur.function.name = asString(chunk['name'])
            toolCalls.set(key, cur)
          }
        } else if (protocol === 'messages') {
          if (chunk['type'] === 'content_block_start') {
            const cb = asRecord(chunk['content_block'])
            if (cb && cb['type'] === 'tool_use') {
              const key = String(typeof chunk['index'] === 'number' ? chunk['index'] : 0)
              toolCalls.set(key, {
                id: asString(cb['id']), type: 'function',
                function: { name: asString(cb['name']), arguments: '' },
              })
            }
          } else if (chunk['type'] === 'content_block_delta') {
            const d = asRecord(chunk['delta'])
            if (d && d['type'] === 'text_delta') delta = asString(d['text'])
            if (d && d['type'] === 'input_json_delta') {
              const key = String(typeof chunk['index'] === 'number' ? chunk['index'] : 0)
              const cur = toolCalls.get(key) ?? { id: key, type: 'function' as const, function: { name: '', arguments: '' } }
              cur.function.arguments += asString(d['partial_json'])
              toolCalls.set(key, cur)
            }
          }
        } else {
          const first = asRecord(asArray(chunk['choices'])[0])
          const d = asRecord(first?.['delta'])
          delta = asString(d?.['content'])
          accumulateChatToolCalls(toolCalls, d?.['tool_calls'])
        }
        if (delta) {
          content += delta
          onDelta?.(delta)
        }
      } catch {
        // 非 JSON 心跳行，忽略
      }
    }
  }
  return { content, model, toolCalls: toolCalls.size ? [...toolCalls.values()] : undefined }
}

/** 统一模型调用：按 provider.protocol 适配三协议，onDelta 存在时走 SSE 流式。
 *  模型优先级：req.model（工具自选）> provider.model（默认）> provider.fallbackModel（回退，
 *  由 chatWithFallback 展开为模型链依次尝试）。 */
export async function chat(req: ChatRequest): Promise<ChatResponse> {
  const { provider, messages, apiKey, temperature, maxTokens, onDelta, signal, tools, toolChoice } = req
  const model = req.model?.trim() || provider.model
  const stream = typeof onDelta === 'function'
  const protocol = protocolOf(provider)
  // Provider 级超时优先于全局配置（台账#254 P2）；仍防御非正数并允许单测用小值
  const configured = Number.isFinite(provider.timeoutMs) ? provider.timeoutMs : req.timeoutMs
  const timeoutMs = Number.isFinite(configured) ? Math.max(1, Math.floor(configured as number)) : DEFAULT_CHAT_TIMEOUT_MS
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const activeSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
  const built = buildRequest(protocol, apiKey, model, messages, temperature, maxTokens, stream, tools, toolChoice)
  const url = `${trimBase(provider.baseURL)}${built.path}`
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: built.headers,
      signal: activeSignal,
      body: JSON.stringify(built.body),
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
    throw httpAppError(res.status, await res.text().catch(() => ''), url, model)
  }

  // D-V3：端点不支持 SSE 时（请求了 stream 但 content-type 是 JSON）降级为整包解析，
  // 避免 JSON 文本进 SSE 行解析后 content 为空导致回复空白；streamed=false 供 UI 标注
  const contentType = res.headers.get('content-type') ?? ''
  if (!stream || !contentType.includes('text/event-stream')) {
    const parsed = parseTextResponse(protocol, await res.json(), model)
    return stream ? { ...parsed, streamed: false } : parsed
  }

  const body = res.body
  // 预期内业务失败用 AppError（validation），否则被 ipc-wrap 判 unknown 刷堆栈（审计 A7）
  if (!body) throw new AppError('模型响应无内容流', 'validation')
  return parseSseStream(protocol, body, onDelta, model)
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
  if (chain.length === 0) throw new AppError('模型链为空：请先在 Provider 配置默认模型名', 'validation')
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

/** /v1/models 列表（HTTP 错误同样归类，避免刷 unknown 堆栈） */
export async function listModels(provider: LlmProvider, apiKey?: string): Promise<string[]> {
  const url = `${trimBase(provider.baseURL)}/models`
  let res: Response
  try {
    res = await fetch(url, {
      headers: headers(apiKey),
      signal: AbortSignal.timeout(8000),
    })
  } catch (err) {
    throw new AppError(`无法连接 ${url}：${networkReason(err)}；可手动输入模型名，不影响保存`, 'timeout')
  }
  if (!res.ok) {
    const err = httpAppError(res.status, await res.text().catch(() => ''), url, '')
    throw new AppError(`${err.message}；可手动输入模型名，不影响保存`, err.code)
  }
  const json = (await res.json()) as { data?: { id?: string }[] }
  return (json.data ?? []).map((m) => m.id ?? '').filter(Boolean)
}

/** 健康检查：models 轻探测，返回时延与归类后的可读原因 */
export async function healthCheck(provider: LlmProvider, apiKey?: string): Promise<HealthResult> {
  const started = performance.now()
  const url = `${trimBase(provider.baseURL)}/models`
  try {
    const res = await fetch(url, {
      headers: headers(apiKey),
      signal: AbortSignal.timeout(8000),
    })
    const latencyMs = Math.round(performance.now() - started)
    if (!res.ok) {
      const err = httpAppError(res.status, await res.text().catch(() => ''), url, '')
      return { ok: false, message: err.message, latencyMs }
    }
    return { ok: true, message: `连接正常（${latencyMs}ms）`, latencyMs }
  } catch (err) {
    return { ok: false, message: `无法连接 ${url}：${networkReason(err)}` }
  }
}

/**
 * Provider 连接探测（弹框「测试连接」，台账#254 P0；#256 补回退链）：
 * ① GET /models 拉取可用模型（失败不阻断）；② POST /chat/completions 真实对话验证。
 * 对话验证与真实调用 chatWithFallback 完全同口径：模型链（默认 → 回退）+ 每模型重试
 * maxRetries 次；仅超时立即终止整条链（防挂死同口径）。
 * 永远返回结构化结果而非抛错——测试按钮必须能展示「哪里失败、为什么」。
 * 临时 apiKey 只经参数传入本次调用，不落盘、不进配置、不写日志。
 */
export async function probe(
  provider: LlmProvider,
  apiKey: string | undefined,
  model: string,
  timeoutMs = DEFAULT_CHAT_TIMEOUT_MS,
): Promise<ProbeResult> {
  const base = trimBase(provider.baseURL)
  const timeout = resolveChatTimeoutMs(timeoutMs)

  const modelsStarted = performance.now()
  let models: string[] = []
  let modelsStage: ProbeStage
  try {
    const res = await fetch(`${base}/models`, {
      headers: headers(apiKey),
      signal: AbortSignal.timeout(Math.min(8000, timeout)),
    })
    const latencyMs = Math.round(performance.now() - modelsStarted)
    if (!res.ok) {
      const err = httpAppError(res.status, await res.text().catch(() => ''), `${base}/models`, '')
      modelsStage = { ok: false, message: err.message, latencyMs }
    } else {
      const json = (await res.json()) as { data?: { id?: string }[] }
      models = (json.data ?? []).map((m) => m.id ?? '').filter(Boolean)
      modelsStage = { ok: true, message: `模型列表 ${models.length} 个`, latencyMs }
    }
  } catch (err) {
    modelsStage = {
      ok: false,
      message: `无法连接 ${base}/models：${networkReason(err)}`,
      latencyMs: Math.round(performance.now() - modelsStarted),
    }
  }

  const chatStarted = performance.now()
  const chain = [...new Set([model.trim() || provider.model, provider.fallbackModel?.trim() ?? ''].filter(Boolean))]
  const failures: string[] = []
  // 防御初值：链去空后理论上非空，但 TS 无法证明循环体至少执行一次
  let chatStage: ProbeStage = { ok: false, message: '对话探测未执行' }
  let reply = ''
  // 与 chatWithFallback 完全同口径：每模型 attempts = maxRetries + 1；仅超时立即终止整条链
  const maxAttempts = Math.max(1, Math.floor(Number(provider.maxRetries) || 0) + 1)
  let aborted = false
  for (let i = 0; i < chain.length && !aborted; i++) {
    const current = chain[i]!
    const label = i === 0 ? '默认模型' : '回退模型'
    let lastMsg = ''
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await chat({
          provider,
          apiKey,
          model: current,
          messages: [{ role: 'user', content: '请只回复 OK' }],
          maxTokens: 32,
          timeoutMs: timeout,
        })
        reply = res.content
        const viaFallback = i > 0 ? `（默认模型 ${chain[0]} 失败后回退成功）` : ''
        const retried = attempt > 1 ? `，第 ${attempt} 次尝试成功` : ''
        chatStage = {
          ok: true,
          message: `对话成功（${res.model}）${viaFallback}${retried}：${res.content.slice(0, 80) || '(空响应)'}`,
          latencyMs: Math.round(performance.now() - chatStarted),
        }
        break
      } catch (err) {
        lastMsg = err instanceof Error ? err.message : String(err)
        // 与 chatWithFallback 同口径：超时=链路不通，重试/换模型均无意义，立即终止整条链
        if (err instanceof AppError && err.code === 'timeout') {
          chatStage = { ok: false, message: lastMsg, latencyMs: Math.round(performance.now() - chatStarted) }
          aborted = true
          break
        }
      }
    }
    if (chatStage.ok || aborted) break
    failures.push(`${label} ${current}：${lastMsg}`)
    if (i < chain.length - 1) continue
    chatStage = {
      ok: false,
      message: failures.length > 1 ? `模型链 ${chain.join(' → ')} 均失败：${failures.join('；')}` : lastMsg,
      latencyMs: Math.round(performance.now() - chatStarted),
    }
  }

  const ok = chatStage.ok
  const message = ok
    ? `连接正常 · ${chatStage.message}；${modelsStage.ok ? modelsStage.message : `模型列表不可用（${modelsStage.message}），不影响对话`}`
    : `连接失败 · ${chatStage.message}`
  return { ok, models, reply, message, stages: { models: modelsStage, chat: chatStage } }
}
