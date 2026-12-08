import { describe, expect, it } from 'vitest'
import { AppError } from '@sshk/shared'
import { chat, chatWithFallback, httpAppError, probe, resolveChatTimeoutMs } from './gateway'
import type { ChatTool, LlmProvider } from './types'

const provider: LlmProvider = {
  _id: 'prv_test',
  name: '测试',
  kind: 'remote',
  baseURL: 'https://unit.test/v1',
  model: 'test-model',
  enabled: true,
}

describe('resolveChatTimeoutMs（配置归一化）', () => {
  it('非法值回落默认、越界夹到面板 min/max、小数取整', () => {
    expect(resolveChatTimeoutMs(undefined)).toBe(30_000)
    expect(resolveChatTimeoutMs('abc')).toBe(30_000)
    expect(resolveChatTimeoutMs(0)).toBe(1_000)
    expect(resolveChatTimeoutMs(999_999)).toBe(120_000)
    expect(resolveChatTimeoutMs(12_345.9)).toBe(12_345)
  })
})

describe('llm-gateway（本地 mock fetch）', () => {
  it('非流式 chat 解析 choices', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    const original = globalThis.fetch
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} })
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '你好' } }], model: 'test-model', usage: { prompt_tokens: 3, completion_tokens: 2 } }),
        { status: 200 },
      )
    }) as typeof fetch
    try {
      const res = await chat({ provider, messages: [{ role: 'user', content: 'hi' }] })
      expect(res.content).toBe('你好')
      expect(res.usage?.promptTokens).toBe(3)
      expect(calls[0]?.url).toBe('https://unit.test/v1/chat/completions')
      const body = JSON.parse(String(calls[0]?.init.body) ?? '{}') as Record<string, unknown>
      expect(body['stream']).toBe(false)
    } finally {
      globalThis.fetch = original
    }
  })

  it('流式 chat 拼接 SSE delta', async () => {
    const sse = [
      'data: {"choices":[{"delta":{"content":"你"}}]}',
      '',
      'data: {"choices":[{"delta":{"content":"好"}}]}',
      '',
      'data: [DONE]',
      '',
    ].join('\n')
    const original = globalThis.fetch
    globalThis.fetch = (async () =>
      new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } })) as typeof fetch
    try {
      const deltas: string[] = []
      const res = await chat({
        provider,
        messages: [{ role: 'user', content: 'hi' }],
        onDelta: (d) => deltas.push(d),
      })
      expect(deltas.join('')).toBe('你好')
      expect(res.content).toBe('你好')
    } finally {
      globalThis.fetch = original
    }
  })

  it('HTTP 错误抛出含状态码的信息', async () => {
    const original = globalThis.fetch
    globalThis.fetch = (async () => new Response('nope', { status: 401 })) as typeof fetch
    try {
      await expect(chat({ provider, messages: [] })).rejects.toThrow('HTTP 401')
    } finally {
      globalThis.fetch = original
    }
  })

  it('fetch failed（ETIMEDOUT 藏在 cause）→ AppError timeout，文案含端点/模型/原因', async () => {
    const original = globalThis.fetch
    globalThis.fetch = (async () => {
      const err = new TypeError('fetch failed') as TypeError & { cause: unknown }
      err.cause = Object.assign(new Error('connect ETIMEDOUT'), {
        code: 'ETIMEDOUT',
        cause: Object.assign(new Error('connect ETIMEDOUT 104.18.19.62:443'), { code: 'ETIMEDOUT' }),
      })
      throw err
    }) as typeof fetch
    try {
      const err = await chat({ provider, messages: [] }).catch((e: unknown) => e)
      expect(err).toBeInstanceOf(AppError)
      expect((err as AppError).code).toBe('timeout')
      const msg = (err as Error).message
      expect(msg).toContain('https://unit.test/v1/chat/completions')
      expect(msg).toContain('test-model')
      expect(msg).toContain('ETIMEDOUT')
      expect(msg).toContain('请求超时')
    } finally {
      globalThis.fetch = original
    }
  })

  it('单次请求超时后抛 timeout（不再无限挂起）', async () => {
    const original = globalThis.fetch
    globalThis.fetch = (async (_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('The operation was aborted due to timeout')), { once: true })
    })) as typeof fetch
    try {
      const err = await chat({ provider, messages: [], timeoutMs: 20 }).catch((e: unknown) => e)
      expect(err).toBeInstanceOf(AppError)
      expect((err as AppError).code).toBe('timeout')
      expect((err as Error).message).toContain('20ms')
    } finally {
      globalThis.fetch = original
    }
  })
})

describe('httpAppError（HTTP 业务错误归类）', () => {
  it('401/403→permission、404→validation、429/5xx→upstream、其它 4xx→validation', () => {
    const cases: [number, string][] = [
      [401, 'permission'], [403, 'permission'], [404, 'validation'],
      [429, 'upstream'], [500, 'upstream'], [502, 'upstream'], [400, 'validation'],
    ]
    for (const [status, code] of cases) {
      const err = httpAppError(status, 'bad key', 'https://unit.test/v1/chat/completions', 'm1')
      expect(err).toBeInstanceOf(AppError)
      expect((err as AppError).code).toBe(code)
      expect(err.message).toContain(`HTTP ${status}`)
      expect(err.message).toContain('https://unit.test/v1/chat/completions')
      expect(err.message).toContain('m1')
    }
  })

  it('chat 的 HTTP 错误经统一归类，不再抛裸 Error', async () => {
    const original = globalThis.fetch
    globalThis.fetch = (async () => new Response('unauthorized', { status: 401 })) as typeof fetch
    try {
      const err = await chat({ provider, messages: [] }).catch((e: unknown) => e)
      expect(err).toBeInstanceOf(AppError)
      expect((err as AppError).code).toBe('permission')
      expect((err as Error).message).toContain('API Key')
    } finally {
      globalThis.fetch = original
    }
  })
})

describe('probe（弹框测试连接）', () => {
  const originalFetch = globalThis.fetch

  it('两段成功：返回模型列表、对话回显与耗时', async () => {
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith('/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'm1' }, { id: 'm2' }] }), { status: 200 })
      }
      const body = JSON.parse(String(init?.body) ?? '{}') as Record<string, unknown>
      expect(body['max_tokens']).toBe(32)
      expect(body['stream']).toBe(false)
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }], model: body['model'] }), { status: 200 })
    }) as typeof fetch
    try {
      const res = await probe(provider, 'sk-test', 'm1')
      expect(res.ok).toBe(true)
      expect(res.models).toEqual(['m1', 'm2'])
      expect(res.reply).toBe('OK')
      expect(res.stages.models.ok).toBe(true)
      expect(res.stages.chat.ok).toBe(true)
      expect(res.message).toContain('连接正常')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('chat 阶段 401：返回结构化失败结果不抛错，提示含密钥排查建议', async () => {
    globalThis.fetch = (async (url: string | URL | Request) =>
      String(url).endsWith('/models')
        ? new Response(JSON.stringify({ data: [] }), { status: 200 })
        : new Response('unauthorized', { status: 401 })) as typeof fetch
    try {
      const res = await probe(provider, 'sk-bad', 'm1')
      expect(res.ok).toBe(false)
      expect(res.stages.models.ok).toBe(true)
      expect(res.stages.chat.ok).toBe(false)
      expect(res.message).toContain('API Key')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('/models 失败不阻断对话探测，结果仍标记模型列表不可用', async () => {
    let calls = 0
    globalThis.fetch = (async (url: string | URL | Request) => {
      calls++
      if (String(url).endsWith('/models')) return new Response('nope', { status: 404 })
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }], model: 'm1' }), { status: 200 })
    }) as typeof fetch
    try {
      const res = await probe(provider, undefined, 'm1')
      expect(calls).toBe(2)
      expect(res.ok).toBe(true)
      expect(res.models).toEqual([])
      expect(res.stages.models.ok).toBe(false)
      expect(res.message).toContain('模型列表不可用')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('默认模型业务失败后自动走回退模型（台账#256，与 chatWithFallback 同口径）', async () => {
    const chatModels: string[] = []
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith('/models')) return new Response(JSON.stringify({ data: [] }), { status: 200 })
      const body = JSON.parse(String(init?.body) ?? '{}') as Record<string, unknown>
      chatModels.push(String(body['model']))
      if (body['model'] === 'm1') return new Response('quota exceeded', { status: 403 })
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }], model: 'm2' }), { status: 200 })
    }) as typeof fetch
    try {
      const res = await probe({ ...provider, fallbackModel: 'm2' }, 'sk-test', 'm1')
      expect(chatModels).toEqual(['m1', 'm2'])
      expect(res.ok).toBe(true)
      expect(res.reply).toBe('OK')
      expect(res.stages.chat.ok).toBe(true)
      expect(res.stages.chat.message).toContain('回退成功')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('默认与回退模型均业务失败：合并两段原因返回，不抛错', async () => {
    globalThis.fetch = (async (url: string | URL | Request) =>
      String(url).endsWith('/models')
        ? new Response(JSON.stringify({ data: [] }), { status: 200 })
        : new Response('quota exceeded', { status: 403 })) as typeof fetch
    try {
      const res = await probe({ ...provider, fallbackModel: 'm2' }, 'sk-test', 'm1')
      expect(res.ok).toBe(false)
      expect(res.message).toContain('均失败')
      expect(res.message).toContain('默认模型 m1')
      expect(res.message).toContain('回退模型 m2')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('默认模型超时：链路不通，不再尝试回退模型', async () => {
    let chatCalls = 0
    globalThis.fetch = (async (url: string | URL | Request) => {
      if (String(url).endsWith('/models')) return new Response(JSON.stringify({ data: [] }), { status: 200 })
      chatCalls++
      return Promise.reject(new Error('connect ETIMEDOUT'))
    }) as typeof fetch
    try {
      const res = await probe({ ...provider, fallbackModel: 'm2' }, 'sk-test', 'm1')
      expect(chatCalls).toBe(1)
      expect(res.ok).toBe(false)
      expect(res.message).toContain('ETIMEDOUT')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('maxRetries 与 chatWithFallback 同口径：每模型重试 maxRetries 次后再回退', async () => {
    const chatModels: string[] = []
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith('/models')) return new Response(JSON.stringify({ data: [] }), { status: 200 })
      const body = JSON.parse(String(init?.body) ?? '{}') as Record<string, unknown>
      chatModels.push(String(body['model']))
      if (body['model'] === 'm1') return new Response('bad gateway', { status: 502 })
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }], model: 'm2' }), { status: 200 })
    }) as typeof fetch
    try {
      const res = await probe({ ...provider, fallbackModel: 'm2', maxRetries: 2 }, 'sk-test', 'm1')
      // m1 试 3 次（1 + 2 重试）后回退 m1... 链为 [m1, m2]，m1 共 3 次调用，随后 m2 成功
      expect(chatModels).toEqual(['m1', 'm1', 'm1', 'm2'])
      expect(res.ok).toBe(true)
      expect(res.stages.chat.message).toContain('回退成功')
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe('chatWithFallback（模型链回退）', () => {
  const originalFetch = globalThis.fetch
  const ok = (model: string): Response =>
    new Response(JSON.stringify({ choices: [{ message: { content: `来自${model}` } }], model }), { status: 200 })

  /** 可编程 mock：按调用序号返回 Responses，记录每次请求的 URL 与 body.model */
  function mockFetch(
    responses: (() => Response)[],
    log?: { urls: string[]; models: string[] },
  ): void {
    let call = 0
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      log?.urls.push(String(url))
      log?.models.push((JSON.parse(String(init?.body) ?? '{}') as { model?: string }).model ?? '')
      const make = responses[Math.min(call, responses.length - 1)] ?? (() => new Response('mock', { status: 500 }))
      call++
      return make()
    }) as typeof fetch
  }

  it('默认模型失败后回退到 fallbackModel，请求体使用对应模型名', async () => {
    const log = { urls: [] as string[], models: [] as string[] }
    mockFetch([() => new Response('model gone', { status: 404 }), () => ok('fb-model')], log)
    try {
      const res = await chatWithFallback(
        { provider: { ...provider, fallbackModel: 'fb-model' }, messages: [{ role: 'user', content: 'hi' }] },
        ['test-model', 'fb-model'],
      )
      expect(res.content).toBe('来自fb-model')
      expect(res.model).toBe('fb-model')
      expect(log.urls).toHaveLength(2)
      expect(log.models).toEqual(['test-model', 'fb-model'])
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('req.model（工具自选）在链首位时优先生效', async () => {
    const log = { urls: [] as string[], models: [] as string[] }
    mockFetch([() => ok('tool-model')], log)
    try {
      const res = await chatWithFallback(
        {
          provider: { ...provider, fallbackModel: 'fb-model' },
          model: 'tool-model',
          messages: [{ role: 'user', content: 'hi' }],
        },
        ['tool-model', 'test-model', 'fb-model'],
      )
      expect(res.content).toBe('来自tool-model')
      expect(log.urls).toHaveLength(1)
      expect(log.models).toEqual(['tool-model'])
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('重试次数生效：同一模型失败 2 次后第 3 次成功（retries=2）', async () => {
    const log = { urls: [] as string[], models: [] as string[] }
    mockFetch(
      [() => new Response('err1', { status: 500 }), () => new Response('err2', { status: 502 }), () => ok('test-model')],
      log,
    )
    try {
      const res = await chatWithFallback({ provider, messages: [{ role: 'user', content: 'hi' }] }, ['test-model'], 2)
      expect(res.model).toBe('test-model')
      expect(log.urls).toHaveLength(3)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('链上全部模型（含重试）失败后抛最后一个错误', async () => {
    const log = { urls: [] as string[], models: [] as string[] }
    mockFetch([() => new Response('down', { status: 503 })], log)
    try {
      await expect(
        chatWithFallback({ provider, messages: [] }, ['m1', 'm2'], 1),
      ).rejects.toThrow('HTTP 503')
      // (1+1 重试) × 2 模型 = 4 次
      expect(log.urls).toHaveLength(4)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('流式 delta 已输出后流中断：不重试不回退，立即抛错避免内容重复', async () => {
    let calls = 0
    globalThis.fetch = (async () => {
      calls++
      // 先发出一个 delta 分片，随后流中断——真实网络断流路径
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"半"}}]}\n\n'))
            // 异步断流：同步 error() 会清空已入队分片，无法触发 delta
            setTimeout(() => controller.error(new Error('stream broke')), 5)
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      )
    }) as typeof fetch
    try {
      const deltas: string[] = []
      await expect(
        chatWithFallback(
          {
            provider: { ...provider, fallbackModel: 'fb' },
            messages: [{ role: 'user', content: 'hi' }],
            onDelta: (d) => deltas.push(d),
          },
          ['test-model', 'fb'],
          2,
        ),
      ).rejects.toThrow('stream broke')
      expect(deltas.join('')).toBe('半')
      expect(calls).toBe(1)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('模型链去空去重；全空链直接报错', async () => {
    const log = { urls: [] as string[], models: [] as string[] }
    mockFetch([() => ok('test-model')], log)
    try {
      // [' ', 'test-model', 'test-model'] 去空去重后只调一次 test-model
      const res = await chatWithFallback({ provider, messages: [] }, [' ', 'test-model', 'test-model'])
      expect(res.model).toBe('test-model')
      expect(log.urls).toHaveLength(1)
      await expect(chatWithFallback({ provider, messages: [] }, ['', '  '])).rejects.toThrow('模型链为空')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('网络类失败立即停止：不重试不回退，同一链路重试无意义', async () => {
    let calls = 0
    globalThis.fetch = (async () => {
      calls++
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
    }) as typeof fetch
    try {
      const err = await chatWithFallback(
        { provider: { ...provider, fallbackModel: 'fb' }, messages: [] },
        ['m1', 'fb'],
        3,
      ).catch((e: unknown) => e)
      expect(err).toBeInstanceOf(AppError)
      expect((err as AppError).code).toBe('timeout')
      expect(calls).toBe(1)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe('三协议适配（台账#254 P1）', () => {
  const originalFetch = globalThis.fetch

  it('responses：请求用 input/max_output_tokens，正文取 output_text，思考链取 summary', async () => {
    let call: { url: string; init: RequestInit } | undefined
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      call = { url: String(url), init: init ?? {} }
      return new Response(JSON.stringify({
        model: 'agnes-3.0-pro',
        output: [
          { type: 'reasoning', summary: [{ summary_text: '想一想' }] },
          { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '答案' }] },
        ],
        usage: { input_tokens: 10, output_tokens: 5 },
      }), { status: 200 })
    }) as typeof fetch
    try {
      const res = await chat({
        provider: { ...provider, protocol: 'responses' },
        messages: [{ role: 'system', content: '你是助手' }, { role: 'user', content: '你好' }],
        maxTokens: 1024,
      })
      expect(res.content).toBe('答案')
      expect(res.reasoning).toBe('想一想')
      expect(res.usage?.promptTokens).toBe(10)
      expect(res.usage?.completionTokens).toBe(5)
      expect(call?.url).toBe('https://unit.test/v1/responses')
      const body = JSON.parse(String(call?.init.body) ?? '{}') as Record<string, unknown>
      expect(body['max_output_tokens']).toBe(1024)
      expect(body['messages']).toBeUndefined()
      const input = body['input'] as { role: string; content: { text?: string }[] }[]
      expect(input[0]?.role).toBe('system')
      expect(input[1]?.content[0]?.text).toBe('你好')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('messages：走 x-api-key + anthropic-version，system 抽到顶层，正文取 content[].text', async () => {
    let call: { url: string; init: RequestInit } | undefined
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      call = { url: String(url), init: init ?? {} }
      return new Response(JSON.stringify({
        model: 'claude-3',
        content: [{ type: 'text', text: '来自 Messages' }],
        usage: { input_tokens: 7, output_tokens: 3 },
      }), { status: 200 })
    }) as typeof fetch
    try {
      const res = await chat({
        provider: { ...provider, protocol: 'messages' },
        apiKey: 'sk-ant',
        messages: [{ role: 'system', content: '简洁回答' }, { role: 'user', content: '你好' }],
      })
      expect(res.content).toBe('来自 Messages')
      expect(res.usage?.promptTokens).toBe(7)
      expect(call?.url).toBe('https://unit.test/v1/messages')
      const h = call?.init.headers as Record<string, string>
      expect(h['x-api-key']).toBe('sk-ant')
      expect(h['anthropic-version']).toBe('2023-06-01')
      expect(h['authorization']).toBeUndefined()
      const body = JSON.parse(String(call?.init.body) ?? '{}') as Record<string, unknown>
      expect(body['system']).toBe('简洁回答')
      expect(body['max_tokens']).toBe(1024)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('chat：兼容 reasoning_content 思考链', async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({
      choices: [{ message: { content: '正文', reasoning_content: '思考' } }],
      model: 'test-model',
    }), { status: 200 })) as typeof fetch
    try {
      const res = await chat({ provider, messages: [] })
      expect(res.content).toBe('正文')
      expect(res.reasoning).toBe('思考')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('responses 流式：解析 response.output_text.delta', async () => {
    const sse = [
      'data: {"type":"response.output_text.delta","delta":"你"}',
      '',
      'data: {"type":"response.output_text.delta","delta":"好"}',
      '',
      'data: [DONE]',
      '',
    ].join('\n')
    globalThis.fetch = (async () => new Response(sse, {
      status: 200, headers: { 'content-type': 'text/event-stream' },
    })) as typeof fetch
    try {
      const deltas: string[] = []
      const res = await chat({
        provider: { ...provider, protocol: 'responses' },
        messages: [{ role: 'user', content: 'hi' }],
        onDelta: (d) => deltas.push(d),
      })
      expect(deltas.join('')).toBe('你好')
      expect(res.content).toBe('你好')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('messages 流式：解析 content_block_delta.text_delta', async () => {
    const sse = [
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"OK"}}',
      '',
      'data: [DONE]',
      '',
    ].join('\n')
    globalThis.fetch = (async () => new Response(sse, {
      status: 200, headers: { 'content-type': 'text/event-stream' },
    })) as typeof fetch
    try {
      const deltas: string[] = []
      const res = await chat({
        provider: { ...provider, protocol: 'messages' },
        messages: [{ role: 'user', content: 'hi' }],
        onDelta: (d) => deltas.push(d),
      })
      expect(deltas.join('')).toBe('OK')
      expect(res.content).toBe('OK')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('非法 protocol 回落 chat 端点', async () => {
    let url = ''
    globalThis.fetch = (async (u: string | URL | Request) => {
      url = String(u)
      return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 })
    }) as typeof fetch
    try {
      await chat({ provider: { ...provider, protocol: 'unknown' as never }, messages: [] })
      expect(url).toBe('https://unit.test/v1/chat/completions')
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe('P2 场景扩展（视频 / 工具调用 / Provider 级超时）', () => {
  const originalFetch = globalThis.fetch
  const weatherTool: ChatTool = {
    type: 'function',
    function: {
      name: 'get_weather',
      description: '查询天气',
      parameters: { type: 'object', properties: { city: { type: 'string' } } },
    },
  }

  it('chat：video_url 分片原样进入请求体', async () => {
    let call: RequestInit | undefined
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      call = init
      return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 })
    }) as typeof fetch
    try {
      await chat({
        provider,
        messages: [{ role: 'user', content: [
          { type: 'text', text: '描述视频' },
          { type: 'video_url', video_url: { url: 'data:video/mp4;base64,AAAA' } },
        ] }],
      })
      const body = JSON.parse(String(call?.body) ?? '{}') as { messages: { content: { type: string }[] }[] }
      expect(body['messages'][0]?.content[1]?.type).toBe('video_url')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('chat：tools/tool_choice 进入请求体并解析 tool_calls', async () => {
    let call: RequestInit | undefined
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      call = init
      return new Response(JSON.stringify({
        choices: [{ message: {
          content: '',
          tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'get_weather', arguments: '{"city":"北京"}' } }],
        } }],
        model: 'test-model',
      }), { status: 200 })
    }) as typeof fetch
    try {
      const res = await chat({
        provider,
        messages: [{ role: 'user', content: '北京天气' }],
        tools: [weatherTool],
        toolChoice: 'auto',
      })
      const body = JSON.parse(String(call?.body) ?? '{}') as Record<string, unknown>
      expect(body['tools']).toEqual([weatherTool])
      expect(body['tool_choice']).toBe('auto')
      expect(res.toolCalls?.[0]?.function.name).toBe('get_weather')
      expect(res.toolCalls?.[0]?.function.arguments).toBe('{"city":"北京"}')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('messages：工具转 input_schema，tool_use 解析为统一 toolCalls', async () => {
    let call: RequestInit | undefined
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      call = init
      return new Response(JSON.stringify({
        model: 'claude-3',
        content: [
          { type: 'text', text: '' },
          { type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: { city: '广州' } },
        ],
      }), { status: 200 })
    }) as typeof fetch
    try {
      const res = await chat({
        provider: { ...provider, protocol: 'messages' },
        apiKey: 'sk-ant',
        messages: [{ role: 'user', content: '广州天气' }],
        tools: [weatherTool],
        toolChoice: 'required',
      })
      const body = JSON.parse(String(call?.body) ?? '{}') as { tools: { input_schema?: unknown; name: string }[]; tool_choice: unknown }
      expect(body['tools'][0]?.name).toBe('get_weather')
      expect(body['tools'][0]?.input_schema).toBeDefined()
      expect(body['tool_choice']).toEqual({ type: 'any' })
      expect(res.toolCalls?.[0]?.id).toBe('toolu_1')
      expect(res.toolCalls?.[0]?.function.arguments).toBe('{"city":"广州"}')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('chat 流式：tool_calls 分片拼装为完整 arguments', async () => {
    const sse = [
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_9","type":"function","function":{"name":"get_weather","arguments":""}}]}}]}',
      '',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"city\\":"}}]}}]}',
      '',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"上海\\"}"}}]}}]}',
      '',
      'data: [DONE]',
      '',
    ].join('\n')
    globalThis.fetch = (async () => new Response(sse, {
      status: 200, headers: { 'content-type': 'text/event-stream' },
    })) as typeof fetch
    try {
      const deltas: string[] = []
      const res = await chat({
        provider,
        messages: [{ role: 'user', content: '上海天气' }],
        tools: [weatherTool],
        onDelta: (d) => deltas.push(d),
      })
      expect(deltas.join('')).toBe('')
      expect(res.toolCalls).toHaveLength(1)
      expect(res.toolCalls?.[0]?.id).toBe('call_9')
      expect(res.toolCalls?.[0]?.function.name).toBe('get_weather')
      expect(res.toolCalls?.[0]?.function.arguments).toBe('{"city":"上海"}')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('Provider 级 timeoutMs 覆盖全局 req.timeoutMs', async () => {
    globalThis.fetch = (async (_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('The operation was aborted due to timeout')), { once: true })
    })) as typeof fetch
    try {
      const err = await chat({
        provider: { ...provider, timeoutMs: 25 },
        messages: [],
        timeoutMs: 5000,
      }).catch((e: unknown) => e)
      expect(err).toBeInstanceOf(AppError)
      expect((err as AppError).code).toBe('timeout')
      expect((err as Error).message).toContain('25ms')
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
