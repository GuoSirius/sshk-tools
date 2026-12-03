/** 拖拽上传与应用内排序的判定（纯函数，无 Vue 依赖，便于单测）。
 *
 * 应用内元素拖拽（vue-draggable-plus / SortableJS 排序）的 dataTransfer.types
 * 只有 text/plain 等网页类型、不含 Files；这类 drop 必须静默放行给目标组件，
 * 否则文件管理的 window capture 监听会误弹「未拿到文件」警告。
 * types 为空或缺失（系统拦截场景）仍按文件拖拽走诊断提示，不静默吞掉。 */
export function isInPageDragTypes(types: readonly string[] | null | undefined): boolean {
  return Boolean(types && types.length && !types.includes('Files'))
}
