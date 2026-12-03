<script setup lang="ts">
/**
 * 应用管理壳页（P4-2 · 新想法#4，总计划 §五.4 / §五.5 v1.3）：
 * - 页头行块已删（2026-11-22 需求：返回桌面与顶栏「桌面」按钮重复、标题冗余）；折叠钮移至左菜单底部固定位；
 * - 左菜单复用 SidebarMenu（递归渲染，全局 .side-* 样式）；菜单树按 §五.5 v1.3 定稿
 *   硬编码在页面内（非 manifest 驱动）；2026-11-22 起一级序 = 文件/模型/分享/应用设置（沉底），
 *   分组默认全部折叠，激活页祖先链自动展开；
 * - hash 路由 /app/:module?/:page?：active 由 route.params 响应式推导，selectItem push /app/<module>/<page>，
 *   未指定或指定无效时按「第一个有效菜单页」落点并 router.replace 规整 URL；
 * - 右内容区：应用设置 4 页真页面（P4-3 页化，pages/app-admin/settings/ 原位重写，自管页头与加载）；
 *   文件管理三页（P4-4）/模型管理三页（P4-5）/分享管理五页（P4-6）直引页面组件
 *   （useToolId 注入职责上收本壳：按激活页动态 provideToolId，子树内页面经 useToolId() inject）；
 *   fileconfig / modelconfig / formconfig 三个「工具设置」页走宿主 ToolSettingsPage
 *   （P4-8c 起页内声明分组，键 app.modules.*，不再依赖工具 manifest——P4-8b 后清单已退役）；
 * - P4-8a 三基础模块渲染层已物理搬迁至本目录 files/models/share/ 子目录（原 tools 各包 renderer 目录）：
 *   壳组件 FileManagerPage/ModelConsolePage/ShareManagerPage 随 P4-8b 工具包退役删除，
 *   应用本体不再 import 工具代码（边界铁律 §五.1）。
 */
import { computed, onActivated, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Expand, Fold } from '@element-plus/icons-vue'
import { provideToolId } from '@sshk/ui-kit'
import { isDevFeaturesEnabled, SSHK_DEV } from '@sshk/shared'
import type { ToolMenu } from '@sshk/shared'
import { MODULE_IDS } from '@app/shared/module-ids'
import { useSidebarNav } from '@renderer/composables/useSidebarNav'
import SidebarMenu from '@renderer/components/SidebarMenu.vue'
import ToolSettingsPage from '@renderer/SettingsPage.vue'
import GeneralPage from './settings/GeneralPage.vue'
import SystemDataPage from './settings/SystemDataPage.vue'
import ToolsPermissionPage from './settings/ToolsPermissionPage.vue'
import AboutPage from './settings/AboutPage.vue'
// 三模块页直引（P4-8a 物理搬迁后为本目录相对导入；内部 composables/components/host 相对层级随迁不变）：
// P4-4 起文件管理分发到各页面组件；P4-5 起模型管理分发到各页面组件；P4-6 起分享管理直引五页组件。
import FileExplorerPage from './files/pages/FileExplorerPage.vue'
import ContentsPage from './files/pages/ContentsPage.vue'
import ProfilesPage from './files/pages/ProfilesPage.vue'
import ProvidersPage from './models/pages/ProvidersPage.vue'
import ChatPage from './models/pages/ChatPage.vue'
import UsagePage from './models/pages/UsagePage.vue'
import RoutesPage from './share/pages/RoutesPage.vue'
import LogsPage from './share/pages/LogsPage.vue'
import ServicePage from './share/pages/ServicePage.vue'
import MountsPage from './share/pages/MountsPage.vue'
import ProxiesPage from './share/pages/ProxiesPage.vue'
import FormsManagePage from './forms/pages/FormsManagePage.vue'
import ControlsManagePage from './forms/pages/ControlsManagePage.vue'
import { FILE_CONFIG_GROUPS, FORM_CONFIG_GROUPS, MODEL_CONFIG_GROUPS } from './module-config-groups'

defineOptions({ name: 'AppAdminPage' })

// 工具 id 注入（#129 铁律）：本壳承载四个模块共树，provide 不写死某个模块默认值（曾兜底
// 'file-manager'，深层组件忘覆盖会静默挂错命名空间），而是按激活页动态映射（navIndex.pageModule page→组
// + MODULE_BY_GROUP 组→模块 id，见下方 activePage 定义之后）；模块 id 单一来源 @app/shared module-ids。
const emit = defineEmits<{ 'create-tool': [] }>()

// ── 菜单树（总计划 §五.5 v1.3 定稿：下移基线 + 二/三轮规整；页面 id 即路由 page 段） ──
// 需求（2026-11-22）：一级顺序 = 文件管理 → 模型管理 → 分享管理 → 应用设置（应用设置沉底）；
// 异常/暂不开放的菜单加 hidden: true 即从菜单消失（分组下全部子级隐藏时该分组一并隐藏）

// 菜单图标（需求 2026-11-22：全部菜单项显式带图标， SidebarMenu stroke 线条风格）：
// - 复用改版前三工具 manifest 的菜单图标（files/contents/profiles/usage/logs/service/mounts/proxies
//   + gear=工具设置）与 SidebarMenu 内置集改版前实际显示的兜底（providers 堆叠 / chat 气泡）；
// - 旧设置抽屉（1d1665b 前删）的 EP 图标转译同风格 path：常规=gear、系统与数据=趋势线、
//   工具与权限=扳手（Feather tool）、关于=info；应用设置组=滑杆（新设计）；
// - 撞形处重新设计以区分层级：文件系统（组=文件夹）/模型管理组（providers=堆叠）=芯片、
//   路由管理（manifest 原为文件夹、与文件管理组撞）=S 形路线。
const MENU_ICONS = {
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

/** devOnly 为本壳局部字段：dev 恒显；打包版由 app.developerMode 控制（不进 shared 菜单契约） */
type AdminMenu = Omit<ToolMenu, 'children'> & { devOnly?: boolean; children?: AdminMenu[] }

const NEED_HIDDEN = false && !SSHK_DEV

const APP_MENUS: AdminMenu[] = [
  {
    id: 'files',
    label: '文件管理',
    icon: MENU_ICONS.filesGroup,
    devOnly: true,
    hidden: NEED_HIDDEN,
    children: [
      { id: 'files', label: '文件系统', icon: MENU_ICONS.files },
      { id: 'contents', label: '内容管理', icon: MENU_ICONS.contents },
      { id: 'profiles', label: '通道配置', icon: MENU_ICONS.profiles },
      { id: 'fileconfig', label: '工具设置', icon: MENU_ICONS.config },
    ],
  },
  {
    id: 'models',
    label: '模型管理',
    icon: MENU_ICONS.modelsGroup,
    children: [
      { id: 'providers', label: '模型配置', icon: MENU_ICONS.providers },
      { id: 'chat', label: '对话调试', icon: MENU_ICONS.chat },
      { id: 'usage', label: '用量统计', icon: MENU_ICONS.usage },
      { id: 'modelconfig', label: '工具配置', icon: MENU_ICONS.config },
    ],
  },
  {
    id: 'share',
    label: '分享管理',
    icon: MENU_ICONS.shareGroup,
    devOnly: true,
    hidden: NEED_HIDDEN,
    children: [
      { id: 'routes', label: '路由管理', icon: MENU_ICONS.routes },
      { id: 'logs', label: '访问日志', icon: MENU_ICONS.logs },
      {
        id: 'shareconfig',
        label: '工具设置',
        icon: MENU_ICONS.config,
        children: [
          { id: 'service', label: '服务配置', icon: MENU_ICONS.service },
          { id: 'mounts', label: '挂载管理', icon: MENU_ICONS.mounts },
          { id: 'proxies', label: '代理管理', icon: MENU_ICONS.proxies },
        ],
      },
    ],
  },
  {
    id: 'forms',
    label: '表单设计',
    icon: MENU_ICONS.formsGroup,
    devOnly: true,
    hidden: NEED_HIDDEN,
    children: [
      { id: 'forms', label: '表单管理', icon: MENU_ICONS.forms },
      { id: 'controls', label: '控件管理', icon: MENU_ICONS.controls },
      { id: 'formconfig', label: '工具设置', icon: MENU_ICONS.config },
    ],
  },
  {
    id: 'settings',
    label: '应用设置',
    icon: MENU_ICONS.settingsGroup,
    children: [
      { id: 'general', label: '常规设置', icon: MENU_ICONS.general },
      { id: 'system', label: '系统与数据', icon: MENU_ICONS.system },
      { id: 'tools', label: '工具与权限', icon: MENU_ICONS.tools },
      { id: 'about', label: '关于应用', icon: MENU_ICONS.about },
    ],
  },
]

/** devFeatures 唯一口径（D-2 · AGENTS 铁律）：dev 恒显；打包版由 app.developerMode 控制 */
const developerModeOn = ref(false)
async function refreshDeveloperMode(): Promise<void> {
  developerModeOn.value = Boolean(await window.api.config.get('app.developerMode'))
}
void refreshDeveloperMode()
const offDeveloperModeChanged = window.api.config.onChanged((payload) => {
  if (payload.namespace === 'app' && payload.key === 'developerMode') void refreshDeveloperMode()
})
onBeforeUnmount(offDeveloperModeChanged)
const devFeatures = computed(() => isDevFeaturesEnabled(SSHK_DEV, developerModeOn.value))

/**
 * 可见菜单树（2026-11-22 需求）：hidden 项不渲染；devOnly 项随 devFeatures 门控；
 * 分组下全部子级隐藏时该分组一并隐藏（递归）。菜单渲染 / 页面注册表 / 模块默认页
 * 全部从可见树派生——隐藏页从导航体系消失，深链进入按「指定无效」回落到首个有效可见页。
 */
function filterVisibleMenus(items: AdminMenu[], enabled: boolean): ToolMenu[] {
  const out: ToolMenu[] = []
  for (const item of items) {
    if (item.hidden || (item.devOnly && !enabled)) continue
    if (item.children?.length) {
      const children = filterVisibleMenus(item.children, enabled)
      if (!children.length) continue // 全部子级隐藏 → 父级也不显示
      out.push({ id: item.id, label: item.label, icon: item.icon, children })
    } else {
      out.push({ id: item.id, label: item.label, icon: item.icon })
    }
  }
  return out
}
const visibleMenus = computed(() => filterVisibleMenus(APP_MENUS, devFeatures.value))

/** 深度优先取首个叶子页（无 children 的项） */
function firstLeafOf(items: ToolMenu[]): ToolMenu | null {
  for (const item of items) {
    if (item.children?.length) {
      const found = firstLeafOf(item.children)
      if (found) return found
    } else {
      return item
    }
  }
  return null
}

/** 可见树派生的导航索引：模块默认页 / 页面→模块 / 页面→祖先链，devOnly 切换后自动重算 */
const navIndex = computed(() => {
  const menus = visibleMenus.value
  const moduleDefaultPage: Record<string, string> = {}
  const pageModule: Record<string, string> = {}
  const pageChain: Record<string, string[]> = {}
  for (const group of menus) {
    const leaf = firstLeafOf(group.children ?? [])
    if (leaf) moduleDefaultPage[group.id] = leaf.id
    const walk = (items: ToolMenu[], chain: string[]): void => {
      for (const item of items) {
        if (item.children?.length) { walk(item.children, [...chain, item.id]); continue }
        pageModule[item.id] = group.id
        pageChain[item.id] = chain
      }
    }
    walk(group.children ?? [], [group.id])
  }
  return { menus, moduleDefaultPage, pageModule, pageChain, firstModuleId: menus[0]?.id ?? 'settings' }
})

const route = useRoute()
const router = useRouter()
// route.params 变化经 computed 响应式同步 active（watch 显式化与 computed 等价，这里取纯推导）
// 需求（2026-11-22）：未指定或指定无效时打开第一个有效、可见的菜单页（可见树首组的首个叶子页）
const activeModule = computed(() => {
  const m = route.params.module as string | undefined
  return m !== undefined && m in navIndex.value.moduleDefaultPage ? m : navIndex.value.firstModuleId
})
const activePage = computed<string>(() => {
  const p = route.params.page as string | undefined
  if (p !== undefined && navIndex.value.pageModule[p] === activeModule.value) return p
  return navIndex.value.moduleDefaultPage[activeModule.value] ?? 'general'
})

// ── 工具 id 动态注入（#129 铁律，需在 activePage 之后）：整壳一个 provide 点，子树 useToolId()
//    随激活页拿到所属模块 id；settings 组无注入需求返回 ''（与未注入语义一致）。
//    模块页内不再需要各自的 provideToolId 覆盖（此前 FormsManagePage 的覆盖已随本口径删除）──
const MODULE_BY_GROUP: Record<string, string> = {
  files: MODULE_IDS.fileManager,
  models: MODULE_IDS.modelManager,
  share: MODULE_IDS.shareManager,
  forms: MODULE_IDS.formManager,
}
provideToolId(() => MODULE_BY_GROUP[navIndex.value.pageModule[activePage.value] ?? ''] ?? '')

// 落点规整（2026-11-22 需求）：/app 裸路径或指定无效（模块/页面段非法）时，按「第一个有效菜单页」
// 解析并把 URL 规整为 /app/<module>/<page>（replace 不留历史）；指定有效时 URL 原样保留。
// KeepAlive 缓存期守卫（2026-11-23 · 用户实测「返回没修好」根因）：本页失活不卸载（KeepAlive
// 只挪 DOM 不停 watcher），watch 仍会响应全局路由——路由一离开 /app，params 回落默认值，
// canonicalPath 变为 /app/files/files ≠ 当前 fullPath → replace 把外部导航（返回/桌面/打开工具）
// 劫持回应用管理。必须限定「当前路由在 /app 内」才规整；重入时 canonicalPath 值已回落默认值、
// watch 因值未变不触发，由 onActivated 补一次同步。
const canonicalPath = computed(() => `/app/${activeModule.value}/${activePage.value}`)
const isOnAdminRoute = (): boolean => route.path === '/app' || route.path.startsWith('/app/')
watch(canonicalPath, (target) => {
  if (!isOnAdminRoute()) return
  if (route.fullPath !== target) void router.replace(target)
}, { immediate: true })
onActivated(() => {
  const target = canonicalPath.value
  if (isOnAdminRoute() && route.fullPath !== target) void router.replace(target)
})

/** 页面标题 + 说明（仅三模块过渡页用；应用设置 4 页 P4-3 起自管页头，不在此登记） */
const PAGE_META: Record<string, { title: string; description: string }> = {
  files: { title: '文件系统', description: '本地 / 远端 / 云存储浏览管理与上传下载传输队列' },
  contents: { title: '内容管理', description: '内容库管理与编辑（编辑器形态随「工具设置」切换）' },
  profiles: { title: '通道配置', description: '上传通道 Profile 管理，密钥经 safeStorage 加密' },
  fileconfig: { title: '工具设置 · 文件管理', description: '内容编辑器形态、传输与分片参数等工具偏好' },
  providers: { title: '模型配置', description: 'Provider 增删改、内置预设与连接测试' },
  chat: { title: '对话调试', description: '按 Provider 试聊，验证网关与流式输出' },
  usage: { title: '用量统计', description: '对话调用量与 Token 用量' },
  modelconfig: { title: '工具配置 · 模型管理', description: '默认 Provider / 请求超时 / 流式输出等网关偏好' },
  routes: { title: '路由管理', description: '全量分享路由查看与管理' },
  logs: { title: '访问日志', description: '分享访问日志查询、导出与清理' },
  service: { title: '服务配置', description: '分享服务状态、启停与基础设置' },
  mounts: { title: '挂载管理', description: '分享挂载目录管理' },
  proxies: { title: '代理管理', description: '分享代理规则管理' },
  forms: { title: '表单管理', description: '表单定义增删改查与字段设计、数据预览' },
  controls: { title: '控件管理', description: '复合控件管理（内置控件只读，自定义控件增删改查）' },
  formconfig: { title: '工具设置 · 表单设计', description: '复合控件嵌套深度上限等设计参数' },
}
const activeMeta = computed(() => PAGE_META[activePage.value] ?? { title: '应用管理', description: '' })

// ── 左菜单状态：默认全部分组折叠（2026-11-22 需求）；激活页变化时自动展开其祖先分组链，
//    让「指定的菜单及页面」可见，其余分组不受影响；收起态窄轨显图标 + hover 就地展开
//    与工具侧栏（ToolShellLayout）共用同一实现（useSidebarNav）──
const collapsed = ref(false)
const { hover: navHover, openIds, expanded: navExpanded, onEnter: onSideEnter, onLeave: onSideLeave, toggleGroup } = useSidebarNav({ menus: () => navIndex.value.menus, collapsed })
watch(activePage, (page) => {
  const chain = navIndex.value.pageChain[page]
  if (!chain?.length || chain.every((id) => openIds.value.has(id))) return
  const next = new Set(openIds.value)
  for (const id of chain) next.add(id)
  openIds.value = next
}, { immediate: true })
function selectItem(pageId: string): void {
  const moduleId = navIndex.value.pageModule[pageId]
  if (moduleId) void router.push(`/app/${moduleId}/${pageId}`)
}
</script>

<template>
  <div class="admin-page">
    <div class="admin-body">
      <!-- 收起态窄轨只留一级图标；hover 侧栏本体就地平滑展开（与工具侧栏同口径，2026-11-22 需求） -->
      <aside
        class="admin-side"
        :class="{ collapsed, hover: navHover, 'is-narrow': !navExpanded }"
        @mouseenter="onSideEnter"
        @mouseleave="onSideLeave"
      >
        <div class="admin-side-menu">
          <SidebarMenu
            :items="visibleMenus"
            :active="activePage"
            :open-ids="openIds"
            :show-children="navExpanded"
            :toggle-group="toggleGroup"
            :select-item="selectItem"
          />
        </div>
        <!-- 需求（2026-11-22）：展开/收起固定在左菜单底部（随侧栏收窄为图标轨，仍可再展开） -->
        <div class="admin-side-foot">
          <button
            class="admin-side-toggle"
            type="button"
            :title="collapsed ? '展开菜单' : '收起菜单'"
            :aria-label="collapsed ? '展开菜单' : '收起菜单'"
            @click="collapsed = !collapsed"
          >
            <el-icon :size="16"><Expand v-if="!navExpanded" /><Fold v-else /></el-icon>
            <span class="admin-side-toggle-text">{{ collapsed ? (navHover ? '固定展开' : '展开菜单') : '收起菜单' }}</span>
          </button>
        </div>
      </aside>

      <section class="admin-content">
        <!-- 应用设置 4 页：P4-3 页化真页面（各页自管页头/加载/确认流） -->
        <template v-if="activeModule === 'settings'">
          <GeneralPage v-if="activePage === 'general'" />
          <SystemDataPage v-else-if="activePage === 'system'" />
          <ToolsPermissionPage v-else-if="activePage === 'tools'" @create-tool="emit('create-tool')" />
          <AboutPage v-else />
        </template>

        <!-- 三模块过渡直引：壳组件已处理 provideToolId / 流式订阅注入，页面 id 即壳的 menu id -->
        <template v-else>
          <div class="tool-page-head">
            <strong>{{ activeMeta.title }}</strong>
            <span class="muted" style="margin-left: 12px">{{ activeMeta.description }}</span>
          </div>
          <div class="admin-module-body">
            <!-- 工具设置页（P4-8c 页内声明分组，C-3 键 app.modules.*；manifest 已随 P4-8b 退役）：
                 fileconfig=「内容编辑器」+「传输与分片」，modelconfig=「网关偏好」（三轮复核独立页） -->
            <ToolSettingsPage
              v-if="activePage === 'fileconfig'"
              :key="'fileconfig'"
              :tool-id="MODULE_IDS.fileManager"
              :groups="FILE_CONFIG_GROUPS"
              key-base="app.modules.fileManager"
            />
            <!-- 文件管理三页直引（P4-4 迁即重构；provideToolId 已在本壳显式注入） -->
            <FileExplorerPage v-else-if="activePage === 'files'" :key="'files'" />
            <ContentsPage v-else-if="activePage === 'contents'" :key="'contents'" />
            <ProfilesPage v-else-if="activePage === 'profiles'" :key="'profiles'" />
            <!-- 模型管理三页直引（P4-5 迁即重构；页头由本壳 tool-page-head 提供，页面自管留白） -->
            <ProvidersPage v-else-if="activePage === 'providers'" />
            <ChatPage v-else-if="activePage === 'chat'" />
            <UsagePage v-else-if="activePage === 'usage'" />
            <ToolSettingsPage
              v-else-if="activePage === 'modelconfig'"
              :key="'modelconfig'"
              :tool-id="MODULE_IDS.modelManager"
              :groups="MODEL_CONFIG_GROUPS"
              key-base="app.modules.modelManager"
            />
            <!-- 分享管理五页直引（P4-6 迁即重构；service 即收编 ShareTab 后的唯一分享服务页） -->
            <RoutesPage v-else-if="activePage === 'routes'" />
            <LogsPage v-else-if="activePage === 'logs'" />
            <ServicePage v-else-if="activePage === 'service'" />
            <MountsPage v-else-if="activePage === 'mounts'" />
            <ProxiesPage v-else-if="activePage === 'proxies'" />
            <!-- 表单设计三页（plans/13 B1/C） -->
            <ToolSettingsPage
              v-else-if="activePage === 'formconfig'"
              :key="'formconfig'"
              :tool-id="MODULE_IDS.formManager"
              :groups="FORM_CONFIG_GROUPS"
              key-base="app.modules.formManager"
            />
            <FormsManagePage v-else-if="activePage === 'forms'" :key="'forms'" />
            <ControlsManagePage v-else-if="activePage === 'controls'" :key="'controls'" />
          </div>
        </template>
      </section>
    </div>
  </div>
</template>

<style scoped>
.admin-page {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.admin-body {
  flex: 1;
  min-height: 0;
  display: flex;
}
/* 左菜单：纵向 flex——菜单区滚动、底部固定展开/收起钮（2026-11-22 需求，原在页头行块内）。
   宽度过渡与工具侧栏（theme.css .tool-sidebar .28s）同口径，展开/收起/hover 三态手感一致 */
.admin-side {
  flex: none;
  width: 216px;
  padding: 10px 8px;
  border-right: 1px solid var(--sshk-border);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: width .28s cubic-bezier(.2, .8, .2, 1), padding .28s ease;
}
.admin-side-menu {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  overflow-y: auto;
}
.admin-side-foot {
  flex: none;
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid var(--sshk-border);
  display: flex;
}
.admin-side-toggle {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--sshk-border);
  border-radius: 6px;
  background: transparent;
  color: var(--sshk-text);
  font-size: 12px;
  cursor: pointer;
  transition: color .16s ease, border-color .16s ease, background .16s ease;
}
.admin-side-toggle:hover {
  color: var(--sshk-accent);
  border-color: var(--sshk-accent);
  background: color-mix(in srgb, var(--sshk-accent) 10%, transparent);
}
.admin-side-toggle .el-icon { flex: none; }
.admin-side-toggle-text { white-space: nowrap; }
/* 收起：窄轨不缩没——一级图标行照常显示（行内 label/chevron 由 theme.css .is-narrow 收起），
   hover 时同一根侧栏平滑变宽（宽 216 与工具侧栏一致），底部钮文案切「固定展开」 */
.admin-side.collapsed {
  width: 44px;
  padding: 10px 4px;
}
.admin-side.collapsed.hover {
  width: 216px;
  box-shadow: 8px 0 26px rgba(4, 8, 20, .22);
}
.admin-side.is-narrow .admin-side-toggle-text { display: none; }
.admin-content {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
/* 模块页容器：不外加留白——各页自管内边距（ToolPageLayout/.lp-page 已按 var(--sshk-page-padding)），与工具宿主同口径 */
.admin-module-body {
  flex: 1;
  min-height: 0;
}
</style>
