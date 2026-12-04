<script setup lang="ts">
/**
 * plans/15 第三步字段确认表单（2026-12-04 用户定版）：按模板/片段 meta fields 原样渲染
 * 表单设计同款控件（SampleForm → FormFieldRenderer 全家桶），数据原生类型直存 group.data，
 * 渲染与落库（mail.data / bindings[].data）同构。替代旧 ImportGroupTable（映射表 + JSON 串中转，已删）。
 * 复用既有组件约定：直接编辑宿主持有的响应式 group 对象，不做本地拷贝。
 */
import SampleForm from './SampleForm.vue'
import type { MappingGroup } from '../composables/useImportWizard'

const props = defineProps<{ group: MappingGroup }>()

/** 溯源摘要：FormFieldRenderer 不支持字段级标注，折中为一行 muted 文本（仅列有来源的字段） */
function sourceText(g: MappingGroup): string {
  return g.fields
    .filter((f) => f.type !== 'section' && g.sources[f.key])
    .map((f) => `${f.label}←${g.sources[f.key]}`)
    .join('；')
}
/** 写回宿主 group（形参接组对象，避免 vue/no-mutating-props；与 ImportGroupTable 同一模式） */
function setData(g: MappingGroup, v: Record<string, unknown>): void {
  g.data = v
}
</script>

<template>
  <div class="igf">
    <SampleForm
      :fields="props.group.fields"
      :model-value="props.group.data"
      :show-ai-fill="false"
      @update:model-value="setData(props.group, $event)"
    />
    <div v-if="sourceText(props.group)" class="igf-src">值来源：{{ sourceText(props.group) }}</div>
  </div>
</template>

<style scoped>
.igf-src { font-size: 12px; opacity: 0.65; margin-top: 4px; word-break: break-all; }
</style>
