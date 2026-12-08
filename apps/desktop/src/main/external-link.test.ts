import { describe, expect, it } from 'vitest'
import { classifyNavigation } from './external-link'

const APP_URL = 'app://renderer/index.html'
const DEV_URL = 'http://localhost:5173/'

describe('classifyNavigation（外链导航判定）', () => {
  it('应用入口与本地预览协议放行', () => {
    expect(classifyNavigation('app://renderer/index.html#/tools', APP_URL)).toEqual({ kind: 'allow' })
    expect(classifyNavigation('localres:///C:/Users/x/a.png', APP_URL)).toEqual({ kind: 'allow' })
    expect(classifyNavigation('about:blank', APP_URL)).toEqual({ kind: 'allow' })
    expect(classifyNavigation('http://localhost:5173/#/app/admin', DEV_URL)).toEqual({ kind: 'allow' })
  })

  it('http(s) 外链判定为 external 并保留完整 URL', () => {
    const url = 'https://apihub.agnes-ai.com/v1/chat/completions'
    expect(classifyNavigation(url, APP_URL)).toEqual({ kind: 'external', url })
    expect(classifyNavigation('http://example.com/a?b=1#c', DEV_URL)).toEqual({
      kind: 'external', url: 'http://example.com/a?b=1#c',
    })
  })

  it('dev server 跨协议/跨 host 不得按字符串前缀放行', () => {
    expect(classifyNavigation('https://localhost:5173/', DEV_URL)).toEqual({
      kind: 'external', url: 'https://localhost:5173/',
    })
    expect(classifyNavigation('http://evil.com/?next=http://localhost:5173/', DEV_URL)).toEqual({
      kind: 'external', url: 'http://evil.com/?next=http://localhost:5173/',
    })
  })

  it('app:// 改 host 不得伪装成内部入口', () => {
    expect(classifyNavigation('app://evil/index.html', APP_URL)).toEqual({ kind: 'block' })
  })

  it('file/javascript/畸形协议一律拦截，禁止系统浏览器之外的本地访问', () => {
    expect(classifyNavigation('file:///C:/Windows/win.ini', APP_URL)).toEqual({ kind: 'block' })
    expect(classifyNavigation('javascript:alert(1)', APP_URL)).toEqual({ kind: 'block' })
    expect(classifyNavigation('data:text/html,<h1>x</h1>', APP_URL)).toEqual({ kind: 'block' })
    expect(classifyNavigation('not a url', APP_URL)).toEqual({ kind: 'block' })
  })
})
