import { inject, provide } from 'vue'

/**
 * 工具内菜单跳转（2026-12-04）：工具深层组件引导用户去本工具其它页面（如导入生成后去邮件管理），
 * 由宿主 provide 路由跳转函数、工具 inject 消费——避免工具包反向依赖 vue-router（check-boundaries 铁律）。
 * 与 useToolId 同范式：键唯一、未注入时 no-op，不抛错。
 */
const TOOL_NAV_KEY = Symbol('sshk:toolNav')

export type ToolNavFn = (menu: string) => void

/** 宿主 App.vue 调用：传入按当前 toolId 跳转到指定菜单的函数 */
export function provideToolNav(fn: ToolNavFn): void {
  provide(TOOL_NAV_KEY, fn)
}

/** 工具内任意深层组件调用：跳到本工具指定菜单；宿主未注入时静默 no-op */
export function useToolNav(): ToolNavFn {
  return inject<ToolNavFn>(TOOL_NAV_KEY, () => {})
}
