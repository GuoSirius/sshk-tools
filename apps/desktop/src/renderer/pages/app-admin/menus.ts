import type { ToolMenu } from '@sshk/shared'

/**
 * 应用管理菜单树单一真相源（2026-12-05 L-1 重构 · 第四轮 CodeReview）：
 * 原先菜单树 / 图标 / PAGE_META / 页面分发四处硬编码在 AppAdminPage.vue（500 行），
 * 新增一页要改 3 处。现合并为一份带 meta 的菜单数据，页面组件走 glob 按 id 发现，
 * 新增纯展示页只需在此加节点 + pages/ 下放同名组件，壳零改动。
 *
 * - meta.title/description：三模块页头（settings 组 4 页自管页头，meta 仅留注释用途）；
 * - meta.page：页面组件 glob key（对应 ./{module}/pages/<key>.vue 或 settings/<key>.vue）；
 *   settings 组 4 页与 3 个工具设置页（*_config）不走 glob，由壳显式分发（带 emit/props）。
 * - devOnly：dev 恒显；打包版由 app.developerMode 控制（不进 shared 菜单契约）。
 */

/** 菜单图标（Stroke 线条风格，同 SidebarMenu；复用原三工具 manifest 图标 + 转译 EP 图标） */
const I = {
  filesGroup: 'M3 7V5a2 2 0 012-2h4l2 2h8a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7zM3 7h18',
  files: 'M3 5h18v14H3zM3 9h18M10 9v10M13 12h4M13 15h4',
  contents: 'M4 4h16v16H4zM8 9h8M8 13h8M8 17h5',
  profiles: 'M12 15V4M8 8l4-4 4 4M4 20h16',
  modelsGroup: 'M9 9h6v6H9zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4',
  providers: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',
  chat: 'M4 5h16v11H9l-5 4z',
  usage: 'M4 20h16M6 20V10M11 20V4M16 20v-7M21 20V8',
  shareGroup: 'M18 5a3 3 0 100 6 3 3 0 100-6zM6 10a3 3 0 100 6 3 3 0 100-6zM18 15a3 3 0 100 6 3 3 0 100-6zM8.6 13.7l6.8 3.9M15.4 6.5L8.6 10.3',
  routes: 'M4 18h5c4 0 4-12 8-12h3M4 18h.01M20 6h.01',
  logs: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  service: 'M7 17h10a3.5 3.5 0 00.6-6.95A5 5 0 007.9 8.6 4 4 0 007 17z',
  mounts: 'M9.5 13.5l5-5M8 12l-2.2 2.2a3.3 3.3 0 104.7 4.7L12.7 16.7M16 12l2.2-2.2a3.3 3.3 0 10-4.7-4.7L11.3 7.3',
  proxies: 'M4 8h13M14 5l3 3-3 3M20 16H7M10 13l-3 3 3 3',
  formsGroup: 'M8 4h8v3H8zM6 5H4v17h16V5h-2M9 12h6M9 16h6',
  forms: 'M6 2h9l5 5v15H6zM14 2v6h6M9 13h6M9 17h6',
  controls: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  settingsGroup: 'M3 7h8M11 7a2 2 0 104 0 2 2 0 10-4 0M15 7h6M3 17h4M7 17a2 2 0 104 0 2 2 0 10-4 0M11 17h10',
  general: 'M12 8a4 4 0 100 8 4 4 0 000-8zm8.4 3.1l2-.6-1-3.4-2 .6a8 8 0 00-1.2-1.2l.6-2-3.4-1-.6 2a8 8 0 00-1.7 0l-.6-2-3.4 1 .6 2a8 8 0 00-1.2 1.2l-2-.6-1 3.4 2 .6a8 8 0 000 1.7l-2 .6 1 3.4 2-.6c.4.4.8.8 1.2 1.2l-.6 2 3.4 1 .6-2a8 8 0 001.7 0l.6 2 3.4-1-.6-2c.4-.4.8-.8 1.2-1.2l2 .6 1-3.4-2-.6a8 8 0 000-1.7z',
  system: 'M3 20h18M5 16l4-5 4 3 6-8',
  tools: 'M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z',
  about: 'M12 2a10 10 0 100 20 10 10 0 100-20zM12 16v-4M12 8h.01',
  config: 'M12 8a4 4 0 100 8 4 4 0 000-8zm8.4 3.1l2-.6-1-3.4-2 .6a8 8 0 00-1.2-1.2l.6-2-3.4-1-.6 2a8 8 0 00-1.7 0l-.6-2-3.4 1 .6 2a8 8 0 00-1.2 1.2l-2-.6-1 3.4 2 .6a8 8 0 000 1.7l-2 .6 1 3.4 2-.6c.4.4.8.8 1.2 1.2l-.6 2 3.4 1 .6-2a8 8 0 001.7 0l.6 2 3.4-1-.6-2c.4-.4.8-.8 1.2-1.2l2 .6 1-3.4-2-.6a8 8 0 000-1.7z',
} as const

export interface AdminPageMeta {
  title: string
  description: string
  /** 页面组件 glob key（仅三模块纯展示页用；settings 与 *_config 页由壳显式分发） */
  page?: string
}

export type AdminMenu = Omit<ToolMenu, 'children'> & {
  devOnly?: boolean
  meta?: AdminPageMeta
  children?: AdminMenu[]
}

/** 应用管理菜单树（一级序：文件 → 模型 → 分享 → 表单 → 应用设置沉底） */
export const APP_MENUS: AdminMenu[] = [
  {
    id: 'files', label: '文件管理', icon: I.filesGroup, devOnly: true,
    children: [
      { id: 'files', label: '文件系统', icon: I.files, meta: { title: '文件系统', description: '本地 / 远端 / 云存储浏览管理与上传下载传输队列', page: 'FileExplorerPage' } },
      { id: 'contents', label: '内容管理', icon: I.contents, meta: { title: '内容管理', description: '内容库管理与编辑（编辑器形态随「工具设置」切换）', page: 'ContentsPage' } },
      { id: 'profiles', label: '通道配置', icon: I.profiles, meta: { title: '通道配置', description: '上传通道 Profile 管理，密钥经 safeStorage 加密', page: 'ProfilesPage' } },
      { id: 'fileconfig', label: '工具设置', icon: I.config, meta: { title: '工具设置 · 文件管理', description: '内容编辑器形态、传输与分片参数等工具偏好' } },
    ],
  },
  {
    id: 'models', label: '模型管理', icon: I.modelsGroup,
    children: [
      { id: 'providers', label: '模型配置', icon: I.providers, meta: { title: '模型配置', description: 'Provider 增删改、内置预设与连接测试', page: 'ProvidersPage' } },
      { id: 'chat', label: '对话调试', icon: I.chat, meta: { title: '对话调试', description: '按 Provider 试聊，验证网关与流式输出', page: 'ChatPage' } },
      { id: 'usage', label: '用量统计', icon: I.usage, meta: { title: '用量统计', description: '对话调用量与 Token 用量', page: 'UsagePage' } },
      { id: 'modelconfig', label: '工具配置', icon: I.config, meta: { title: '工具配置 · 模型管理', description: '默认 Provider / 请求超时 / 流式输出等网关偏好' } },
    ],
  },
  {
    id: 'share', label: '分享管理', icon: I.shareGroup, devOnly: true,
    children: [
      { id: 'routes', label: '路由管理', icon: I.routes, meta: { title: '路由管理', description: '全量分享路由查看与管理', page: 'RoutesPage' } },
      { id: 'logs', label: '访问日志', icon: I.logs, meta: { title: '访问日志', description: '分享访问日志查询、导出与清理', page: 'LogsPage' } },
      {
        id: 'shareconfig', label: '工具设置', icon: I.config,
        children: [
          { id: 'service', label: '服务配置', icon: I.service, meta: { title: '服务配置', description: '分享服务状态、启停与基础设置', page: 'ServicePage' } },
          { id: 'mounts', label: '挂载管理', icon: I.mounts, meta: { title: '挂载管理', description: '分享挂载目录管理', page: 'MountsPage' } },
          { id: 'proxies', label: '代理管理', icon: I.proxies, meta: { title: '代理管理', description: '分享代理规则管理', page: 'ProxiesPage' } },
        ],
      },
    ],
  },
  {
    id: 'forms', label: '表单设计', icon: I.formsGroup, devOnly: true,
    children: [
      { id: 'forms', label: '表单管理', icon: I.forms, meta: { title: '表单管理', description: '表单定义增删改查与字段设计、数据预览', page: 'FormsManagePage' } },
      { id: 'controls', label: '控件管理', icon: I.controls, meta: { title: '控件管理', description: '复合控件管理（内置控件只读，自定义控件增删改查）', page: 'ControlsManagePage' } },
      { id: 'formconfig', label: '工具设置', icon: I.config, meta: { title: '工具设置 · 表单设计', description: '复合控件嵌套深度上限等设计参数' } },
    ],
  },
  {
    id: 'settings', label: '应用设置', icon: I.settingsGroup,
    children: [
      { id: 'general', label: '常规设置', icon: I.general, meta: { title: '常规设置', description: '' } },
      { id: 'system', label: '系统与数据', icon: I.system, meta: { title: '系统与数据', description: '' } },
      { id: 'tools', label: '工具与权限', icon: I.tools, meta: { title: '工具与权限', description: '' } },
      { id: 'about', label: '关于应用', icon: I.about, meta: { title: '关于应用', description: '' } },
    ],
  },
]

/** page id → meta（扁平索引，供 activeMeta 读取） */
export const PAGE_META: Record<string, AdminPageMeta> = (() => {
  const out: Record<string, AdminPageMeta> = {}
  const walk = (items: AdminMenu[]): void => {
    for (const item of items) {
      if (item.meta) out[item.id] = item.meta
      if (item.children?.length) walk(item.children)
    }
  }
  walk(APP_MENUS)
  return out
})()
