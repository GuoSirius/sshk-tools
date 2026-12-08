import type { Origin } from '@sshk/shared'

/** 模型 provider（数据契约 §3.2）：apiKey 走 secrets.bin（safeStorage），不在此结构内 */
export interface LlmProvider {
  _id: string
  name: string
  /** local = 本地推理（Ollama 等），remote = 云 API */
  kind: 'local' | 'remote'
  baseURL: string
  /** 默认模型名：调用链首位（工具未自选模型时就是它） */
  model: string
  /** 回退模型名：默认模型失败（含重试耗尽）后自动回退再试，可留空 */
  fallbackModel?: string
  /** 每个模型失败后的额外重试次数（网络抖动等瞬时错误），0-5，默认 0 */
  maxRetries?: number
  enabled: boolean
}

/** OpenAI 兼容多模态分片：文本 + 图片 data URI / URL */
export type ChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  /** 纯文本，或 vision 模型的 text / image_url 组合 */
  content: string | ChatContentPart[]
}

export interface ChatRequest {
  provider: LlmProvider
  /** 本次请求生效的模型名（工具自选等场景）；不传用 provider.model */
  model?: string
  /** apiKey 由网关从 secrets 注入，绝不经渲染进程明文传递后落日志 */
  apiKey?: string
  messages: ChatMessage[]
  temperature?: number
  maxTokens?: number
  /** SSE 回调；不传则走非流式 */
  onDelta?: (delta: string) => void
  signal?: AbortSignal
  /** 单次请求超时（ms）；不传用网关默认 30s。调用方从 app.modules.modelManager.chatTimeoutMs 注入 */
  timeoutMs?: number
}

export interface ChatResponse {
  content: string
  model: string
  usage?: { promptTokens?: number; completionTokens?: number }
  /** D-V3：请求了 stream 但端点不支持（响应非 text/event-stream）时为 false，UI 据此标注「非流式」 */
  streamed?: boolean
}

export interface HealthResult {
  ok: boolean
  message: string
  latencyMs?: number
}

/** 连接探测单阶段结果（models / chat） */
export interface ProbeStage {
  ok: boolean
  message: string
  latencyMs?: number
}

/** 弹框「测试连接」的结构化结果：不抛错，失败也带可读原因 */
export interface ProbeResult {
  ok: boolean
  /** /models 拉到的模型名（失败时为空数组） */
  models: string[]
  /** 真实对话回显，结果条直接展示 */
  reply: string
  /** 汇总结论（含失败原因与排查建议） */
  message: string
  stages: { models: ProbeStage; chat: ProbeStage }
}

export type ProviderOrigin = Origin
