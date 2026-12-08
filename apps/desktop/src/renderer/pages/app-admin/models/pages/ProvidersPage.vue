<script setup lang="ts">
/**
 * 模型管理 · 模型配置页（P4-5 迁即重构）：Provider CRUD / 内置预设 / 连接测试 / 连通性列。
 * 页头由 AppAdminPage 统一提供（menus.ts PAGE_META「模型配置」）；列表区套 ListPageShell 四段式
 * （筛选=快速预设条、操作=新增、表格、分页；台账#257 与其他列表页观感统一）；
 * 表单区走 FormGrid，行内说明统一 FormHint，长说明走 LabelHint；连通性为表格列（health 内存态）。
 * 初始化走 state.ensureLoaded()（幂等）：壳直引 / AppAdminPage 直引两形态共用。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { CircleCheck, CircleClose } from '@element-plus/icons-vue'
import { EmptyState, ConfirmDialog, FormGrid, FormHint, LabelHint, ListPagination, ListPageShell } from '@sshk/ui-kit'
import { format } from '@sshk/shared'
import type { LlmCapabilities, ProbeResult } from '@sshk/llm-gateway'
import { applyFallbackModels } from '../model-fallback'
import { host } from '../host'
import {
  providers, presets, health, testHistory, pushTestHistory, clearTestHistory,
  persist, newProviderId, ensureLoaded,
  type Provider, type ModelPreset,
} from '../store'

onMounted(() => { void ensureLoaded() })

const modelOptions = ref<string[]>([])
const presetId = ref('')
const fetchingModels = ref(false)
const dialogOpen = ref(false)
// 必填校验（红星由 el-form rules 自动标注）：baseURL 一律必填，与 saveProvider 后端校验同口径
const formRef = ref<{ validate: () => Promise<boolean> } | null>(null)
const formRules = computed(() => ({
  name: [{ required: true, message: '请输入名称', trigger: 'blur' }],
  baseURL: [{ required: true, message: '请输入 API 端点地址', trigger: 'blur' }],
  model: [{ required: true, message: '请输入模型名', trigger: 'blur' }],
  apiKey: [{ required: !editingId.value && form.value.kind === 'remote', message: '云端 Provider 必须填写 API Key', trigger: 'blur' }],
}))
/** 弹框测试结果（含两阶段明细）；每次打开/切换预设清空，避免展示上一次的旧结论 */
const testResult = ref<ProbeResult | null>(null)
const testing = ref(false)
/** 端点能力勾选项（协议/能力层元数据，台账#254 P1） */
const capabilityKeys = ['vision', 'video', 'tools', 'reasoning'] as const
type CapabilityKey = typeof capabilityKeys[number]
const capsChecked = ref<CapabilityKey[]>([])
function capsFrom(c?: LlmCapabilities): CapabilityKey[] {
  return c ? capabilityKeys.filter((k) => c[k] === true) : []
}
function capsTo(keys: CapabilityKey[]): LlmCapabilities | undefined {
  const result: LlmCapabilities = {}
  for (const k of keys) result[k] = true
  return Object.keys(result).length ? result : undefined
}
const saving = ref(false)
const editingId = ref<string | null>(null)
const form = ref<Provider & { apiKey: string }>({
  _id: '', name: '', kind: 'remote', baseURL: '', protocol: 'chat', model: '', fallbackModel: '', maxRetries: 0, enabled: true, apiKey: '',
})
const testingId = ref<string | null>(null)

/** 弹框「最近测试」只显示当前编辑 Provider 的记录（台账#258）：testHistory 是模块级共享单例，
 *  不加过滤会把其他 Provider 的测试记录带进弹框；新增（无 id）一律不显示 */
const dialogHistory = computed(() =>
  editingId.value ? testHistory.value.filter((h) => h.providerId === editingId.value) : [],
)

function openCreate(): void {
  editingId.value = null
  presetId.value = ''
  modelOptions.value = []
  testResult.value = null
  capsChecked.value = []
  Object.assign(form.value, { _id: '', name: '', kind: 'remote', baseURL: '', protocol: 'chat', capabilities: undefined, model: '', fallbackModel: '', maxRetries: 0, enabled: true, apiKey: '' })
  dialogOpen.value = true
}

function openEdit(row: Provider): void {
  editingId.value = row._id
  testResult.value = null
  capsChecked.value = capsFrom(row.capabilities)
  const matched = presets.value.find((p) => p.baseURL === row.baseURL)
  presetId.value = matched?.id ?? ''
  modelOptions.value = matched ? [...matched.models] : row.model ? [row.model] : []
  Object.assign(form.value, { ...row, protocol: row.protocol ?? 'chat', fallbackModel: row.fallbackModel ?? '', maxRetries: row.maxRetries ?? 0, apiKey: '' })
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
    protocol: preset.protocol ?? 'chat',
    capabilities: preset.capabilities,
    model: preset.defaultModel || preset.models[0] || '',
    fallbackModel: '',
    maxRetries: 0,
    enabled: true,
    apiKey: '',
  })
  capsChecked.value = capsFrom(preset.capabilities)
  testResult.value = null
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

/** 弹框「测试连接」（台账#254 P0）：用当前表单值真实探测，未保存的 Key 也能测；绝不要求先保存 */
async function testDraft(): Promise<void> {
  if (!/^https?:\/\//i.test(form.value.baseURL.trim())) {
    ElMessage.warning('请先填写 http(s) 格式的 baseURL')
    return
  }
  testing.value = true
  testResult.value = null
  try {
    const draft: Provider = {
      _id: form.value._id || 'prv_preview',
      name: form.value.name || '预览',
      kind: form.value.kind,
      baseURL: form.value.baseURL.trim(),
      protocol: form.value.protocol,
      capabilities: capsTo(capsChecked.value),
      model: form.value.model,
      fallbackModel: form.value.fallbackModel,
      maxRetries: form.value.maxRetries,
      enabled: true,
    }
    const result = await host.llm.test(draft, form.value.apiKey.trim() || undefined, form.value.model)
    testResult.value = result
    // 台账#258：仅编辑已有 Provider 时入史（且弹框只显示本 Provider 的记录）；
    // 新增草稿的结果已在「测试结果」条完整展示，入史只会污染其他弹框
    if (editingId.value) {
      pushTestHistory({
        providerId: draft._id,
        providerName: draft.name || '未命名',
        model: form.value.model,
        ok: result.ok,
        message: result.message,
        latencyMs: result.stages.chat.latencyMs,
      })
    }
    // 探测拉到的模型并入下拉，测试成功即可直接选，不必再点「拉取模型列表」
    if (result.models.length) {
      modelOptions.value = Array.from(new Set([...modelOptions.value, ...result.models]))
    }
  } catch (err) {
    // probe 本身不抛错；这里是 IPC 层异常兜底，仍以结构化结果展示给用户
    testResult.value = {
      ok: false,
      models: [],
      reply: '',
      message: `测试请求失败：${(err as Error).message}`,
      stages: { models: { ok: false, message: '' }, chat: { ok: false, message: '' } },
    }
  } finally {
    testing.value = false
  }
}

/** 清空测试历史：危险操作二次确认（不设草稿态例外） */
async function askClearHistory(): Promise<void> {
  try {
    await ElMessageBox.confirm(
      '确定清空本次会话的测试历史？清空后不可恢复。',
      '清空确认',
      { type: 'warning', confirmButtonText: '确认清空', cancelButtonText: '取消', closeOnClickModal: false, closeOnPressEscape: false },
    )
  } catch { return }
  clearTestHistory()
  ElMessage.success('已清空测试历史')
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
  // 重复检测（危险操作二次确认）：同名或同端点+模型的新增需明确确认，避免建出多份配置
  if (!editingId.value) {
    const base = form.value.baseURL.trim().replace(/\/+$/, '')
    const dup = providers.value.find((p) =>
      p.name.trim() === form.value.name.trim()
      || (p.baseURL.trim().replace(/\/+$/, '') === base && p.model.trim() === form.value.model.trim()),
    )
    if (dup) {
      try {
        await ElMessageBox.confirm(
          `已存在「${dup.name}」（${dup.baseURL} · ${dup.model}）。确实要再新增一份吗？`,
          '可能重复',
          { type: 'warning', confirmButtonText: '仍然新增', cancelButtonText: '取消', closeOnClickModal: false, closeOnPressEscape: false },
        )
      } catch { return }
    }
  }
  saving.value = true
  try {
    // 先写密钥再改内存、最后落配置：任一步失败都不留下「界面已改但没保存」的假象
    if (editingId.value) {
      const idx = providers.value.findIndex((p) => p._id === editingId.value)
      if (idx >= 0) {
        const { apiKey, ...metaRaw } = form.value
        const meta = { ...metaRaw, capabilities: capsTo(capsChecked.value) }
        if (apiKey) await host.llm.setApiKey(meta._id, apiKey)
        providers.value[idx] = { ...providers.value[idx]!, ...meta }
      }
    } else {
      const id = newProviderId()
      const { apiKey, ...metaRaw } = form.value
      const meta = { ...metaRaw, capabilities: capsTo(capsChecked.value) }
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
    // 统一为真实对话探测（台账#254）：/models 通但模型无权限的问题也能被发现
    const result = await host.llm.test(row, undefined, row.model)
    health.value[row._id] = { ok: result.ok, message: result.message, at: format() }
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
  <ListPageShell>
    <!-- 筛选栏位：快速预设（一键预填，只需填 API Key） -->
    <template v-if="presets.length" #filter>
      <div class="preset-bar">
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
    </template>

    <!-- 操作栏：居右（列表页规范） -->
    <template #ops>
      <el-button type="primary" size="small" @click="openCreate">新增 Provider</el-button>
    </template>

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

    <template v-if="providers.length > 0" #footer>
      <ListPagination
        v-model:page="listPage"
        v-model:pageSize="listPageSize"
        :total="providers.length"
      />
    </template>
  </ListPageShell>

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
            <el-form-item label="Base URL" prop="baseURL" class="full">
              <el-input clearable v-model="form.baseURL" placeholder="http://127.0.0.1:11434/v1" />
            </el-form-item>
            <el-form-item label="API 协议" class="full">
              <el-select v-model="form.protocol" style="width: 100%">
                <el-option label="OpenAI Chat Completions（默认）" value="chat" />
                <el-option label="OpenAI Responses（input / output_text）" value="responses" />
                <el-option label="Anthropic Messages（x-api-key）" value="messages" />
              </el-select>
              <FormHint>决定请求端点与参数格式；不确定时保持默认。Agnes 三种协议均支持</FormHint>
            </el-form-item>
            <el-form-item label="端点能力" class="full">
              <el-checkbox-group v-model="capsChecked">
                <el-checkbox value="vision">图片输入</el-checkbox>
                <el-checkbox value="video">视频输入</el-checkbox>
                <el-checkbox value="tools">工具调用</el-checkbox>
                <el-checkbox value="reasoning">推理思考链</el-checkbox>
              </el-checkbox-group>
              <FormHint>仅供界面提示与未来能力选择，不影响基础对话；不确定可留空</FormHint>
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
            <el-form-item prop="fallbackModel">
              <template #label>回退模型<LabelHint detail="调用优先级：工具自选 → 默认 → 回退模型；网络故障立即终止，HTTP 业务错误不重试" /></template>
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
            </el-form-item>
            <el-form-item label="启用">
              <el-switch v-model="form.enabled" />
            </el-form-item>
            <el-form-item label="apiKey" prop="apiKey" class="full">
              <div class="model-row">
                <el-input
                  v-model="form.apiKey"
                  type="password"
                  show-password
                  :placeholder="editingId ? '留空则用已存密钥；可填临时 Key 直接测试' : '本地服务可留空'"
                  style="flex: 1"
                />
                <el-button v-if="editingId" size="small" @click="revealKey">查看已存</el-button>
                <el-button size="small" type="primary" plain :loading="testing" class="!ml-0" @click="testDraft">测试连接</el-button>
              </div>
            </el-form-item>
            <el-form-item v-if="testResult" label="测试结果" class="full">
              <div class="test-result" :class="testResult.ok ? 'ok' : 'bad'">
                <div class="test-result-head">
                  <el-icon :size="14"><CircleCheck v-if="testResult.ok" /><CircleClose v-else /></el-icon>
                  <strong>{{ testResult.ok ? '连接成功' : '连接失败' }}</strong>
                  <span class="muted">对话耗时 {{ testResult.stages.chat.latencyMs ?? '-' }}ms</span>
                </div>
                <div class="test-result-msg">{{ testResult.message }}</div>
                <div v-if="testResult.models.length" class="test-result-msg muted">
                  可用模型：{{ testResult.models.slice(0, 10).join('、') }}
                </div>
              </div>
            </el-form-item>
            <el-form-item v-if="dialogHistory.length" label="最近测试" class="full">
              <div class="history-list">
                <div v-for="item in dialogHistory.slice(0, 5)" :key="item.id" class="history-item" :class="item.ok ? 'ok' : 'bad'">
                  <span class="history-time">{{ item.at }}</span>
                  <span>{{ item.providerName }} · {{ item.model }}</span>
                  <span class="muted">{{ item.latencyMs ?? '-' }}ms</span>
                  <span class="history-msg" :title="item.message">{{ item.message }}</span>
                </div>
                <el-button size="small" text type="danger" @click="askClearHistory">清空历史</el-button>
              </div>
            </el-form-item>
            <el-form-item prop="maxRetries">
              <template #label>重试次数<LabelHint detail="仅 5xx 等服务端错误按此次数重试同一模型；网络故障/密钥错误不重试，0 表示不重试" /></template>
              <el-input-number v-model="form.maxRetries" :min="0" :max="5" :step="1" :precision="0" />
            </el-form-item>
            <el-form-item prop="timeoutMs">
              <template #label>请求超时<LabelHint detail="Provider 级超时（毫秒，1000-120000）；留空则用全局「请求超时」配置，默认 30s" /></template>
              <el-input-number v-model="form.timeoutMs" :min="1000" :max="120000" :step="1000" :precision="0" />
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
</template>

<style scoped>
/* 快速预设条（ListPageShell filter 槽位）：带边框的预填区，其余 .lp-* 布局间距由 theme.css 统一提供 */
.preset-bar {
  flex: 1 1 auto;
  border: 1px solid rgba(128,128,128,.25);
  border-radius: 6px;
  padding: 10px 12px;
}
.preset-label { font-size: 12px; opacity: .7; margin-bottom: 8px; }
.preset-list { display: flex; flex-wrap: wrap; gap: 0; }
.model-row { display: flex; gap: 6px; width: 100%; }
/* 弹框表单定高（52vh，随视口缩放）：新增/编辑内容差异不引起弹框高度跳动，超长时区内滚动 */
.provider-form-body { height: 52vh; overflow-y: auto; padding-right: 4px; scrollbar-width: thin; }
.masked { letter-spacing: 2px; }
.ok { color: var(--el-color-success); }
.bad { color: var(--el-color-danger); }
.muted { opacity: 0.6; }
/* 测试结果条：语义色边框 + 背景，长错误文案自动换行 */
.test-result {
  width: 100%;
  box-sizing: border-box;
  border-radius: 6px;
  padding: 8px 10px;
  border: 1px solid rgba(128,128,128,.3);
  font-size: 12px;
  line-height: 1.6;
  word-break: break-word;
}
.test-result.ok { border-color: var(--el-color-success); background: var(--el-color-success-light-9); }
.test-result.bad { border-color: var(--el-color-danger); background: var(--el-color-danger-light-9); }
.test-result-head { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; }
.test-result-msg { white-space: pre-wrap; }
.history-list { width: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: 4px; }
.history-item {
  display: flex; align-items: center; gap: 8px;
  font-size: 11px; border: 1px solid rgba(128,128,128,.2);
  border-radius: 4px; padding: 4px 6px;
}
.history-time { opacity: .6; flex: none; }
.history-msg { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
