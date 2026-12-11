import { ElMessageBox } from 'element-plus'

/**
 * 快速确认薄封装（审计 C1 · 2026-12-11 定标）：同步/单步危险操作的统一入口。
 *
 * 与 ConfirmDialog.vue 的分工：
 * - 本函数：删一条/撤一个/清空/退出等「一步确认」——统一双禁选项、危险语义色与按钮文案；
 * - ConfirmDialog：需展示目标清单/多步后果的复杂异步确认。
 *
 * 返回 true=用户确认、false=取消（吞掉 MessageBox 的取消 rejection，调用方无需 try/catch）。
 * 双禁选项在此写死，调用方无法漏配——check-dialogs.mjs 同时守 door。
 */
export async function confirmAction(options: {
  message: string
  title?: string
  type?: 'warning' | 'error' | 'info'
  confirmText?: string
  cancelText?: string
}): Promise<boolean> {
  try {
    await ElMessageBox.confirm(options.message, options.title ?? '操作确认', {
      type: options.type ?? 'warning',
      showClose: false,
      closeOnClickModal: false,
      closeOnPressEscape: false,
      confirmButtonText: options.confirmText ?? '确认',
      cancelButtonText: options.cancelText ?? '取消',
    })
    return true
  } catch {
    return false
  }
}
