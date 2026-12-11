<script setup lang="ts">
import { computed, onActivated, onMounted, onUnmounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { MagicStick } from '@element-plus/icons-vue'
import { api, configApi, configOnChanged, osApi } from '../tool-api'
import { EmptyState, FormHint, TimeText, useDevFeatures, useToolId } from '@sshk/ui-kit'
import { IPC_CHANNELS, type ControlRecord, type FormRecord, callHostApi } from '@sshk/shared'
import { expandFields, normalizeFields, type FieldDef } from '@sshk/form-schema'
import { CodeEditor } from '@sshk/code-editor'
import SampleForm from '../components/SampleForm.vue'
import { FieldSchemaDesigner } from '@sshk/form-schema/ui'
import ComposeDialog from '../components/ComposeDialog.vue'
import PlacementDataDialog from '../components/PlacementDataDialog.vue'
import CssTabsEditor from '../components/CssTabsEditor.vue'
import SaveAsDialog from '../components/SaveAsDialog.vue'
import FaviconField from '../components/FaviconField.vue'
import CodeNameDialog from '../components/CodeNameDialog.vue'
import { NODE_ICON, nodeIcon, useContentTree, type TreeNode } from '../composables/useContentTree'
import { useNodeDetail } from '../composables/useNodeDetail'
import { useComposePreview, type ComposePreview } from '../composables/useComposePreview'
import { useCssTabs } from '../composables/useCssTabs'
import { useDetailTab } from '../composables/useDetailTab'
import { useContextMenu } from '../composables/useContextMenu'
import { useSaveAs } from '../composables/useSaveAs'
import { inheritedFavicon } from '../composables/node-favicon'
import { AI_HINT_GEN_PROMPT } from '../../core/ai-hint'

/**
 * 系统内容页（R12–R14 效果版）：
 * - 树：EDM → 品牌 → 片段/模板（类目）→ 族 → 版本，各级可挂 css 目录（v5 六处）
 * - 右键（v5 分层）：EDM 仅粘贴；品牌/族/版本=另存为+重命名+删除+粘贴；类目=重命名+删除+粘贴；
 *   css 目录=另存为+复制+粘贴+新建文件+重命名+删除；css 文件=另存为+复制+重命名+删除
 * - 编辑门控（R12，2026-11-24 收窄 #189）：main 裁决 canEdit=设计编辑权（dev 全权 / 打包版需 developerMode），
 *   设计（元数据/字段定义/源码/样式/结构）只读时锁；预览 / 选片段（纯内存）与示例数据 sample.yaml
 *   （写 userData 覆盖层）恒可用，「恢复默认」删覆盖还原
 * - 右侧：品牌/族=元数据（表单↔数据切换 R17）；版本=元数据/示例/njk/预览；css 文件=多 tab（外置 css）
 *
 * P6-4 拆分（B37-F4）：本文件收缩为「树+详情」布局编排壳，按真实职责抽 composables——
 * useContentTree（双顶层树构造+IO+冲突抉择）/ useNodeDetail（元数据/示例/源码/样式编辑+单渲预览）/
 * useComposePreview（R19 组合预览+R22 布局弹框+Q12 placement 数据）/ useCssTabs（外置 css 多 tab）/
 * useContextMenu（v5 分层右键菜单）/ useSaveAs（另存为）；组件 CssTabsEditor / SaveAsDialog。
 * 行为零变化（edm 系统内容播种/编辑流为回归锚，edm-seed.test.ts）。
 */
const toolId = useToolId()

/* ── 组合预览域先声明占位：树 load 完成后的族 meta 预读回调经它转发（构造顺序：树 → 详情 → 组合） ── */
let compose: ComposePreview | null = null

/**
 * 保存后预览刷新（2026-11-26 修复）：已配片段布局时走组合渲染，避免单渲覆盖共享 previewHtml。
 * 现象：保存源码/CSS 后组合预览消失，重开布局弹框点确认即恢复（placements 内存态从未丢失）。
 */
async function refreshPreviewAfterChange(node: TreeNode): Promise<void> {
  const composing = node.kind === 'version' && composePlacements.value.length > 0 &&
    (node.data.cat !== 'fragment' || Boolean(composeTemplate.value))
  if (composing && compose) {
    await compose.renderComposePreview()
    return
  }
  await detail.renderPreview(node)
}

/* ── 树域：双顶层树 + 基础 IO + 冲突抉择 ── */
const treeDomain = useContentTree({ onLoaded: () => { void compose?.prefetchFamilyMetas() } })
/* ── 详情编辑域：元数据/示例/源码/样式 + 单渲预览 ── */
const detail = useNodeDetail({
  selected: treeDomain.selected,
  read: treeDomain.read,
  write: treeDomain.write,
  load: treeDomain.load,
  toolId,
  // 源码 slot_* 变更后刷新组合预览的区块缓存（#213 唯一真相源，弹框开着也即时生效）
  onAfterSave: () => compose?.prefetchFamilyMetas(),
  // 保存后按组合态刷新预览，防止单渲冲掉已配好的片段布局
  afterSavePreview: refreshPreviewAfterChange,
})
/* ── css 多 tab 域 ── */
const cssTabsDomain = useCssTabs({
  read: treeDomain.read,
  write: treeDomain.write,
  selected: treeDomain.selected,
  renderPreview: refreshPreviewAfterChange,
})
/* ── 组合预览域（R19/R22/Q12） ── */
compose = useComposePreview({
  selected: treeDomain.selected,
  tree: treeDomain.tree,
  metaRaw: detail.metaRaw,
  read: treeDomain.read,
  previewHtml: detail.previewHtml,
  previewing: detail.previewing,
})
/* ── 另存为域（R24） ── */
const saveAsDomain = useSaveAs({
  canEditSystem: treeDomain.canEditSystem,
  load: treeDomain.load,
  read: treeDomain.read,
  write: treeDomain.write,
  existsIn: treeDomain.existsIn,
  basename: treeDomain.basename,
  splitPath: treeDomain.splitPath,
  allCssDirs: treeDomain.allCssDirs,
  tree: treeDomain.tree,
  pasteFileInto: treeDomain.pasteFileInto,
})
/* ── 右键菜单域（v5 分层） ── */
const ctxDomain = useContextMenu({
  selected: treeDomain.selected,
  canEditSystem: treeDomain.canEditSystem,
  load: treeDomain.load,
  existsIn: treeDomain.existsIn,
  read: treeDomain.read,
  write: treeDomain.write,
  basename: treeDomain.basename,
  validCode: treeDomain.validCode,
  promptCodeAndName: treeDomain.promptCodeAndName,
  nextVersionOf: treeDomain.nextVersionOf,
  parseVersion: treeDomain.parseVersion,
  resolveConflict: treeDomain.resolveConflict,
  pasteFileInto: treeDomain.pasteFileInto,
  dropTabsUnder: cssTabsDomain.dropTabsUnder,
  renameTabsUnder: cssTabsDomain.renameTabsUnder,
  openSaveAs: saveAsDomain.openSaveAs,
})

/* ── 模板绑定解构 ── */
const { canEditSystem, canEdit, loading, selected, defaultExpandedKeys, treeReady, stats, allCssDirs, setTreeRef, load, codeNameState, confirmCodeName, cancelCodeName } = treeDomain
const treeData = treeDomain.tree
const { metaMode, metaText, sourceText, sampleText, styleText, previewHtml, previewing, sampleMode, sampleSchema, sampleObj, form, showForm, faviconHint, aiHintError, switchSampleMode, switchMetaMode, saveMeta, formatSource, saveSource, formatStyle, saveStyle, saveSample, saveFields } = detail
const { composeTemplate, composePlacements, composeOpen, composeHostLabel, hostTemplateOptions, composeFragmentOptions, composeSlotDefs, onHostTemplateChange, renderComposePreview, closeComposeDialog, placementData, openPlacementData, savePlacementData } = compose
const { cssTabs, activeCss, openCssTab, onCssEdit, formatCssTab, saveCss, saveAllCss, closeCssTab } = cssTabsDomain
const { menu, menuItems, onContextMenu, onDocMouseDown, onMenu } = ctxDomain
const { saveAsState, saveAsTargetOptions, confirmSaveAs } = saveAsDomain

/* ── 详情 tab 选中态：版本专属 pane 被移除后回落元数据（规则与根因见 useDetailTab） ── */
const detailTab = useDetailTab(selected)

/* ── 从表单库导入（plans/13 阶段 D）：选库表单 → expandFields 物化为普通 FieldDef → 写入本地设计器 ──
 * 不保留 controlKey 引用：meta.yaml 是对外持久契约，EDM 须独立演进；覆盖已有字段先 confirm。
 * 保存仍走 saveFields → meta.yaml replaceFieldsInMeta 外科手术式替换（该链路零改动）。 */
/* ── 复合控件清单（用户 2026-11-24）：示例表单设计器「复合控件」下拉数据源，挂载时加载一次 ──
 * 设计器插入的 controlKey 占位经 designFields 桥「即时物化展开」——EDM 契约（plans/13 阶段 D）：
 * meta.yaml 不携带引用、EDM 独立演进，故保存/表单渲染拿到的永远是展开后的普通字段。 */
const controlsLoaded = ref<ControlRecord[]>([])
const controlMap = computed(() => new Map(controlsLoaded.value.map((c) => [c.key, c.root as FieldDef])))
const controlOptions = computed(() => controlsLoaded.value.map((c) => ({ key: c.key, label: c.label })))
const designFields = computed<FieldDef[]>({
  get: () => sampleSchema.value,
  set: (v) => {
    try {
      sampleSchema.value = expandFields(v, (key) => controlMap.value.get(key))
    } catch (err) {
      sampleSchema.value = v // 展开失败（引用缺失/成环/超深）：保留原样便于删除该引用，提示用户
      ElMessage.error((err as Error).message)
    }
  },
})

async function loadControls(): Promise<void> {
  try {
    controlsLoaded.value = await callHostApi<ControlRecord[]>({ group: 'formControl', method: 'list', channel: IPC_CHANNELS.formControlList, label: '复合控件' })
  } catch { /* 清单加载失败下拉置空，不影响其它功能 */ }
}

const importOpen = ref(false)
const importForms = ref<FormRecord[]>([])
const importLoading = ref(false)
const importSel = ref<FormRecord | null>(null)

async function openImportFromLibrary(): Promise<void> {
  importSel.value = null
  importLoading.value = true
  importOpen.value = true
  try {
    importForms.value = await callHostApi<FormRecord[]>({ group: 'form', method: 'list', channel: IPC_CHANNELS.formList, label: '表单库' })
  } catch (err) {
    importOpen.value = false
    ElMessage.error((err as Error).message)
  } finally {
    importLoading.value = false
  }
}

async function onImportConfirm(): Promise<void> {
  const picked = importSel.value
  if (!picked) { ElMessage.warning('请先选择一个表单'); return }
  if (sampleSchema.value.length) {
    try {
      await ElMessageBox.confirm(
        `将从「${picked.name}」导入字段定义并覆盖现有 ${sampleSchema.value.length} 个字段，覆盖后不可撤销。继续？`,
        '覆盖现有字段定义',
        { type: 'warning', confirmButtonText: '覆盖导入', cancelButtonText: '取消', closeOnClickModal: false, closeOnPressEscape: false },
      )
    } catch {
      return
    }
  }
  try {
    // 复合控件物化：引用占位节点展开为控件 root 深拷贝（meta.yaml 不携带 controlKey）
    const controls = await callHostApi<ControlRecord[]>({ group: 'formControl', method: 'list', channel: IPC_CHANNELS.formControlList, label: '复合控件' })
    controlsLoaded.value = controls // 顺带刷新设计器下拉清单
    const controlMap = new Map(controls.map((c) => [c.key, c.root as FieldDef]))
    const materialized = expandFields(normalizeFields(picked.fields), (key) => controlMap.get(key))
    sampleSchema.value = materialized
    importOpen.value = false
    ElMessage.success(`已导入「${picked.name}」：${materialized.length} 个字段（复合控件已物化展开）；点「保存字段定义」写入 meta.yaml`)
  } catch (err) {
    ElMessage.error((err as Error).message)
  }
}

/**
 * 黑白名单候选：仅当前片段所属品牌的模板族/版本 ID（硬规定：片段/模板不得跨品牌混用，#34）。
 * 下拉多选避免手输错误；双根同 code 属同一逻辑品牌（方案 B，统一 brd_<code>），故两根源都纳入，不按 source 隔离。
 */
const templatePolicyOptions = computed<{ value: string; label: string }[]>(() => {
  const curBrand = selected.value?.data.brandCode ?? ''
  if (!curBrand) return []
  const out: { value: string; label: string }[] = []
  for (const [source, model] of [['system', treeDomain.sysModel.value], ['custom', treeDomain.cusModel.value]] as const) {
    for (const brand of (model?.brands ?? []) as any[]) {
      const bCode = String(brand.code ?? '')
      if (bCode !== curBrand) continue // 硬规定：只列当前品牌的模板
      for (const fam of (brand.templates ?? []) as any[]) {
        const fCode = String(fam.code ?? '')
        const fName = String(fam.meta?.name ?? fCode)
        // ID 规则与播种一致：系统 tpl_sys_/tplv_sys_，自定义 cus_tpl_/cus_tplv_
        const famId = source === 'system' ? `tpl_sys_${bCode}_${fCode}` : `cus_tpl_${bCode}_${fCode}`
        out.push({ value: famId, label: `族 · ${bCode} / ${fName}` })
        for (const ver of (fam.versions ?? []) as any[]) {
          const dir = String(ver.dir ?? 'default')
          const verId = source === 'system' ? `tplv_sys_${bCode}_${fCode}_${dir}` : `cus_tplv_${bCode}_${fCode}_${dir}`
          out.push({ value: verId, label: `版本 · ${bCode} / ${fName} / ${ver.meta?.name || dir}` })
        }
      }
    }
  }
  return out
})

/** 版本字段直接回显真实目录名：default / standard / v1 各自独立，避免都显示 v1 的歧义（#1） */
const versionDirLabel = computed(() => {
  const n = selected.value
  return n?.kind === 'version' ? (n.data.versionDir || 'default') : ''
})

/** favicon 继承预览：版本 → 族 → 类型 → 品牌；自身空时显示上级实际图标 */
const faviconInherited = computed(() => {
  const n = selected.value
  if (!n) return ''
  const model = n.data.source === 'custom' ? treeDomain.cusModel.value : treeDomain.sysModel.value
  const brand = (model.brands as any[]).find((b) => b.code === n.data.brandCode)
  const catMeta = n.data.cat === 'fragment' ? brand?.fragmentMeta : brand?.templateMeta
  const famList = n.data.cat === 'fragment' ? brand?.fragments : brand?.templates
  const fam = (famList ?? []).find((f: any) => f.code === n.data.familyCode)
  return inheritedFavicon(n.kind, {
    brand: String(brand?.meta?.favicon ?? ''),
    category: String((catMeta as any)?.favicon ?? ''),
    family: String((fam?.meta as any)?.favicon ?? ''),
  })
})

async function onNode(node: TreeNode): Promise<void> {
  selected.value = node
  if (node.kind === 'cssFile') {
    await openCssTab(node.data.path, node.data.source)
    return
  }
  await detail.loadNode(node)
  void refreshSampleOverride()
  compose!.resetForNode(node)
  await detail.renderPreview(node)
}

/* ── 示例数据覆盖层状态（2026-11-24 #189）：只读系统内容的 sample.yaml 改动落 userData 覆盖层，
 *    页头/工具栏据此展示「恢复默认」；预览/选片段/示例数据不受 canEdit（设计闸）限制。 ── */
const sampleOverridden = ref(false)

async function refreshSampleOverride(): Promise<void> {
  const n = selected.value
  if (!n || n.kind !== 'version' || !n.data.samplePath || n.data.source !== 'system') {
    sampleOverridden.value = false
    return
  }
  try {
    sampleOverridden.value = ((await api('content:sampleOverrideState', { source: n.data.source, file: n.data.samplePath })) as { overridden: boolean }).overridden
  } catch {
    sampleOverridden.value = false
  }
}

/** 恢复系统默认示例数据 = 删除覆盖文件（危险操作，二次确认后重载详情与预览） */
async function resetSampleOverride(): Promise<void> {
  const n = selected.value
  if (!n?.data.samplePath) return
  try {
    await ElMessageBox.confirm('恢复系统默认示例数据？当前对示例数据的修改将被清除。', '恢复默认示例数据', {
      type: 'warning',
      confirmButtonText: '恢复默认',
      cancelButtonText: '取消',
      closeOnClickModal: false,
      closeOnPressEscape: false,
    })
  } catch {
    return
  }
  try {
    await api('content:resetSampleOverride', { source: n.data.source, file: n.data.samplePath })
    ElMessage.success('已恢复系统默认示例数据')
    await detail.loadNode(n)
    compose!.resetForNode(n)
    await detail.renderPreview(n)
  } catch (err) {
    ElMessage.error(`恢复失败：${(err as Error).message}`)
  }
  await refreshSampleOverride()
}

/** 示例数据保存（表单/数据模式恒可保存）成功后刷新覆盖层状态（「恢复默认」按钮显隐） */
async function onSaveSample(): Promise<void> {
  await saveSample()
  await refreshSampleOverride()
}

/** 复制「生成 aiHint」提示词（方案 C：使用者贴效果图+字段清单+Excel 给 LLM，粘回文本框即可） */
async function copyAiHintPrompt(): Promise<void> {
  try {
    await osApi().clipboardWrite(AI_HINT_GEN_PROMPT)
    ElMessage.success('已复制「生成 AI 识别提示」提示词——贴给 AI，附上效果图/字段清单/Excel，把返回的 YAML 粘回下方')
  } catch (err) { ElMessage.error((err as Error).message) }
}

/** 统一组装弹框：template/fragment 场景复制/导出当前预览 HTML（#189 设计只读、预览放开） */
async function onComposeCopy(): Promise<void> {
  if (!previewHtml.value) { ElMessage.warning('当前无预览内容'); return }
  try {
    await osApi().clipboardWrite(previewHtml.value)
    ElMessage.success(`已复制当前预览代码（${previewHtml.value.length} 字符）`)
  } catch (err) { ElMessage.error((err as Error).message) }
}
async function onComposeExport(): Promise<void> {
  if (!previewHtml.value) { ElMessage.warning('当前无预览内容'); return }
  try {
    const save = await osApi().pickSave({ fileName: 'preview.html', extensions: ['html'] })
    if (!save) return
    await osApi().writeText(save, previewHtml.value)
    ElMessage.success(`已导出当前预览：${save}`)
  } catch (err) { ElMessage.error((err as Error).message) }
}

/**
 * 门控实时性（2026-11-24 #190）：canEditSystem 由 main 每次实时裁决（isDevFeaturesEnabled），
 * 但工具页在 KeepAlive 缓存下 onMounted 只跑一次——打包版开关「开发者模式」后回到本页若不重查，
 * 只读状态会一直滞留（用户实测：开启后全是禁用）。双保险：
 * ① onActivated（KeepAlive 重激活即触发，首挂载也触发一次）；② 订阅 app.developerMode 变更事件。
 */
async function refreshEditGate(): Promise<void> {
  try {
    canEditSystem.value = ((await api('system:canEdit')) as { canEdit: boolean }).canEdit
  } catch {
    canEditSystem.value = false
  }
}

/** 开发者模式订阅统一走 ui-kit useDevFeatures（D-新4）；变体语义：变更时重查主进程 system:canEdit */
const { dispose: disposeDevFeatures } = useDevFeatures({
  readDeveloperMode: () => configApi().get('app.developerMode').then(Boolean),
  subscribeDeveloperMode: (onChange) => configOnChanged((payload) => {
    if (payload.namespace === 'app' && payload.key === 'developerMode') onChange()
  }),
  onRefresh: refreshEditGate,
  autoDispose: false,
})

/* ── 一键生成全部片段示例图（2026-12-04 用户需求，替代逐个右键）：main 批量单渲+截图落盘，单版本失败继续 ── */
const genAllShots = ref(false)
async function genAllSampleShots(): Promise<void> {
  genAllShots.value = true
  try {
    const r = await api<{ total: number; ok: number; failed: string[] }>('content:genAllSampleShots', {})
    if (r.failed.length) {
      ElMessage.warning(`示例图生成完成：成功 ${r.ok}/${r.total}，失败 ${r.failed.length}（${r.failed[0]}${r.failed.length > 1 ? ` 等 ${r.failed.length} 个` : ''}，详见日志）`)
    } else {
      ElMessage.success(`全部片段示例图已生成（${r.ok}/${r.total}）`)
    }
  } catch (err) {
    ElMessage.error(`批量生成示例图失败：${(err as Error).message}`)
  } finally {
    genAllShots.value = false
  }
}

onMounted(async () => {
  document.addEventListener('mousedown', onDocMouseDown)
  void loadControls()
  await refreshEditGate()
  await load()
})
onActivated(() => { void refreshEditGate() })
onUnmounted(() => {
  document.removeEventListener('mousedown', onDocMouseDown)
  disposeDevFeatures()
})
</script>

<template>
  <div class="system-page">
    <div class="head">
      <span class="title">
        <svg class="title-icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="NODE_ICON.root.path" /></svg>
        内容管理
      </span>
      <div class="head-actions">
        <el-tag :type="canEdit ? 'success' : 'warning'" size="small">{{ canEdit ? '可编辑' : '设计只读' }}</el-tag>
        <el-button size="small" type="success" plain :loading="genAllShots" @click="genAllSampleShots">生成全部示例图</el-button>
        <el-button size="small" :loading="loading" class="!ml-0" @click="load()">刷新</el-button>
      </div>
    </div>
    <div class="body">
      <div class="tree-pane">
        <el-tree
          v-if="treeReady && treeData.length"
          :ref="setTreeRef"
          :data="treeData"
          node-key="id"
          :default-expanded-keys="defaultExpandedKeys"
          highlight-current
          :expand-on-click-node="false"
          @node-click="(data: TreeNode) => onNode(data)"
          @node-contextmenu="(e: MouseEvent, data: TreeNode) => onContextMenu(e, data)"
        >
          <template #default="{ data }">
            <span class="tree-node" :class="`is-${String(data.kind)}`">
              <svg class="node-icon" viewBox="0 0 24 24" aria-hidden="true" :style="{ color: nodeIcon(data.kind, data.data.cat).color }"><path :d="nodeIcon(data.kind, data.data.cat).path" /></svg>
              <span class="node-label">{{ data.label }}</span>
            </span>
          </template>
        </el-tree>
        <EmptyState v-else :description="loading ? '正在加载内容…' : '暂无系统内容'" />
      </div>
      <div class="detail-pane">
        <!-- css 文件多 tab 编辑（选中 css 文件时） -->
        <template v-if="selected?.kind === 'cssFile' && cssTabs.length">
          <CssTabsEditor v-model:active="activeCss" :tabs="cssTabs" :can-edit="canEdit" @edit="onCssEdit" @format="formatCssTab" @save="saveCss" @save-all="saveAllCss" @close="closeCssTab" />
        </template>
        <el-empty v-else-if="!selected" description="选择左侧节点查看 / 编辑" :image-size="80" class="detail-empty" />
        <!-- EDM 根概览 -->
        <div v-else-if="selected.kind === 'root'" class="overview">
          <el-descriptions :title="`${selected.data.label} 概览`" :column="3" border>
            <el-descriptions-item label="品牌">{{ stats.brands }}</el-descriptions-item>
            <el-descriptions-item label="片段族">{{ stats.fragments }}</el-descriptions-item>
            <el-descriptions-item label="模板族">{{ stats.templates }}</el-descriptions-item>
          </el-descriptions>
          <EmptyState :description="canEdit ? '根节点右键可新建品牌 / 编辑内容' : '设计只读：预览 / 选片段 / 示例数据可编辑；右键「另存为」派生自定义副本'" />
        </div>
        <!-- css 目录：仅展开折叠入口 -->
        <el-empty v-else-if="selected.kind === 'cssDir'" description="点具体 css 文件进行编辑（多 tab 互相参照）；右键可复制 / 粘贴 / 新建文件 / 另存为" :image-size="80" />
        <!-- 品牌 / 类目 / 族 / 版本 -->
        <el-tabs v-else v-model="detailTab" class="detail-tabs">
          <el-tab-pane label="元数据" name="meta">
            <div class="editor-toolbar">
              <el-radio-group :model-value="metaMode" size="small" @change="(m: unknown) => switchMetaMode(m as 'form' | 'data')">
                <el-radio-button value="form">表单</el-radio-button>
                <el-radio-button value="data">数据</el-radio-button>
              </el-radio-group>
              <el-button size="small" type="primary" :disabled="!canEdit" class="push-right" @click="saveMeta">保存</el-button>
            </div>
            <el-form v-if="metaMode === 'form' && showForm.base" label-width="auto" class="meta-form">
              <el-form-item label="code" required>
                <el-input v-model="form.code" :disabled="!canEdit || showForm.codeReadonly" />
                <div v-if="!form.code.trim()" class="meta-field-tip">code 必填</div>
                <FormHint>目录名的只读镜像；重命名自动同步，后续可切换为独立业务编码</FormHint>
              </el-form-item>
              <el-form-item label="名称" required>
                <el-input clearable v-model="form.name" :disabled="!canEdit" />
                <div v-if="!form.name.trim()" class="meta-field-tip">名称必填</div>
              </el-form-item>
              <el-form-item v-if="showForm.favicon" label="图标">
                <FaviconField v-model="form.favicon" :readonly="!canEdit" :inherit-hint="faviconHint" :inherited-value="faviconInherited" />
              </el-form-item>
              <el-form-item label="描述"><el-input v-model="form.description" type="textarea" :rows="2" :disabled="!canEdit" /></el-form-item>
              <el-form-item v-if="showForm.tags" label="标签">
                <el-select v-model="form.tags" multiple filterable allow-create default-first-option clearable :disabled="!canEdit" placeholder="输入后回车新增">
                  <el-option v-for="t in form.tags" :key="t" :value="t" :label="t" />
                </el-select>
                <FormHint>自由标签，回车新建；写入 meta.yaml 的 tags</FormHint>
              </el-form-item>
              <el-form-item v-if="showForm.aiHint" label="AI 识别提示">
                <div class="ai-hint-box">
                  <el-button size="small" :icon="MagicStick" :disabled="!canEdit" @click="copyAiHintPrompt">复制生成提示词</el-button>
                  <span class="ai-hint-tip">贴给 AI + 效果图/字段清单/Excel → 把返回的 YAML 粘到下方；留空则沿用内置判据</span>
                </div>
                <el-input v-model="form.aiHintText" type="textarea" :rows="9" :disabled="!canEdit"
                  placeholder="name: 一句话说清这个片段&#10;anchors:&#10;  - 效果图上能逐字核对的锚点&#10;excelLabel: '制作标签正则|另一个'&#10;avoid: 什么情况不要选本族&#10;splitRules:&#10;  - 复合字段怎么拆" />
                <div v-if="aiHintError" class="ai-hint-error">{{ aiHintError }}</div>
                <FormHint>族级配置，族下所有版本共用，新建版本无需重填；字段名以版本 fields 为准（运行时自动读取最新版本）。版本差异由示例图承担，不写版本级规则；差异大到分不清时请拆成两个族</FormHint>
              </el-form-item>
              <template v-if="showForm.policy">
                <el-form-item label="黑名单">
                  <el-select v-model="form.policyB" multiple filterable clearable collapse-tags :disabled="!canEdit" placeholder="选择要排除的模板">
                    <el-option v-for="o in templatePolicyOptions" :key="o.value" :value="o.value" :label="o.label" />
                  </el-select>
                  <FormHint>命中的模板不可用；黑名单优先</FormHint>
                </el-form-item>
                <el-form-item label="白名单">
                  <el-select v-model="form.policyW" multiple filterable clearable collapse-tags :disabled="!canEdit" placeholder="为空 = 全部模板可用">
                    <el-option v-for="o in templatePolicyOptions" :key="o.value" :value="o.value" :label="o.label" />
                  </el-select>
                  <FormHint>非空只允许名单内；版本可追加允许族排除项</FormHint>
                </el-form-item>
              </template>
              <el-form-item v-if="showForm.version" label="版本目录名">
                <el-input :model-value="versionDirLabel" disabled />
                <FormHint>直接回显真实目录名，default / v1 各自独立</FormHint>
              </el-form-item>
              <el-form-item v-if="showForm.version" label="变更说明"><el-input v-model="form.changelog" type="textarea" :rows="2" :disabled="!canEdit" /></el-form-item>
            </el-form>
            <CodeEditor v-else :model-value="metaText" :path="`meta:${selected.data.path}`" language="yaml" :readonly="!canEdit" height="calc(100% - 40px)" @update:model-value="(v: string) => (metaText = v)" @save="saveMeta" />
          </el-tab-pane>
          <el-tab-pane v-if="selected.kind === 'version'" label="示例数据" name="sample">
            <div class="editor-toolbar">
              <el-radio-group :model-value="sampleMode" size="small" class="flex-nowrap" @change="(m: unknown) => switchSampleMode(m as 'form' | 'data' | 'design')">
                <el-radio-button value="design">设计</el-radio-button>
                <el-radio-button value="form" :disabled="!sampleSchema.length">表单</el-radio-button>
                <el-radio-button value="data">数据</el-radio-button>
              </el-radio-group>
              <el-tag v-if="sampleMode !== 'design' && !sampleSchema.length" size="small" type="info">未声明 fields schema（meta.yaml fields:），仅数据模式</el-tag>
              <el-tag v-else-if="sampleMode === 'design' && !sampleSchema.length" size="small" type="warning">尚无字段，点「新增字段」开始设计</el-tag>
              <template v-if="sampleMode === 'design'">
                <el-button size="small" type="warning" plain :disabled="!canEdit" @click="openImportFromLibrary">从表单库导入</el-button>
                <FormHint detail="拖拽 ≡ 调整顺序；保存写入 meta.yaml 的 fields:" />
                <el-button size="small" type="primary" :disabled="!canEdit" class="push-right" @click="saveFields">保存字段定义</el-button>
              </template>
              <!-- 表单/数据模式恒可保存（2026-11-24 #189）：设计只读的系统内容写 userData 覆盖层，「恢复默认」删覆盖即还原 -->
              <template v-else>
                <el-tag v-if="sampleOverridden" size="small" type="warning">已自定义</el-tag>
                <el-button v-if="sampleOverridden" size="small" type="warning" plain @click="resetSampleOverride">恢复默认</el-button>
                <FormHint v-if="sampleOverridden" detail="示例数据改动存于覆盖层（userData），不影响系统自带文件；恢复默认=删除覆盖">示例数据已覆盖系统默认</FormHint>
                <el-button size="small" type="primary" class="push-right" @click="onSaveSample">保存</el-button>
              </template>
            </div>
            <FieldSchemaDesigner v-if="sampleMode === 'design'" v-model="designFields" :readonly="!canEdit" :controls="controlOptions" />
            <div v-else-if="sampleMode === 'form' && sampleSchema.length" class="sample-wrap">
              <SampleForm v-model="sampleObj" :fields="sampleSchema" />
            </div>
            <CodeEditor v-else :model-value="sampleText" :path="`sample:${selected.data.path}`" language="yaml" height="calc(100% - 40px)" @update:model-value="(v: string) => (sampleText = v)" @save="onSaveSample" />
          </el-tab-pane>
          <el-tab-pane v-if="selected.kind === 'version'" label="预览" name="preview">
            <div class="editor-toolbar">
              <!-- 选片段/组合纯内存不落盘，设计只读也放开（2026-11-24 #189：不放开则打包版无法看组合效果） -->
              <el-button size="small" type="primary" plain @click="composeOpen = true">片段布局配置</el-button>
              <FormHint inline>布局 {{ composePlacements.length }} 项 · 宿主模板：{{ composeHostLabel }}</FormHint>
              <el-button size="small" type="success" plain :loading="previewing" class="push-right" @click="renderComposePreview">刷新预览</el-button>
            </div>
            <iframe v-if="previewHtml" class="preview" :srcdoc="previewHtml" />
            <el-empty
              v-else
              description="点「片段布局配置」选宿主模板与片段摆放；「刷新预览」为本版本单渲效果"
              :image-size="60"
            />
          </el-tab-pane>
          <el-tab-pane v-if="selected.kind === 'version'" label="源码" name="source">
            <div class="editor-toolbar">
              <FormHint detail="在 njk 源码写 &lt;link rel=&quot;stylesheet&quot; href=&quot;@root/css/xxx.css&quot;&gt; 引入 css：@root/=当前来源根（系统自带或自定义，一般用这个）；@system/=系统根；@custom/=自定义根；./=当前版本目录。禁止 ..，外链会被跳过。内联 css 也可直接写在 &lt;style&gt; 内。">内联 css 也可写在 njk 的 &lt;style&gt; 内</FormHint>
              <el-button size="small" type="warning" plain :icon="MagicStick" :disabled="!canEdit" class="push-right" @click="formatSource">格式化</el-button>
              <el-button size="small" type="primary" :disabled="!canEdit" class="!ml-0" @click="saveSource">保存</el-button>
            </div>
            <CodeEditor :model-value="sourceText" :path="`source:${selected.data.path}`" language="njk" :readonly="!canEdit" height="calc(100% - 40px)" @update:model-value="(v: string) => (sourceText = v)" @save="saveSource" />
          </el-tab-pane>
          <el-tab-pane v-if="selected.kind === 'version'" label="样式" name="style">
            <div class="editor-toolbar">
              <FormHint>内联样式：保存至版本目录 style.css，渲染时最后注入（优先级最高）；外置 css 走左树 css 目录</FormHint>
              <el-button size="small" type="warning" plain :icon="MagicStick" :disabled="!canEdit" class="push-right" @click="formatStyle">格式化</el-button>
              <el-button size="small" type="primary" :disabled="!canEdit" class="!ml-0" @click="saveStyle">保存</el-button>
            </div>
            <CodeEditor :model-value="styleText" :path="`style:${selected.data.path}`" language="css" :readonly="!canEdit" height="calc(100% - 40px)" @update:model-value="(v: string) => (styleText = v)" @save="saveStyle" />
          </el-tab-pane>
        </el-tabs>
      </div>
    </div>

    <!-- 右键菜单 -->
    <teleport to="body">
      <div v-if="menu" class="ctx-menu" :style="{ left: `${menu.x}px`, top: `${menu.y}px` }">
        <div v-for="item in menuItems" :key="item.key" class="ctx-item" :class="{ danger: item.danger }" @click.stop="onMenu(item.key)">{{ item.label }}</div>
      </div>
    </teleport>

    <!-- 另存为弹框（R24；状态与确认逻辑在 useSaveAs 域） -->
    <SaveAsDialog :state="saveAsState" :target-options="saveAsTargetOptions" :css-dirs="allCssDirs" @confirm="confirmSaveAs" />
    <CodeNameDialog :state="codeNameState" @confirm="confirmCodeName" @cancel="cancelCodeName" />

    <!-- 从表单库导入弹框（plans/13 阶段 D）：列出表单库定义，选中后物化展开写入设计器 -->
    <el-dialog v-model="importOpen" title="从表单库导入" width="640px" :close-on-click-modal="false" :close-on-press-escape="false">
      <el-table
        v-loading="importLoading"
        :data="importForms"
        size="small"
        height="320px"
        highlight-current-row
        @current-change="(row: FormRecord | null) => (importSel = row)"
      >
        <el-table-column prop="name" label="表单名称" min-width="160" show-overflow-tooltip />
        <el-table-column prop="description" label="描述" min-width="160" show-overflow-tooltip>
          <template #default="{ row }"><span v-if="row.description">{{ row.description }}</span><span v-else style="opacity:.5">—</span></template>
        </el-table-column>
        <el-table-column label="字段数" width="80" align="center">
          <template #default="{ row }">{{ (row.fields ?? []).length }}</template>
        </el-table-column>
        <el-table-column label="引用控件" width="90" align="center">
          <template #default="{ row }">{{ (row.controlsUsed ?? []).length }}</template>
        </el-table-column>
        <el-table-column label="更新时间" width="150"><template #default="{ row }"><TimeText :value="row.updatedAt" /></template></el-table-column>
      </el-table>
      <FormHint inline>导入会把复合控件引用物化展开为普通字段（meta.yaml 不携带引用）；已有字段将被覆盖前会二次确认</FormHint>
      <template #footer>
        <el-button @click="importOpen = false">取消</el-button>
        <el-button type="primary" @click="onImportConfirm">导入</el-button>
      </template>
    </el-dialog>

    <!-- placement 独立数据编辑（Q12；#200 双 tab：表单/JSON 统一组件） -->
    <PlacementDataDialog
      :open="placementData.open"
      :fields="placementData.fields"
      :data="placementData.data"
      @update:open="(v: boolean) => (placementData.open = v)"
      @save="savePlacementData"
    />

    <!-- 统一组装弹框（2026-11-25 三场景整合：template/fragment 外部受控，复用 ComposeDialog） -->
    <ComposeDialog
      :visible="composeOpen"
      :scene="selected?.data.cat === 'fragment' ? 'fragment' : 'template'"
      title="片段布局配置"
      :slots="composeSlotDefs"
      :fragment-options="composeFragmentOptions"
      :placements="composePlacements"
      :preview-html="previewHtml"
      @update:visible="(v: boolean) => { composeOpen = v; if (!v) closeComposeDialog() }"
      @update:placements="(v) => (composePlacements = v)"
      @edit-data="openPlacementData"
      @confirm="closeComposeDialog"
      @export="onComposeExport"
      @copy="onComposeCopy"
    >
      <template #selector-extra>
        <div v-if="selected?.data.cat === 'fragment'" class="editor-toolbar" style="padding-bottom: 10px">
          <FormHint inline>宿主模板</FormHint>
          <el-select
            size="small"
            filterable
            style="width: 300px"
            :model-value="composeTemplate"
            placeholder="选择宿主模板（组合预览）"
            @update:model-value="(v: string) => { composeTemplate = v; onHostTemplateChange(v) }"
          >
            <el-option v-for="t in hostTemplateOptions" :key="t.id" :value="t.id" :label="t.label" />
          </el-select>
        </div>
        <div v-else class="editor-toolbar" style="padding-bottom: 10px">
          <FormHint inline>拖入片段布局（拖拽 ≡ 区块内排序），模板 css + 片段 css 就近合并看真实效果；片段始终使用示例数据</FormHint>
        </div>
      </template>
    </ComposeDialog>
  </div>
</template>

<style scoped>
.system-page { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.head { display: flex; align-items: center; justify-content: space-between; flex: none; padding-bottom: 8px; }
.title { font-weight: 600; display: inline-flex; align-items: center; gap: 6px; }
.title-icon { width: 16px; height: 16px; fill: none; stroke: var(--el-color-primary); stroke-width: 1.8; }
.head-actions { display: inline-flex; align-items: center; gap: 8px; }
.body { display: flex; gap: 12px; flex: 1; min-height: 0; }

.tree-pane { width: 300px; flex: none; border: 1px solid rgba(128,128,128,.2); border-radius: 6px; padding: 8px; overflow: auto; }
.tree-node { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; min-width: 0; }
.node-icon { flex: none; width: 14px; height: 14px; fill: none; stroke: currentcolor; stroke-width: 1.8; stroke-linejoin: round; }
.node-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tree-node.is-brand .node-label, .tree-node.is-root .node-label { font-weight: 600; }
.tree-node.is-version .node-label, .tree-node.is-cssFile .node-label { opacity: .75; }

.detail-pane { flex: 1; min-width: 0; min-height: 0; border: 1px solid rgba(128,128,128,.2); border-radius: 6px; padding: 8px; display: flex; flex-direction: column; }
.detail-empty { margin: auto; }
.detail-tabs { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.detail-tabs :deep(.el-tabs__content) { flex: 1; min-height: 0; }
.detail-tabs :deep(.el-tab-pane) { height: 100%; display: flex; flex-direction: column; }
.editor-toolbar { display: flex; align-items: center; gap: 10px; flex: none; padding-bottom: 6px; }
/* 保存/刷新预览类主按钮居右，描述与其他操作居左 */
.editor-toolbar .push-right { margin-left: auto; }
/* EP radio-button 以 outline 画边框（不占布局，深色工具栏上被相邻元素覆盖出现左侧缺边）：
   改为真实 border + 独立圆角 chip，边框完整 */
.editor-toolbar :deep(.el-radio-group) { gap: 6px; }
.editor-toolbar :deep(.el-radio-button .el-radio-button__inner) {
  outline: none;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  box-shadow: none;
}
.editor-toolbar :deep(.el-radio-button.is-active .el-radio-button__inner),
.editor-toolbar :deep(.el-radio-button__original-radio:checked + .el-radio-button__inner) {
  border-color: var(--el-color-primary) !important;
}
.meta-form { padding-right: 3px; overflow: auto; }
/* 必填校验提示：与控件同列、红色，校验失败不发 IPC */
.meta-field-tip { color: var(--el-color-danger); font-size: 12px; line-height: 1.3; }
/* 方案 C：aiHint 编辑块的按钮行/说明/红 tip */
.ai-hint-box { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 6px; }
.ai-hint-tip { color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.4; }
.ai-hint-error { color: var(--el-color-danger); font-size: 12px; line-height: 1.3; }
/* #2 表单 label 防换行：长 label（如「code（目录名）」）不再折行破坏行对齐 */
.meta-form :deep(.el-form-item__label) { white-space: nowrap; }
.sample-wrap { flex: 1; min-height: 0; overflow: auto; padding: 4px 2px; }
.overview { display: flex; flex-direction: column; gap: 16px; overflow: auto; }
.preview { flex: 1; width: 100%; border: none; background: #fff; border-radius: 4px; }
.compose-editor-dialog { height: 46vh; overflow: auto; padding-bottom: 6px; }

.ctx-menu { position: fixed; z-index: 3000; min-width: 130px; background: var(--el-bg-color-overlay, #fff); border: 1px solid rgba(128,128,128,.25); border-radius: 6px; box-shadow: 0 4px 16px rgba(0,0,0,.18); padding: 4px; }
.ctx-item { padding: 6px 12px; font-size: 13px; border-radius: 4px; cursor: pointer; color: var(--el-text-color-primary); }
.ctx-item:hover { background: var(--el-fill-color-light, rgba(128,128,128,.12)); }
.ctx-item.danger { color: var(--el-color-danger); }
</style>
