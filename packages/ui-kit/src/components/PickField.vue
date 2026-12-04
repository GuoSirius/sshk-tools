<script setup lang="ts">
/**
 * PickField「输入框 + 选择按钮」统一控件（2026-12-03 用户拍板：全项目封装统一，禁止各页自写）：
 * - 输入框可编辑（如产物目录可手填）或只读（如文件/目录选择回显），按钮触发 pick 事件由使用方实现；
 * - 按钮文案/类型可配；extra slot 承载行内附加动作（如「上传切图」）；
 * - 对齐既有口径（GeneralPage .combo / MountEditDialog .field-row），替代散落的同款布局。
 */
withDefaults(
  defineProps<{
    modelValue?: string
    /** 只读回显（选择器类）；false = 可编辑（手填 + 按钮兜底） */
    readonly?: boolean
    placeholder?: string
    buttonText?: string
    buttonType?: 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'default'
    plain?: boolean
    disabled?: boolean
    clearable?: boolean
    /** pick 动作进行中（按钮转圈，防重复触发；如 Excel 解析/目录扫描耗时） */
    loading?: boolean
  }>(),
  {
    modelValue: '',
    readonly: false,
    placeholder: '',
    buttonText: '选择',
    buttonType: 'primary',
    plain: true,
    disabled: false,
    clearable: true,
    loading: false,
  },
)
const emit = defineEmits<{
  (e: 'update:modelValue', v: string): void
  (e: 'pick'): void
}>()
</script>

<template>
  <div class="pick-field">
    <el-input
      :model-value="modelValue"
      :readonly="readonly"
      :clearable="!readonly && clearable"
      :placeholder="placeholder"
      :disabled="disabled"
      @update:model-value="emit('update:modelValue', String($event ?? ''))"
    />
    <el-button :type="buttonType" :plain="plain" :disabled="disabled" :loading="loading" size="small" class="min-w-[96px]" @click="emit('pick')">{{ buttonText }}</el-button>
    <slot name="extra" />
  </div>
</template>

<style scoped>
/* 根容器 width:100% 块级占行（与旧 .combo/.field-row 同口径）：
   用 flex:1 会与 width:100% 的 FormHint 同行分空间（0+100% 不触发换行 → 输入框被压成 0 宽，2026-12-03 实锤） */
.pick-field { display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0; }
.pick-field :deep(.el-input) { flex: 1; min-width: 0; }
</style>
