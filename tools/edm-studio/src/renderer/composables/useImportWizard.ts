/**
 * plans/15 §二~§六：EDM 文件导入向导状态机（五项输入 → 推荐 → 字段映射 → 生成）。
 * 纯 UI 状态与编排，所有读盘/解析走 main action，所有上传走 B 类统一 library。
 */
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { api, llmApi, type LlmProviderLite, type LlmContentPart } from '../tool-api'
import { host } from '../host'
import { applyDefaults, normalizeFields, validateModel, type FieldDef } from '@sshk/form-schema'
import type { ExcelBook } from '../../core/import-excel'
import { cutFirstSubDir } from '../../core/import-cut'
import { coerceFieldValueFor, fieldSkeletonText, fieldSpecOf, groupExcelRows, stripUnknownImageUrls, versionSkeletonText } from '../../core/import-llm-spec'
import { excelLabelRules, fieldSplitRules, fragmentSignatureText, prototypeSectionText } from '../../core/fragment-signatures'
import { extraSplitRules, extraStyleRules, parseAiHint, resolveSignatures, type FragmentHintCandidate } from '../../core/ai-hint'
import type { EdmCatalog, CatalogVersion, CatalogBrand, CatalogFamily } from '../../core/catalog-union'
import { recommendFromCatalog, type RecommendResult } from '../../core/import-recommend'
import { buildContactSheet } from './sample-sheet'
import type { PlacementItem, SlotDef } from '../compose-types'
import type { SkeletonSuggestion } from '../../core/import-skeleton'

/** 效果图（仅本地预览留档，不参与上传）。url=dataURL 预览——localres:// 白名单不含任意本地路径，直读必加载失败 */
export interface WizardImage { path: string; name: string; url: string }

/** 字段映射分组（2026-12-03 用户定版）：模板一组 + 每个选中片段各一组，第三步逐组确认。
 * 2026-12-04 用户定版：每组按表单设计原样渲染（FormFieldRenderer），数据走原生对象——
 * 复合控件（repeater/image-list 等）直接存数组，渲染与落库（bindings[].data / mail.data）同构，无 JSON 串中转。 */
export interface MappingGroup {
  /** 'template' 或片段版本 path（family/version dir） */
  key: string
  /** 展示名：「模板字段」/「片段 banner/default」 */
  label: string
  /** 字段 schema（meta.yaml fields 经 normalizeFields 归一化） */
  fields: FieldDef[]
  /** 表单数据（原生类型直存，生成时直接作为 mail.data / bindings[].data） */
  data: Record<string, unknown>
  /** 值来源（key → Excel 坐标 / 示例数据 / 字段默认值 / AI 来源），第三步溯源展示 */
  sources: Record<string, string>
}

/** 切图上传结果（plans/15 §1.4 #6：成功/跳过/失败汇总，不中断整体导入） */
export interface CutUploadSummary {
  ok: number
  skipped: number
  failed: number
  /** 上传成功的 URL（按内存 hash 名去重，供后续图片字段分配） */
  urls: string[]
  /** 文件名 ↔ URL 对（2026-12-04 用户口径：喂给 LLM 按效果图对号入座，name=切图原文件名） */
  items: { name: string; url: string }[]
}

/** 注入的上传函数：本地绝对路径 + 展示名 + 一级子目录名（空=本级）→ 远端 URL（页面用 targetLibrary 适配） */
export type CutUploader = (absPath: string, name: string, subDir: string) => Promise<string>

/**
 * 切图绝对路径拼接（平台中立）：cutDir 来自主进程 pickUpload 的本地路径（Windows 反斜杠 /
 * POSIX 正斜杠都可能），rel 为 scanCutDir 返回的 POSIX 相对路径。用原路径分隔符拼接，
 * 不强行归一化成 Windows，兼容 Linux / macOS / 鸿蒙。
 */
function joinCutPath(dir: string, rel: string): string {
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/'
  return `${dir.replace(/[\\/]+$/, '')}${sep}${rel.split('/').join(sep)}`
}

export function useImportWizard() {
  // ── 第一步：五项独立输入 ──
  const excelPath = ref('')
  const excelBook = ref<ExcelBook | null>(null)
  const effectImages = ref<WizardImage[]>([])
  const cutDir = ref('')
  const cutFiles = ref<string[]>([])
  const uploadTarget = ref<{ source: unknown; target: unknown } | null>(null)
  const providerId = ref('')
  const model = ref('')
  const providers = ref<LlmProviderLite[]>([])

  // ── 第二步：并集目录 + 推荐 ──
  const catalog = ref<EdmCatalog | null>(null)
  const selectedBrand = ref('')
  const recommend = ref<RecommendResult | null>(null)

  // ── 第三步：字段映射 ──
  const selectedTemplate = ref<{ brand: CatalogBrand; family: CatalogFamily; version: CatalogVersion } | null>(null)
  const selectedFragments = ref<{ brand: CatalogBrand; family: CatalogFamily; version: CatalogVersion }[]>([])
  const mappingGroups = ref<MappingGroup[]>([])

  // ── 缺失项建议 ──
  const skeletons = ref<SkeletonSuggestion[]>([])

  // ── 异步耗时 loading（2026-12-04 用户要求：全流程可见，防误操作重复点击） ──
  const excelLoading = ref(false)
  const effectsLoading = ref(false)
  const cutScanLoading = ref(false)
  const mappingLoading = ref(false)

  /** AI 推导失败原因（2026-12-04 用户要求区分：配置缺失/模型调用失败(额度/网络/密钥)/返回非 JSON）：
   *  'warned'=分支内已 warning 不再重复弹；'llm|<原因>'=模型调用失败（透出上游 message，额度用完可辨）；
   *  'parse'=模型返回非 JSON；''=未失败。原始错误/响应落控制台供排查。 */
  const refineFailReason = ref('')

  // ── 切图上传结果（plans/15 §1.4 #6：成功/跳过/失败汇总，不中断整体导入） ──
  const cutUpload = ref<CutUploadSummary | null>(null)
  const uploadingCuts = ref(false)

  const sheetNames = computed(() => excelBook.value?.sheets.map((s) => s.name) ?? [])
  const activeSheet = ref('')
  const cells = computed(() => excelBook.value?.sheets.find((s) => s.name === activeSheet.value)?.cells ?? [])

  /**
   * ProviderModelSelect 注入的厂商/模型 loader（2026-12-03 统一封装）：
   * 组件负责联动/刷新/手输兜底；这里只负责拉数据 + 厂商默认选中 + 默认模型 extraModels。
   */
  async function loadProviders(): Promise<LlmProviderLite[]> {
    try {
      providers.value = (await llmApi().providers()).filter((p) => p.enabled !== false)
      if (!providerId.value) providerId.value = providers.value[0]?._id ?? ''
    } catch {
      providers.value = []
    }
    return providers.value
  }

  /** 当前厂商的默认模型（Provider 配置的 model），作为常驻选项合并进模型下拉 */
  const extraModels = computed(() => {
    const p = providers.value.find((x) => x._id === providerId.value)
    return p?.model ? [p.model] : []
  })

  async function loadModelsFor(id: string): Promise<string[]> {
    const p = providers.value.find((x) => x._id === id)
    const fallback = p?.model ? [p.model] : []
    try {
      const list = (await llmApi().providerModels(id)).filter((m) => typeof m === 'string' && m.trim())
      return list.length ? list : fallback
    } catch {
      return fallback // 拉取失败不阻断，组件下拉 allow-create 可手输
    }
  }

  async function pickExcel(): Promise<void> {
    const paths = await host.os.pickFile({ filters: [{ name: 'Excel', extensions: ['xlsx', 'xls'] }], multi: false }) as string[]
    const file = paths.find((p) => !/\.~?\$/.test(p) && /\.(xlsx|xls)$/i.test(p))
    if (!file || excelLoading.value) return
    excelLoading.value = true
    try {
      excelPath.value = file
      excelBook.value = await api<ExcelBook>('import:readExcel', { file })
      activeSheet.value = excelBook.value.sheets[0]?.name ?? ''
    } finally {
      excelLoading.value = false
    }
  }

  async function pickEffects(): Promise<void> {
    if (effectsLoading.value) return
    const paths = await host.os.pickFile({ filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }], multi: true }) as string[]
    if (!paths.length) return
    // 预览用 dataURL：localres:// 白名单只放行上传目录/媒体临时目录，任意本地路径必然加载失败
    effectsLoading.value = true
    try {
      const items: WizardImage[] = []
      for (const p of paths) {
        let url = ''
        try { url = await host.os.readDataUri(p) as string } catch { /* 读取失败留空 → 缩略图占位 */ }
        items.push({ path: p, name: p.split(/[\\/]/).pop() ?? p, url })
      }
      effectImages.value = items
    } finally {
      effectsLoading.value = false
    }
  }

  async function pickCutDir(): Promise<void> {
    if (cutScanLoading.value) return
    const paths = await host.fs.pickUpload({ type: 'dir' }) as string[]
    if (!paths[0]) return
    cutScanLoading.value = true
    try {
      cutDir.value = paths[0]
      const res = await api<{ root: string; files: string[]; truncated: boolean }>('import:scanCutDir', { dir: paths[0] })
      cutFiles.value = res.files
      if (res.truncated) ElMessage.warning('切图数量超过 2000，已截断；请缩小目录范围')
    } finally {
      cutScanLoading.value = false
    }
  }

  async function loadCatalog(): Promise<void> {
    try {
      catalog.value = await api<EdmCatalog>('edm:catalog')
    } catch (err) {
      ElMessage.error(`资产目录加载失败：${(err as Error).message}（品牌/模板/片段推荐不可用）`)
      return
    }
    // 品牌不在此处预选：refreshRecommend 里按线索推导（plans/15 三层推荐第一层），
    // 推导不出（全 0 分）再兜底「第一个有资产的品牌」
    refreshRecommend()
  }

  /** 用户是否手动选过品牌：手动选择后推导不再覆盖（plans/15 三层推荐第一层，推导只是默认值） */
  const brandTouched = ref(false)

  function runRecommend(brandCode: string): RecommendResult {
    const sheet = excelBook.value?.sheets.find((s) => s.name === activeSheet.value)
    return recommendFromCatalog(catalog.value!, {
      brandCode,
      // 线索 = 效果图文件名全量（中文文件名如「文献解读…」是重要语义来源，勿按英文关键词 filter 丢弃）
      blocks: effectImages.value.map((i) => i.name),
      // 表头 + 前 20 个单元格文本：推荐打分为 tag 子串反向命中，自由文本进池即可，无需分词
      keywords: [...(sheet?.headers ?? []), ...cells.value.slice(0, 20).map((c) => c.value)],
    })
  }

  /**
   * 版本顶层结构字段（plans/15 v7 §9.2：meta.ai 段已删，slot/order 平移为顶层）。
   * slot = 片段插槽归属（header/body/footer，缺省 body）；order = 同插槽排序权重（缺省 100）。
   */
  function slotOf(v: CatalogVersion): string {
    const s = v.meta['slot']
    return typeof s === 'string' && s ? s : 'body'
  }
  function orderOf(v: CatalogVersion): number {
    const o = v.meta['order']
    return typeof o === 'number' ? o : 100
  }

  /** 片段排序：页头最前、页尾最后，中间按顶层 order（生成 bindings 的顺序也用它） */
  function sortFragmentsBySlot(): void {
    const weight = (f: { version: CatalogVersion }): number => {
      const s = slotOf(f.version)
      if (s === 'header') return -1000 + orderOf(f.version)
      if (s === 'footer') return 1000 + orderOf(f.version)
      return orderOf(f.version)
    }
    selectedFragments.value.sort((a, b) => weight(a) - weight(b))
  }

  /**
   * 推导结果自动选中（plans/15 v7 §9.1 宁缺毋滥定稿）：
   * 本地只自动选模板（推荐 Top1，选不出则品牌内第一个）；片段**不自动选中**——
   * 选片真相源是 sample.webp 视觉比对（P2），本地语义推荐只作候选排序参考。
   * 只在 fresh 推导（rederiveLocal 已清空片段）时进入；用户换模板不清已选片段（定稿：换模板不触发片段重推）。
   */
  function autoSelect(res: RecommendResult): void {
    const cur = selectedTemplate.value
    const ok = cur && res.templates.some((h) => h.item.version.path === cur.version.path)
    if (!ok) {
      const fallback = res.templates[0]?.item ?? allBrandTemplateItems.value[0]
      if (fallback) setTemplateSilent(fallback)
    }
  }

  /** 所选品牌（选中模板优先）的全部片段版本：「全部片段」手动增删的数据源（推荐漏了的也能勾进来） */
  const allBrandFragmentItems = computed(() => {
    const b = selectedTemplate.value?.brand ?? catalog.value?.brands.find((x) => x.code === selectedBrand.value)
    if (!b) return []
    return b.fragments.flatMap((fam) => fam.versions.map((v) => ({ brand: b, family: fam, version: v })))
  })

  /** 所选品牌的全部模板版本（推荐为空时兜底选第一个） */
  const allBrandTemplateItems = computed(() => {
    const b = selectedTemplate.value?.brand ?? catalog.value?.brands.find((x) => x.code === selectedBrand.value)
    if (!b) return []
    return b.templates.flatMap((fam) => fam.versions.map((v) => ({ brand: b, family: fam, version: v })))
  })

  /** 手动增删片段（2026-12-03 用户要求：推荐漏了也要有新增入口）：
   * 保留已选顺序、新勾选追加、取消勾选移除，最后按页头→正文→页尾整理。 */
  function setFragmentSelection(paths: string[]): void {
    const pool = new Map(allBrandFragmentItems.value.map((it) => [it.version.path, it]))
    const keep = selectedFragments.value.filter((f) => paths.includes(f.version.path))
    const added = paths
      .filter((p) => !keep.some((f) => f.version.path === p))
      .map((p) => pool.get(p))
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
    selectedFragments.value = [...keep, ...added]
    sortFragmentsBySlot()
  }

  // ── 第三步插槽块装配（plans/15 v7 P3：片段按插槽划区组织，交互对齐邮件组装）──
  /** 模板 njk slot_*（core/slots 唯一真相源，经 content:templateSlots 带出）；空 = 回退 header/body/footer 三块 */
  const templateSlots = ref<string[]>([])
  const slotDefs = computed<SlotDef[]>(() =>
    templateSlots.value.length ? templateSlots.value.map((k) => ({ key: k })) : [{ key: 'header' }, { key: 'body' }, { key: 'footer' }],
  )
  /** 装配态（uid = 片段版本 path，与 mappingGroups key 对齐）；slot/order 在此编辑，bindings 生成直接消费 */
  const placements = ref<PlacementItem[]>([])

  /** slot 内顺序归一化：order 重排为该插槽内的 0..n 序号 */
  function normalizeOrder(list: PlacementItem[]): PlacementItem[] {
    const counters = new Map<string, number>()
    return list.map((p) => {
      const n = counters.get(p.slot) ?? 0
      counters.set(p.slot, n + 1)
      return { ...p, order: n }
    })
  }

  /** 由 selectedFragments 构建/重建装配态（buildMapping 时进入第三步调用） */
  function buildPlacements(): void {
    placements.value = normalizeOrder(
      selectedFragments.value.map((f) => ({
        uid: f.version.path,
        fragmentId: f.version.entityId,
        label: `${f.family.code}/${f.version.dir || 'default'}`,
        slot: slotOf(f.version),
        order: 0,
      })),
    )
  }

  /** 装配板编辑回写：移除→取消选中；新增（区块头下拉就地添加）→加入选中并补字段组；slot/order 保留在 placements */
  function onPlacementsChange(list: PlacementItem[]): void {
    placements.value = normalizeOrder(list)
    const paths = new Set(placements.value.map((p) => p.uid))
    selectedFragments.value = selectedFragments.value.filter((f) => paths.has(f.version.path))
    for (const p of placements.value) {
      if (selectedFragments.value.some((f) => f.version.path === p.uid)) continue
      const item = allBrandFragmentItems.value.find((x) => x.version.path === p.uid)
      if (item) selectedFragments.value.push(item)
    }
    syncMappingGroups()
  }

  /** 字段组增量同步：保留已编辑值，仅补新增片段/移除消失片段的组（区别于 buildMapping 的全量重建+LLM） */
  function syncMappingGroups(): void {
    const targets = collectTargets()
    mappingGroups.value = targets.map((t) => {
      const exist = mappingGroups.value.find((g) => g.key === t.key)
      if (exist) return exist
      return { key: t.key, label: t.label, fields: t.fields, ...groupDataFor(t) }
    })
  }

  /** 装配板片段下拉（区块头就地添加用）：品牌内全部片段版本 */
  const fragmentBoardOptions = computed(() =>
    allBrandFragmentItems.value.map((x) => ({
      id: x.version.path,
      label: `${x.family.code}/${x.version.dir || 'default'}（${slotOf(x.version)}）`,
    })),
  )

  function refreshRecommend(auto = false): void {
    if (!catalog.value) return
    let res = runRecommend(selectedBrand.value)
    // 品牌推导：用户没手动选时，采纳推荐 Top1 中「有资产」的品牌（demo 这类壳品牌即使名字命中也不采纳）
    if (!brandTouched.value) {
      const hasAssets = (b: { templates: { versions: unknown[] }[]; fragments: { versions: unknown[] }[] }): boolean =>
        b.templates.some((f) => f.versions.length) || b.fragments.some((f) => f.versions.length)
      const hit = res.brands.find((h) => h.score > 0 && h.score < 100 && hasAssets(h.item))
      if (hit && hit.item.code !== selectedBrand.value) {
        selectedBrand.value = hit.item.code
        res = runRecommend(selectedBrand.value)
      } else if (!selectedBrand.value) {
        // 全部 0 分（线索没命中任何品牌）→ 兜底第一个有资产的品牌
        const fb = catalog.value.brands.find(hasAssets) ?? catalog.value.brands[0]
        if (fb) { selectedBrand.value = fb.code; res = runRecommend(selectedBrand.value) }
      }
    }
    recommend.value = res
    if (auto) autoSelect(res)
  }

  // ── 模板卡片联动（v7：换模板只刷新推荐排序，不重推片段——片段由视觉比对/人工决定）──
  // 程序性设置（autoSelect/AI 应用）不触发，只有用户点卡片换模板才触发；
  // 用「程序性设置的版本路径」比对而非一次性布尔（布尔在 null→有值 双触发时会吞用户点击）
  let programmaticTplPath: string | null = null
  function setTemplateSilent(v: NonNullable<typeof selectedTemplate.value>): void {
    programmaticTplPath = v.version.path
    selectedTemplate.value = v
  }
  watch(selectedTemplate, (t) => {
    const programmed = t && programmaticTplPath === t.version.path
    programmaticTplPath = null
    if (programmed || !t) return
    refreshRecommend(true)
  })

  /** 模板切换后拉取 njk slot_*（#213 唯一真相源）；失败保持回退三插槽，不阻断 */
  watch(selectedTemplate, async (t) => {
    templateSlots.value = []
    if (!t) return
    try {
      templateSlots.value = await api<string[]>('content:templateSlots', {
        source: t.version.sourceRoot,
        // 版本根相对路径：brand/kind/family/[dir/]njk 文件名（version.source = findSource 找到的 njk 名）
        file: `${t.brand.code}/template/${t.family.code}/${t.version.dir ? `${t.version.dir}/` : ''}${t.version.source}`,
      })
    } catch { /* 保持回退三插槽 */ }
  })

  function rederiveLocal(): void {
    brandTouched.value = false
    selectedTemplate.value = null
    selectedFragments.value = []
    refreshRecommend(true)
  }

  // ── AI 推导（2026-12-03 用户拍板：模板/片段选择以效果图为主、Excel 为辅；尽量用模型）──
  const refining = ref(false)
  /** 重新推导范围（2026-12-04 用户定版）：false=全量（品牌/模板/片段，同首次进第二步）；
   * true=按已选品牌/模板只推片段。只作用于「重新推导」按钮，首次进第二步固定全量 derive()。 */
  const rederiveFragmentsOnly = ref(false)

  interface AiChoice { brand?: string; fragments?: string[]; missing?: string[]; brandMismatch?: string }

  /** 把 LLM 选择应用回向导（只接受 catalog 里真实存在的 id，防编造）；失败返回 false 保留本地结果。
   * v7 口径：AI 只出品牌 + 片段；模板保持当前选择（同品牌）或回落品牌内第一个模板。
   * keepBrandTemplate=true（局部推导）：品牌/模板由用户选定，AI 只落地片段，不碰品牌/模板。 */
  function applyAiChoice(choice: AiChoice, keepBrandTemplate = false): boolean {
    const cat = catalog.value
    if (!cat) return false
    const brand = keepBrandTemplate
      ? (selectedTemplate.value?.brand ?? cat.brands.find((b) => b.code === selectedBrand.value))
      : cat.brands.find((b) => b.code === choice.brand)
    if (!brand) return false
    const find = (kind: 'templates' | 'fragments', id: string) => {
      const [fc, vd] = id.split('/')
      const fam = brand[kind].find((f) => f.code === fc)
      const ver = fam?.versions.find((v) => v.dir === vd)
      return fam && ver ? { brand, family: fam, version: ver } : null
    }
    if (!keepBrandTemplate) {
      brandTouched.value = true // AI 选定的品牌不随后续推导漂移（等同手动选择）
      selectedBrand.value = brand.code
    }
    recommend.value = runRecommend(brand.code) // 卡片列表与品牌对齐（不走 autoSelect，防覆盖 AI 片段选择）
    // 模板：AI 不参与选择（空壳无参考意义）——同品牌保持现状，跨品牌回落品牌内第一个模板
    // 局部推导模式下品牌/模板均已由用户选定，原样保留
    if (!keepBrandTemplate) {
      const tpl = selectedTemplate.value?.brand === brand
        ? selectedTemplate.value
        : brand.templates.flatMap((f) => f.versions.map((v) => ({ brand, family: f, version: v })))[0]
      if (tpl) setTemplateSilent(tpl)
    }
    selectedFragments.value = (choice.fragments ?? [])
      .map((id) => find('fragments', id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
    return true
  }

  /**
   * 动态判据收集（方案 C，2026-12-04）：从品牌 catalog 提取各族 aiHint + 真实字段骨架，
   * 经 resolveSignatures 合并内置基线（只增不减）→ prompt 判据随片段库走，新增/改片段零改码。
   * 字段骨架取该族最新版本 meta.fields；族 meta.fields 兜底（单版本折叠）。
   */
  function collectHintCandidates(brand: CatalogBrand): FragmentHintCandidate[] {
    return brand.fragments.map((fam) => {
      const version = [...fam.versions].sort((a, b) => b.dir.localeCompare(a.dir))[0]
      const rawFields = version ? version.meta['fields'] : fam.meta['fields']
      const skeleton = fieldSkeletonText(normalizeFields(rawFields))
      return {
        family: fam.code,
        name: String(fam.meta['name'] ?? fam.code),
        skeleton,
        aiHint: parseAiHint(fam.meta['aiHint']),
      }
    })
  }

  /**
   * 同族多版本字段骨架差异（2026-12-04 用户补充：族/版本命名可能不规范，判据靠示例图 + 字段结构，
   * 尤其注意「同族多版本」与「同名字段不同结构」）。collectHintCandidates 只看最新版本，选片时
   * 候选却是族内全部版本——这里逐版本收集骨架，highlight 同名字跨版本类型变化，供 prompt 通用判据。
   */
  function collectVersionSkeletons(brand: CatalogBrand): string {
    return versionSkeletonText(brand.fragments.map((fam) => ({
      family: fam.code,
      versions: fam.versions.map((v) => ({
        dir: v.dir,
        skeleton: fieldSkeletonText(normalizeFields(v.meta['fields'])),
      })),
    })))
  }

  /** Excel 结构分析（第二步辅助判据，2026-12-04 用户补充：可选 Excel 结构/截图辅助提升准确率）：
   * 输出 sheet 名、规模、表头、样例行——结构证据（区块顺序/卡片数/列表结构）比零散文案更能佐证选片；
   * 明确「辅助」，主判据始终效果图 + 示例图。纯本地已解析数据，不再读盘。 */
  function excelStructureHint(): string {
    const book = excelBook.value
    if (!book) return '（未提供 Excel）'
    const sheet = book.sheets.find((s) => s.name === activeSheet.value) ?? book.sheets[0]
    if (!sheet) return '（Excel 无工作表）'
    return JSON.stringify({
      sheet: sheet.name,
      range: sheet.ref || `${sheet.rows} 行 × ${sheet.cols} 列`,
      headers: sheet.headers,
      sampleRows: groupExcelRows(cells.value, 12).slice(0, 6),
    })
  }

  /** AI 视觉选片（plans/15 v7 §9.4：效果图是品牌/片段选择的唯一权威；sample.webp 是片段的视觉真相源）：
   * ① 拉所选品牌全部片段版本的 sample.webp（content:sampleShots 双查，无图版本剔除——宁缺毋滥不猜）；
   * ② canvas 拼成带红字序号的 contact sheet（拍板 D3）；
   * ③ 一次 LLM 调用：效果图（多张）+ 拼图 → 品牌 + 按组装顺序的片段序号；
   * ④ applyAiChoice 落地（只接受候选内 id，防编造）；失败静默保留本地结果。
   * fixedBrand（2026-12-04 局部推导）：品牌由用户选定并锁定，模型只出片段、不输出/不应用品牌。 */
  async function aiRefine(opts: { fixedBrand?: string } = {}): Promise<boolean> {
    refineFailReason.value = ''
    if (!providerId.value || !model.value || !catalog.value) return false
    refining.value = true
    try {
      // 候选只给「当前品牌」（候选面越小识别越准）；局部推导锁用户已选品牌
      const brand = opts.fixedBrand
        ? catalog.value.brands.find((b) => b.code === opts.fixedBrand)
        : (selectedTemplate.value?.brand ?? catalog.value.brands.find((b) => b.code === selectedBrand.value))
      if (!brand) return false
      const fragItems = brand.fragments.flatMap((fam) =>
        fam.versions.map((v) => ({
          id: `${fam.code}/${v.dir}`,
          source: v.origin === 'custom' ? 'custom' : 'system',
          selector: { brandCode: brand.code, kind: 'fragment', familyCode: fam.code, versionDir: v.dir },
        })),
      )
      if (!fragItems.length) {
        ElMessage.warning(`品牌「${brand.name}」下没有任何片段，无法视觉选片；请先在内容管理创建片段`)
        refineFailReason.value = 'warned'
        return false
      }
      const shots = (await api<{ id: string; dataUrl: string | null }[]>('content:sampleShots', {
        selectors: fragItems.map((f) => ({ id: f.id, source: f.source, selector: f.selector })),
      })).filter((s): s is { id: string; dataUrl: string } => Boolean(s.dataUrl))
      if (!shots.length) {
        ElMessage.warning('品牌内还没有任何片段示例截图——请先到内容管理右键版本「生成示例截图」，再重新推导')
        refineFailReason.value = 'warned'
        return false
      }
      const sheet = await buildContactSheet(shots)
      // 序号 → 候选映射（结构事实随候选给模型：slot/order 帮助理解插槽归属）
      const candMeta = fragItems.map((f) => {
        const hit = brand.fragments
          .flatMap((fam) => fam.versions.map((v) => ({ code: fam.code, v })))
          .find((x) => `${x.code}/${x.v.dir}` === f.id)
        return {
          id: f.id,
          slot: hit && typeof hit.v.meta['slot'] === 'string' ? hit.v.meta['slot'] : 'body',
          order: hit && typeof hit.v.meta['order'] === 'number' ? hit.v.meta['order'] : 100,
        }
      })
      const sheetNo = shots.map((s, i) => ({ n: i + 1, id: s.id }))
      const text = [
        '你是 EDM 邮件组装助手。前 1~N 张附图是目标邮件的效果图（成品完整视觉稿），最后一张附图是「候选片段示例拼图」（每格左上角红字为序号）。',
        `拼图序号与候选片段的对应关系：${JSON.stringify(sheetNo)}；候选的结构信息（slot=插槽归属，order=同插槽排序）：${JSON.stringify(candMeta)}`,
        opts.fixedBrand
          ? '任务：品牌与模板已由用户选定，不要改品牌；只从拼图中找出效果图里出现的每个区块对应的片段，按组装顺序（页头→正文→页尾）输出。'
          : `任务：看效果图认出品牌（logo/文案），并从拼图中找出效果图里出现的每个区块对应的片段，按组装顺序（页头→正文→页尾）输出。注意：拼图只来自候选品牌「${brand.name}」（code=${brand.code}）——若效果图上的 logo/品牌文案明显不是这个品牌，把观察到的品牌特征写进 brandMismatch 字段提醒人工换品牌；仍能认区块就照常输出 fragments。`,
        '判据优先级（务必遵守）：① 首选效果图与候选示例图的视觉比对（谁长得像就选谁，这是唯一权威）；② 再看字段结构骨架是否吻合（区块内有哪些控件、几行几列、复合数组还是字符串）；③ Excel 只作辅助佐证（区块顺序/卡片数/列表结构/固定文案），不可仅凭 Excel 文案相似就选某个片段；④ 族名/版本名仅供参考——命名往往不规范，绝不可按名字望文生义，名字对不上但视觉与结构吻合照样选。',
        '比对方法（逐个候选仔细核对，不要只看整体轮廓）：对每个候选片段，与效果图中的区块逐项核对——',
        '① 内部结构：标题/正文的层级与排版、卡片数量与排布方式（几列几行）、列表行结构、图文方位（左图右文/上图下文）；',
        '② 视觉特征：按钮形状与文案、标签/徽章、边框圆角、配色、分割线；',
        '③ 文字内容特征：区块内出现的具体词句（如栏目标题、按钮文字）是否与效果图一致；',
        '④ 字段结构：对照下方「同族多版本字段骨架」与「片段族结构签名」，核对区块的字段构成——尤其同族有多个版本时，以示例图对应版本的骨架为准；同名字段在不同版本可能是字符串或复合数组，选错版本会导致后续回填错位。',
        `片段族结构签名（内置基线 + 片段库自定义 aiHint + 真实字段骨架，供参考的结构判据；族名不规范时以视觉与骨架为准）：\n${fragmentSignatureText(resolveSignatures(collectHintCandidates(brand)))}`,
        `同族多版本字段骨架差异（选片要选到与示例图一致的具体版本，注意同名字段跨版本结构不同）：\n${collectVersionSkeletons(brand)}`,
        '规范原型口径（CoDesign 6 类模板，仅作区块类型参考，候选库没有对应片段时不要硬选）：Banner 的标题/有效期/CTA 都印在图上；图文卡=图+标题+描述+CTA 同属一张卡；文献=封面+IF/DOI+被引用产品表格。命名或原型不完全一致时以示例图为准。',
        '判定标准：视觉与字段结构综合吻合才算匹配；轮廓或文案主题相似但结构明显对不上的不选；某族 compare 时拿不准就对照该族 aiHint 的专属说明（若有）——aiHint 是片段作者给出的最贴合本库的判据，优先采纳。',
        '认不出的区块宁缺毋滥放进 missing（输出区块描述），绝不猜一个相近片段凑数；只能从候选 id 中选择，不得编造。',
        `Excel 结构分析（辅助佐证，非主判据）：\n${excelStructureHint()}`,
        `效果图文件名辅助线索：${JSON.stringify(effectImages.value.map((i) => i.name))}`,
        opts.fixedBrand
          ? '只输出 JSON：{"fragments":["片段id", ...按组装顺序],"missing":["..."]}；不要输出 brand 字段（品牌已固定）'
          : '只输出 JSON：{"brand":"品牌code","fragments":["片段id", ...按组装顺序],"missing":["..."],"brandMismatch":"品牌不符时的观察，符合则空字符串"}',
      ].join('\n')
      const effect = effectImages.value.filter((i) => i.url).slice(0, 3)
      const userContent: string | LlmContentPart[] = effect.length
        ? [
            { type: 'text', text },
            ...effect.map((i) => ({ type: 'image_url' as const, image_url: { url: i.url } })),
            { type: 'image_url' as const, image_url: { url: sheet.dataUrl } },
          ]
        : text
      const res = await llmApi().chat(
        providers.value.find((p) => p._id === providerId.value),
        [{ role: 'user', content: userContent }],
        { model: model.value },
      )
      const raw = res.content.replace(/^```(?:json)?|```$/g, '').trim()
      let choice: AiChoice
      try {
        choice = JSON.parse(raw) as AiChoice
      } catch {
        // 模型返回非 JSON（输出跑偏/被截断）：原始响应落控制台，与「调用失败」区分
        console.warn('[edm-import] AI 选片返回非 JSON，原始响应：', raw.slice(0, 2000))
        refineFailReason.value = 'parse'
        return false
      }
      const ok = applyAiChoice(choice, Boolean(opts.fixedBrand))
      if (ok) {
        // AI 漏选头尾时本地按顶层 slot 兜底补齐（结构事实补齐，非语义猜测）
        ensureHeaderFooter()
        sortFragmentsBySlot()
        const missing = Array.isArray(choice.missing) ? choice.missing.filter(Boolean) : []
        if (missing.length) ElMessage.warning(`效果图中有 ${missing.length} 个区块未匹配到片段（宁缺毋滥未猜）：${missing.join('、')}；请手动勾选`)
        // 品牌视觉核对（2026-12-04 用户补充：效果图优先，拼图只来自预选品牌——logo/文案明显不符时提醒人工换品牌）
        if (choice.brandMismatch && typeof choice.brandMismatch === 'string' && choice.brandMismatch.trim()) {
          ElMessage.warning(`效果图品牌特征与预选品牌「${brand.name}」不符（${choice.brandMismatch.trim()}）；请核对第二步品牌选择`)
        }
      }
      return ok
    } catch (err) {
      // 模型调用失败（额度用完/网络/密钥/超时等）：透出上游 message 供用户区分，原始错误落控制台
      console.warn('[edm-import] AI 选片调用失败：', err)
      refineFailReason.value = `llm|${(err as Error).message || '未知错误'}`
      return false
    } finally {
      refining.value = false
    }
  }

  /** 所选片段缺页头/页尾时从所选品牌补齐（AI 可能漏；按版本顶层 slot 字段匹配） */
  function ensureHeaderFooter(): void {
    const brand = selectedTemplate.value?.brand
    if (!brand) return
    for (const slot of ['header', 'footer'] as const) {
      if (selectedFragments.value.some((f) => slotOf(f.version) === slot)) continue
      const cand = brand.fragments
        .flatMap((fam) => fam.versions.map((v) => ({ brand, family: fam, version: v })))
        .filter((it) => slotOf(it.version) === slot && !selectedFragments.value.some((s) => s.version.path === it.version.path))
        .sort((x, y) => orderOf(x.version) - orderOf(y.version))
      if (cand[0]) selectedFragments.value.push(cand[0])
    }
  }

  /** 推导结果统一提示（全量/局部只差文案范围，错误原因分类口径不变） */
  function reportRefineResult(ok: boolean, partial: boolean): void {
    const reason = refineFailReason.value
    const scope = partial ? '片段（品牌/模板保持不变）' : '品牌与片段'
    const keep = partial ? '已保留当前品牌/模板' : '已带出模板'
    if (ok) {
      ElMessage.success(`AI 已按效果图推导${scope}（认不出的块留空待人工勾选），请在下方核对与修正`)
    } else if (reason === 'warned') {
      /* 分支内已 warning（无片段/无示例截图），不重复弹 */
    } else if (reason.startsWith('llm|')) {
      // 上游错误透出：额度用完/欠费/网络/密钥等一看便知，不是模板/片段/提示词的问题
      ElMessage.error(`AI 模型调用失败：${reason.slice(4)}；${keep}，片段请在卡片或「全部片段」中手动勾选`)
    } else if (reason === 'parse') {
      ElMessage.error(`AI 返回内容无法解析为 JSON（模型输出异常，原始响应已落控制台）；${keep}，片段请手动勾选`)
    } else {
      ElMessage.info(`${keep}；片段请在卡片或「全部片段」中手动勾选`)
    }
  }

  /** 推导总入口（首次进第二步）：本地只带出模板；已配模型时 AI 看效果图推导品牌与片段 */
  async function derive(): Promise<void> {
    rederiveLocal()
    if (!catalog.value) return
    if (!(providerId.value && model.value)) {
      ElMessage.info('未选择模型厂商/模型，已跳过 AI 推导；模板已带出，片段请在卡片或「全部片段」中手动勾选')
      return
    }
    const ok = await aiRefine()
    reportRefineResult(ok, false)
  }

  /** 局部推导（2026-12-04 用户定版）：按用户已选品牌/模板只重推片段——品牌/模板不动，
   * AI 候选面锁在该品牌、prompt 明确「只输出片段」。与全量 derive() 分开，
   * 避免 AI 反复误判品牌/模板时无法继续（用户手选后局部重试即可）。 */
  async function deriveFragments(): Promise<void> {
    if (refining.value) return
    if (!(providerId.value && model.value)) {
      ElMessage.info('未选择模型厂商/模型，无法推导片段；请在第一步先选模型')
      return
    }
    const brandCode = selectedBrand.value
    const tpl = selectedTemplate.value
    if (!brandCode || !tpl || tpl.brand.code !== brandCode) {
      ElMessage.warning('请先手动选择品牌和模板，再按已选品牌/模板推导片段')
      return
    }
    const ok = await aiRefine({ fixedBrand: brandCode })
    reportRefineResult(ok, true)
  }

  /** 「重新推导」按钮分派：复选框未勾=全量（同首次）；勾选=按已选品牌/模板只推片段 */
  function rederive(): void {
    if (rederiveFragmentsOnly.value) void deriveFragments()
    else void derive()
  }

  /**
   * 批量上传切图到目标源（plans/15 §2.3）：只上传切图，Excel/效果图留本地。
   * 单张失败 catch 后继续；重复跳过由 B 类 host-library 指纹去重拦截（uploader 抛特定标记时计 skipped）。
   * 汇总成功/跳过/失败，不中断整体导入。
   */
  async function uploadCuts(uploader: CutUploader): Promise<CutUploadSummary> {
    const tgt = uploadTarget.value
    if (!tgt) throw new Error('请先选择切图上传目标')
    const summary: CutUploadSummary = { ok: 0, skipped: 0, failed: 0, urls: [], items: [] }
    uploadingCuts.value = true
    try {
      for (const rel of cutFiles.value) {
        const abs = joinCutPath(cutDir.value, rel)
        const name = rel.split(/[\\/]/).pop() ?? rel
        // 一级子目录：子目录内的切图上传到「目标下同名子目录」，本级切图走目标根（2026-12-04 用户要求）
        const subDir = cutFirstSubDir(rel)
        try {
          const url = await uploader(abs, name, subDir)
          summary.urls.push(url)
          summary.items.push({ name, url })
          summary.ok++
        } catch (err) {
          // B 类去重抛 __skipped__ 视为幂等跳过（host-library 透传标记）；其余计失败并落日志
          if ((err as { code?: string })?.code === 'duplicate' || String((err as Error)?.message).includes('重复')) {
            summary.skipped++
          } else {
            summary.failed++
            console.warn('[edm-import] 切图上传失败', abs, err)
          }
        }
      }
      cutUpload.value = summary
      return summary
    } finally {
      uploadingCuts.value = false
    }
  }

  /** 目标字段清单（2026-12-03 用户定版：模板一组 + 每个选中片段各一组，第三步逐组确认）。
   * 2026-12-04：meta fields 经 normalizeFields 归一化为 FieldDef[]，第三步按表单设计原样渲染。 */
  function collectTargets(): { key: string; label: string; fields: FieldDef[] }[] {
    const tpl = selectedTemplate.value
    if (!tpl) return []
    const targets: { key: string; label: string; fields: FieldDef[] }[] = [
      {
        key: 'template',
        label: '模板字段',
        fields: normalizeFields(tpl.version.meta['fields']),
      },
      ...selectedFragments.value.map((f) => ({
        key: f.version.path,
        label: `片段 ${f.family.code}/${f.version.dir}`,
        fields: normalizeFields(f.version.meta['fields']),
      })),
    ]
    return targets.filter((t) => t.fields.some((f) => f.key && f.type !== 'section'))
  }

  /** 非空字段标来源（溯源行展示用） */
  function markSources(fields: FieldDef[], data: Record<string, unknown>, label: string): Record<string, string> {
    const out: Record<string, string> = {}
    for (const f of fields) {
      const v = data[f.key]
      if (f.type !== 'section' && v != null && v !== '' && !(Array.isArray(v) && v.length === 0)) out[f.key] = label
    }
    return out
  }

  /** 分组建数据初值（统一口径）：模板/正文片段走 Excel 同名匹配；页头/页尾片段 sample.yaml 直填；默认值经 applyDefaults 回显。
   * 值一律原生类型（复合字段直接数组），不再走 JSON 串。 */
  function groupDataFor(t: { key: string; fields: FieldDef[] }): { data: Record<string, unknown>; sources: Record<string, string> } {
    if (t.key !== 'template') {
      const frag = selectedFragments.value.find((f) => f.version.path === t.key)
      if (frag && slotOf(frag.version) !== 'body') {
        const data = applyDefaults(t.fields, { ...(frag.version.sample ?? {}) } as Record<string, unknown>)
        return { data, sources: markSources(t.fields, data, '示例数据') }
      }
    }
    const excelData: Record<string, unknown> = {}
    const sources: Record<string, string> = {}
    for (const f of t.fields) {
      if (f.type === 'section') continue
      // label/同名在 Excel 首行匹配，命中即带 A1 坐标
      const hit = cells.value.find((c) => c.row === 0 && (c.value === f.label || c.value === f.key))
      if (hit) { excelData[f.key] = hit.value; sources[f.key] = `Excel ${hit.ref}` }
    }
    const data = applyDefaults(t.fields, excelData)
    for (const f of t.fields) {
      if (sources[f.key] || f.type === 'section') continue
      const v = data[f.key]
      if (v != null && v !== '' && !(Array.isArray(v) && v.length === 0)) sources[f.key] = '字段默认值'
    }
    return { data, sources }
  }

  /**
   * 生成字段映射（plans/15 v7 §9.6 权威口径）：
   * 效果图管结构对应（LLM 决定字段与数据的对应关系）；Excel 管文案内容（值取 Excel 原文）；
   * 页头/页尾片段 sample.yaml 直填（固定内容，不走 Excel、不被 AI 覆盖）；Excel 缺失才 OCR 效果图补齐。
   */
  async function buildMapping(): Promise<void> {
    if (mappingLoading.value) return // 防重入（LLM 回填可达十几秒，期间禁重复触发）
    const targets = collectTargets()
    if (!targets.length) { ElMessage.warning('请先选择模板版本'); return }
    const tplBrand = selectedTemplate.value?.brand
    if (!tplBrand) return
    mappingLoading.value = true
    try {
      await buildMappingInner(targets, tplBrand)
    } finally {
      mappingLoading.value = false
    }
  }

  async function buildMappingInner(
    targets: { key: string; label: string; fields: FieldDef[] }[],
    tplBrand: CatalogBrand,
  ): Promise<void> {
    buildPlacements()
    const headers = excelBook.value?.sheets.find((s) => s.name === activeSheet.value)?.headers ?? []
    const cellList = cells.value

    // 第一层（即时）：按组建初值（页头/页尾 sample 直填，其余 Excel 同名兜底）——原生数据对象
    const groups: MappingGroup[] = targets.map((t) => ({
      key: t.key, label: t.label, fields: t.fields, ...groupDataFor(t),
    }))
    mappingGroups.value = groups

    // 第二层 LLM 只覆盖「模板 + body 片段」：页头/页尾固定文案不让 AI 碰（防乱改 + 省 token）
    const llmGroups = groups.filter((g) => {
      if (g.key === 'template') return true
      const frag = selectedFragments.value.find((f) => f.version.path === g.key)
      return !frag || slotOf(frag.version) === 'body'
    })
    if (!providerId.value || !model.value) return
    // 第二层：LLM（多模态）——Excel 为主、效果图 OCR 为辅，覆盖 llmGroups 全部 target×字段；
    // 2026-12-04 用户口径：Excel 素材需按片段表单结构整理/拆分后逐项回填（repeater/table 逐行新增），
    // 链接地址对号入座到 url/按钮类字段，切图按效果图对比回填到对应图片字段。
    try {
      // 字段规格带容器子结构（itemFields/columns）：模型拆分 repeater/table 的唯一结构依据
      const fieldSpec = JSON.stringify(
        llmGroups.map((g) => ({
          target: g.key,
          label: g.label,
          fields: fieldSpecOf(g.fields),
        })),
      )
      const cutItems = cutUpload.value?.items ?? []
      // 族特定样式细则（aiHint.styleRules）：通用 HTML/颜色规则讲不清的对应关系，
      // 如「词云每行 color 取该词字色」「abstractInformation 里 300+ 标红加粗」。无则空串。
      const hintCandidates = collectHintCandidates(tplBrand)
      // 版本级 aiHint（2026-12-04 两级扩展）：取本次选中的**片段版本**（styleRules 就写在片段
      // 版本 meta.yaml 上，不是模板版本），标「族/版本」前缀便于模型对号入座；不进 resolveSignatures
      // （那是选片判据），避免同族多版本规则互相矛盾。族级在前、版本级在后。
      for (const frag of selectedFragments.value) {
        const versionHint = parseAiHint(frag.version.meta['aiHint'])
        if (!versionHint) continue
        hintCandidates.push({
          family: `${frag.family.code}/${frag.version.dir}`,
          name: String(frag.version.meta['name'] ?? frag.version.dir),
          skeleton: fieldSkeletonText(normalizeFields(frag.version.meta['fields'])),
          aiHint: versionHint,
        })
      }
      const styleRules = extraStyleRules(hintCandidates)
      const styleRuleHint = styleRules.length
        ? `本库片段的样式还原细则（aiHint，最贴合本库，优先采纳）：\n${styleRules.join('\n')}`
        : ''
      const prompt = [
        '你是 EDM 邮件内容填充助手。附图是目标邮件的效果图（成品完整视觉稿），它已经把布局和每块内容展示得很清楚。',
        '任务：为「模板 + 每个正文片段」的表单字段填值。严格执行以下方法：',
        '① 对号入座：先在效果图里认出每个片段对应的区块，再判断区块内每个控件对应哪部分内容（标题/段落/列表项/图片/链接按钮）；拿不准就参考该片段的结构信息（字段 label/placeholder）。每个字段只填进 target 与它匹配的那一组；归属判断不清的字段一律留空字符串，宁缺毋滥，绝不把别区块的内容塞进来。',
        '② 取数优先级（2026-12-04 用户定版）：Excel 为主，效果图 OCR 为辅。文案、链接、数值一律优先取 Excel 单元格原文；只有 Excel 里确实没有、而效果图上清晰可读的内容，才用效果图 OCR 识别补齐。效果图仅作结构对应与缺漏兜底，不得用它覆盖 Excel 里已有的值。族名/版本名/字段名可能不规范，不要按名字猜结构，一律以本次「字段清单」的实际类型与层级为准。',
        `Excel 的真实形态（重要，务必按此理解）：${headers.length ? `首行是表头：${JSON.stringify(headers)}。` : '它没有表头，是一份「按效果图区块组织的制作素材清单」——每行是某个区块的素材说明：可能是图片描述、可能是文案、可能是链接说明；这类独立短语（如「EDM 头部」「EMD 尾部」「banner 图」等区块名/制作说明/格式标注）是给制作者看的边界标签和说明，不是邮件内容，绝不能填进任何字段。'}`,
        `62 期历史 EDM 实证的素材清单判读规则（必须遵守）：\n${excelLabelRules()}`,
        `片段族结构签名（内置基线 + 片段库自定义 aiHint + 真实字段骨架，供识别区块归属参考；族名不规范时以字段结构与示例图为准，不按名字硬套）：\n${fragmentSignatureText(resolveSignatures(collectHintCandidates(tplBrand)))}`,
        `同族多版本字段骨架差异（同名字段在不同版本可能是字符串或复合数组，务必按本次 target 字段清单的实际结构回填，不可混用）：\n${collectVersionSkeletons(tplBrand)}`,
        `字段骨架驱动的拆分细则（回填准确性约束；字段命名不规范时以本次字段清单实际类型为准，拿不准参考族/版本 aiHint 补充说明）：\n${fieldSplitRules(extraSplitRules(hintCandidates))}`,
        `CoDesign 规范原型的区块结构（识别每块内容属于哪个片段/哪些字段属于同一张卡）：\n${prototypeSectionText()}`,
        '③ 列表类字段（type=repeater/table）必须逐项拆分新增：效果图里有几条记录（几篇文章/几个产品/几行数据），value 就输出几行对象；每行必须是对象且严格按 itemFields/columns 的 key 组键（缺的子键给空字符串），绝不能把整段文本、单个单元格或裸 URL 当作一行。',
        '⚠️ 行对象的键必须是字段清单里列出的 key（通常是英文，如 image/title/description/link/buttonText），绝对不能用中文 label（图片/标题/描述/链接）当键——用了中文键的值全部不会被表单识别，列表会显示为空行。例：itemFields 的 key 为 [image,title,description,link,buttonText] 时，一行 = {"image":"","title":"Free Energy Metabolism Guide","description":"Complete workflows…","link":"https://…","buttonText":"Download"}。若字段清单里某子键标注了 (repeater)（如 description(repeater)[value]），该子键的值是对象数组 [{"value":"段落"}] 而不是字符串；行内子键是否还有更深层结构，一律以字段清单的嵌套标注为准。',
        '④ 链接对号入座（三种形态都要识别）：单元格 link=该格超链接地址；value 里 http(s) 开头的纯 URL 文本；以及「说明文字+URL」混合格（如 "banner 加链接：https://…"、"左侧图片和 Download 按钮加链接：https://…"）——说明文字指明了链接的归属（哪个片段的哪个控件/按钮），要填的值只是其中的 URL，说明文字本身不要填进任何控件。把拆出的 URL 对应到 url 类字段或 repeater 行内的链接子字段（如「查看原文/报名/Download/Learn More」按钮的跳转地址）；同一 URL 被多个控件共用（如"左侧图片和 Download 按钮加链接"）时逐个字段都填上；不要把链接当普通文案填，也不要张冠李戴到别的行。',
        '⑤ 切图对号入座：切图清单（name=切图文件名，url=上传后地址）来自效果图切分。把每张切图与效果图对比，填到对应片段的 image/image-list 字段或 repeater 行内图片子字段，值必须用清单里的 url 原文；image-list 按效果图顺序组数组。清单里没有的切图（未上传或上传失败），对应图片字段一律留空字符串——绝不能按文件名、效果图猜测或仿造其它 URL 的模式编造图片地址（编造的地址在服务器上不存在，无法预览）。',
        '⑥ 值与来源标注：值取 Excel 原文（source 填 Excel 坐标如 "Excel B3"，超链接格填 "Excel C4链接"）；Excel 缺失的字段才从效果图 OCR 识别文字内容（source 填 "效果图识别"）；切图回填的 source 填 "切图 文件名"；两者都没有则留空字符串。效果图中看不清或不带精确数值的字段（如百分比、像素、间距类），一律留空字符串——不许猜测编造数值。',
        '⑦ 颜色字段（type=color，含 repeater 行内 color 子键）：文字色/底色/词云颜色以「效果图对应位置的实际字色/色块」为准——Excel 单元格若带 styles 线索（如 粗体+色#FF0000「300+」）则与效果图互为佐证，两者一致时直接采用；效果图清晰可辨但 Excel 无颜色信息时，从效果图识别填 HEX（如 #CF131F）或 rgb()；效果图与 Excel 都看不出颜色才留空。词云类字段每个词的颜色必须与效果图里该词的实际字色一一对应，绝不能整列填同一个颜色或按词名猜测。颜色值只用 HEX/rgb()/hsl()，不要写「红色」这类中文色名。',
        '⑧ 局部文字样式还原（不限控件类型：input/textarea/richtext 里都可能带 HTML 标签，取决于该字段在模板里是否渲染 HTML）：效果图里局部加粗、变色、上下标的文字，回填值必须用 HTML 标签包裹还原——加粗用 <strong>文字</strong>（或 <b>）、斜体用 <em>/<i>、上标用 <sup>文字</sup>（如 &reg;→<sup>®</sup>、&trade;→<sup>™</sup>、序数 1<sup>st</sup>）、下标用 <sub>文字</sub>、局部改色用 <span style="color: #CF131F">文字</span>；Excel 单元格 styles 线索里标了粗体/颜色的片段同样要还原。一段话里多处样式各自包裹，未加样式的正文保持纯文本；本条只管「样式怎么还原」，文案内容仍以 Excel 原文为主。只允许 strong/b/em/i/sup/sub/span/p/br/u/s 等标签与 color/font-size/font-weight 等内联样式，禁止 <script>/<img>/<a> 及事件属性。',
        styleRuleHint,
        `字段清单（target=template 是模板字段，其余为对应片段的字段；repeater/table 按 itemFields/columns 组对象）：${fieldSpec}`,
        headers.length ? `Excel 首行表头：${JSON.stringify(headers)}` : 'Excel 无表头（素材清单形态，见上文说明）',
        `Excel 单元格（按行组织，row 为 1 基行号，link=超链接地址，styles=该格富文本里的局部样式线索如「粗体+色#FF0000:'300+'」用于⑦⑧还原样式）：${JSON.stringify(groupExcelRows(cellList))}`,
        cutItems.length ? `切图清单（name=文件名，url=图片地址）：${JSON.stringify(cutItems)}` : '（本次没有已上传切图，图片字段留空）',
        '复合字段（type=repeater/table/image-list/checkbox/select-multi）的 value 必须输出 JSON 数组，其余字段输出字符串。',
        '只输出 JSON 数组，元素形如 {"target":"template 或 片段path","key":"...","value":"...","source":"..."}，必须覆盖上面列出的全部 target×key（无内容的字段 value 给空字符串）。',
      ].join('\n')
      const images = effectImages.value.filter((i) => i.url).slice(0, 3)
      const userContent: string | LlmContentPart[] = images.length
        ? [{ type: 'text', text: prompt }, ...images.map((i) => ({ type: 'image_url' as const, image_url: { url: i.url } }))]
        : prompt
      const res = await llmApi().chat(
        providers.value.find((p) => p._id === providerId.value),
        [{ role: 'user', content: userContent }],
        { model: model.value },
      )
      const raw = res.content.replace(/^```(?:json)?|```$/g, '').trim()
      // 原始响应落控制台（排查回填质量问题用：JSON 解析失败/target 张冠李戴可直接看模型说了什么）
      console.warn('[edm-import] 字段映射 LLM 原始响应：', raw.slice(0, 2000))
      const arr = JSON.parse(raw) as { target?: string; key?: string; value?: unknown; source?: string }[]
      if (Array.isArray(arr) && arr.length) {
        // 只接受「已声明 target + 该 target 声明的 key」，防 LLM 自造；
        // 值经 coerceFieldValueFor 按字段类型清洗（repeater/table 行必须为对象，非对象行丢弃；标量拒收对象）
        // ——杜绝 [object Object] / `function link() { [native code] }` 类形状污染落库（2026-12-04 用户反馈实锤）
        let filled = 0
        const allowedUrls = new Set(cutUpload.value?.urls ?? [])
        // AI 本次实际写过的（target,key），供切图 URL 硬校验只清洗 AI 产出值（手改/Excel 初值不误伤）
        const aiFilledKeys = new Map<string, string[]>()
        for (const g of mappingGroups.value) {
          const allowed = new Set(g.fields.filter((f) => f.type !== 'section').map((f) => f.key))
          for (const m of arr) {
            if (m.target !== g.key || !m.key || !allowed.has(m.key)) continue
            const f = g.fields.find((x) => x.key === m.key)!
            const v = coerceFieldValueFor(f, m.value)
            const empty = v == null || v === '' || (Array.isArray(v) && v.length === 0)
            if (!empty && (!g.sources[m.key] || m.source?.startsWith('Excel'))) {
              g.data[m.key] = v
              g.sources[m.key] = String(m.source ?? 'AI')
              filled++
              const ks = aiFilledKeys.get(g.key) ?? []
              ks.push(m.key)
              aiFilledKeys.set(g.key, ks)
            }
          }
        }
        // 切图 URL 硬校验（2026-12-04 用户反馈实锤）：切图清单缺失某图时模型会按其它 URL 模式 +
        // 文件名编造地址（如剥掉 -hash8 的原名 URL），落库后对象不存在无法预览。AI 填过的图片类
        // 字段值凡不在已上传切图清单中一律清空，宁缺毋滥（清空后走 validateGroups 必填拦截）。
        let strippedUrls = 0
        for (const g of mappingGroups.value) {
          const keys = aiFilledKeys.get(g.key)
          if (!keys?.length || !allowedUrls.size) continue
          for (const k of keys) {
            const f = g.fields.find((x) => x.key === k)
            if (!f) continue
            const r = stripUnknownImageUrls(f, g.data[k], allowedUrls)
            if (r.stripped) {
              g.data[k] = r.value
              strippedUrls += r.stripped
            }
          }
        }
        if (strippedUrls) {
          ElMessage.warning(`已清除 ${strippedUrls} 个不在已上传切图清单中的图片地址（对应切图可能未上传成功），请重新上传切图后解析回填或手工补图`)
        }
        ElMessage.success(`AI 已填充 ${filled} 个字段（Excel 为主、效果图识别为辅），请逐组确认`)
      }
    } catch (err) {
      // 失败原因透出（与 AI 推导同口径）：额度用完/网络/密钥/返回非 JSON 一看便知，原始错误落控制台
      console.warn('[edm-import] AI 字段映射失败：', err)
      ElMessage.warning(`AI 映射失败（${(err as Error).message || '未知错误'}），已保留 Excel 同名匹配结果，请人工校对`)
    }
  }

  /** 生成前前端校验（校验双层铁律）：逐组 validateModel，失败不发 IPC；返回「组名：错误」清单 */
  function validateGroups(): string[] {
    const out: string[] = []
    for (const g of mappingGroups.value) {
      for (const msg of Object.values(validateModel(g.fields, g.data))) out.push(`${g.label}：${msg}`)
    }
    return out
  }

  return {
    // 输入
    excelPath, excelBook, effectImages, cutDir, cutFiles, uploadTarget,
    providerId, model, providers, extraModels, sheetNames, activeSheet, cells,
    // 目录与推荐
    catalog, selectedBrand, recommend, brandTouched,
    selectedTemplate, selectedFragments, mappingGroups, skeletons,
    setFragmentSelection,
    // 第三步插槽块装配（plans/15 v7 P3）
    slotDefs, placements, onPlacementsChange, fragmentBoardOptions,
    // 切图上传
    cutUpload, uploadingCuts, uploadCuts,
    // 推导（含重新推导局部模式）
    refining, derive, rederive, deriveFragments, rederiveFragmentsOnly,
    // 动作
    loadProviders, loadModelsFor, pickExcel, pickEffects, pickCutDir, loadCatalog, refreshRecommend, buildMapping, validateGroups,
    // 异步耗时 loading（2026-12-04 用户要求：所有耗时操作可见、防误操作重复点击）
    excelLoading, effectsLoading, cutScanLoading, mappingLoading,
  }
}
