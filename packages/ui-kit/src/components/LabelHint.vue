<script setup lang="ts">
/**
 * LabelHint 表单 label 尾随问号（2026-12-03 用户拍板：问号放 label 后效果更好，省独占说明行）：
 * 用法：<el-form-item><template #label>字段名<LabelHint detail="长解释" /></template>…控件</el-form-item>
 * 无文本不占行，长解释走 tooltip（与 FormHint detail 同口径）；FormHint 仍用于控件行内的 inline 提示。
 */
withDefaults(defineProps<{ detail?: string }>(), { detail: '' })
</script>

<template>
  <el-tooltip v-if="detail" :content="detail" placement="top" :show-after="150">
    <span class="sshk-label-hint">?</span>
  </el-tooltip>
</template>

<style>
.sshk-label-hint {
  flex: none;
  display: inline-block;
  width: 14px;
  height: 14px;
  /* margin-top: 8px; */
  margin-left: 4px;
  border: 1px solid currentColor;
  border-radius: 50%;
  font-size: 10px;
  line-height: 12px;
  text-align: center;
  cursor: help;
  opacity: 0.62;
}
</style>
