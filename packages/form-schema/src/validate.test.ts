/**
 * 数据模型校验测试：富文本「视觉为空即空值」口径（2026-12-04）。
 * 编辑器删空后回写 `<p><br></p>`，required 校验此前把它当有值放行。
 */
import { describe, expect, it } from 'vitest'
import { validateModel } from './validate'

const fields = [
  { key: 'summary', label: '文献小节', type: 'richtext' as const, required: true },
  { key: 'title', label: '标题', type: 'input' as const, required: true },
]

describe('validateModel 富文本判空口径（2026-12-04）', () => {
  it('删空后回写的空 p 标签按必填拦截', () => {
    expect(validateModel(fields, { summary: '<p><br></p>', title: '标题' }).summary).toBe('文献小节必填')
    expect(validateModel(fields, { summary: '<p>&nbsp;</p>', title: '标题' }).summary).toBe('文献小节必填')
  })

  it('有文字或纯图片富文本放行', () => {
    expect(validateModel(fields, { summary: '<p>正文</p>', title: '标题' })).toEqual({})
    expect(validateModel(fields, { summary: '<p><img src="x.png"></p>', title: '标题' })).toEqual({})
  })

  it('普通文本字段不受影响：字面 HTML 文本仍算有值', () => {
    expect(validateModel(fields, { summary: '<p>正文</p>', title: '<b>加粗</b>' })).toEqual({})
  })
})
