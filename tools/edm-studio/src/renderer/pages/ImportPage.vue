<script setup lang="ts">
/**
 * plans/15：EDM 文件导入向导——Excel / 效果图 / 切图目录 / 上传目标 / 模型厂商+模型
 * → 品牌/模板/片段推荐 → 字段确认 → 生成邮件。渲染引擎零改动。
 */
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Check } from '@element-plus/icons-vue'
import { ImagePickField, LabelHint, PickField, ProviderModelSelect } from '@sshk/ui-kit'
import { UploadTargetDialog, createHostImageLibrary } from '@sshk/file-picker'
import { api } from '../tool-api'
import { host } from '../host'
import { useToolId } from '@sshk/ui-kit'
import { useImportWizard, fieldValueToData, type CutUploader, type MappingField } from '../composables/useImportWizard'
import { dataUrlToFile } from '../../core/inline-images'
import { brandSkeleton, fragmentFamilySkeleton, templateFamilySkeleton, type SkeletonSuggestion } from '../../core/import-skeleton'

const w = useImportWizard()
const toolId = useToolId()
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
const uploadCut: CutUploader = async (absPath, name) => {
  const dataUrl = await host.os.readDataUri(absPath) as string
  if (!dataUrl) throw new Error('读取切图失败')
  const mime = dataUrl.slice(dataUrl.indexOf(':') + 1, dataUrl.indexOf(';')) || 'application/octet-stream'
  const file = dataUrlToFile(dataUrl, name, mime)
  const tgt = w.uploadTarget.value!
  return targetLibrary.upload(file, tgt.source as never, tgt.target as never)
}

async function doUploadCuts(): Promise<void> {
  if (!w.uploadTarget.value) { ElMessage.warning('请先选择切图上传目标'); return }
  if (!w.cutFiles.value.length) { ElMessage.warning('请先选择切图目录'); return }
  try {
    const r = await w.uploadCuts(uploadCut)
    const parts = [`成功 ${r.ok} 张`]
    if (r.skipped) parts.push(`跳过重复 ${r.skipped} 张`)
    if (r.failed) parts.push(`失败 ${r.failed} 张（见日志）`)
    ElMessage.success(`切图上传完成：${parts.join('、')}`)
  } catch (err) {
    ElMessage.error(`切图上传失败：${(err as Error).message}`)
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
  w.uploadTarget.value = payload
  targetOpen.value = false
}

function nextStep(): void {
  if (!canNext.value) return
  // 进第二步：本地推导 + 自动选中；本地低置信且已配模型时升级 AI 推导（2026-12-03 定版交互）
  if (step.value === 1) void w.derive()
  if (step.value === 2) void w.buildMapping()
  step.value = Math.min(4, step.value + 1)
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
const fragPathModel = computed<string[]>({
  get: () => w.selectedFragments.value.map((f) => f.version.path),
  set: (paths) => w.setFragmentSelection(paths),
})

/* ── 第三步按字段类型渲染（2026-12-03 用户要求：按模板/片段的表单设计渲染，不全是文本框） ── */
/** 复合类型（多选/图片列表）值存 JSON 字符串 ↔ 编辑时还原为字符串数组 */
function parseList(v: string): string[] {
  try {
    const a = JSON.parse(v) as unknown
    return Array.isArray(a) ? a.map((x) => String(x)) : v ? [v] : []
  } catch { return v ? [v] : [] }
}
/** repeater 值存 JSON 对象数组 ↔ 编辑时逐格写回 */
function repeaterRows(f: MappingField): Record<string, string>[] {
  try {
    const a = JSON.parse(f.value) as unknown
    return Array.isArray(a) ? (a as Record<string, string>[]) : []
  } catch { return [] }
}
function setRepeaterCell(f: MappingField, i: number, key: string, val: string): void {
  const rows = repeaterRows(f)
  if (!rows[i]) return
  rows[i]![key] = val
  f.value = JSON.stringify(rows)
}
function addRepeaterRow(f: MappingField): void {
  const rows = repeaterRows(f)
  const blank: Record<string, string> = {}
  for (const s of f.itemFields ?? []) blank[s.key] = ''
  rows.push(blank)
  f.value = JSON.stringify(rows)
}
function removeRepeaterRow(f: MappingField, i: number): void {
  const rows = repeaterRows(f)
  rows.splice(i, 1)
  f.value = JSON.stringify(rows)
}
/** 已上传切图 URL 供 image/image-list 字段挑选 */
const cutUrls = computed(() => w.cutUpload.value?.urls ?? [])
function cutName(u: string): string {
  try { return decodeURIComponent(u.split('/').pop() ?? u) } catch { return u }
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

async function generate(): Promise<void> {
  const tpl = w.selectedTemplate.value
  if (!tpl) { ElMessage.warning('请先选择模板版本'); return }
  // 本地源仅用于预览：生成前硬阻断（plans/15 §2.3）
  const src = w.uploadTarget.value?.source as { type?: string } | undefined
  if (src?.type === 'local') {
    ElMessage.error('本地源仅用于预览，生成邮件前请改选远程/云上传目标并重新上传切图')
    return
  }
  generating.value = true
  try {
    // 字段值（2026-12-03 定版）：模板组 → mail.data；每个片段组 → bindings[].data；
    // 复合类型（repeater/多选/图片列表）JSON 字符串还原为数组；切图 URL 按序分配给各组 image 字段
    const assignImages = (fields: { key: string; label: string; type: string }[], data: Record<string, unknown>, from: number): number => {
      const imageKeys = fields.filter((m) => /image|img|图片|图/i.test(`${m.key} ${m.label} ${m.type}`)).map((m) => m.key)
      const urls = w.cutUpload.value?.urls ?? []
      let k = from
      for (const key of imageKeys) {
        if (k >= urls.length) break
        data[key] = urls[k++]!
      }
      return k
    }
    const tplGroup = w.mappingGroups.value.find((g) => g.key === 'template')
    const data: Record<string, unknown> = {}
    for (const m of tplGroup?.fields ?? []) data[m.key] = fieldValueToData(m)
    let urlCursor = assignImages(tplGroup?.fields ?? [], data, 0)

    // plans/15 端到端修复：
    // - templateVersionId / fragmentVersionId 用 catalog 的确定性 DB id（不是文件路径）；
    // - 选中片段落成 bindings（原来为空 → 片段从未进产物）；
    // - mail:generate 参数名是 _id（原来写 id → 永远查不到邮件）。
    const bindings = w.selectedFragments.value.map((f, i) => {
      const g = w.mappingGroups.value.find((x) => x.key === f.version.path)
      const fData: Record<string, unknown> = {}
      for (const m of g?.fields ?? []) fData[m.key] = fieldValueToData(m)
      urlCursor = assignImages(g?.fields ?? [], fData, urlCursor)
      // 顶层 slot/order（plans/15 v7：meta.ai 段已删）
      const slot = typeof f.version.meta['slot'] === 'string' ? f.version.meta['slot'] : 'body'
      const order = typeof f.version.meta['order'] === 'number' ? f.version.meta['order'] : i + 1
      return {
        slot,
        fragmentVersionId: f.version.entityId,
        order,
        data: fData,
      }
    })
    const mail = await api<{ _id: string }>('mail:save', {
      name: `${w.excelBook.value?.name ?? '导入邮件'}-${Date.now()}`,
      brandId: tpl.brand.id,
      templateVersionId: tpl.version.entityId,
      bindings,
      data,
    })
    await api('mail:generate', { _id: mail._id })
    ElMessage.success('邮件已生成，请到邮件管理查看')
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
              @pick="w.pickExcel"
            />
          </el-form-item>
          <el-form-item>
            <template #label>效果图<LabelHint detail="仅本地预览留档（点击缩略图放大），不参与上传与生成" /></template>
            <ImagePickField
              :items="effectItems"
              placeholder="未选择"
              button-text="选择效果图"
              @pick="w.pickEffects"
            />
          </el-form-item>
          <el-form-item>
            <template #label>切图目录<LabelHint detail="仅扫描目录内图片（≤2000 张）；图片经下方目标上传后进邮件" /></template>
            <PickField
              :model-value="w.cutDir.value"
              readonly
              placeholder="未选择"
              button-text="选择目录"
              @pick="w.pickCutDir"
            />
          </el-form-item>
          <el-form-item>
            <template #label>切图上传目标<LabelHint detail="重复文件跳过、失败提示，均不中断；本地源仅可预览，不能生成邮件" /></template>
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
      <section v-show="step === 2" class="wizard-section">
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
              <el-button plain type="primary" :loading="w.refining.value" @click="w.derive()">重新推导</el-button>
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
          <el-card v-for="hit in w.recommend.value?.templates ?? []" :key="hit.item.version.path" shadow="hover"
                   class="pick-card" :class="{ picked: w.selectedTemplate.value?.version.path === hit.item.version.path }"
                   @click="w.selectedTemplate.value = hit.item">
            <template #header>{{ hit.item.brand.name }} · {{ hit.item.family.code }} / {{ hit.item.version.dir }} <el-tag size="small">{{ hit.item.version.origin }}</el-tag></template>
            <div class="muted">{{ hit.reason || '按语义推荐' }}</div>
            <div v-if="w.selectedTemplate.value?.version.path === hit.item.version.path" class="pick-badge"><el-icon :size="14"><Check /></el-icon></div>
          </el-card>
          <el-empty v-if="!w.recommend.value?.templates.length" description="无匹配模板（可点下方创建建议）" />
        </div>
        <div class="section-title">片段候选（已按推荐排序 · 推荐漏了的用下方「全部片段」手动勾选）</div>
        <div class="card-grid">
          <el-card v-for="hit in w.recommend.value?.fragments ?? []" :key="hit.item.version.path" shadow="hover"
                   class="pick-card" :class="{ picked: w.selectedFragments.value.some((f) => f.version.path === hit.item.version.path) }"
                   @click="toggleFragment(hit.item)">
            <template #header>{{ hit.item.brand.name }} · {{ hit.item.family.code }} / {{ hit.item.version.dir }} <el-tag size="small">{{ hit.item.version.origin }}</el-tag></template>
            <div class="muted">{{ hit.reason || '按语义推荐' }}</div>
            <div v-if="w.selectedFragments.value.some((f) => f.version.path === hit.item.version.path)" class="pick-badge"><el-icon :size="14"><Check /></el-icon></div>
          </el-card>
          <el-empty v-if="!w.recommend.value?.fragments.length" description="无匹配片段（可点下方创建建议）" />
        </div>
        <el-form-item class="frag-manage">
          <template #label>全部片段<LabelHint detail="所选品牌下全部片段（含推荐漏掉的页头/页尾）；勾选加入映射、取消移除，顺序自动按页头→正文→页尾整理" /></template>
          <el-select v-model="fragPathModel" multiple filterable placeholder="勾选要进入第三步映射的片段">
            <el-option-group v-for="fam in fragFamilies" :key="fam.code" :label="fam.code">
              <el-option v-for="v in fam.versions" :key="v.path" :label="fragmentOptionLabel(fam, v)" :value="v.path" />
            </el-option-group>
          </el-select>
        </el-form-item>
        <el-button text type="warning" @click="suggestMissing">没有合适的？查看创建建议</el-button>
        <div v-for="s in w.skeletons.value" :key="s.reason" class="skeleton-card">
          <div>{{ s.reason }}</div>
          <div class="muted">{{ s.files.map((f) => f.path).join('、') }}</div>
          <el-button type="primary" size="small" @click="applySkeleton(s)">创建骨架</el-button>
        </div>
      </section>

      <!-- 第三步：字段确认（2026-12-03 定版：模板 + 每个选中片段分组映射，按表单设计渲染控件，数据以 Excel 为主、效果图识别为辅） -->
      <section v-show="step === 3" class="wizard-section">
        <el-alert
          type="info" show-icon :closable="false"
          title="取值口径：数据与文案以 Excel 为主；Excel 缺失的字段由 AI 识别效果图文字补齐（来源列可追溯）。字段控件按片段/模板的表单设计渲染，请逐组确认。"
        />
        <template v-for="g in w.mappingGroups.value" :key="g.key">
          <div class="section-title">{{ g.label }}</div>
          <el-table :data="g.fields" size="small" class="mapping-table">
            <el-table-column prop="label" label="字段" width="160">
              <template #default="{ row }">
                {{ row.label }}
                <el-tag v-if="row.required" type="danger" size="small" class="req-tag">必填</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="key" label="Key" width="130" show-overflow-tooltip />
            <el-table-column prop="source" label="来源" width="120" />
            <el-table-column label="值" min-width="300">
              <template #default="{ row }">
                <el-select
                  v-if="row.type === 'select' || row.type === 'radio'"
                  :model-value="row.value" size="small" clearable
                  :placeholder="row.placeholder || '请选择'"
                  @update:model-value="row.value = $event"
                >
                  <el-option v-for="o in row.options" :key="o.value" :label="o.label" :value="o.value" />
                </el-select>
                <el-select
                  v-else-if="row.type === 'checkbox' || row.type === 'select-multi'"
                  :model-value="parseList(row.value)" multiple size="small"
                  :placeholder="row.placeholder || '请选择'"
                  @update:model-value="row.value = JSON.stringify($event)"
                >
                  <el-option v-for="o in row.options" :key="o.value" :label="o.label" :value="o.value" />
                </el-select>
                <el-select
                  v-else-if="row.type === 'image'"
                  :model-value="row.value" size="small" filterable allow-create clearable
                  placeholder="从已上传切图选择，或手填图片 URL"
                  @update:model-value="row.value = $event"
                >
                  <el-option v-for="u in cutUrls" :key="u" :label="cutName(u)" :value="u" />
                </el-select>
                <el-select
                  v-else-if="row.type === 'image-list'"
                  :model-value="parseList(row.value)" multiple size="small" filterable allow-create
                  placeholder="从已上传切图选择（可多选）"
                  @update:model-value="row.value = JSON.stringify($event)"
                >
                  <el-option v-for="u in cutUrls" :key="u" :label="cutName(u)" :value="u" />
                </el-select>
                <el-input
                  v-else-if="row.type === 'textarea' || row.type === 'richtext'"
                  v-model="row.value" type="textarea" :autosize="{ minRows: 1, maxRows: 5 }"
                  size="small" :placeholder="row.placeholder || '文案内容'"
                />
                <div v-else-if="row.type === 'repeater'" class="repeater">
                  <div v-for="(r, i) in repeaterRows(row)" :key="i" class="repeater-row">
                    <el-input
                      v-for="sub in row.itemFields" :key="sub.key"
                      :model-value="r[sub.key]" size="small" :placeholder="sub.label"
                      @update:model-value="setRepeaterCell(row, i, sub.key, $event)"
                    />
                    <el-button
                      size="small" text type="danger"
                      :disabled="repeaterRows(row).length <= (row.minRows ?? 0)"
                      @click="removeRepeaterRow(row, i)"
                    >删除</el-button>
                  </div>
                  <el-button
                    size="small" text type="primary"
                    :disabled="row.maxRows != null && repeaterRows(row).length >= row.maxRows"
                    @click="addRepeaterRow(row)"
                  >+ 添加一行</el-button>
                </div>
                <el-input v-model="row.value" size="small" />
              </template>
            </el-table-column>
          </el-table>
        </template>
        <el-empty v-if="!w.mappingGroups.value.length" description="请先在第二步选择模板与片段" />
        <el-button type="primary" plain @click="w.buildMapping()">重新映射</el-button>
      </section>

      <!-- 第四步：生成 -->
      <section v-show="step === 4" class="wizard-section">
        <el-descriptions :column="1" border>
          <el-descriptions-item label="Excel">{{ w.excelBook.value?.name }}</el-descriptions-item>
          <el-descriptions-item label="效果图">{{ w.effectImages.value.length }} 张</el-descriptions-item>
          <el-descriptions-item label="切图">{{ w.cutFiles.value.length }} 张</el-descriptions-item>
          <el-descriptions-item label="模板">{{ w.selectedTemplate.value?.family.code }} / {{ w.selectedTemplate.value?.version.dir }}</el-descriptions-item>
          <el-descriptions-item label="片段">{{ w.selectedFragments.value.length }} 个</el-descriptions-item>
          <el-descriptions-item label="模型">{{ w.providerId.value }} / {{ w.model.value }}</el-descriptions-item>
        </el-descriptions>
      </section>

      <UploadTargetDialog v-model:open="targetOpen" :library="targetLibrary" state-key="edm::import-cuts" title="选择切图上传目标" @confirm="onTargetConfirm" />
    </div>

    <div class="page-foot">
      <el-button v-if="step > 1" @click="step--">上一步</el-button>
      <el-button v-if="step < 4" type="primary" :disabled="!canNext" @click="nextStep">下一步</el-button>
      <el-button v-if="step === 4" type="success" :loading="generating" @click="generate">生成邮件</el-button>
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
.section-title { font-weight: 600; margin: var(--sshk-gap-md) 0 var(--sshk-gap-sm); }
.muted { opacity: 0.65; font-size: 12px; }
.brand-reason { width: 100%; margin-top: 2px; }
.scope-alert { margin-bottom: var(--sshk-gap-md); }
/* 品牌行：select 占满剩余宽、按钮同行不换行（用户反馈按钮曾换行） */
.brand-row { display: flex; align-items: center; gap: 8px; width: 100%; }
.brand-row .el-select { flex: 1; min-width: 0; }
.brand-row .el-button { flex: none; }
.card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: var(--sshk-gap-md); }
.pick-card { cursor: pointer; position: relative; }
.pick-card.picked { border-color: var(--el-color-primary); }
/* 选中卡片右上角对钩徽章（plans/15 v7 §9.4） */
.pick-badge {
  position: absolute; top: 10px; right: 10px; z-index: 1;
  width: 22px; height: 22px; border-radius: 50%;
  background: var(--el-color-primary); color: #fff;
  display: flex; align-items: center; justify-content: center;
  box-shadow: 0 1px 4px rgb(0 0 0 / 20%);
}
.skeleton-card { margin-top: var(--sshk-gap-sm); padding: var(--sshk-gap-md); border: 1px dashed var(--el-border-color); border-radius: 4px; }
.mapping-table { margin: var(--sshk-gap-md) 0; }
/* 「全部片段」手动增删：select 占满行宽 */
.frag-manage { margin-top: var(--sshk-gap-md); }
.frag-manage .el-select { width: 100%; }
/* 第三步按类型渲染的控件与 repeater 行 */
.req-tag { margin-left: 4px; }
.mapping-table .el-select { width: 100%; }
.repeater { display: flex; flex-direction: column; gap: 4px; }
.repeater-row { display: flex; align-items: center; gap: 4px; }
.repeater-row .el-input { flex: 1; min-width: 0; }
.repeater-row .el-button { flex: none; }
</style>
