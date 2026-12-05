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
import { computed, onActivated, onBeforeUnmount, ref, watch, type Component } from 'vue'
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
import { APP_MENUS, PAGE_META, type AdminMenu } from './menus'
import { FILE_CONFIG_GROUPS, FORM_CONFIG_GROUPS, MODEL_CONFIG_GROUPS } from './module-config-groups'

/**
 * 三模块纯展示页构建期发现（L-1 · 对齐工具层 D40 机制）：pages/*.vue 由 glob 扫描，
 * 菜单 meta.page（组件名）→ 组件映射。新增页只需在 menus.ts 加节点 + pages/ 放同名组件，本壳零改动。
 * 注意：settings 4 页与 3 个工具设置页（*_config）带 emit/props，仍走下方显式分发，不进 glob。
 */
const pageModules = import.meta.glob<{ default: Component }>('./*/pages/*.vue', { eager: true, import: 'default' })
const pageRegistry = new Map<string, Component>()
for (const [path, mod] of Object.entries(pageModules)) {
  const name = path.match(/\/([^/]+)\.vue$/)?.[1]
  if (name) pageRegistry.set(name, mod)
}

defineOptions({ name: 'AppAdminPage' })

// 工具 id 注入（#129 铁律）：本壳承载四个模块共树，provide 不写死某个模块默认值（曾兜底
// 'file-manager'，深层组件忘覆盖会静默挂错命名空间），而是按激活页动态映射（navIndex.pageModule page→组
// + MODULE_BY_GROUP 组→模块 id，见下方 activePage 定义之后）；模块 id 单一来源 @app/shared module-ids。
const emit = defineEmits<{ 'create-tool': [] }>()

// ── 菜单树（总计划 §五.5 v1.3 定稿：下移基线 + 二/三轮规整；页面 id 即路由 page 段） ──
// 需求（2026-11-22）：一级顺序 = 文件管理 → 模型管理 → 分享管理 → 应用设置（应用设置沉底）；
// 异常/暂不开放的菜单加 hidden: true 即从菜单消失（分组下全部子级隐藏时该分组一并隐藏）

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

/** 页面标题 + 说明（数据源 menus.ts PAGE_META，与菜单树单一真相源） */
const activeMeta = computed(() => PAGE_META[activePage.value] ?? { title: '应用管理', description: '' })

/**
 * 当前激活页组件（L-1 动态分发）：从菜单 meta.page 解析 glob 注册表。
 * settings 4 页与 3 个 *_config 工具设置页 meta.page 缺省 → 返回 null → 走模板显式分支。
 */
const activePageComponent = computed<Component | null>(() => {
  const page = PAGE_META[activePage.value]?.page
  return page ? (pageRegistry.get(page) ?? null) : null
})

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
            <!-- 三个工具设置页带特殊 props（page 内声明分组，C-3 键 app.modules.*），显式分发不进 glob -->
            <ToolSettingsPage
              v-if="activePage === 'fileconfig'"
              :key="'fileconfig'"
              :tool-id="MODULE_IDS.fileManager"
              :groups="FILE_CONFIG_GROUPS"
              key-base="app.modules.fileManager"
            />
            <ToolSettingsPage
              v-else-if="activePage === 'modelconfig'"
              :key="'modelconfig'"
              :tool-id="MODULE_IDS.modelManager"
              :groups="MODEL_CONFIG_GROUPS"
              key-base="app.modules.modelManager"
            />
            <ToolSettingsPage
              v-else-if="activePage === 'formconfig'"
              :key="'formconfig'"
              :tool-id="MODULE_IDS.formManager"
              :groups="FORM_CONFIG_GROUPS"
              key-base="app.modules.formManager"
            />
            <!-- 其余三模块纯展示页统一动态分发（L-1）：组件由 menus.ts meta.page + glob 注册表解析。
                 :key=activePage 保证切页重建（等价原先部分页的显式 key，避免状态滞留）；provideToolId
                 已在本壳按 activePage 注入，子树经 useToolId 取用（#129 铁律）。 -->
            <component :is="activePageComponent" v-else :key="activePage" />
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
