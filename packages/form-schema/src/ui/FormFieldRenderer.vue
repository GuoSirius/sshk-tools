<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import { ArrowDown, ArrowRight, WarningFilled } from '@element-plus/icons-vue'
import { CONTAINER_TYPES, validateModel, type FieldDef } from '../index'
import { formatCssColor, inferColorFormat, parseCssColor, QUICK_COLORS, QUICK_COLOR_GROUPS, type ColorFormat } from '../color'
import { RichTextEditor, type RichTextImageLibrary } from '@sshk/rich-text'
import { FormHint } from '@sshk/ui-kit'

/**
 * 通用递归表单渲染器（plans/13 B0 自 edm-studio SampleForm 拆壳重组）：
 * 按 fields schema 渲染 17 类控件，实时校验标红；list 行内递归渲染（depth 限 3 层防套娃）。
 * EDM 特有逻辑已外提，本组件可被任意宿主复用：
 * - AI 填充/润色等字段级行为经 `polishable` + `polish` 事件 / `toolbar` 插槽外提；
 * - 单图控件经 `imageField` 组件 prop 注入（缺省回落 URL 直填输入框）；
 * - 富文本上传桥接与 stateKey 前缀经 `imageLibrary` / `richStateKeyPrefix` 注入。
 */
const props = withDefaults(
  defineProps<{
    fields: FieldDef[]
    modelValue: Record<string, unknown>
    readonly?: boolean
    depth?: number
    /** 富文本图片库桥接（上传/图片库菜单）；不传则富文本降级为无上传编辑器 */
    imageLibrary?: RichTextImageLibrary
    /** 富文本位置记忆 stateKey 前缀（按 stateKey 分桶口径，2026-11-23 终审保留） */
    richStateKeyPrefix?: string
    /** 单图控件组件（v-model:modelValue + readonly；另转发 imageLibrary→library、imageStateKey→state-key）；
     *  缺省回落 URL 直填。共享实现见本包 ui/ImageField.vue */
    imageField?: Component
    /** 图片字段 FilePicker 设置持久化键（转发注入控件的 state-key，按宿主隔离如 edm::/forms::） */
    imageStateKey?: string
    /** richtext 字段下方渲染「AI 润色」入口并上抛 polish 事件（EDM 接线用） */
    polishable?: boolean
    /** 润色请求进行中（EDM aiLoading 透传，按钮 loading 态） */
    polishLoading?: boolean
  }>(),
  { readonly: false, depth: 0, imageLibrary: undefined, richStateKeyPrefix: '', imageField: undefined, imageStateKey: '', polishable: false, polishLoading: false },
)
const emit = defineEmits<{
  (e: 'update:modelValue', v: Record<string, unknown>): void
  (e: 'polish', field: FieldDef): void
}>()

const errors = computed(() => validateModel(props.fields, props.modelValue))

/** 渲染行：section 自身为标题行，其下字段打 sectionKey（折叠时隐藏）；老 group 仍按相邻同名插分隔条 */
interface RenderRow {
  f: FieldDef
  showGroup: boolean
  /** 非空 = 受某个分组标题管辖 */
  sectionKey?: string
  /** 仅分组标题行有值 */
  head?: { key: string; label: string; count: number }
}
/** 折叠态是运行时 UI 状态（按 section key 存），不写进数据模型、不影响导出 */
const collapsedSections = ref<Set<string>>(new Set())
function isCollapsed(key: string): boolean {
  return collapsedSections.value.has(key)
}
function toggleSection(key: string): void {
  const next = new Set(collapsedSections.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  collapsedSections.value = next
}

/** 容器控件（repeater/table）折叠态：行数多时收起，纯运行时 UI 状态，不写模型、不影响导出（同 section 口径） */
const collapsedContainers = ref<Set<string>>(new Set())
function isContainerCollapsed(key: string): boolean {
  return collapsedContainers.value.has(key)
}
function toggleContainer(key: string): void {
  const next = new Set(collapsedContainers.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  collapsedContainers.value = next
}
/** 容器头吸顶偏移：按递归层级错开，避免多层容器吸顶时互相盖住 */
function containerStickyTop(): string {
  return `${(props.depth ?? 0) * 30}px`
}

const rows = computed<RenderRow[]>(() => {
  const out: RenderRow[] = []
  let lastGroup = ''
  let sectionKey = ''
  let head: { key: string; label: string; count: number } | undefined
  for (const f of props.fields ?? []) {
    if (f.type === 'section') {
      sectionKey = f.key
      head = { key: f.key, label: f.label, count: 0 }
      out.push({ f, showGroup: false, head })
      lastGroup = '' // section 内的 group 独立计数
      continue
    }
    const showGroup = !!f.group && f.group !== lastGroup
    if (f.group) lastGroup = f.group
    out.push({ f, showGroup, sectionKey: sectionKey || undefined })
    if (head) head.count++
  }
  return out
})

function set(key: string, val: unknown): void {
  emit('update:modelValue', { ...props.modelValue, [key]: val })
}

function strVal(key: string): string {
  const v = props.modelValue[key]
  return v == null || Array.isArray(v) || typeof v === 'object' ? '' : String(v)
}
function boolVal(key: string): boolean {
  return props.modelValue[key] === true
}
function numVal(key: string): number | undefined {
  const v = props.modelValue[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}
/** table 单元格：行对象某列的值 → 字符串 */
function cellVal(row: Record<string, unknown>, colKey: string): string {
  const v = row?.[colKey]
  return v == null || typeof v === 'object' ? '' : String(v)
}
function cellErr(f: FieldDef, i: number, colKey: string): string | undefined {
  return errors.value[`${f.key}.${i}.${colKey}`]
}
function isContainer(f: FieldDef): boolean {
  return CONTAINER_TYPES.includes(f.type)
}
function arrVal(key: string): unknown[] {
  const v = props.modelValue[key]
  return Array.isArray(v) ? v : []
}
function setArr(key: string, arr: unknown[]): void {
  set(key, arr)
}
function rowErr(f: FieldDef): string | undefined {
  if (errors.value[f.key]) return errors.value[f.key]
  return Object.keys(errors.value).some((k) => k.startsWith(`${f.key}.`)) ? '存在未通过校验的行' : undefined
}
function strErr(key: string): string | undefined {
  return errors.value[key]
}
/** 颜色控件（#45）：值仍是单个 CSS 颜色字符串；格式下拉 + alpha 只是同一值的两种视图 */
const colorFormats = ref<Record<string, ColorFormat>>({})
function colorFormat(f: FieldDef): ColorFormat {
  return colorFormats.value[f.key] ?? inferColorFormat(strVal(f.key)) ?? 'hex'
}
function setColorFormat(f: FieldDef, fmt: ColorFormat): void {
  colorFormats.value = { ...colorFormats.value, [f.key]: fmt }
  const c = parseCssColor(strVal(f.key))
  if (c) set(f.key, formatCssColor(c, fmt)) // 已有合法值时即时转写输出格式
}
/** 取色器固定收 8 位 HEX（含 alpha），输出时再按当前格式回写 */
function colorPickerValue(f: FieldDef): string | undefined {
  const c = parseCssColor(strVal(f.key))
  return c ? formatCssColor(c, 'hex') : undefined
}
function onColorPick(f: FieldDef, v: string | null): void {
  if (!v) { set(f.key, ''); return }
  const c = parseCssColor(v)
  if (c) set(f.key, formatCssColor(c, colorFormat(f)))
}
function colorOpacity(f: FieldDef): number {
  const c = parseCssColor(strVal(f.key))
  return c ? Math.round(c.a * 100) : 100
}
function setColorOpacity(f: FieldDef, v: number | undefined): void {
  // 空值/非法值拖透明度：以黑色为基色起手，格式校验由 validateModel 的红字提示负责
  const c = parseCssColor(strVal(f.key)) ?? { r: 0, g: 0, b: 0, a: 1 }
  set(f.key, formatCssColor({ ...c, a: Math.min(100, Math.max(0, v ?? 100)) / 100 }, colorFormat(f)))
}
/** #46 快捷色板：按色系分组（组顺序取真相源 QUICK_COLOR_GROUPS），组内由浅到深 */
const quickGroups = QUICK_COLOR_GROUPS
  .map((g) => ({ name: g, colors: QUICK_COLORS.filter((c) => c.group === g) }))
  .filter((g) => g.colors.length > 0)

/** #46 快捷色块：按当前字段格式输出；透明色直接用 CSS 关键字 */
function applyQuickColor(f: FieldDef, value: string): void {
  if (value === 'transparent') { set(f.key, 'transparent'); return }
  const c = parseCssColor(value)
  if (c) set(f.key, formatCssColor(c, colorFormat(f)))
}

function updateRow(key: string, index: number, row: Record<string, unknown>): void {
  const next = [...arrVal(key)]
  next[index] = row
  setArr(key, next)
}
function removeRow(key: string, index: number): void {
  setArr(key, arrVal(key).filter((_, i) => i !== index))
}
function addRow(f: FieldDef): void {
  if (f.maxRows && arrVal(f.key).length >= f.maxRows) return
  setArr(f.key, [...arrVal(f.key), {}])
}
function addImage(key: string): void {
  setArr(key, [...arrVal(key), ''])
}
function removeImage(key: string, index: number): void {
  setArr(key, arrVal(key).filter((_, i) => i !== index))
}

function canNest(f: FieldDef): boolean {
  return (props.depth ?? 0) < 2 && (f.itemFields?.length ?? 0) > 0
}

function onPolish(f: FieldDef): void {
  emit('polish', f)
}
</script>

<template>
  <div class="form-renderer">
    <!-- 顶层工具行插槽（EDM：AI 填充按钮；嵌套递归实例自然为空） -->
    <slot name="toolbar" />
    <template v-for="{ f, showGroup, sectionKey, head } in rows" :key="f.key">
      <div v-if="head" class="section-divider" :class="{ collapsed: isCollapsed(head.key) }" @click="toggleSection(head.key)">
        <el-icon class="sec-arrow"><ArrowDown v-if="!isCollapsed(head.key)" /><ArrowRight v-else /></el-icon>
        <span class="sec-title">{{ head.label }}</span>
        <span class="sec-line"></span>
        <span class="sec-count">{{ head.count }} 项</span>
      </div>
      <div v-if="showGroup" v-show="!sectionKey || !isCollapsed(sectionKey)" class="group-divider"><span>{{ f.group }}</span><span class="sec-line"></span></div>
      <div v-if="!head" v-show="!sectionKey || !isCollapsed(sectionKey)" class="field-row" :class="{ 'has-error': rowErr(f) }">
        <div class="field-label">{{ f.label }}<span v-if="f.required" class="req">*</span></div>
        <div class="field-control">
          <!-- 文本类 -->
          <el-input clearable
            v-if="f.type === 'input'"
            :model-value="strVal(f.key)"
            :placeholder="f.placeholder"
            :disabled="readonly"
            @update:model-value="(v: string) => set(f.key, v)"
          />
          <!-- 链接 URL -->
          <el-input clearable
            v-else-if="f.type === 'url'"
            :model-value="strVal(f.key)"
            :placeholder="f.placeholder"
            :disabled="readonly"
            @update:model-value="(v: string) => set(f.key, v)"
          />
          <!-- 数字 -->
          <el-input-number
            v-else-if="f.type === 'number'"
            :model-value="numVal(f.key)"
            :min="f.min"
            :max="f.max"
            :disabled="readonly"
            controls-position="right"
            style="width: 100%"
            @update:model-value="(v: number | undefined) => set(f.key, v)"
          />
          <!-- 日期 -->
          <el-date-picker
            v-else-if="f.type === 'date'"
            :model-value="strVal(f.key) || undefined"
            type="date"
            value-format="YYYY-MM-DD"
            :placeholder="f.placeholder ?? '选择日期'"
            :disabled="readonly"
            style="width: 100%"
            @update:model-value="(v: unknown) => set(f.key, v)"
          />
          <!-- 颜色（#45）：取色器（含 alpha）+ 自由输入 + 格式下拉 + 透明度；值统一是 CSS 颜色字符串 -->
          <div v-else-if="f.type === 'color'" class="color-control">
            <el-color-picker
              :model-value="colorPickerValue(f)"
              color-format="hex"
              show-alpha
              :disabled="readonly"
              @update:model-value="(v: string | null) => onColorPick(f, v)"
            />
            <el-input clearable class="color-text"
              :model-value="strVal(f.key)"
              placeholder="#RRGGBB / rgb(...) / hsl(...)"
              :disabled="readonly"
              @update:model-value="(v: string) => set(f.key, v)"
            />
            <el-select class="color-format" :model-value="colorFormat(f)" :disabled="readonly"
              @update:model-value="(v: ColorFormat) => setColorFormat(f, v)">
              <el-option value="hex" label="HEX" />
              <el-option value="rgb" label="RGB" />
              <el-option value="hsl" label="HSL" />
            </el-select>
            <el-input-number class="color-alpha" :model-value="colorOpacity(f)"
              :min="0" :max="100" :step="5" controls-position="right" :disabled="readonly"
              :formatter="(v: number | undefined) => `${v ?? 0}%`"
              :parser="(v: string) => Number(v.replace('%', '')) || 0"
              @update:model-value="(v: number | undefined) => setColorOpacity(f, v)"
            />
            <!-- #46 常用色快捷块：按色系分组，透明用棋盘格 + 斜线，点击按当前格式写入 -->
            <div v-if="!readonly" class="color-quick">
              <div v-for="g in quickGroups" :key="g.name" class="color-quick-set">
                <span class="color-quick-group">{{ g.name }}</span>
                <el-tooltip v-for="qc in g.colors" :key="qc.value" :content="`${qc.label} ${qc.value}`" placement="top">
                  <button type="button" class="color-swatch"
                    :class="{ 'is-transparent': qc.value === 'transparent' }"
                    :style="qc.value === 'transparent' ? undefined : { backgroundColor: qc.value }"
                    :aria-label="`设为${qc.label}`"
                    @click="applyQuickColor(f, qc.value)"
                  />
                </el-tooltip>
              </div>
            </div>
          </div>
          <!-- 开关 -->
          <el-switch
            v-else-if="f.type === 'switch'"
            :model-value="boolVal(f.key)"
            :disabled="readonly"
            @update:model-value="(v: boolean) => set(f.key, v)"
          />
          <el-input
            v-else-if="f.type === 'textarea'"
            :model-value="strVal(f.key)"
            type="textarea"
            :rows="3"
            :placeholder="f.placeholder"
            :disabled="readonly"
            @update:model-value="(v: string) => set(f.key, v)"
          />
          <template v-else-if="f.type === 'richtext'">
            <RichTextEditor
              :model-value="strVal(f.key)"
              :readonly="readonly"
              :image-library="imageLibrary"
              :state-key="`${richStateKeyPrefix}${f.key}`"
              @update:model-value="(v: string) => set(f.key, v)"
            />
            <!-- AI 润色入口经 polishable 开关（EDM 接线；通用宿主关闭） -->
            <div v-if="polishable && !readonly" class="polish-row">
              <FormHint inline>保持标签结构与链接不变，仅改写文字；预览确认后才写回</FormHint>
              <el-button size="small" text type="primary" :loading="polishLoading" @click="onPolish(f)">AI 润色</el-button>
            </div>
          </template>
          <!-- 单选 -->
          <el-radio-group
            v-else-if="f.type === 'radio'"
            :model-value="strVal(f.key)"
            :disabled="readonly"
            @update:model-value="(v: unknown) => set(f.key, v)"
          >
            <el-radio v-for="o in f.options ?? []" :key="o.value" :value="o.value">{{ o.label }}</el-radio>
          </el-radio-group>
          <!-- 多选 -->
          <el-checkbox-group
            v-else-if="f.type === 'checkbox'"
            :model-value="arrVal(f.key)"
            :disabled="readonly"
            @update:model-value="(v: unknown[]) => setArr(f.key, v)"
          >
            <el-checkbox v-for="o in f.options ?? []" :key="o.value" :value="o.value">{{ o.label }}</el-checkbox>
          </el-checkbox-group>
          <!-- 下拉单/多选 -->
          <el-select
            v-else-if="f.type === 'select' || f.type === 'select-multi'"
            :model-value="f.type === 'select' ? strVal(f.key) : arrVal(f.key)"
            :multiple="f.type === 'select-multi'"
            :placeholder="f.placeholder ?? '请选择'"
            clearable
            :disabled="readonly"
            style="width: 100%"
            @update:model-value="(v: unknown) => set(f.key, v)"
          >
            <el-option v-for="o in f.options ?? []" :key="o.value" :value="o.value" :label="o.label" />
          </el-select>
          <!-- 单图（注入组件优先，缺省回落 URL 直填）；library/state-key 转发注入控件 -->
          <template v-else-if="f.type === 'image'">
            <component
              :is="imageField"
              v-if="imageField"
              :model-value="strVal(f.key)"
              :readonly="readonly"
              :library="imageLibrary"
              :state-key="imageStateKey"
              @update:model-value="(v: string) => set(f.key, v)"
            />
            <el-input v-else clearable
              :model-value="strVal(f.key)"
              placeholder="图片 URL"
              :disabled="readonly"
              @update:model-value="(v: string) => set(f.key, v)"
            />
          </template>
          <!-- 多图（max 限数量） -->
          <template v-else-if="f.type === 'image-list'">
            <div v-for="(img, i) in arrVal(f.key)" :key="i" class="image-row">
              <component
                :is="imageField"
                v-if="imageField"
                :model-value="String(img ?? '')"
                :readonly="readonly"
                :library="imageLibrary"
                :state-key="imageStateKey"
                @update:model-value="(v: string) => setArr(f.key, arrVal(f.key).map((x, j) => (j === i ? v : x)))"
              />
              <el-input v-else clearable
                :model-value="String(img ?? '')"
                placeholder="图片 URL"
                :disabled="readonly"
                @update:model-value="(v: string) => setArr(f.key, arrVal(f.key).map((x, j) => (j === i ? v : x)))"
              />
              <el-button size="small" type="danger" plain :disabled="readonly" @click="removeImage(f.key, i)">删</el-button>
            </div>
            <el-button
              size="small"
              type="primary"
              plain
              :disabled="readonly || (!!f.max && arrVal(f.key).length >= f.max)"
              @click="addImage(f.key)"
            >
              添加图片{{ f.max ? `（${arrVal(f.key).length}/${f.max}）` : '' }}
            </el-button>
          </template>
          <!-- 重复块(repeater)：递归渲染行内字段；历史 list 已统一为 repeater -->
          <template v-else-if="f.type === 'repeater'">
            <div class="container-head" :class="{ 'has-error': !!rowErr(f) }" :style="{ top: containerStickyTop() }" @click="toggleContainer(f.key)">
              <el-icon class="ch-arrow"><ArrowDown v-if="!isContainerCollapsed(f.key)" /><ArrowRight v-else /></el-icon>
              <span class="ch-title">{{ f.label }}</span>
              <span class="ch-tag">动态列表</span>
              <span class="ch-spacer"></span>
              <span v-if="rowErr(f)" class="ch-error" :title="rowErr(f)"><el-icon><WarningFilled /></el-icon>校验未通过</span>
              <span class="ch-count">{{ arrVal(f.key).length }}{{ f.maxRows ? ` / ${f.maxRows}` : '' }} 项</span>
            </div>
            <div v-show="!isContainerCollapsed(f.key)" class="container-body">
              <FormHint v-if="!canNest(f) && (f.itemFields?.length ?? 0) > 0">嵌套层级已达上限（3 层）</FormHint>
              <div v-for="(row, i) in arrVal(f.key)" :key="i" class="list-row" :class="{ 'row-error': Object.keys(errors).some((k) => k.startsWith(`${f.key}.${i}.`)) }">
                <div class="list-row-head">
                  <span>第 {{ i + 1 }} 行</span>
                  <el-button size="small" type="danger" text :disabled="readonly" @click="removeRow(f.key, i)">删除行</el-button>
                </div>
                <FormFieldRenderer
                  v-if="canNest(f)"
                  :fields="f.itemFields ?? []"
                  :model-value="(row as Record<string, unknown>) ?? {}"
                  :readonly="readonly"
                  :depth="(depth ?? 0) + 1"
                  :image-library="imageLibrary"
                  :rich-state-key-prefix="`${richStateKeyPrefix}${f.key}:${i}:`"
                  :image-field="imageField"
                  :image-state-key="imageStateKey"
                  :polishable="polishable"
                  :polish-loading="polishLoading"
                  @update:model-value="(v: Record<string, unknown>) => updateRow(f.key, i, v)"
                  @polish="onPolish"
                />
              </div>
              <el-button
                size="small"
                type="primary"
                plain
                :disabled="readonly || (!!f.maxRows && arrVal(f.key).length >= f.maxRows)"
                @click="addRow(f)"
              >
                添加行{{ f.maxRows ? `（${arrVal(f.key).length}/${f.maxRows}）` : '' }}
              </el-button>
            </div>
          </template>
          <!-- 数据表格（列定义 columns，第一版平铺，单元格类型 input/url/richtext） -->
          <template v-else-if="f.type === 'table'">
            <div class="container-head" :class="{ 'has-error': !!rowErr(f) }" :style="{ top: containerStickyTop() }" @click="toggleContainer(f.key)">
              <el-icon class="ch-arrow"><ArrowDown v-if="!isContainerCollapsed(f.key)" /><ArrowRight v-else /></el-icon>
              <span class="ch-title">{{ f.label }}</span>
              <span class="ch-tag">数据表格</span>
              <span class="ch-spacer"></span>
              <span v-if="rowErr(f)" class="ch-error" :title="rowErr(f)"><el-icon><WarningFilled /></el-icon>校验未通过</span>
              <span class="ch-count">{{ arrVal(f.key).length }}{{ f.maxRows ? ` / ${f.maxRows}` : '' }} 行</span>
            </div>
            <div v-show="!isContainerCollapsed(f.key)" class="container-body">
              <div v-for="(row, i) in arrVal(f.key)" :key="i" class="list-row" :class="{ 'row-error': Object.keys(errors).some((k) => k.startsWith(`${f.key}.${i}.`)) }">
                <div class="list-row-head">
                  <span>第 {{ i + 1 }} 行</span>
                  <el-button size="small" type="danger" text :disabled="readonly" @click="removeRow(f.key, i)">删除行</el-button>
                </div>
                <div v-for="c in f.columns ?? []" :key="c.key" class="table-cell">
                  <div class="table-cell-label">{{ c.label }}<code>{{ c.key }}</code></div>
                  <RichTextEditor
                    v-if="c.cellType === 'richtext'"
                    :model-value="cellVal((row as Record<string, unknown>) ?? {}, c.key)"
                    :readonly="readonly"
                    :image-library="imageLibrary"
                    :state-key="`${richStateKeyPrefix}${f.key}:${i}:${c.key}`"
                    @update:model-value="(v: string) => updateRow(f.key, i, { ...((row as Record<string, unknown>) ?? {}), [c.key]: v })"
                  />
                  <el-input v-else clearable
                    :model-value="cellVal((row as Record<string, unknown>) ?? {}, c.key)"
                    :placeholder="c.cellType === 'url' ? '链接地址' : ''"
                    :disabled="readonly"
                    @update:model-value="(v: string) => updateRow(f.key, i, { ...((row as Record<string, unknown>) ?? {}), [c.key]: v })"
                  />
                  <div v-if="cellErr(f, i, c.key)" class="error-text">{{ cellErr(f, i, c.key) }}</div>
                </div>
              </div>
              <el-button
                size="small"
                type="primary"
                plain
                :disabled="readonly || (!!f.maxRows && arrVal(f.key).length >= f.maxRows)"
                @click="addRow(f)"
              >
                添加行{{ f.maxRows ? `（${arrVal(f.key).length}/${f.maxRows}）` : '' }}
              </el-button>
            </div>
          </template>
          <div v-if="strErr(f.key) && !isContainer(f)" class="error-text">{{ strErr(f.key) }}</div>
          <div v-if="rowErr(f) && isContainer(f)" class="error-text">{{ rowErr(f) }}</div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.form-renderer { display: flex; flex-direction: column; gap: 10px; }
/* 分组分隔条：老 group 与新 section 共用同一视觉（色块 + 文字 + 右延伸线），section 额外带箭头/项数/折叠 */
.group-divider, .section-divider { display: flex; align-items: center; gap: 8px; padding: 6px 8px; margin-top: 4px; border-radius: 6px; background: color-mix(in srgb, var(--el-color-primary) 10%, transparent); color: var(--el-color-primary); font-size: 13px; font-weight: 600; }
.group-divider .sec-line, .section-divider .sec-line { flex: 1; height: 1px; background: color-mix(in srgb, var(--el-color-primary) 35%, transparent); }
.section-divider { cursor: pointer; user-select: none; }
.section-divider:hover { background: color-mix(in srgb, var(--el-color-primary) 16%, transparent); }
.sec-arrow { flex: none; transition: transform .15s; }
.sec-title { white-space: nowrap; }
.sec-count { font-size: 11px; opacity: .75; white-space: nowrap; }
.field-row { display: flex; gap: 12px; align-items: flex-start; }
.field-row.has-error .field-label { color: var(--el-color-danger); }
.field-label { flex: none; width: 88px; text-align: right; font-size: 13px; line-height: 28px; }
.req { color: var(--el-color-danger); margin-left: 2px; }
.field-control { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.image-row { display: flex; gap: 8px; align-items: center; }
.color-control { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.color-control .el-color-picker { flex: none; }
.color-control .color-text { flex: 1 1 140px; min-width: 110px; }
.color-control .color-format { flex: 0 0 76px; width: 76px; }
.color-control .color-alpha { flex: 0 0 86px; width: 86px; }
.color-quick { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; flex: 1 1 100%; padding-top: 2px; }
.color-quick-set { display: inline-flex; align-items: center; gap: 4px; }
.color-quick-set + .color-quick-set { padding-left: 10px; border-left: 1px solid var(--el-border-color-lighter); }
.color-quick-group { font-size: 11px; color: var(--el-text-color-secondary); white-space: nowrap; }
.color-swatch { width: 16px; height: 16px; padding: 0; border: 1px solid var(--el-border-color); border-radius: 3px; cursor: pointer; transition: transform .12s; }
.color-swatch:hover { transform: scale(1.15); }
.color-swatch.is-transparent { position: relative; background: repeating-conic-gradient(#d0d0d0 0% 25%, #fff 0% 50%) 50% / 8px 8px; }
.color-swatch.is-transparent::after { content: ''; position: absolute; left: 0; right: 0; top: 50%; border-top: 1px solid var(--el-color-danger); transform: rotate(-45deg); }
/* 容器控件折叠头：sticky 吸顶（top 由 depth 内联错层），滚动到很长列表时仍可一键折叠 */
.container-head { position: sticky; z-index: 5; display: flex; align-items: center; gap: 6px; padding: 5px 8px; border: 1px solid rgba(128, 128, 128, 0.25); border-radius: 6px; background: var(--el-bg-color); cursor: pointer; user-select: none; font-size: 12px; }
.container-head:hover { background: color-mix(in srgb, var(--el-color-primary) 8%, var(--el-bg-color)); }
.container-head.has-error { border-color: var(--el-color-danger); }
.ch-arrow { flex: none; }
.ch-title { font-weight: 600; }
.ch-tag { font-size: 11px; opacity: .6; padding-left: 6px; border-left: 1px solid var(--el-border-color-lighter); white-space: nowrap; }
.ch-spacer { flex: 1; }
.ch-error { display: inline-flex; align-items: center; gap: 3px; color: var(--el-color-danger); font-size: 11px; white-space: nowrap; }
.ch-count { opacity: .7; white-space: nowrap; }
/* 容器内容区：折叠用 v-show 保留已挂载子树（富文本实例重建要 3-10s），此层继承 field-control 的竖向间距 */
.container-body { display: flex; flex-direction: column; gap: 6px; }
.list-row { border: 1px solid rgba(128, 128, 128, 0.25); border-radius: 6px; padding: 8px 10px; }
.list-row.row-error { border-color: var(--el-color-danger); }
.list-row-head { display: flex; justify-content: space-between; align-items: center; font-size: 12px; opacity: .7; padding-bottom: 6px; }
.table-cell { display: flex; flex-direction: column; gap: 4px; }
.table-cell-label { font-size: 12px; opacity: .7; display: flex; gap: 6px; align-items: center; }
.table-cell-label code { font-size: 11px; opacity: .6; }
.error-text { font-size: 12px; color: var(--el-color-danger); }
.polish-row { display: flex; align-items: center; justify-content: end; gap: 8px; }
</style>
