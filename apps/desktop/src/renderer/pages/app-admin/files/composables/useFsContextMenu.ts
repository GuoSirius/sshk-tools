import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { clampFloatingPosition, type FsEntry } from '@sshk/shared'

/**
 * 网格视图右键菜单（用户 2026-11-18：卡片展示同所有行操作，P4-4 自 FileExplorerPage 拆出）。
 * 行为契约（与原页面逐字一致）：
 * - 菜单渲染后按实际尺寸自动翻转/钳制到视口内（空间不足时左/上翻转），避免贴底/贴右被裁切。
 * - 事件委托：原生菜单从 li 的 data-command 读取命令（不走 el-dropdown 的 command 分发）。
 * - window click/contextmenu 关闭：右键另一个卡片时由其自身 handler 重新开菜单，不先关。
 */
export function useFsContextMenu(runCommand: (cmd: string, entry: FsEntry) => void) {
  const ctxMenu = ref<{ x: number; y: number; entry: FsEntry } | null>(null)
  /** 快速连续右键时，只有最后一次打开才允许定位（旧 nextTick 不覆盖新坐标） */
  let menuSeq = 0
  function openCtxMenu(entry: FsEntry, e: MouseEvent): void {
    const x = e.clientX
    const y = e.clientY
    const seq = ++menuSeq
    ctxMenu.value = { x, y, entry }
    void nextTick(() => {
      if (seq !== menuSeq || !ctxMenu.value) return
      const el = document.querySelector<HTMLElement>('.fs-ctx')
      if (!el) return
      const pos = clampFloatingPosition(
        x, y,
        { width: el.offsetWidth, height: el.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      )
      ctxMenu.value = { x: pos.x, y: pos.y, entry }
    })
  }
  function ctxRun(cmd: string): void {
    const entry = ctxMenu.value?.entry
    ctxMenu.value = null
    if (entry) runCommand(cmd, entry)
  }
  /** 事件委托：原生菜单从 li 的 data-command 读取命令（不走 el-dropdown 的 command 分发） */
  function ctxClick(e: MouseEvent): void {
    const item = (e.target as HTMLElement | null)?.closest?.('.fs-ctx-menu li')
    if (!item || item.classList.contains('is-disabled')) return
    const cmd = item.getAttribute('data-command')
    if (cmd) ctxRun(cmd)
  }
  function onWindowCtxMaybeClose(e: Event): void {
    // 右键另一个卡片时由其自身 handler 重新开菜单，不先关
    if (e.type === 'contextmenu' && (e.target as HTMLElement | null)?.closest?.('.fs-cell')) return
    ctxMenu.value = null
  }
  /** Escape 关闭（页面键盘处理调用） */
  function closeCtxMenu(): void {
    ctxMenu.value = null
  }

  // 网格右键菜单：点击任意处 / 在非卡片处右键 / Escape 关闭
  onMounted(() => {
    window.addEventListener('click', onWindowCtxMaybeClose)
    window.addEventListener('contextmenu', onWindowCtxMaybeClose)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('click', onWindowCtxMaybeClose)
    window.removeEventListener('contextmenu', onWindowCtxMaybeClose)
  })

  return { ctxMenu, openCtxMenu, ctxClick, closeCtxMenu }
}

export type FsContextMenuApi = ReturnType<typeof useFsContextMenu>
