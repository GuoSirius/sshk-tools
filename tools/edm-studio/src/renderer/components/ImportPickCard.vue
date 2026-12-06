<script setup lang="ts">
/**
 * 文件导入第二步「推荐模板 / 片段候选」统一卡片（2026-12-06 布局优化）。
 * 两类候选共用一套紧凑版式：来源徽标 + 族/版本 + 版本 name/description + 示例图（点击查看大图）。
 */
import { computed } from 'vue'
import { Check, Picture } from '@element-plus/icons-vue'
import type { CatalogBrand, CatalogFamily, CatalogVersion } from '../../core/catalog-union'

type PickItem = { brand: CatalogBrand; family: CatalogFamily; version: CatalogVersion }

const props = defineProps<{
  item: PickItem
  /** 推荐理由（低置信等提示），有则弱化展示在底部 */
  reason?: string
  selected?: boolean
  /** 示例图 dataURL；空显示占位 */
  shotUrl?: string
}>()

const emit = defineEmits<{
  select: []
  preview: [url: string]
}>()

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

const versionMeta = computed(() => props.item.version.meta)
const familyMeta = computed(() => props.item.family.meta)
/** 版本名：版本 meta 优先，族名/族 code 兜底（保证任何资产都有可读标题） */
const versionName = computed(() =>
  str(versionMeta.value['name']) || str(familyMeta.value['name']) || props.item.family.code,
)
/** 族名（用户要求族名与版本名都能看到） */
const familyName = computed(() => str(familyMeta.value['name']) || props.item.family.code)
/** 描述：版本级优先，族级兜底 */
const description = computed(() =>
  str(versionMeta.value['description']) || str(familyMeta.value['description']) || '暂无描述',
)
const originText = computed(() => (props.item.version.origin === 'custom' ? '自定义' : '系统'))
const pathText = computed(() => `${props.item.brand.name} · ${props.item.family.code} / ${props.item.version.dir || 'default'}`)
</script>

<template>
  <div class="pick-card" :class="{ picked: selected }" @click="emit('select')">
    <div class="pick-top">
      <span class="pick-path" :title="pathText">{{ pathText }}</span>
      <span class="pick-origin" :class="item.version.origin">{{ originText }}</span>
      <span v-if="selected" class="pick-check"><el-icon :size="13"><Check /></el-icon></span>
    </div>
    <div class="pick-body">
      <button class="pick-shot" type="button" :title="shotUrl ? '点击查看示例大图' : '暂无示例图'"
              @click.stop="shotUrl && emit('preview', shotUrl)">
        <img v-if="shotUrl" :src="shotUrl" alt="示例图" loading="lazy" />
        <span v-else class="pick-shot-empty"><el-icon :size="18"><Picture /></el-icon><small>无示例图</small></span>
      </button>
      <div class="pick-info">
        <div class="pick-name" :title="versionName">{{ versionName }}</div>
        <div class="pick-family" :title="familyName">族：{{ familyName }}</div>
        <div class="pick-desc" :title="description">{{ description }}</div>
      </div>
    </div>
    <div v-if="reason" class="pick-reason" :title="reason">{{ reason }}</div>
  </div>
</template>

<style scoped>
/* 紧凑卡片：整体 8px 内边距，固定主体高度，两行描述截断——第二步候选多，一屏尽量多看 */
.pick-card {
  padding: 8px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  background: var(--el-bg-color-overlay);
  cursor: pointer;
  box-sizing: border-box;
  overflow: hidden;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.pick-card:hover { border-color: var(--el-color-primary-light-5); box-shadow: 0 1px 6px rgb(0 0 0 / 12%); }
.pick-card.picked { border-color: var(--el-color-primary); }
.pick-top { display: flex; align-items: center; gap: 6px; position: relative; padding-right: 20px; }
.pick-path { flex: 1; min-width: 0; font-size: 12px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pick-origin {
  flex: none; padding: 1px 5px; border-radius: 3px; font-size: 11px; line-height: 16px;
  background: var(--el-fill-color-light); color: var(--el-text-color-secondary);
}
.pick-origin.custom { background: var(--el-color-warning-light-9); color: var(--el-color-warning); }
.pick-check {
  position: absolute; top: -2px; right: 0; width: 18px; height: 18px; border-radius: 50%;
  background: var(--el-color-primary); color: #fff; display: flex; align-items: center; justify-content: center;
}
.pick-body { display: flex; gap: 8px; margin-top: 6px; height: 76px; }
.pick-shot {
  flex: none; width: 96px; height: 76px; padding: 0; border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px; background: #fff; overflow: hidden; cursor: zoom-in; display: flex;
  align-items: center; justify-content: center;
}
.pick-shot img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top center; }
.pick-shot-empty { color: var(--el-text-color-placeholder); display: flex; flex-direction: column; align-items: center; gap: 2px; }
.pick-shot-empty small { font-size: 10px; }
.pick-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.pick-name { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pick-family { font-size: 11px; color: var(--el-text-color-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pick-desc {
  font-size: 11px; line-height: 1.35; color: var(--el-text-color-regular);
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
}
.pick-reason {
  margin-top: 6px; padding-top: 4px; border-top: 1px dashed var(--el-border-color-lighter);
  font-size: 11px; color: var(--el-text-color-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
</style>
