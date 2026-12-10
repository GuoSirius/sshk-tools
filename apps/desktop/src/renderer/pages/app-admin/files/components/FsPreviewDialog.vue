<script setup lang="ts">
/**
 * PDF 预览弹框（P4-4 自 FileExplorerPage 拆出；#269 图片预览改走 @sshk/ui-kit 统一 v-viewer）：
 * PDF 走 Chromium 内置 viewer；Blob URL 由父级 onPreviewClose 释放。
 * 图片分支已移除——双击图片直接打开统一大图查看器（放大/缩小/平移/旋转/翻转）。
 */
const props = defineProps<{
  /** 预览状态（useFsMedia.preview）：图片查看器打开时 open=false，仅 PDF 态用本弹框 */
  preview: { open: boolean; name: string; pdfUrl: string }
}>()

const emit = defineEmits<{
  /** 关闭（X/ESC/关闭按钮统一出口；父级置 open=false 并释放 PDF Blob URL） */
  (e: 'close'): void
}>()
</script>

<template>
  <el-dialog v-if="preview.pdfUrl" :model-value="preview.open" :title="preview.name" width="720px" :close-on-click-modal="false" :close-on-press-escape="false" class="fs-preview-dialog" @update:model-value="emit('close')" @close="emit('close')">
    <div class="fs-preview-body">
      <iframe :src="preview.pdfUrl" class="fs-preview-pdf" title="PDF 预览" />
    </div>
    <template #footer>
      <el-button size="small" @click="emit('close')">关闭</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.fs-preview-body { display: flex; align-items: center; justify-content: center; min-height: 320px; overflow: auto; background: var(--el-fill-color-dark); border-radius: 8px; }
/* PDF：Chromium 内置 viewer，iframe 撑满弹框可视区 */
.fs-preview-body .fs-preview-pdf { width: 100%; height: 60vh; border: none; border-radius: 8px; background: var(--el-bg-color); }
</style>
