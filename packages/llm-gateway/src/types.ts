import type { Origin } from '@sshk/shared'

/** API 协议形态（台账#254 P1）：默认 chat；Agnes 官方文档确认三种都支持 */
export type LlmProtocol = 'chat' | 'responses' | 'messages'

/** 端点能力声明：供 UI 提示与未来能力选择；未声明按通用能力处理，不影响基础对话 */
export interface LlmCapabilities {
  /** 公开可访问的 image_url 图片输入 */
  vision?: boolean
  /** video_url Data URI 视频输入 */
  video?: boolean
  /** tools / tool_choice 工具调用 */
  tools?: boolean
  /** 推理思考链输出 */
  reasoning?: boolean
}

/** 模型 provider（数据契约 §3.2）：apiKey 走 secrets.bin（safeStorage），不在此结构内 */
export interface LlmProvider {
  _id: string
  name: string
  /** local = 本地推理（Ollama 等），remote = 云 API */
  kind: 'local' | 'remote'
  baseURL: string
  /** API 协议形态；缺省 = chat（OpenAI Chat Completions） */
  protocol?: LlmProtocol
  /** 端点能力声明；缺省 = 通用，不阻碍保存与调用 */
  capabilities?: LlmCapabilities
  /** 默认模型名：调用链首位（工具未自选模型时就是它） */
  model: string
  /** 回退模型名：默认模型失败（含重试耗尽）后自动回退再试，可留空 */
  fallbackModel?: string
  /** 每个模型失败后的额外重试次数（网络抖动等瞬时错误），0-5，默认 0 */
  maxRetries?: number
  /** Provider 级单次请求超时（ms），覆盖全局配置；非法值回落默认 */
  timeoutMs?: number
  enabled: boolean
}

/** OpenAI 兼容多模态分片：文本 + 图片 URL + 视频 Data URI（Agnes 文档实测支持） */
export type ChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
  | { type: 'video_url'; video_url: { url: string } }

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  /** 纯文本，或 vision/video 模型的 text / image_url / video_url 组合 */
  content: string | ChatContentPart[]
}

/** OpenAI 兼容工具定义（三协议共用，网关按协议转换字段格式） */
export interface ChatTool {
  type: 'function'
  function: { name: string; description?: string; parameters?: Record<string, unknown> }
}

export type ChatToolChoice = 'auto' | 'none' | 'required' | { type: 'function'; function: { name: string } }

/** 模型返回的工具调用（流式增量由网关拼装为完整对象） */
export interface ChatToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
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
  /** 工具定义；端点不支持时忽略，不阻断纯文本对话 */
  tools?: ChatTool[]
  toolChoice?: ChatToolChoice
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
  /** 推理模型思考链：chat 的 reasoning_content / responses 的 reasoning_text / summary */
  reasoning?: string
  /** 模型发起的工具调用 */
  toolCalls?: ChatToolCall[]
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
