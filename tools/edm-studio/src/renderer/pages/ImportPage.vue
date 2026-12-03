<script setup lang="ts">
/**
 * plans/15：EDM 文件导入向导——Excel / 效果图 / 切图目录 / 上传目标 / 模型厂商+模型
 * → 品牌/模板/片段推荐 → 字段确认 → 生成邮件。渲染引擎零改动。
 */
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { FormHint } from '@sshk/ui-kit'
import { UploadTargetDialog, createHostImageLibrary } from '@sshk/file-picker'
import { api } from '../tool-api'
import { host } from '../host'
import { useToolId } from '@sshk/ui-kit'
import { useImportWizard } from '../composables/useImportWizard'
import { brandSkeleton, fragmentFamilySkeleton, templateFamilySkeleton, type SkeletonSuggestion } from '../../core/import-skeleton'

const w = useImportWizard()
const toolId = useToolId()
const targetLibrary = createHostImageLibrary(toolId.value, host.upload)
const step = ref(1)
const generating = ref(false)
const targetOpen = ref(false)

const canNext = computed(() => {
  if (step.value === 1) return Boolean(w.excelBook.value && w.cutDir.value && w.providerId.value)
  if (step.value === 2) return Boolean(w.selectedTemplate.value)
  if (step.value === 3) return w.mapping.value.length > 0
  return true
})

onMounted(() => { void w.loadProviders(); void w.loadCatalog() })

function onTargetConfirm(payload: { source: unknown; target: unknown }): void {
  w.uploadTarget.value = payload
  targetOpen.value = false
}

function nextStep(): void {
  if (!canNext.value) return
  if (step.value === 2) void w.buildMapping()
  step.value = Math.min(4, step.value + 1)
}

function toggleFragment(item: { brand: unknown; family: unknown; version: { path: string } }): void {
  const list = w.selectedFragments.value
  const i = list.findIndex((f) => f.version.path === item.version.path)
  if (i >= 0) list.splice(i, 1)
  else list.push(item as typeof list[number])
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
    const data: Record<string, unknown> = {}
    for (const m of w.mapping.value) data[m.key] = m.value
    const mail = await api<{ _id: string }>('mail:save', {
      name: `${w.excelBook.value?.name ?? '导入邮件'}-${Date.now()}`,
      brandId: `brd_${tpl.brand.code}`,
      templateVersionId: tpl.version.path,
      bindings: [],
      data,
    })
    await api('mail:generate', { id: mail._id })
    ElMessage.success('邮件已生成，请到邮件管理查看')
  } catch (err) {
    ElMessage.error(`生成失败：${(err as Error).message}`)
  } finally {
    generating.value = false
  }
}
</script>

<template>
  <div class="import-wizard">
    <el-steps :active="step" finish-status="success" simple class="wizard-steps">
      <el-step title="输入素材" />
      <el-step title="选择品牌/模板/片段" />
      <el-step title="字段确认" />
      <el-step title="生成" />
    </el-steps>

    <!-- 第一步：五项独立输入 -->
    <section v-show="step === 1" class="wizard-section">
      <el-form label-width="auto">
        <el-form-item label="Excel 文件">
          <div class="f-item">
            <el-button type="primary" plain @click="w.pickExcel">选择 Excel</el-button>
            <span class="file-path">{{ w.excelPath.value || '未选择' }}</span>
          </div>
          <FormHint detail="本地读取，不上传；支持 .xlsx/.xls，自动排除 ~$ 临时文件" />
        </el-form-item>
        <el-form-item label="效果图">
          <div class="f-item">
            <el-button type="primary" plain @click="w.pickEffects">选择效果图</el-button>
            <span class="file-path">{{ w.effectImages.value.length ? `${w.effectImages.value.length} 张` : '未选择' }}</span>
          </div>
          <div v-if="w.effectImages.value.length" class="preview-row">
            <el-image v-for="img in w.effectImages.value" :key="img.path" :src="img.url" fit="cover" class="preview-img" />
          </div>
        </el-form-item>
        <el-form-item label="切图目录">
          <div class="f-item">
            <el-button type="primary" plain @click="w.pickCutDir">选择目录</el-button>
            <span class="file-path">{{ w.cutDir.value || '未选择' }}</span>
          </div>
          <div v-if="w.cutFiles.value.length" class="file-path muted">扫描到 {{ w.cutFiles.value.length }} 张图片</div>
        </el-form-item>
        <el-form-item label="切图上传目标">
          <div class="f-item">
            <el-button type="success" plain @click="targetOpen = true">选择目标</el-button>
            <span class="file-path">{{ w.uploadTarget.value ? '已选择' : '未选择（仅预览）' }}</span>
          </div>
          <FormHint detail="重复文件跳过、失败提示，均不中断；本地源仅可预览，不能生成邮件" />
        </el-form-item>
        <el-form-item label="模型厂商">
          <el-select v-model="w.providerId.value" placeholder="选择厂商" @change="w.model.value = ''">
            <el-option v-for="p in w.providers.value" :key="p._id" :label="`${p.name}${p.hasApiKey ? '' : '（未配置密钥）'}`" :value="p._id" />
          </el-select>
        </el-form-item>
        <el-form-item label="模型">
          <el-select v-model="w.model.value" placeholder="选择模型" filterable allow-create>
            <el-option v-for="p in w.providers.value.filter((p) => p._id === w.providerId.value)" :key="p.model" :label="p.model" :value="p.model" />
          </el-select>
        </el-form-item>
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
        <el-form-item label="品牌">
          <el-select v-model="w.selectedBrand.value" @change="w.refreshRecommend()">
            <el-option v-for="b in w.catalog.value?.brands ?? []" :key="b.code" :label="`${b.name}${b.origins.includes('custom') ? '（自定义）' : ''}`" :value="b.code" />
          </el-select>
        </el-form-item>
      </el-form>
      <div class="section-title">推荐模板</div>
      <div class="card-grid">
        <el-card v-for="hit in w.recommend.value?.templates ?? []" :key="hit.item.version.path" shadow="hover"
                 class="pick-card" :class="{ picked: w.selectedTemplate.value?.version.path === hit.item.version.path }"
                 @click="w.selectedTemplate.value = hit.item">
          <template #header>{{ hit.item.family.code }} / {{ hit.item.version.dir }} <el-tag size="small">{{ hit.item.version.origin }}</el-tag></template>
          <div class="muted">{{ hit.reason || '按语义推荐' }}</div>
        </el-card>
        <el-empty v-if="!w.recommend.value?.templates.length" description="无匹配模板" />
      </div>
      <div class="section-title">推荐片段（可多选）</div>
      <div class="card-grid">
        <el-card v-for="hit in w.recommend.value?.fragments ?? []" :key="hit.item.version.path" shadow="hover"
                 class="pick-card" :class="{ picked: w.selectedFragments.value.some((f) => f.version.path === hit.item.version.path) }"
                 @click="toggleFragment(hit.item)">
          <template #header>{{ hit.item.family.code }} / {{ hit.item.version.dir }} <el-tag size="small">{{ hit.item.version.origin }}</el-tag></template>
          <div class="muted">{{ hit.reason || '按语义推荐' }}</div>
        </el-card>
        <el-empty v-if="!w.recommend.value?.fragments.length" description="无匹配片段" />
      </div>
      <el-button text type="warning" @click="suggestMissing">没有合适的？查看创建建议</el-button>
      <div v-for="s in w.skeletons.value" :key="s.reason" class="skeleton-card">
        <div>{{ s.reason }}</div>
        <div class="muted">{{ s.files.map((f) => f.path).join('、') }}</div>
        <el-button type="primary" size="small" @click="applySkeleton(s)">创建骨架</el-button>
      </div>
    </section>

    <!-- 第三步：字段确认 -->
    <section v-show="step === 3" class="wizard-section">
      <el-alert type="info" show-icon :closable="false" title="以下字段由 AI 或表头匹配生成，请逐字段确认；带 Excel 坐标的值可直接核对原件" />
      <el-table :data="w.mapping.value" size="small" class="mapping-table">
        <el-table-column prop="label" label="字段" width="160" />
        <el-table-column prop="key" label="Key" width="140" />
        <el-table-column prop="source" label="来源" width="120" />
        <el-table-column label="值" min-width="240">
          <template #default="{ row }"><el-input v-model="row.value" size="small" /></template>
        </el-table-column>
      </el-table>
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
      <el-button type="success" :loading="generating" @click="generate">生成邮件</el-button>
    </section>

    <div class="wizard-footer">
      <el-button v-if="step > 1" @click="step--">上一步</el-button>
      <el-button v-if="step < 4" type="primary" :disabled="!canNext" @click="nextStep">下一步</el-button>
    </div>

    <UploadTargetDialog v-model:open="targetOpen" :library="targetLibrary" state-key="edm::import-cuts" title="选择切图上传目标" @confirm="onTargetConfirm" />
  </div>
</template>

<style scoped>
.import-wizard { padding: var(--sshk-page-padding); box-sizing: border-box; }
.wizard-steps { margin-bottom: var(--sshk-gap-lg); }
.wizard-section { margin-bottom: var(--sshk-gap-lg); }
.section-title { font-weight: 600; margin: var(--sshk-gap-md) 0 var(--sshk-gap-sm); }
.f-item { display: inline-flex; align-items: center; gap: var(--sshk-gap-sm); white-space: nowrap; }
.file-path { font-size: 12px; opacity: 0.8; margin-left: var(--sshk-gap-sm); }
.muted { opacity: 0.65; font-size: 12px; }
.preview-row { display: flex; gap: var(--sshk-gap-sm); flex-wrap: wrap; margin-top: var(--sshk-gap-sm); }
.preview-img { width: 100px; height: 64px; border-radius: 4px; }
.card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: var(--sshk-gap-md); }
.pick-card { cursor: pointer; }
.pick-card.picked { border-color: var(--el-color-primary); }
.skeleton-card { margin-top: var(--sshk-gap-sm); padding: var(--sshk-gap-md); border: 1px dashed var(--el-border-color); border-radius: 4px; }
.mapping-table { margin: var(--sshk-gap-md) 0; }
.wizard-footer { display: flex; justify-content: flex-end; gap: var(--sshk-gap-sm); }
</style>
