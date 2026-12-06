import { describe, expect, it, vi } from 'vitest'
import type { IDomEditor, SlateRange } from '@wangeditor/editor'
import {
  captureImageInsertRange,
  classifyPasteUploadError,
  insertImageAtRange,
  isStaleMainProcessError,
  restoreImageInsertRange,
} from './image-insert'

const cursor: SlateRange = {
  anchor: { path: [0, 1], offset: 3 },
  focus: { path: [0, 1], offset: 3 },
}

function makeEditor() {
  const inserted: unknown[] = []
  const editor = {
    selection: cursor as SlateRange | null,
    select: vi.fn((range: SlateRange) => { editor.selection = range }),
    insertNode: vi.fn((node: unknown) => { inserted.push(node) }),
    move: vi.fn(),
    // 退化到 focus() 兜底会选中文档开头——一旦被调用立即让测试失败
    focus: vi.fn(() => { throw new Error('focus() 不应被调用') }),
  }
  return { editor: editor as unknown as IDomEditor, fake: editor, inserted }
}

describe('粘贴图片选区锚定', () => {
  it('异步上传后按粘贴瞬间捕获的位置插入，不调用 focus()', () => {
    const { editor, fake, inserted } = makeEditor()
    const at = captureImageInsertRange(editor)
    // 模拟弹框夺焦 + await 上传期间选区丢失
    fake.selection = null

    expect(insertImageAtRange(editor, 'localres://a.png', at)).toBe(true)
    expect(fake.select).toHaveBeenCalledWith(cursor)
    expect(at).not.toBe(cursor) // 快照是克隆，不受后续编辑器变更影响
    expect(fake.focus).not.toHaveBeenCalled()
    expect(fake.move).toHaveBeenCalledWith(1)
    expect(inserted).toEqual([{ type: 'image', src: 'localres://a.png', alt: '', style: {}, children: [{ text: '' }] }])
  })

  it('同批多图使用插入后更新的落点，不叠回原始光标', () => {
    const { editor, fake } = makeEditor()
    const first = captureImageInsertRange(editor)!
    insertImageAtRange(editor, 'a.png', first)
    // 模拟组件从编辑器读取插入后的 selection 作为下一张落点
    const advanced: SlateRange = {
      anchor: { path: [0, 2], offset: 0 },
      focus: { path: [0, 2], offset: 0 },
    }
    fake.selection = advanced
    const second = captureImageInsertRange(editor)

    insertImageAtRange(editor, 'b.png', second)
    expect(fake.select).toHaveBeenNthCalledWith(1, cursor)
    expect(fake.select).toHaveBeenNthCalledWith(2, advanced)
    expect(fake.selection).toEqual(advanced)
  })

  it('前移选区失败不算插入失败，避免重复插入', () => {
    const { editor, fake, inserted } = makeEditor()
    fake.move.mockImplementationOnce(() => { throw new Error('move failed') })

    expect(insertImageAtRange(editor, 'a.png', captureImageInsertRange(editor))).toBe(true)
    expect(inserted).toHaveLength(1)
  })

  it('没有捕获到光标且编辑器无选区时不猜位置、不插入', () => {
    const { editor, fake } = makeEditor()
    fake.selection = null

    expect(captureImageInsertRange(editor)).toBeNull()
    expect(insertImageAtRange(editor, 'a.png', null)).toBe(false)
    expect(fake.insertNode).not.toHaveBeenCalled()
  })

  it('判重命中复用已有 URL，不算上传失败', () => {
    const dup = Object.assign(new Error('目标位置已有相同内容：a.png'), {
      code: 'duplicate',
      url: 'https://cdn.example.com/a.png',
    })
    expect(classifyPasteUploadError(dup)).toEqual({ url: 'https://cdn.example.com/a.png' })
    expect(classifyPasteUploadError(new Error('云 SDK 未就绪（ali-oss）')).reason).toContain('云 SDK 未就绪')
    expect(classifyPasteUploadError(null).reason).toBe('null')
  })

  it('识别 dev 主进程 chunk 失效的专属提示', () => {
    expect(isStaleMainProcessError('云 SDK 未就绪（ali-oss）：Cannot find module chunks/client-x.js')).toBe(true)
    expect(isStaleMainProcessError('重启 pnpm dev 即可恢复')).toBe(true)
    expect(isStaleMainProcessError('网络超时')).toBe(false)
  })

  it('钩子通道在异步上传前恢复选区', () => {
    const { editor, fake } = makeEditor()
    const at = captureImageInsertRange(editor)
    fake.selection = null

    expect(restoreImageInsertRange(editor, at)).toBe(true)
    expect(fake.selection).toEqual(cursor)
    expect(fake.focus).not.toHaveBeenCalled()
    expect(restoreImageInsertRange(editor, null)).toBe(false)
  })
})
