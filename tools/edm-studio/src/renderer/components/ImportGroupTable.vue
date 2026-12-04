<script setup lang="ts">
/**
 * plans/15 v7 P3：字段映射分组表（第三步插槽块化时自 ImportPage 抽出，控件与行为零变化）。
 * 按字段类型渲染对应控件（select/image/image-list/textarea/repeater/文本框）；
 * 直接编辑 group.fields 的值（宿主持有响应式状态），不做本地拷贝。
 */
import type { MappingField } from '../composables/useImportWizard'

const props = defineProps<{
  group: { key: string; label: string; fields: MappingField[] }
  /** 已上传切图 URL 供 image/image-list 字段挑选 */
  cutUrls: string[]
}>()

/** 复合类型（多选/图片列表）值存 JSON 字符串 ↔ 编辑时还原为字符串数组 */
function parseList(v: string): string[] {
  try {
    const a = JSON.parse(v) as unknown
    return Array.isArray(a) ? a.map((x) => String(x)) : v ? [v] : []
  } catch { return v ? [v] : [] }
}
/** repeater 值存 JSON 对象数组 ↔ 编辑时逐格写回 */
function repeaterRows(f: MappingField): Record<string, string>[] {
  try {
    const a = JSON.parse(f.value) as unknown
    return Array.isArray(a) ? (a as Record<string, string>[]) : []
  } catch { return [] }
}
function setRepeaterCell(f: MappingField, i: number, key: string, val: string): void {
  const rows = repeaterRows(f)
  if (!rows[i]) return
  rows[i]![key] = val
  f.value = JSON.stringify(rows)
}
function addRepeaterRow(f: MappingField): void {
  const rows = repeaterRows(f)
  const blank: Record<string, string> = {}
  for (const s of f.itemFields ?? []) blank[s.key] = ''
  rows.push(blank)
  f.value = JSON.stringify(rows)
}
function removeRepeaterRow(f: MappingField, i: number): void {
  const rows = repeaterRows(f)
  rows.splice(i, 1)
  f.value = JSON.stringify(rows)
}
function cutName(u: string): string {
  try { return decodeURIComponent(u.split('/').pop() ?? u) } catch { return u }
}
</script>

<template>
  <el-table :data="props.group.fields" size="small" class="mapping-table">
    <el-table-column prop="label" label="字段" width="160">
      <template #default="{ row }">
        {{ row.label }}
        <el-tag v-if="row.required" type="danger" size="small" class="req-tag">必填</el-tag>
      </template>
    </el-table-column>
    <el-table-column prop="key" label="Key" width="130" show-overflow-tooltip />
    <el-table-column prop="source" label="来源" width="120" />
    <el-table-column label="值" min-width="300">
      <template #default="{ row }">
        <el-select
          v-if="row.type === 'select' || row.type === 'radio'"
          :model-value="row.value" size="small" clearable
          :placeholder="row.placeholder || '请选择'"
          @update:model-value="row.value = $event"
        >
          <el-option v-for="o in row.options" :key="o.value" :label="o.label" :value="o.value" />
        </el-select>
        <el-select
          v-else-if="row.type === 'checkbox' || row.type === 'select-multi'"
          :model-value="parseList(row.value)" multiple size="small"
          :placeholder="row.placeholder || '请选择'"
          @update:model-value="row.value = JSON.stringify($event)"
        >
          <el-option v-for="o in row.options" :key="o.value" :label="o.label" :value="o.value" />
        </el-select>
        <el-select
          v-else-if="row.type === 'image'"
          :model-value="row.value" size="small" filterable allow-create clearable
          placeholder="从已上传切图选择，或手填图片 URL"
          @update:model-value="row.value = $event"
        >
          <el-option v-for="u in props.cutUrls" :key="u" :label="cutName(u)" :value="u" />
        </el-select>
        <el-select
          v-else-if="row.type === 'image-list'"
          :model-value="parseList(row.value)" multiple size="small" filterable allow-create
          placeholder="从已上传切图选择（可多选）"
          @update:model-value="row.value = JSON.stringify($event)"
        >
          <el-option v-for="u in props.cutUrls" :key="u" :label="cutName(u)" :value="u" />
        </el-select>
        <el-input
          v-else-if="row.type === 'textarea' || row.type === 'richtext'"
          v-model="row.value" type="textarea" :autosize="{ minRows: 1, maxRows: 5 }"
          size="small" :placeholder="row.placeholder || '文案内容'"
        />
        <div v-else-if="row.type === 'repeater'" class="repeater">
          <div v-for="(r, i) in repeaterRows(row)" :key="i" class="repeater-row">
            <el-input
              v-for="sub in row.itemFields" :key="sub.key"
              :model-value="r[sub.key]" size="small" :placeholder="sub.label"
              @update:model-value="setRepeaterCell(row, i, sub.key, $event)"
            />
            <el-button
              size="small" text type="danger"
              :disabled="repeaterRows(row).length <= (row.minRows ?? 0)"
              @click="removeRepeaterRow(row, i)"
            >删除</el-button>
          </div>
          <el-button
            size="small" text type="primary"
            :disabled="row.maxRows != null && repeaterRows(row).length >= row.maxRows"
            @click="addRepeaterRow(row)"
          >+ 添加一行</el-button>
        </div>
        <el-input v-model="row.value" size="small" />
      </template>
    </el-table-column>
  </el-table>
</template>

<style scoped>
.mapping-table { margin: var(--sshk-gap-sm) 0; }
.req-tag { margin-left: 4px; }
.mapping-table :deep(.el-select) { width: 100%; }
.repeater { display: flex; flex-direction: column; gap: 4px; }
.repeater-row { display: flex; align-items: center; gap: 4px; }
.repeater-row .el-input { flex: 1; min-width: 0; }
.repeater-row .el-button { flex: none; }
</style>
