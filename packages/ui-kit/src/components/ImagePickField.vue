<script setup lang="ts">
/**
 * ImagePickField 本地图片选择回显控件（2026-12-03 用户拍板，对齐 ImageField 版式去掉复制钮）：
 * 版式：缩略图（点击放大，统一 viewer 覆盖全部所选图）→ 回显输入框（只读）→ 选择按钮。
 * src 由使用方构造（dataURL / 远端 URL / localres:// 均可），组件只负责展示与放大；
 * 加载失败显示占位块（不裸裂图）。替代 ImportPage 等自写的「按钮 + 纯文本 + 预览行」。
 */
import { computed } from 'vue'
import { Picture } from '@element-plus/icons-vue'
import type { ImagePickItem } from '../field-types'
import { openImageViewer } from '../image-viewer'

const props = withDefaults(
  defineProps<{
    items?: ImagePickItem[]
    placeholder?: string
    buttonText?: string
    buttonType?: 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'default'
    disabled?: boolean
    /** pick 动作进行中（按钮转圈防重复触发；如多图 dataURL 转换耗时） */
    loading?: boolean
  }>(),
  {
    items: () => [],
    placeholder: '未选择',
    buttonText: '选择图片',
    buttonType: 'primary',
    disabled: false,
    loading: false,
  },
)
defineEmits<{ (e: 'pick'): void }>()

const summary = computed(() => {
  const n = props.items.length
  if (!n) return ''
  return `${n} 张：${props.items[0]!.name}${n > 1 ? ' 等' : ''}`
})
const srcList = computed(() => props.items.map((i) => i.src).filter(Boolean))
function openViewer(index: number): void {
  openImageViewer({ sources: srcList.value, index })
}
</script>

<template>
  <div class="image-pick-field">
    <el-image
      v-if="items.length"
      :key="items[0]!.src"
      :src="items[0]!.src"
      fit="cover"
      class="thumb"
      @click="openViewer(0)"
    >
      <template #error>
        <div class="thumb thumb-error" title="预览加载失败（文件选择值仍有效）">
          <el-icon><Picture /></el-icon>
        </div>
      </template>
    </el-image>
    <el-input :model-value="summary" readonly :placeholder="placeholder" />
    <el-button :type="buttonType" plain :disabled="disabled" :loading="loading" size="small" class="min-w-[96px]" @click="$emit('pick')">{{ buttonText }}</el-button>
  </div>
</template>

<style scoped>
/* 根容器 width:100% 块级占行（同 PickField 口径，勿用 flex:1——会被 width:100% 的 FormHint 压塌） */
.image-pick-field { display: flex; gap: 8px; align-items: center; width: 100%; min-width: 0; }
.image-pick-field :deep(.el-input) { flex: 1; min-width: 0; }
.thumb { flex: none; width: 36px; height: 36px; border-radius: 4px; border: 1px solid var(--sshk-border, rgba(128, 128, 128, 0.25)); cursor: zoom-in; }
.thumb-error { display: flex; align-items: center; justify-content: center; color: var(--el-text-color-placeholder); background: var(--el-fill-color-light, rgba(128, 128, 128, 0.1)); font-size: 16px; }
</style>
