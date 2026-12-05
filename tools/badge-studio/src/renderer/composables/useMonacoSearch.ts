/**
 * Monaco HTML 搜索定位（GeneratePage 抽取 · D-新3 大文件拆分）。
 *
 * 职责单一：在 Monaco 编辑器里查找字符串 → 全量装饰高亮 → 逐处推进选中并居中。
 * 与页面业务（海报配置/统计表/最近使用）零耦合，仅依赖编辑器实例引用与 ElMessage 提示。
 * 从 GeneratePage.vue 原样迁移，行为不变（搜索词切换重置游标、循环推进、装饰清理）。
 */
import { ref, type Ref } from 'vue'
import { ElMessage } from 'element-plus'

/** Monaco 编辑器最小结构面（只声明本 composable 用到的方法，便于测试注入） */
export interface MonacoEditorLike {
  getModel(): { findMatches: (
    searchString: string, searchOnlyEditableRange: boolean, isRegex: boolean,
    matchCase: boolean, wordSeparators: string | null, captureMatches: boolean,
    limitResultCount: number,
  ) => { range: unknown }[] } | null
  setSelection(range: unknown): void
  revealRangeInCenter(range: unknown): void
  createDecorationsCollection(decorations: { range: unknown; options: Record<string, unknown> }[]): { clear(): void }
  focus(): void
}

export interface MonacoSearchReturn {
  /** 绑到 CodeEditor 组件 ref（暴露 getEditor） */
  editorRef: Ref<{ getEditor: () => MonacoEditorLike | null } | null>
  /** 搜索框 v-model */
  search: Ref<string>
  /** 命中位置 {index,total}，无命中/未搜索为 null */
  searchPos: Ref<{ index: number; total: number } | null>
  /** 查找/定位到下一处（term 缺省用 search 值） */
  locate: (term?: string) => void
}

/** 搜索命中装饰类名（全局非 scoped 样式配套，见 GeneratePage.vue <style> 段） */
export const MONACO_HIT_CLASS = 'badge-search-hit'
const MAX_MATCHES = 5000

export function useMonacoSearch(): MonacoSearchReturn {
  const editorRef = ref<{ getEditor: () => MonacoEditorLike | null } | null>(null)
  const search = ref('')
  const searchPos = ref<{ index: number; total: number } | null>(null)
  let lastTerm = ''
  let cursor = -1
  let decorations: { clear(): void } | null = null

  function locate(term?: string): void {
    const query = term || search.value.trim()
    if (!query) { ElMessage.warning('请输入搜索内容（url 片段 / 文字 / 属性名）'); return }
    if (query !== lastTerm) { lastTerm = query; cursor = -1 }
    const editor = editorRef.value?.getEditor()
    const model = editor?.getModel()
    if (!editor || !model) return
    const matches = model.findMatches(query, false, false, true, null, false, MAX_MATCHES)
    if (matches.length === 0) { ElMessage.warning('未在 HTML 中找到：' + query); return }
    cursor = (cursor + 1) % matches.length
    const range = matches[cursor]?.range
    decorations?.clear()
    decorations = editor.createDecorationsCollection(
      matches.map((m) => ({ range: m.range, options: { className: MONACO_HIT_CLASS, isWholeLine: false } })),
    )
    editor.setSelection(range)
    editor.revealRangeInCenter(range)
    editor.focus()
    searchPos.value = { index: cursor + 1, total: matches.length }
  }

  return { editorRef, search, searchPos, locate }
}
