<script setup lang="ts">
/**
 * 模型管理 · 模型配置页（P4-5 迁即重构）：Provider CRUD / 内置预设 / 连接测试 / 连通性列。
 * 页头由 AppAdminPage 统一提供（menus.ts PAGE_META「模型配置」），本页自管留白（var(--sshk-page-padding)）；
 * 表单区走 FormGrid，行内说明统一 FormHint；连通性为表格列（health 内存态）而非表单字段，
 * ConnectivityField（表单「测试连接+结果」形态）结构不适配，按敲板保持原列但语义色对齐。
 * 初始化走 state.ensureLoaded()（幂等）：壳直引 / AppAdminPage 直引两形态共用。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { EmptyState, ConfirmDialog, FormGrid, FormHint, ListPagination } from '@sshk/ui-kit'
import { format } from '@sshk/shared'
import { applyFallbackModels } from '../model-fallback'
import { host } from '../host'
import {
  providers, presets, health,
  persist, newProviderId, ensureLoaded,
  type Provider, type ModelPreset,
} from '../store'

onMounted(() => { void ensureLoaded() })

const modelOptions = ref<string[]>([])
const presetId = ref('')
const fetchingModels = ref(false)
const dialogOpen = ref(false)
// 必填校验（红星由 el-form rules 自动标注；kind=local 时 baseURL 不要求，编辑时 apiKey 可留空不改）
const formRef = ref<{ validate: () => Promise<boolean> } | null>(null)
const formRules = computed(() => ({
  name: [{ required: true, message: '请输入名称', trigger: 'blur' }],
  baseURL: [{ required: form.value.kind === 'remote', message: '云端 Provider 必须填写 baseURL', trigger: 'blur' }],
  model: [{ required: true, message: '请输入模型名', trigger: 'blur' }],
  apiKey: [{ required: !editingId.value && form.value.kind === 'remote', message: '云端 Provider 必须填写 API Key', trigger: 'blur' }],
}))
const saving = ref(false)
const editingId = ref<string | null>(null)
const form = ref<Provider & { apiKey: string }>({
  _id: '', name: '', kind: 'remote', baseURL: '', model: '', fallbackModel: '', maxRetries: 0, enabled: true, apiKey: '',
})
const testingId = ref<string | null>(null)

function openCreate(): void {
  editingId.value = null
  presetId.value = ''
  modelOptions.value = []
  Object.assign(form.value, { _id: '', name: '', kind: 'remote', baseURL: '', model: '', fallbackModel: '', maxRetries: 0, enabled: true, apiKey: '' })
  dialogOpen.value = true
}

function openEdit(row: Provider): void {
  editingId.value = row._id
  const matched = presets.value.find((p) => p.baseURL === row.baseURL)
  presetId.value = matched?.id ?? ''
  modelOptions.value = matched ? [...matched.models] : row.model ? [row.model] : []
  Object.assign(form.value, { ...row, fallbackModel: row.fallbackModel ?? '', maxRetries: row.maxRetries ?? 0, apiKey: '' })
  dialogOpen.value = true
}

/** 选预设即自动填好端点与默认模型，用户只需填一个 API Key */
function applyPreset(id: string): void {
  const preset = presets.value.find((p) => p.id === id)
  if (!preset) return
  Object.assign(form.value, {
    _id: '',
    name: preset.name,
    kind: preset.kind,
    baseURL: preset.baseURL,
    model: preset.defaultModel || preset.models[0] || '',
    fallbackModel: '',
    maxRetries: 0,
    enabled: true,
    apiKey: '',
  })
  modelOptions.value = [...preset.models]
}

function quickAdd(preset: ModelPreset): void {
  openCreate()
  presetId.value = preset.id
  applyPreset(preset.id)
}

/** 真实查询 /models：保存前也能用刚填的 key 探测，失败仍可手填模型名 */
async function fetchModels(): Promise<void> {
  if (!/^https?:\/\//i.test(form.value.baseURL.trim())) {
    ElMessage.warning('请先填写 http(s) 格式的 baseURL')
    return
  }
  fetchingModels.value = true
  try {
    const probe: Provider = {
      _id: form.value._id || 'prv_preview',
      name: form.value.name || '预览',
      kind: form.value.kind,
      baseURL: form.value.baseURL.trim(),
      model: form.value.model,
      enabled: true,
    }
    const list = await host.llm.listModels(probe, form.value.apiKey.trim() || undefined)
    modelOptions.value = Array.from(new Set([...modelOptions.value, ...list.filter(Boolean)]))
    if (!form.value.model && modelOptions.value[0]) form.value.model = modelOptions.value[0]
    ElMessage.success(`拉取到 ${list.length} 个可用模型`)
  } catch (err) {
    // /models 401 / 404 / 端点不开放时回退到该服务商的预设模型，绝不阻断保存（D-T1 单测锁行为）
    const preset = presets.value.find((p) => p.baseURL === form.value.baseURL.trim())
    const fallback = applyFallbackModels(modelOptions.value, form.value.model, preset)
    modelOptions.value = fallback.modelOptions
    form.value.model = fallback.model
    ElMessage.warning(`模型列表拉取失败：${(err as Error).message}；已回退预设/手填，不影响保存`)
  } finally {
    fetchingModels.value = false
  }
}

async function saveProvider(): Promise<void> {
  // 必填校验统一走 el-form rules（红星标注入口），通过后才执行保存
  try {
    await formRef.value?.validate()
  } catch {
    ElMessage.warning('请先补全带红星标记的必填项')
    return
  }
  if (!form.value.name.trim() || !form.value.baseURL.trim() || !form.value.model.trim()) {
    ElMessage.warning('名称、baseURL、模型名必填')
    return
  }
  if (!/^https?:\/\//i.test(form.value.baseURL.trim())) {
    ElMessage.warning('baseURL 必须是 http(s) 地址')
    return
  }
  saving.value = true
  try {
    // 先写密钥再改内存、最后落配置：任一步失败都不留下「界面已改但没保存」的假象
    if (editingId.value) {
      const idx = providers.value.findIndex((p) => p._id === editingId.value)
      if (idx >= 0) {
        const { apiKey, ...meta } = form.value
        if (apiKey) await host.llm.setApiKey(meta._id, apiKey)
        providers.value[idx] = { ...providers.value[idx]!, ...meta }
      }
    } else {
      const id = newProviderId()
      const { apiKey, ...meta } = form.value
      if (apiKey) await host.llm.setApiKey(id, apiKey)
      providers.value.push({ ...meta, _id: id })
    }
    await persist()
    dialogOpen.value = false
    ElMessage.success('已保存（apiKey 加密存储，不进配置文件）')
  } catch (err) {
    // 失败时保留弹框与已填内容，明确报错；不再出现「点了保存没反应也不关窗」
    ElMessage.error(`保存失败：${(err as Error).message}`)
  } finally {
    saving.value = false
  }
}

const removeOpen = ref(false)
const removeTarget = ref<Provider | null>(null)

function askRemove(row: Provider): void {
  removeTarget.value = row
  removeOpen.value = true
}

/** 行级启用/禁用（用户 2026-11-18）：禁用属危险操作——影响所有工具的可用模型来源，必须二次确认 */
async function toggleEnabled(row: Provider): Promise<void> {
  if (row.enabled) {
    try {
      await ElMessageBox.confirm(
        `确定禁用「${row.name}」？禁用后所有工具都无法再经该 Provider 发起调用（下拉选择与模型链中移除），可随时重新启用。`,
        '禁用确认',
        { type: 'warning', confirmButtonText: '确认禁用', cancelButtonText: '取消', closeOnClickModal: false, closeOnPressEscape: false },
      )
    } catch { return }
  }
  const idx = providers.value.findIndex((p) => p._id === row._id)
  if (idx < 0) return
  providers.value[idx] = { ...providers.value[idx]!, enabled: !row.enabled }
  await persist()
  ElMessage.success(row.enabled ? '已禁用' : '已启用')
}

async function doRemove(): Promise<void> {
  const target = removeTarget.value
  if (!target) return
  try {
    await host.llm.setApiKey(target._id, '')
    providers.value = providers.value.filter((p) => p._id !== target._id)
    await persist()
    removeOpen.value = false
    ElMessage.success('已删除')
  } catch (err) {
    ElMessage.error(`删除失败：${(err as Error).message}`)
  }
}

async function testProvider(row: Provider): Promise<void> {
  testingId.value = row._id
  try {
    const result = await host.llm.healthCheck(row)
    health.value[row._id] = { ...result, at: format() }
  } catch (err) {
    health.value[row._id] = { ok: false, message: (err as Error).message, at: format() }
  } finally {
    testingId.value = null
    // CR-37（P1-6）：不再写 app.llm.health（双轨清），测速结果仅存内存态
  }
}

/** 按需回显已存密钥：用户主动点击才从主进程 safeStorage 拉取，不随编辑默认下发 */
async function revealKey(): Promise<void> {
  if (!editingId.value) return
  try {
    form.value.apiKey = await host.llm.getApiKey(editingId.value)
    ElMessage.success('已填充已存密钥（仅本次编辑会话可见）')
  } catch (err) {
    ElMessage.error(`读取失败：${(err as Error).message}`)
  }
}

/** 列表分页（P-1 · 全项目列表统一 ListPagination）：Provider 可随用户自建增长，走前端切片 */
const listPage = ref(1)
const listPageSize = ref(10)
const pagedProviders = computed(() => providers.value.slice((listPage.value - 1) * listPageSize.value, listPage.value * listPageSize.value))
watch(providers, () => {
  // 删除后当前页可能越界，钳回末页
  const maxPage = Math.max(1, Math.ceil(providers.value.length / listPageSize.value))
  if (listPage.value > maxPage) listPage.value = maxPage
})
</script>

<template>
  <div class="providers-page">
    <div class="page-actions">
      <el-button type="primary" size="small" @click="openCreate">新增 Provider</el-button>
    </div>

    <div v-if="presets.length" class="preset-bar">
      <div class="preset-label">常用模型 · 一键预填（只需填 API Key）</div>
      <div class="preset-list">
        <el-button
          v-for="p in presets"
          :key="p.id"
          size="small"
          :title="p.hint ?? p.baseURL"
          @click="quickAdd(p)"
        >
          {{ p.name }}
        </el-button>
      </div>
    </div>

    <EmptyState
      v-if="providers.length === 0"
      description="还没有配置任何模型 Provider"
      action-text="新增 Provider"
      @action="openCreate"
    />

    <el-table v-else :data="pagedProviders" size="small">
      <el-table-column type="index" label="#" width="50" align="center" :index="(i: number) => (listPage - 1) * listPageSize + i + 1" />
      <el-table-column prop="name" label="名称" min-width="120">
        <template #default="{ row }">
          <span>{{ row.name }}</span>
          <el-tag v-if="row.enabled === false" size="small" type="danger" style="margin-left: 6px">已禁用</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="kind" label="类型" width="80">
        <template #default="{ row }">
          <el-tag size="small" :type="row.kind === 'local' ? 'success' : 'info'">
            {{ row.kind === 'local' ? '本地' : '云端' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="baseURL" label="baseURL" min-width="200" show-overflow-tooltip />
      <el-table-column label="模型" min-width="160">
        <template #default="{ row }">
          <span>{{ row.model }}</span>
          <small v-if="row.fallbackModel" class="muted" style="display: block">回退：{{ row.fallbackModel }}</small>
        </template>
      </el-table-column>
      <el-table-column label="密钥" width="70">
        <template #default>
          <span class="masked">••••</span>
        </template>
      </el-table-column>
      <el-table-column label="连通" min-width="160">
        <template #default="{ row }">
          <span v-if="health[row._id]" :class="health[row._id]!.ok ? 'ok' : 'bad'">
            {{ health[row._id]!.message }}
            <small class="muted" style="display: block">（{{ health[row._id]!.at }}）</small>
          </span>
          <span v-else class="muted">未测试</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="280" align="center" fixed="right">
        <template #default="{ row }">
          <div class="op-row">
            <el-button size="small" type="primary" plain :loading="testingId === row._id" @click="testProvider(row)">测试</el-button>
            <el-button size="small" plain @click="openEdit(row)">编辑</el-button>
            <el-button size="small" type="warning" plain @click="toggleEnabled(row)">
              {{ row.enabled === false ? '启用' : '禁用' }}
            </el-button>
            <el-button size="small" type="danger" plain @click="askRemove(row)">删除</el-button>
          </div>
        </template>
      </el-table-column>
    </el-table>

    <ListPagination
      v-if="providers.length > 0"
      v-model:page="listPage"
      v-model:pageSize="listPageSize"
      :total="providers.length"
    />

    <el-dialog
      v-model="dialogOpen"
      :title="editingId ? '编辑 Provider' : '新增 Provider'"
      width="680px"
      :close-on-click-modal="false"
      :close-on-press-escape="false"
    >
      <!-- 弹框定高（52vh）+ 2 列栅格：新增/编辑内容差异不再引起弹框跳动，长内容区内滚动 -->
      <div class="provider-form-body">
        <el-form ref="formRef" :model="form" :rules="formRules" label-width="auto" size="small">
          <FormGrid>
            <el-form-item v-if="presets.length" label="快速预设" class="full">
              <el-select
                v-model="presetId"
                clearable
                placeholder="选一个常用服务商，自动填好端点与模型"
                style="width: 100%"
                @change="(v: unknown) => applyPreset(String(v ?? ''))"
              >
                <el-option v-for="p in presets" :key="p.id" :label="`${p.name} · ${p.baseURL}`" :value="p.id" />
              </el-select>
              <FormHint>预设只含公开端点信息，不含任何密钥；选好后填 API Key 保存即可用</FormHint>
            </el-form-item>
            <el-form-item label="名称" prop="name">
              <el-input clearable v-model="form.name" placeholder="如：本地 Ollama" />
            </el-form-item>
            <el-form-item label="类型">
              <el-radio-group v-model="form.kind">
                <el-radio value="local">本地</el-radio>
                <el-radio value="remote">云端</el-radio>
              </el-radio-group>
            </el-form-item>
            <el-form-item label="baseURL" prop="baseURL" class="full">
              <el-input clearable v-model="form.baseURL" placeholder="http://127.0.0.1:11434/v1" />
            </el-form-item>
            <el-form-item label="模型名" prop="model" class="full">
              <div class="model-row">
                <el-select
                  v-model="form.model"
                  filterable
                  allow-create
                  default-first-option
                  :loading="fetchingModels"
                  placeholder="下拉选择或手动输入模型名"
                  style="flex: 1"
                >
                  <el-option v-for="m in modelOptions" :key="m" :label="m" :value="m" />
                </el-select>
                <el-button size="small" :loading="fetchingModels" @click="fetchModels">拉取模型列表</el-button>
              </div>
              <FormHint>「拉取模型列表」会真实请求该端点的 /models；端点不支持时可直接手动输入模型名</FormHint>
            </el-form-item>
            <el-form-item label="回退模型">
              <el-select
                v-model="form.fallbackModel"
                filterable
                allow-create
                default-first-option
                clearable
                placeholder="可选；失败时自动回退再试"
                style="width: 100%"
              >
                <el-option v-for="m in modelOptions" :key="m" :label="m" :value="m" />
              </el-select>
              <FormHint>调用优先级：工具自选 → 默认 → 回退模型；全链失败才报错</FormHint>
            </el-form-item>
            <el-form-item label="重试次数">
              <el-input-number v-model="form.maxRetries" :min="0" :max="5" :step="1" :precision="0" style="width: 120px" />
              <FormHint>每个模型失败后的额外重试次数（应对网络抖动等瞬时错误），0 表示不重试</FormHint>
            </el-form-item>
            <el-form-item label="apiKey" prop="apiKey" class="full">
              <div class="model-row">
                <el-input
                  v-model="form.apiKey"
                  type="password"
                  show-password
                  :placeholder="editingId ? '留空则不修改；可点右侧查看已存密钥' : '本地服务可留空'"
                  style="flex: 1"
                />
                <el-button v-if="editingId" size="small" @click="revealKey">查看已存</el-button>
              </div>
            </el-form-item>
            <el-form-item label="启用">
              <el-switch v-model="form.enabled" />
            </el-form-item>
          </FormGrid>
        </el-form>
      </div>
      <template #footer>
        <el-button size="small" @click="dialogOpen = false">取消</el-button>
        <el-button size="small" type="primary" :loading="saving" @click="saveProvider">保存</el-button>
      </template>
    </el-dialog>

    <ConfirmDialog
      v-model:open="removeOpen"
      title="删除 Provider"
      :targets="removeTarget ? [removeTarget.name] : []"
      confirm-text="删除"
      @confirm="doRemove"
    />
  </div>
</template>

<style scoped>
/* P4-5 直引后自管留白：根容器吃满高度、内容超高整页滚动（与 .lp-page 同口径的 padding token） */
.providers-page {
  height: 100%;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: var(--sshk-page-padding);
  overflow-y: auto;
}
.page-actions { display: flex; justify-content: flex-end; }
.preset-bar {
  border: 1px solid rgba(128,128,128,.25);
  border-radius: 6px;
  padding: 10px 12px;
}
.preset-label { font-size: 12px; opacity: .7; margin-bottom: 8px; }
.preset-list { display: flex; flex-wrap: wrap; gap: 6px; }
.model-row { display: flex; gap: 6px; width: 100%; }
/* 弹框表单定高（52vh，随视口缩放）：新增/编辑内容差异不引起弹框高度跳动，超长时区内滚动 */
.provider-form-body { height: 52vh; overflow-y: auto; padding-right: 4px; scrollbar-width: thin; }
.masked { letter-spacing: 2px; }
.ok { color: var(--el-color-success); }
.bad { color: var(--el-color-danger); }
.muted { opacity: 0.6; }
</style>
