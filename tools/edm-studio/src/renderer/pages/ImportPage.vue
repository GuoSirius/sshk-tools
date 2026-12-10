<script setup lang="ts">
/**
 * plans/15：EDM 文件导入向导——Excel / 效果图 / 切图目录 / 上传目标 / 模型厂商+模型
 * → 品牌/模板/片段推荐 → 字段确认 → 生成邮件。渲染引擎零改动。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ImagePickField, LabelHint, PickField, ProviderModelSelect, useToolNav } from '@sshk/ui-kit'
import { UploadTargetDialog, createHostImageLibrary } from '@sshk/file-picker'
import { api } from '../tool-api'
import { host } from '../host'
import { useToolId } from '@sshk/ui-kit'
import { useImportWizard, type CutUploader } from '../composables/useImportWizard'
import ComposeEditor from '../components/ComposeEditor.vue'
import ImportGroupForm from '../components/ImportGroupForm.vue'
import ImportPickCard from '../components/ImportPickCard.vue'
import type { FieldDef } from '@sshk/form-schema'
import { dataUrlToFile } from '../../core/inline-images'
import { brandSkeleton, fragmentFamilySkeleton, templateFamilySkeleton, type SkeletonSuggestion } from '../../core/import-skeleton'
import { fillDeclaredFields } from '../../core/import-llm-spec'
import { deriveCutTarget } from '../../core/import-cut'

const w = useImportWizard()
const toolId = useToolId()
const nav = useToolNav()
const targetLibrary = createHostImageLibrary(toolId.value, host.upload)
const step = ref(1)
const generating = ref(false)
const targetOpen = ref(false)

/** 效果图预览项（ImagePickField）：dataURL 缩略图，点击放大 */
const effectItems = computed(() => w.effectImages.value.map((i) => ({ name: i.name, src: i.url })))

/** 上传目标摘要（用户 2026-12-03：要显示源、桶、目录，勿用「已选择」糊弄） */
const targetText = computed(() => {
  const t = w.uploadTarget.value as { source?: { type?: string; label?: string }; target?: { bucket?: string; prefix?: string; remotePath?: string; localDir?: string } } | null
  if (!t?.source) return ''
  const parts = [t.source.label ?? t.source.type ?? '']
  const g = t.target ?? {}
  if (t.source.type === 'cloud') parts.push(`桶 ${g.bucket || '默认'}`, `目录 ${g.prefix || '/'}`)
  else if (t.source.type === 'remote') parts.push(`目录 ${g.remotePath || '/'}`)
  else if (t.source.type === 'local') parts.push(`本地 ${g.localDir || ''}`)
  return parts.filter(Boolean).join(' · ')
})

/**
 * 切图上传器（plans/15 §2.3）：本地绝对路径 → os.readDataUri → File → B 类统一 library.upload。
 * 上传目标来自 UploadTargetDialog 的 {source,target}；改名/判重/失败由 host-library 统一兜底。
 */
const uploadCut: CutUploader = async (absPath, name, subDir) => {
  const dataUrl = await host.os.readDataUri(absPath) as string
  if (!dataUrl) throw new Error('读取切图失败')
  const mime = dataUrl.slice(dataUrl.indexOf(':') + 1, dataUrl.indexOf(';')) || 'application/octet-stream'
  const file = dataUrlToFile(dataUrl, name, mime)
  const tgt = w.uploadTarget.value!
  const source = tgt.source as { type?: 'local' | 'remote' | 'cloud' }
  // 一级子目录内的切图 → 在选定目标下建同名子目录再上传；本级切图 → 目标根（2026-12-04 用户要求）
  const derived = deriveCutTarget(tgt.target as never, subDir, source.type ?? 'cloud')
  return targetLibrary.upload(file, source as never, derived as never)
}

/**
 * 当前扫描结果的指纹（目录 + 文件数 + 首末文件名）：用于判断「本次进下一步前是否已为当前扫描结果上传过」。
 * 重新选目录/重新扫描后指纹变化 → 必须重新上传（防止旧上传结果被误用，导致切图清单缺图、AI 编造 URL）。
 */
const cutScanSignature = computed(() => {
  const files = w.cutFiles.value
  return `${w.cutDir.value}|${files.length}|${files[0] ?? ''}|${files[files.length - 1] ?? ''}`
})
/** 已完成上传对应的扫描指纹；空 = 尚未为当前扫描结果上传 */
const cutUploadedSignature = ref('')

/** 上传切图（手动按钮 / 进下一步自动触发共用）；返回是否真正执行了上传（异常返回 false 阻断跳步） */
async function doUploadCuts(): Promise<boolean> {
  if (w.uploadingCuts.value) return false // 防重入（上传中重复点击不重复上传）
  if (!w.uploadTarget.value) { ElMessage.warning('请先选择切图上传目标'); return false }
  if (!w.cutFiles.value.length) { ElMessage.warning('切图目录未扫描到图片，无需上传'); return false }
  try {
    const r = await w.uploadCuts(uploadCut)
    cutUploadedSignature.value = cutScanSignature.value // 标记本次扫描结果已上传完成
    const parts = [`成功 ${r.ok} 张`]
    if (r.skipped) parts.push(`跳过重复 ${r.skipped} 张`)
    if (r.failed) parts.push(`失败 ${r.failed} 张（见日志）`)
    ElMessage.success(`切图上传完成：${parts.join('、')}`)
    return true
  } catch (err) {
    ElMessage.error(`切图上传失败：${(err as Error).message}`)
    return false
  }
}

const canNext = computed(() => {
  if (step.value === 1) return Boolean(w.excelBook.value && w.cutDir.value && w.providerId.value)
  if (step.value === 2) return Boolean(w.selectedTemplate.value)
  if (step.value === 3) return w.mappingGroups.value.length > 0
  return true
})

onMounted(() => { void w.loadCatalog() })

function onTargetConfirm(payload: { source: unknown; target: unknown }): void {
  const prev = w.uploadTarget.value
  w.uploadTarget.value = payload
  // 换了上传目标 → 强制重新上传（旧 URL 指向旧位置，不能沿用；清空指纹使进下一步必须先重传）
  if (JSON.stringify(prev) !== JSON.stringify(payload)) cutUploadedSignature.value = ''
  targetOpen.value = false
}

async function nextStep(): Promise<void> {
  if (!canNext.value || w.refining.value || w.uploadingCuts.value) return // 防误操作：AI 推导/切图上传进行中禁跳步

  // 第一步 → 第二步：切图上传门控（2026-12-04 用户定版）
  // 选了切图目录且扫描到图片：必须先选定上传目标 + 上传完成（等待）才能进下一步；
  // 扫描为空：跳过上传直接进；重新扫描/换目录后指纹变化，需重新上传。
  if (step.value === 1) {
    const hasCuts = w.cutFiles.value.length > 0
    if (hasCuts) {
      if (!w.uploadTarget.value) {
        ElMessage.warning('已扫描到切图，请先选择切图上传目标并上传完成，再进入下一步')
        return
      }
      if (cutUploadedSignature.value !== cutScanSignature.value) {
        const uploaded = await doUploadCuts()
        if (!uploaded) return // 上传未执行/异常 → 不放行
      }
    } else if (w.cutDir.value) {
      ElMessage.info('切图目录未扫描到图片，已跳过上传')
    }
    // 推导品牌/片段（不符合可点「重新推导」重试，2026-12-04 用户定版时机口径）
    void w.derive()
  }
  // 进第三步：跳步即返回，数据解析/回填由「进入第三步」的 watch 触发（阶段归属正确：解析回填属于第三步，
  // 不理想时点第三步内「重新解析回填」重试，无需返回上级再进）
  step.value = Math.min(4, step.value + 1)
}

/* 阶段时机（2026-12-04 用户定版）：进入第三步后才开始数据解析/回填——
 * 仅在还没有映射数据时自动执行（手改数据不被来回切步冲掉）；重试走「重新解析回填」按钮。 */
watch(step, (n) => {
  if (n === 3 && w.mappingGroups.value.length === 0) void w.buildMapping()
})

/* ── 第二步候选卡片：模板/片段共用紧凑卡片，示例图批量加载 + 点击查看大图（2026-12-06 布局优化） ── */
type PickKind = 'template' | 'fragment'
type PickItem = { brand: { code: string; name: string }; family: { code: string; meta: Record<string, unknown> }; version: { path: string; dir: string; origin: 'system' | 'custom'; meta: Record<string, unknown> } }
interface PickCandidate { id: string; kind: PickKind; item: PickItem }
const pickCandidates = computed<PickCandidate[]>(() => {
  const r = w.recommend.value
  if (!r) return []
  return [
    ...r.templates.map((h) => ({ id: h.item.version.path, kind: 'template' as const, item: h.item as PickItem })),
    ...r.fragments.map((h) => ({ id: h.item.version.path, kind: 'fragment' as const, item: h.item as PickItem })),
  ]
})
const pickShots = ref<Record<string, string>>({})
const shotPreviewOpen = ref(false)
const shotPreviewUrl = ref('')
const shotPreviewTitle = ref('')
let shotReqSeq = 0

/** 批量拉示例图（复用视觉选片同一 IPC；打包版 system 走 userData 镜像回退，无图版本显示占位） */
async function loadPickShots(): Promise<void> {
  const list = pickCandidates.value
  if (!list.length) return
  const seq = ++shotReqSeq
  try {
    const shots = await api<{ id: string; dataUrl: string | null }[]>('content:sampleShots', {
      selectors: list.map((c) => ({
        id: c.id,
        source: c.item.version.origin,
        selector: {
          brandCode: c.item.brand.code,
          kind: c.kind,
          familyCode: c.item.family.code,
          versionDir: c.item.version.dir || '',
        },
      })),
    })
    if (seq !== shotReqSeq) return // 推荐已变，丢弃过期响应
    const next: Record<string, string> = {}
    for (const s of shots) if (s.dataUrl) next[s.id] = s.dataUrl
    pickShots.value = next
  } catch {
    // 示例图是辅助信息，加载失败不影响候选勾选
  }
}
watch([step, pickCandidates], ([s]) => {
  if (s === 2 && pickCandidates.value.length) void loadPickShots()
}, { immediate: true })

function previewShot(url: string, item: PickItem): void {
  shotPreviewUrl.value = url
  shotPreviewTitle.value = `${item.brand.name} · ${item.family.code}/${item.version.dir || 'default'} 示例图`
  shotPreviewOpen.value = true
}

function toggleFragment(item: { brand: unknown; family: unknown; version: { path: string } }): void {
  const list = w.selectedFragments.value
  const i = list.findIndex((f) => f.version.path === item.version.path)
  if (i >= 0) list.splice(i, 1)
  else list.push(item as typeof list[number])
}

/* ── 「全部片段」手动增删（2026-12-03 用户要求：推荐漏了也要有新增入口） ── */
const fragFamilies = computed(() =>
  w.selectedTemplate.value?.brand.fragments
  ?? w.catalog.value?.brands.find((b) => b.code === w.selectedBrand.value)?.fragments
  ?? [],
)
function fragmentOptionLabel(fam: { code: string }, v: { dir: string; meta: Record<string, unknown> }): string {
  // 顶层 slot（plans/15 v7：meta.ai 段已删）
  const slot = typeof v.meta['slot'] === 'string' ? v.meta['slot'] : 'body'
  return `${fam.code}/${v.dir}（${slot}）`
}
/** 平铺全部片段选项（2026-12-10 用户要求：下拉不分组；族 code 已含在 label 中，不丢识别信息） */
const fragOptions = computed(() =>
  fragFamilies.value.flatMap((fam) =>
    fam.versions.map((v) => ({ value: v.path, label: fragmentOptionLabel(fam, v) })),
  ),
)
const fragPathModel = computed<string[]>({
  get: () => w.selectedFragments.value.map((f) => f.version.path),
  set: (paths) => w.setFragmentSelection(paths),
})

/* ── 第三步插槽块（plans/15 v7 P3；2026-12-04 用户定版：每组按表单设计原样渲染 ImportGroupForm） ──
/** 模板字段组（「模板数据」独立分组） */
const templateGroup = computed(() => w.mappingGroups.value.find((g) => g.key === 'template') ?? null)
/** 装配行 → 字段组（uid = 片段版本 path） */
function groupOf(uid: string) {
  return w.mappingGroups.value.find((g) => g.key === uid) ?? null
}

/** 品牌下拉文案：带资产数与来源，空的壳品牌一眼可见（demo 实锤教训） */
interface BrandLike { code: string; name: string; origins: string[]; templates: { versions: unknown[] }[]; fragments: { versions: unknown[] }[] }
function brandOptionLabel(b: BrandLike): string {
  const nT = b.templates.reduce((n, f) => n + f.versions.length, 0)
  const nF = b.fragments.reduce((n, f) => n + f.versions.length, 0)
  const src = b.origins.includes('custom') ? '自定义' : '系统'
  if (!nT && !nF) return `${b.name}（${src}·无模板/片段）`
  return `${b.name}（${src}·模板${nT}/片段${nF}）`
}

/** 品牌推导理由（plans/15 三层推荐第一层）：显示当前选中品牌的推荐依据 */
const brandReason = computed(() => {
  const code = w.selectedBrand.value
  if (!code) return ''
  const hit = w.recommend.value?.brands.find((h) => h.item.code === code)
  if (!hit) return ''
  return hit.reason ? `品牌依据：${hit.reason}` : ''
})

/** 手动切换品牌：标记 touched 后推导不再覆盖；并按新品牌重推（v7：只带出模板，片段人工/视觉比对决定） */
function onBrandChange(): void {
  w.brandTouched.value = true
  w.refreshRecommend(true)
}

async function applySkeleton(s: SkeletonSuggestion): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `将在自定义内容根写入 ${s.files.length} 个骨架文件（${s.reason}）。写入后请到内容管理调整样式，再重新导入。`,
      '创建建议骨架',
      { type: 'warning', confirmButtonText: '创建', cancelButtonText: '取消', closeOnClickModal: false, closeOnPressEscape: false },
    )
  } catch { return }
  await api('import:writeSkeleton', { files: s.files })
  await w.loadCatalog()
  ElMessage.success('骨架已创建，请到内容管理调整样式后重新导入')
  // 删除已应用的建议
  w.skeletons.value = w.skeletons.value.filter((x) => x !== s)
}

function suggestMissing(): void {
  const out: SkeletonSuggestion[] = []
  if (!w.catalog.value?.brands.length) {
    out.push(brandSkeleton('newbrand', '新品牌'))
  } else if (!w.recommend.value?.templates.length) {
    const b = w.selectedBrand.value || w.catalog.value.brands[0]!.code
    out.push(templateFamilySkeleton(b, 'standard', '标准版式'))
  } else if (!w.recommend.value?.fragments.length) {
    const b = w.selectedBrand.value || w.catalog.value.brands[0]!.code
    out.push(fragmentFamilySkeleton(b, 'data-gallery', '数据图册'))
  }
  w.skeletons.value = out
  if (!out.length) ElMessage.info('现有候选已覆盖需求，无需新建骨架')
}

/** 第三步数据装配：生成与预览共用同一份口径（模板组→data，片段组→bindings，切图兜底空 image 字段） */
function buildDraft(): { templateVersionId: string; data: Record<string, unknown>; bindings: { slot: string; fragmentVersionId: string; order: number; data: Record<string, unknown> }[] } {
  const tpl = w.selectedTemplate.value
  if (!tpl) throw new Error('请先选择模板版本')
  const urls = w.cutUpload.value?.urls ?? []
  let urlCursor = 0
  const assignImages = (fields: FieldDef[], data: Record<string, unknown>): void => {
    for (const f of fields) {
      if (f.type !== 'image' || data[f.key]) continue
      if (urlCursor >= urls.length) return
      data[f.key] = urls[urlCursor++]!
    }
  }
  const tplGroup = w.mappingGroups.value.find((g) => g.key === 'template')
  const data = fillDeclaredFields(tplGroup?.fields, { ...(tplGroup?.data ?? {}) })
  assignImages(tplGroup?.fields ?? [], data)
  const bindings = w.placements.value.map((p) => {
    const g = w.mappingGroups.value.find((x) => x.key === p.uid)
    const fData = fillDeclaredFields(g?.fields, { ...(g?.data ?? {}) })
    assignImages(g?.fields ?? [], fData)
    return { slot: p.slot, fragmentVersionId: p.fragmentId, order: p.order, data: fData }
  })
  return { templateVersionId: tpl.version.entityId, data, bindings }
}

/** 第三步「效果预览」tab：复用 mail:preview 草稿组合渲染（不落库），随数据修改手动刷新 */
const step3Tab = ref('data')
const previewHtml = ref('')
const previewing = ref(false)
async function refreshPreview(): Promise<void> {
  if (!w.selectedTemplate.value) { ElMessage.warning('请先选择模板版本'); return }
  previewing.value = true
  try {
    const draft = buildDraft()
    const res = await api<{ html: string }>('mail:preview', {
      templateVersionId: draft.templateVersionId,
      placements: draft.bindings,
      mailData: draft.data,
    })
    previewHtml.value = res.html
  } catch (err) {
    previewHtml.value = ''
    ElMessage.error(`预览失败：${(err as Error).message}`)
  } finally {
    previewing.value = false
  }
}

/** 切到预览 tab 总是重新渲染（2026-12-04 用户实锤：只判空会在手改数据后展示旧 HTML）；
 *  数据 tab 不清空缓存（来回切换不闪白）。 */
function onStep3TabChange(name: string | number): void {
  if (name === 'preview' && !previewing.value) void refreshPreview()
}

async function generate(): Promise<void> {
  const tpl = w.selectedTemplate.value
  if (!tpl) { ElMessage.warning('请先选择模板版本'); return }
  // 本地源仅用于预览：生成前硬阻断（plans/15 §2.3）
  const src = w.uploadTarget.value?.source as { type?: string } | undefined
  if (src?.type === 'local') {
    ElMessage.error('本地源仅用于预览，生成邮件前请改选远程/云上传目标并重新上传切图')
    return
  }
  // 前端校验（校验双层铁律）：逐组 validateModel，失败停留不发 IPC
  const errs = w.validateGroups()
  if (errs.length) {
    ElMessage.error(`字段校验未通过，请修正后再生成：${errs.slice(0, 3).join('；')}${errs.length > 3 ? `（等共 ${errs.length} 项）` : ''}`)
    return
  }
  generating.value = true
  try {
    // 模板组/片段组数据装配与「效果预览」共用 buildDraft（避免两处口径漂移）
    const { templateVersionId, data, bindings } = buildDraft()
    const mail = await api<{ _id: string }>('mail:save', {
      name: `${w.excelBook.value?.name ?? '导入邮件'}-${Date.now()}`,
      origin: tpl.version.origin,
      brandId: tpl.brand.id,
      templateVersionId,
      bindings,
      data,
    })
    await api('mail:generate', { _id: mail._id })
    // 生成成功不静默停留：明确询问是否去邮件管理列表查看（用户 2026-12-04 反馈）
    try {
      await ElMessageBox.confirm('邮件已生成完成。是否前往邮件管理列表查看？', '生成成功', {
        type: 'success', confirmButtonText: '前往邮件管理', cancelButtonText: '留在导入页',
        closeOnClickModal: false, closeOnPressEscape: false,
      })
      nav('mails')
    } catch {
      // 取消 = 留在导入页，无需提示
    }
  } catch (err) {
    ElMessage.error(`生成失败：${(err as Error).message}`)
  } finally {
    generating.value = false
  }
}
</script>

<template>
  <!-- 三段式布局（项目约定）：顶部步骤条固定 / 中部内容滚动 / 底部按钮固定 -->
  <div class="import-page">
    <div class="page-head">
      <el-steps :active="step" finish-status="success" simple class="wizard-steps">
        <el-step title="输入素材" />
        <el-step title="品牌模板" />
        <el-step title="字段确认" />
        <el-step title="生成" />
      </el-steps>
    </div>

    <div class="page-body">
      <!-- 第一步：五项独立输入 -->
      <section v-show="step === 1" class="wizard-section">
        <el-form label-width="auto">
          <el-form-item>
            <template #label>Excel 文件<LabelHint detail="本地读取不上传；支持 .xlsx/.xls，自动排除 ~$ 临时文件" /></template>
            <PickField
              :model-value="w.excelPath.value"
              readonly
              placeholder="未选择"
              button-text="选择 Excel"
              :loading="w.excelLoading.value"
              @pick="w.pickExcel"
            />
          </el-form-item>
          <el-form-item>
            <template #label>效果图<LabelHint detail="仅本地预览留档（点击缩略图放大），不参与上传与生成" /></template>
            <ImagePickField
              :items="effectItems"
              placeholder="未选择"
              button-text="选择效果图"
              :loading="w.effectsLoading.value"
              @pick="w.pickEffects"
            />
          </el-form-item>
          <el-form-item>
            <template #label>切图目录<LabelHint detail="扫描本目录及第一级子目录内的图片（≤2000 张，更深层级不扫）；上传时一级子目录图片在目标下建同名子目录；有切图时进下一步前必须选定目标并上传完成" /></template>
            <PickField
              :model-value="w.cutDir.value"
              readonly
              placeholder="未选择"
              button-text="选择目录"
              :loading="w.cutScanLoading.value"
              @pick="w.pickCutDir"
            />
          </el-form-item>
          <el-form-item>
            <template #label>切图上传目标<LabelHint detail="有切图时进下一步前必选；重复文件跳过、失败提示均不中断；本地源仅可预览，不能生成邮件" /></template>
            <PickField
              :model-value="targetText"
              readonly
              placeholder="未选择（仅预览，不能生成邮件）"
              button-text="选择目标"
              button-type="success"
              @pick="targetOpen = true"
            >
              <template #extra>
                <el-button
                  type="warning"
                  plain
                  :loading="w.uploadingCuts.value"
                  :disabled="!w.uploadTarget.value || !w.cutFiles.value.length"
                  size="small"
                  class="!ml-0"
                  @click="doUploadCuts"
                >上传切图</el-button>
              </template>
            </PickField>
          </el-form-item>
          <!-- 厂商+模型两列并排（layout=inline；两行口径用默认 stacked，2026-12-03 用户定版） -->
          <ProviderModelSelect
            v-model:provider-id="w.providerId.value"
            v-model:model="w.model.value"
            layout="inline"
            :load-providers="w.loadProviders"
            :load-models="w.loadModelsFor"
            :extra-models="w.extraModels.value"
          >
            <template #hint>端点与密钥来自「模型管理」同一份 Provider；AI 用于视觉选片与字段映射，可手输模型名兜底</template>
          </ProviderModelSelect>
        </el-form>
        <div v-if="w.excelBook.value" class="sheet-preview">
          <div class="section-title">Excel 解析预览</div>
          <el-tabs v-model="w.activeSheet.value">
            <el-tab-pane v-for="s in w.sheetNames.value" :key="s" :label="s" :name="s">
              <el-table :data="w.cells.value.slice(0, 50)" size="small" max-height="260">
                <el-table-column prop="ref" label="坐标" width="80" />
                <el-table-column prop="value" label="内容" min-width="200" show-overflow-tooltip />
              </el-table>
            </el-tab-pane>
          </el-tabs>
        </div>
      </section>

      <!-- 第二步：推荐 -->
      <!-- 第二步：AI 推导等待期间遮罩盖住整个区域（回填属于第三步，此处不盖；loading 分场合规范） -->
      <section v-show="step === 2" class="wizard-section"
               v-loading="w.refining.value"
               element-loading-text="AI 推导中，请稍候…">
        <el-form label-width="auto">
          <el-form-item>
            <template #label>品牌<LabelHint detail="模板/片段推荐只在所选品牌（含跨品牌回退）的资产内进行" /></template>
            <div class="brand-row">
              <el-select v-model="w.selectedBrand.value" @change="onBrandChange">
                <el-option
                  v-for="b in w.catalog.value?.brands ?? []"
                  :key="b.code"
                  :label="brandOptionLabel(b)"
                  :value="b.code"
                />
              </el-select>
              <el-button plain type="primary" @click="w.rederive()">重新推导</el-button>
              <el-checkbox v-model="w.rederiveFragmentsOnly.value">仅重推片段</el-checkbox>
              <LabelHint detail="勾选：保持当前品牌/模板，只用效果图重新推导片段；不勾选：品牌/模板/片段全部重新推导（首次进入第二步固定全量）" />
            </div>
            <div v-if="brandReason" class="muted brand-reason">{{ brandReason }}</div>
          </el-form-item>
        </el-form>
        <el-alert
          v-if="w.recommend.value?.fellBackToAllBrands"
          type="warning"
          show-icon
          :closable="false"
          class="scope-alert"
          :title="`品牌「${w.recommend.value.fellBackToAllBrands}」下没有模板/片段资产（只有品牌壳）——以下推荐来自全部品牌，卡片头已标品牌；或直接切品牌`"
        />
        <div class="section-title">推荐模板</div>
        <div class="card-grid">
          <ImportPickCard v-for="hit in w.recommend.value?.templates ?? []" :key="hit.item.version.path"
                          :item="hit.item" :reason="hit.reason"
                          :selected="w.selectedTemplate.value?.version.path === hit.item.version.path"
                          :shot-url="pickShots[hit.item.version.path]"
                          @select="w.selectedTemplate.value = hit.item"
                          @preview="previewShot($event, hit.item)" />
          <el-empty v-if="!w.recommend.value?.templates.length" description="无匹配模板（可点下方创建建议）" />
        </div>
        <div class="section-title">片段候选（已按推荐排序 · 推荐漏了的用下方「全部片段」手动勾选）</div>
        <div class="card-grid">
          <ImportPickCard v-for="hit in w.recommend.value?.fragments ?? []" :key="hit.item.version.path"
                          :item="hit.item" :reason="hit.reason"
                          :selected="w.selectedFragments.value.some((f) => f.version.path === hit.item.version.path)"
                          :shot-url="pickShots[hit.item.version.path]"
                          @select="toggleFragment(hit.item)"
                          @preview="previewShot($event, hit.item)" />
          <el-empty v-if="!w.recommend.value?.fragments.length" description="无匹配片段（可点下方创建建议）" />
        </div>
        <el-form-item class="frag-manage">
          <template #label>全部片段<LabelHint detail="所选品牌下全部片段（含推荐漏掉的页头/页尾）；勾选加入映射、取消移除，顺序自动按页头→正文→页尾整理" /></template>
          <el-select v-model="fragPathModel" multiple filterable placeholder="勾选要进入第三步映射的片段">
            <el-option v-for="opt in fragOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>
        <el-button text type="warning" @click="suggestMissing">没有合适的？查看创建建议</el-button>
        <div v-for="s in w.skeletons.value" :key="s.reason" class="skeleton-card">
          <div>{{ s.reason }}</div>
          <div class="muted">{{ s.files.map((f) => f.path).join('、') }}</div>
          <el-button type="primary" size="small" @click="applySkeleton(s)">创建骨架</el-button>
        </div>
      </section>

      <!-- 第三步：字段确认（plans/15 v7 P3 插槽块化）；重新映射（LLM 回填）/预览渲染期间遮罩盖住区域（loading 分场合规范） -->
      <section v-show="step === 3" class="wizard-section"
               v-loading="w.mappingLoading.value || previewing"
               :element-loading-text="previewing ? '渲染预览中…' : 'AI 回填解析中，请稍候…'">
        <el-tabs v-model="step3Tab" @tab-change="onStep3TabChange">
          <el-tab-pane label="数据与顺序" name="data">
            <el-alert
              type="info" show-icon :closable="false"
              title="取值口径：Excel 为主（文案/链接/数值取原文），效果图 OCR 为辅（仅 Excel 缺失时补齐）；效果图同时用于结构对应，页头/页尾直接使用示例数据。点「片段数据」展开编辑，拖拽 ≡ 区块内排序。"
            />
            <div class="section-title">模板数据</div>
            <ImportGroupForm v-if="templateGroup" :group="templateGroup" />
            <el-empty v-else description="所选模板没有可填字段" :image-size="60" />
            <div class="section-title">片段装配（页头/正文/页尾按插槽分区；可拖拽排序、跨插槽移动，区块头下拉可就地添加片段）</div>
            <ComposeEditor
              :model-value="w.placements.value"
              :slots="w.slotDefs.value"
              :fragment-options="w.fragmentBoardOptions.value"
              inline-data
              @update:model-value="w.onPlacementsChange"
            >
              <template #data="{ item }">
                <ImportGroupForm v-if="groupOf(item.uid)" :group="groupOf(item.uid)!" />
              </template>
            </ComposeEditor>
            <el-empty v-if="!w.placements.value.length" description="还没有片段——第二步勾选，或点区块头下拉就地添加" :image-size="60" />
            <el-button type="primary" plain @click="w.buildMapping()">重新解析回填</el-button>
          </el-tab-pane>
          <el-tab-pane label="效果预览" name="preview">
            <div class="step3-preview-bar">
              <el-alert type="info" show-icon :closable="false" title="按当前表单数据与片段顺序渲染（不落库）。修改数据或顺序后点刷新，确认无误再生成。" />
              <el-button type="primary" plain @click="refreshPreview">刷新预览</el-button>
            </div>
            <iframe v-if="previewHtml" class="step3-preview" :srcdoc="previewHtml" />
            <el-empty v-else description="点「刷新预览」查看当前组装效果" :image-size="60" />
          </el-tab-pane>
        </el-tabs>
      </section>

      <!-- 第四步：生成中遮罩盖住区域（loading 分场合规范） -->
      <section v-show="step === 4" class="wizard-section" v-loading="generating" element-loading-text="生成邮件中，请稍候…">
        <el-descriptions :column="1" border>
          <el-descriptions-item label="Excel">{{ w.excelBook.value?.name }}</el-descriptions-item>
          <el-descriptions-item label="效果图">{{ w.effectImages.value.length }} 张</el-descriptions-item>
          <el-descriptions-item label="切图">{{ w.cutFiles.value.length }} 张</el-descriptions-item>
          <el-descriptions-item label="模板">{{ w.selectedTemplate.value?.family.code }} / {{ w.selectedTemplate.value?.version.dir }}</el-descriptions-item>
          <el-descriptions-item label="片段">{{ w.selectedFragments.value.length }} 个</el-descriptions-item>
          <el-descriptions-item label="模型">{{ w.providerId.value }} / {{ w.model.value }}</el-descriptions-item>
        </el-descriptions>
      </section>

      <!-- 候选卡片示例图大图预览（点击缩略图打开） -->
      <el-dialog v-model="shotPreviewOpen" class="pick-shot-dialog" :title="shotPreviewTitle" width="900px" align-center
                 :close-on-click-modal="false" :close-on-press-escape="false">
        <img class="pick-shot-large" :src="shotPreviewUrl" alt="示例图大图" />
      </el-dialog>
      <UploadTargetDialog v-model:open="targetOpen" :library="targetLibrary" state-key="edm::import-cuts" title="选择切图上传目标" @confirm="onTargetConfirm" />
    </div>

    <div class="page-foot">
      <el-button v-if="step > 1" :disabled="generating || w.mappingLoading.value || w.refining.value" @click="step--">上一步</el-button>
      <!-- 等待表达由 step 区域遮罩承担；页脚在遮罩外，等待期间一律 disabled（loading 分场合规范） -->
      <el-button v-if="step < 4" type="primary" :loading="step === 1 && w.uploadingCuts.value"
                 :disabled="!canNext || w.mappingLoading.value || w.refining.value || w.uploadingCuts.value" @click="nextStep">下一步</el-button>
      <el-button v-if="step === 4" type="success" :disabled="generating" @click="generate">生成邮件</el-button>
    </div>
  </div>
</template>

<style scoped>
/* 三段式：head/foot 固定，body 唯一滚动（自管根容器按规范显式留白） */
.import-page { height: 100%; display: flex; flex-direction: column; gap: var(--sshk-gap-sm); }
.page-head { flex: none; }
.page-body { flex: 1; min-height: 0; overflow-y: auto; padding: var(--sshk-page-padding); box-sizing: border-box; }
.page-foot { flex: none; display: flex; justify-content: flex-end; gap: var(--sshk-gap-sm); }
.wizard-steps { margin-bottom: 0; }
.wizard-section { margin-bottom: var(--sshk-gap-lg); }
.section-title { font-weight: 600; margin: var(--sshk-gap-sm) 0 6px; }
.wizard-section :deep(.el-form-item--label-right .el-form-item__label) { align-items: center; }
.muted { opacity: 0.65; font-size: 12px; }
.brand-reason { width: 100%; margin-top: 2px; }
.scope-alert { margin-bottom: var(--sshk-gap-md); }
/* 品牌行：select 占满剩余宽、按钮同行不换行（用户反馈按钮曾换行） */
.brand-row { display: flex; align-items: center; gap: 8px; width: 100%; }
.brand-row .el-select { flex: 1; min-width: 0; }
.brand-row .el-button { flex: none; }
.brand-row .el-checkbox { flex: none; white-space: nowrap; }
/* 候选卡片网格：紧凑间距，卡片样式统一在 ImportPickCard.vue */
.card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 8px; }
.skeleton-card { margin-top: var(--sshk-gap-sm); padding: var(--sshk-gap-md); border: 1px dashed var(--el-border-color); border-radius: 4px; }
/* 「全部片段」手动增删：select 占满行宽 */
.frag-manage { margin-top: var(--sshk-gap-md); }
.frag-manage :deep(.el-form-item__label) { align-items: center; }
.frag-manage .el-select { width: 100%; }
/* 第三步插槽块：装配板自身高度（ComposeEditor 默认 100% 依赖父容器，这里是流式区改为自适应） */
.wizard-section :deep(.compose) { height: auto; }
.wizard-section :deep(.blocks) { overflow: visible; flex: none; }
/* 重新映射按钮与装配区留间距 */
.wizard-section .el-tab-pane > .el-button { margin-top: var(--sshk-gap-sm); }
/* 第三步效果预览：草稿组合渲染（不落库），iframe 白底还原邮件真实观感 */
.step3-preview-bar { display: flex; align-items: center; gap: var(--sshk-gap-md); margin-bottom: var(--sshk-gap-md); }
.step3-preview-bar .el-alert { flex: 1; }
.step3-preview { display: block; width: 100%; min-height: 520px; background: #fff; border: 1px solid var(--el-border-color); border-radius: 4px; }
</style>

<!-- 示例图大图弹窗 teleport 到 body，scoped :deep 打不进，覆盖样式走全局块 -->
<style>
.pick-shot-dialog.el-dialog { padding: 12px 16px 16px; }
.pick-shot-dialog .el-dialog__body { padding: 0; text-align: center; }
.pick-shot-large { display: block; max-width: 100%; max-height: 72vh; margin: 0 auto; object-fit: contain; background: #fff; }
</style>
