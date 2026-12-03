<script setup lang="ts">
/**
 * ProviderModelSelect「模型厂商 + 模型」联动选择（2026-12-03 用户拍板：多处重复实现，统一封装）：
 * - 厂商下拉（显示密钥配置状态）+ 模型下拉（filterable + allow-create 手输兜底）+「刷新模型」；
 * - loadProviders / loadModels 由使用方注入（宿主桥接各异：应用级 window.api / 工具级 host bridge），
 *   组件不依赖具体 API，交互与结果全项目一致；
 * - 厂商变更自动重拉模型；模型不在远端列表中仍保留（allow-create 展示），拉取为空则取首项；
 * - extraModels：使用方补充的常驻选项（如 Provider 配置的默认模型），与远端列表合并去重。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import type { ProviderLite } from '../field-types'

const props = withDefaults(
  defineProps<{
    providerId: string
    model: string
    loadProviders: () => Promise<ProviderLite[]>
    loadModels: (providerId: string) => Promise<string[]>
    providerLabel?: string
    modelLabel?: string
    /** 厂商行显示密钥状态 tag（默认开） */
    showKeyState?: boolean
    /** 常驻模型选项（如 Provider 默认模型），与远端列表合并去重 */
    extraModels?: string[]
    /** 布局：stacked=两行（默认）/ inline=两列并排（2026-12-03 用户要求两种都支持） */
    layout?: 'stacked' | 'inline'
  }>(),
  {
    providerLabel: '模型厂商',
    modelLabel: '模型',
    showKeyState: true,
    extraModels: () => [],
    layout: 'stacked',
  },
)
const emit = defineEmits<{
  (e: 'update:providerId', v: string): void
  (e: 'update:model', v: string): void
}>()

const providers = ref<ProviderLite[]>([])
const remoteModels = ref<string[]>([])
const modelsLoading = ref(false)
let fetchSeq = 0

const active = computed(() => providers.value.find((p) => p._id === props.providerId) ?? null)
const modelOptions = computed(() => Array.from(new Set([...remoteModels.value, ...props.extraModels].filter(Boolean))))

async function fetchProviders(): Promise<void> {
  try {
    providers.value = (await props.loadProviders()).filter((p) => p.enabled !== false)
  } catch {
    providers.value = []
  }
}

async function fetchModels(): Promise<void> {
  const seq = ++fetchSeq
  if (!props.providerId) { remoteModels.value = []; return }
  modelsLoading.value = true
  try {
    const list = await props.loadModels(props.providerId)
    if (seq !== fetchSeq) return // 期间厂商又变了，丢弃过期结果
    remoteModels.value = list.filter(Boolean)
  } catch (err) {
    if (seq !== fetchSeq) return
    remoteModels.value = []
    ElMessage.warning(`拉取模型列表失败：${(err as Error).message}（可直接手动输入模型名）`)
  } finally {
    if (seq === fetchSeq) modelsLoading.value = false
  }
}

onMounted(() => { void fetchProviders() })

watch(() => props.providerId, () => { void fetchModels() })
watch(modelOptions, (list) => {
  // 模型为空且列表就绪 → 取首项；已选模型不在列表中则保留（allow-create 语义）
  if (!props.model && list.length) emit('update:model', list[0]!)
})

function onProviderChange(v: string): void {
  emit('update:providerId', v)
  emit('update:model', '') // 厂商变更后旧模型不再可信，组件统一清空待重拉
}

defineExpose({ fetchModels })
</script>

<template>
  <div class="pm-select" :class="{ 'is-inline': layout === 'inline' }">
    <el-form-item :label="providerLabel">
      <div class="pm-row">
        <el-select
          :model-value="providerId"
          placeholder="选择厂商"
          class="pm-provider"
          @update:model-value="onProviderChange"
        >
          <el-option
            v-for="p in providers"
            :key="p._id"
            :label="p.name"
            :value="p._id"
          />
        </el-select>
        <el-tag v-if="showKeyState && providerId" size="small" :type="active?.hasApiKey ? 'success' : 'info'">
          {{ active?.hasApiKey ? '密钥已配置' : '未配置密钥' }}
        </el-tag>
        <slot name="provider-extra" />
      </div>
    </el-form-item>
    <el-form-item :label="modelLabel">
      <div class="pm-row">
        <el-select
          :model-value="model"
          placeholder="下拉选择或手动输入"
          filterable
          allow-create
          default-first-option
          :loading="modelsLoading"
          class="pm-model"
          @update:model-value="emit('update:model', String($event ?? ''))"
        >
          <el-option v-for="m in modelOptions" :key="m" :label="m" :value="m" />
        </el-select>
        <el-button text type="primary" :loading="modelsLoading" @click="fetchModels">刷新模型</el-button>
        <slot name="model-extra" />
      </div>
    </el-form-item>
    <el-form-item v-if="$slots.hint" label=" " class="pm-hint-item">
      <div class="pm-hint"><slot name="hint" /></div>
    </el-form-item>
  </div>
</template>

<style scoped>
.pm-select { width: 100%; }
.pm-row { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
.pm-row :deep(.el-select) { flex: 1; min-width: 0; max-width: 320px; }
.pm-hint-item { margin-top: -18px; }
.pm-hint { font-size: 12px; opacity: 0.65; }
/* inline 两列：厂商/模型并排等分，hint 独占下方整行 */
.pm-select.is-inline { display: flex; flex-wrap: wrap; gap: 0 24px; }
.pm-select.is-inline :deep(.el-form-item) { flex: 1 1 0; min-width: 0; }
.pm-select.is-inline :deep(.pm-hint-item) { flex-basis: 100%; }
</style>
