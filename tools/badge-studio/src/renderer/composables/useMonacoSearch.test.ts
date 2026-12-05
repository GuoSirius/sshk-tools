import { describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick } from 'vue'
import { MONACO_HIT_CLASS, useMonacoSearch, type MonacoEditorLike } from './useMonacoSearch'

vi.mock('element-plus', () => ({ ElMessage: { warning: vi.fn() } }))

function fakeEditor(matches: string[]) {
  const clear = vi.fn()
  const setSelection = vi.fn()
  const revealRangeInCenter = vi.fn()
  const focus = vi.fn()
  const editor: MonacoEditorLike = {
    getModel: () => ({
      findMatches: () => matches.map((m) => ({ range: { text: m } })),
    }),
    setSelection,
    revealRangeInCenter,
    createDecorationsCollection: (decs) => {
      expect(decs.every((d) => d.options.className === MONACO_HIT_CLASS)).toBe(true)
      return { clear }
    },
    focus,
  }
  return { editor, clear, setSelection, revealRangeInCenter, focus }
}

describe('useMonacoSearch', () => {
  it('逐处推进并循环回绕，装饰命中类名正确', async () => {
    const { editor, clear } = fakeEditor(['a', 'b', 'c'])
    const scope = effectScope(true)
    const api = scope.run(() => useMonacoSearch())!
    api.editorRef.value = { getEditor: () => editor }
    api.search.value = 'abc'

    api.locate()
    await nextTick()
    expect(api.searchPos.value).toEqual({ index: 1, total: 3 })
    api.locate()
    await nextTick()
    expect(api.searchPos.value?.index).toBe(2)
    api.locate(); api.locate()
    await nextTick()
    expect(api.searchPos.value?.index).toBe(1) // 3 处后回绕
    expect(clear).toHaveBeenCalled()
    scope.stop()
  })

  it('换搜索词重置游标', async () => {
    const { editor } = fakeEditor(['x', 'y'])
    const scope = effectScope(true)
    const api = scope.run(() => useMonacoSearch())!
    api.editorRef.value = { getEditor: () => editor }
    api.locate('first'); api.locate('first')
    await nextTick()
    expect(api.searchPos.value?.index).toBe(2)
    api.locate('second')
    await nextTick()
    expect(api.searchPos.value?.index).toBe(1)
    scope.stop()
  })

  it('无编辑器实例时静默返回', async () => {
    const scope = effectScope(true)
    const api = scope.run(() => useMonacoSearch())!
    api.search.value = 'abc'
    api.locate()
    await nextTick()
    expect(api.searchPos.value).toBeNull()
    scope.stop()
  })
})
