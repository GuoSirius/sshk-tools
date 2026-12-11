<script setup lang="ts">
/**
 * 产物历史版本弹框（回滚快照下沉到工具产物页，2026-12-11）：
 * 展示某个产物被覆盖前保留的旧版本；开关与清空由工具侧落配置/执行并二次确认。
 * 纯展示组件：不引 repository 类型（避免 ui-kit → repository 反向依赖），条目结构用最小接口描述。
 */
import { computed } from 'vue'
import FormHint from './FormHint.vue'
import type { SnapshotHistoryEntry } from '../snapshot-history-types'

const props = defineProps<{
  open: boolean
  /** 当前产物的快照条目（工具侧已按 rel 过滤，只传本产物） */
  entries: SnapshotHistoryEntry[]
  /** 产物名（标题展示，如「海报 xxx」） */
  targetName?: string
  loading?: boolean
  /** 本工具的自动保留开关（工具侧从 tools.<toolId>.outputSnapshot 读入） */
  snapshotEnabled?: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  /** 用户点某条快照的「恢复」，工具侧负责二次确认 + 调宿主 restore */
  restore: [id: string]
  /** 开关变更，工具侧落盘到本工具配置 */
  toggle: [value: boolean]
  /** 清空本工具全部快照，工具侧负责二次确认 + 调宿主 clear */
  clear: []
}>()

const title = computed(() => `历史版本${props.targetName ? ` · ${props.targetName}` : ''}`)
const timeText = (iso: string): string => String(iso ?? '').slice(0, 19).replace('T', ' ')
const sizeText = (n: number): string => `${(Number(n) / 1024).toFixed(1)} KB`

function close(): void { emit('update:open', false) }
function onToggle(v: unknown): void { emit('toggle', v === true) }
</script>

<template>
  <el-dialog
    :model-value="open"
    :title="title"
    width="560px"
    align-center
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    @update:model-value="(v: boolean) => emit('update:open', v)"
  >
    <div v-loading="loading" class="snap-body">
      <div class="snap-strip">
        <span>重新生成前自动保留旧版本</span>
        <el-switch :model-value="snapshotEnabled === true" size="small" @change="onToggle" />
        <FormHint inline detail="开启后，重新生成会先把当前产物存为历史版本。每个文件保留最近 1 份，所有工具合计上限 50MB，超出自动清理最旧的。默认关闭。">默认关</FormHint>
        <el-button v-if="entries.length" size="small" text type="danger" class="snap-clear" @click="emit('clear')">清空本工具历史版本</el-button>
      </div>
      <div v-if="entries.length" class="snap-list">
        <div v-for="entry in entries" :key="entry.id" class="snap-row">
          <span class="snap-time">{{ timeText(entry.time) }}</span>
          <span class="snap-size">{{ sizeText(entry.sizeBytes) }}</span>
          <el-button size="small" type="primary" plain @click="emit('restore', entry.id)">恢复到这一版</el-button>
        </div>
      </div>
      <el-empty v-else description="暂无历史版本（开启上方开关后重新生成即产生）" :image-size="64" />
    </div>
    <template #footer>
      <el-button size="small" @click="close">关闭</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.snap-body { min-height: 80px; }
.snap-strip { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.snap-clear { margin-left: auto; }
.snap-list { display: flex; flex-direction: column; gap: 6px; }
.snap-row { display: flex; align-items: center; gap: 12px; padding: 6px 8px; border: 1px solid var(--sshk-border); border-radius: 6px; }
.snap-time { font-variant-numeric: tabular-nums; }
.snap-size { opacity: 0.6; font-size: 12px; margin-left: auto; }
</style>
