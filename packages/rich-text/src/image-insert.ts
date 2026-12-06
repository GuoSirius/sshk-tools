/**
 * 富文本图片异步插入的选区锚定（2026-12-06 粘贴图片错位修复）。
 *
 * 根因：上传/弹框是异步的，期间编辑器失焦、内部 selection 快照可能丢失或被改写。
 * wangEditor 的 focus() 在没有快照时会选中文档【开头】（@wangeditor/core 1.1.19 实测），
 * 于是等上传完成后再插入，图片就跑到了最前面。
 *
 * 方案：在 customUpload 的【同步阶段】（粘贴回调还在编辑器 selection 上）克隆光标 Range，
 * 异步完成后按该 Range 恢复插入；插入后从编辑器读取新的 selection 作为同批下一张的落点，
 * 保证多图按粘贴顺序排列。只做类型导入，不在纯逻辑层引入 wangEditor 运行时。
 */
import type { IDomEditor, SlateRange } from '@wangeditor/editor'

export type ImageInsertRange = SlateRange

/** 捕获粘贴位置。必须在异步等待之前调用，晚于弹框/await 就拿不到真实光标了 */
export function captureImageInsertRange(editor: IDomEditor): ImageInsertRange | null {
  const s = editor.selection
  if (!s) return null
  return {
    anchor: { path: [...s.anchor.path], offset: s.anchor.offset },
    focus: { path: [...s.focus.path], offset: s.focus.offset },
  }
}

/** 恢复粘贴位置（用于「先上传、再由 insertFn 插入」的钩子通道） */
export function restoreImageInsertRange(editor: IDomEditor, at: ImageInsertRange | null): boolean {
  if (!at) return false
  editor.select(at)
  return editor.selection !== null
}

/**
 * 在粘贴位置直接插入图片节点（图片库通道）。
 * 刻意不调用 editor.focus()：无快照时它会把选区打到文档开头，正是错位根因。
 */
export function insertImageAtRange(editor: IDomEditor | undefined, url: string, at: ImageInsertRange | null): boolean {
  if (!editor) return false
  try {
    if (at) editor.select(at)
    else if (!editor.selection) return false
    const node = { type: 'image', src: url, alt: '', style: {}, children: [{ text: '' }] }
    editor.insertNode(node)
    // insertNode 默认不改选区；前移一个单位越过 void 图片，让调用方取到下一张的落点。
    // 前移失败不影响本次插入结果，不能让调用方误判失败再走 insertFn 重复插入。
    try {
      editor.move(1)
    } catch {
      /* 忽略：仅影响同批下一张的落点 */
    }
    return true
  } catch {
    return false
  }
}

/**
 * 粘贴上传异常分类（2026-12-06）：B 类内容寻址判重命中不是失败——目标已有同内容文件，
 * 直接复用其 URL（plans/15 §1.2 幂等跳过）；其余才是真实失败，必须把原因带给用户。
 */
export function classifyPasteUploadError(err: unknown): { url?: string; reason?: string } {
  const e = err as { code?: string; url?: string; message?: string } | null
  if (e?.code === 'duplicate' && typeof e.url === 'string' && e.url) return { url: e.url }
  return { reason: e?.message ?? String(err) }
}

/** dev 主进程被重编译后懒加载 chunk 失效的专属提示（日志原文承载判据，避免误判其它失败） */
export function isStaleMainProcessError(reason: string): boolean {
  return reason.includes('云 SDK 未就绪') || reason.includes('重启 pnpm dev')
}
