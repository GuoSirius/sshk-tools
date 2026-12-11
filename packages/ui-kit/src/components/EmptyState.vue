<script setup lang="ts">
/** 空列表提示 + 主行动按钮（数据契约 §6 · C3 定标：新增空态统一入口） */
withDefaults(defineProps<{
  description?: string
  actionText?: string
  /** md=整页/主区（默认，min-height:160px）；sm=局部小区域（tab 内/卡片网格/详情占位） */
  size?: 'sm' | 'md'
}>(), { size: 'md' })

defineEmits<{ action: [] }>()
</script>

<template>
  <div class="empty-state" :class="`empty-state--${size}`">
    <slot name="illustration" />
    <p>{{ description ?? '暂无数据' }}</p>
    <el-button v-if="actionText" type="primary" size="small" @click="$emit('action')">
      {{ actionText }}
    </el-button>
  </div>
</template>

<style scoped>
.empty-state {
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: center;
  justify-content: center;
  opacity: 0.75;
}
.empty-state--md { min-height: 160px; }
.empty-state--sm { min-height: 72px; gap: 6px; }
.empty-state--sm p { font-size: 12px; }
.empty-state p {
  margin: 0;
}
</style>
