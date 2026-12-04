import { describe, expect, it } from 'vitest'
import { fieldLabelOf, renderErrorHint, traceRenderError } from './render-error'

const source = (line21: string) => Array.from({ length: 21 }, (_, i) => (i === 20 ? line21 : `line${i + 1}`)).join('\n')
const undefinedErr = (line: number, col: number) =>
  new Error(`(unknown path) [Line ${line}, Column ${col}]\n  attempted to output null or undefined value`)

describe('traceRenderError', () => {
  it('从错误行号回源码提取 {{ }} 字段名，并查 fields 声明带出中文 label', () => {
    const hint = traceRenderError(source('    <title>{{ subject }}</title>'), undefinedErr(21, 12), [
      { key: 'subject', label: '邮件主题' },
    ])
    expect(hint).toEqual({
      line: 21, key: 'subject', label: '邮件主题',
      detail: '第 21 行字段「subject / 邮件主题」',
    })
  })

  it('支持 {% if field %} 形式', () => {
    const hint = traceRenderError(source('  {% if preheader %}<p>x</p>{% endif %}'), undefinedErr(21, 4))
    expect(hint.key).toBe('preheader')
  })

  it('行内找不到变量名时只报行号，不臆测', () => {
    const hint = traceRenderError(source('  <div>static text</div>'), undefinedErr(21, 4))
    expect(hint).toEqual({ line: 21, key: undefined, label: undefined, detail: '第 21 行' })
  })

  it('错误无行号信息时报未知位置', () => {
    expect(traceRenderError('x', new Error('boom')).detail).toBe('未知位置（原始错误见控制台）')
  })
})

describe('renderErrorHint', () => {
  it('strict 缺值：模板「X」第 N 行字段「key / 中文名」未填或缺失声明', () => {
    expect(renderErrorHint('模板', '标准默认骨架', source('<title>{{ subject }}</title>'), undefinedErr(21, 12), [
      { key: 'subject', label: '邮件主题' },
    ])).toBe('模板「标准默认骨架」第 21 行字段「subject / 邮件主题」未填或缺失声明')
  })

  it('其它错误（语法错等）：带对象名 + 首行原始错误，不臆测字段', () => {
    expect(renderErrorHint('片段', 'image-card', 'x', new Error('unexpected token\nmore detail')))
      .toBe('片段「image-card」渲染失败：unexpected token')
  })
})

describe('fieldLabelOf', () => {
  it('宽松 fields（含非对象项）按 key 查 label', () => {
    expect(fieldLabelOf([null, 'x', { key: 'a', label: '中文A' }], 'a')).toBe('中文A')
    expect(fieldLabelOf([{ key: 'a' }], 'a')).toBeUndefined()
  })
})
