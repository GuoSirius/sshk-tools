/**
 * plans/15 §二~§六：EDM 文件导入向导状态机（五项输入 → 推荐 → 字段映射 → 生成）。
 * 纯 UI 状态与编排，所有读盘/解析走 main action，所有上传走 B 类统一 library。
 */
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { api, llmApi, type LlmProviderLite, type LlmContentPart } from '../tool-api'
import { host } from '../host'
import type { ExcelBook, ExcelCell } from '../../core/import-excel'
import type { EdmCatalog, CatalogVersion, CatalogBrand, CatalogFamily } from '../../core/catalog-union'
import { recommendFromCatalog, type RecommendResult } from '../../core/import-recommend'
import { buildContactSheet } from './sample-sheet'
import type { PlacementItem, SlotDef } from '../compose-types'
import type { SkeletonSuggestion } from '../../core/import-skeleton'

/** 效果图（仅本地预览留档，不参与上传）。url=dataURL 预览——localres:// 白名单不含任意本地路径，直读必加载失败 */
export interface WizardImage { path: string; name: string; url: string }

/** meta.yaml fields 原始声明（select/checkbox 的 options、repeater 的 itemFields 等按需透传） */
export interface RawField {
  key?: string
  label?: string
  type?: string
  required?: boolean
  placeholder?: unknown
  default?: unknown
  options?: unknown
  itemFields?: unknown
  minRows?: unknown
  maxRows?: unknown
}

export interface MappingField {
  key: string
  label: string
  type: string
  /** 用户确认后的值（可来自 Excel 单元格 / 效果图 OCR / 手填）；复合类型（repeater/多选/图片列表）存 JSON 字符串 */
  value: string
  /** 值来源描述：Excel A1 坐标 / 效果图识别 / 手工 */
  source: string
  required?: boolean
  placeholder?: string
  options?: { label: string; value: string }[]
  itemFields?: { key: string; label: string; type?: string }[]
  minRows?: number
  maxRows?: number
}

/** 复合类型字段落库口径：JSON 字符串还原为数组，模板渲染（njk 循环）才能吃到结构化数据 */
export function fieldValueToData(m: MappingField): unknown {
  if (m.type === 'repeater' || m.type === 'image-list' || m.type === 'checkbox' || m.type === 'select-multi') {
    try {
      const v = JSON.parse(m.value) as unknown
      return Array.isArray(v) ? v : v ? [v] : []
    } catch {
      return m.value ? [m.value] : []
    }
  }
  return m.value
}

/** 字段映射分组（2026-12-03 用户定版）：模板一组 + 每个选中片段各一组，第三步逐组确认 */
export interface MappingGroup {
  /** 'template' 或片段版本 path（family/version dir） */
  key: string
  /** 展示名：「模板字段」/「片段 banner/default」 */
  label: string
  fields: MappingField[]
}

/** 切图上传结果（plans/15 §1.4 #6：成功/跳过/失败汇总，不中断整体导入） */
export interface CutUploadSummary {
  ok: number
  skipped: number
  failed: number
  /** 上传成功的 URL（按内存 hash 名去重，供后续图片字段分配） */
  urls: string[]
}

/** 注入的上传函数：本地绝对路径 + 展示名 → 远端 URL（页面用 targetLibrary 适配） */
export type CutUploader = (absPath: string, name: string) => Promise<string>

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
    if (!file) return
    excelPath.value = file
    excelBook.value = await api<ExcelBook>('import:readExcel', { file })
    activeSheet.value = excelBook.value.sheets[0]?.name ?? ''
  }

  async function pickEffects(): Promise<void> {
    const paths = await host.os.pickFile({ filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }], multi: true }) as string[]
    if (!paths.length) return
    // 预览用 dataURL：localres:// 白名单只放行上传目录/媒体临时目录，任意本地路径必然加载失败
    const items: WizardImage[] = []
    for (const p of paths) {
      let url = ''
      try { url = await host.os.readDataUri(p) as string } catch { /* 读取失败留空 → 缩略图占位 */ }
      items.push({ path: p, name: p.split(/[\\/]/).pop() ?? p, url })
    }
    effectImages.value = items
  }

  async function pickCutDir(): Promise<void> {
    const paths = await host.fs.pickUpload({ type: 'dir' }) as string[]
    if (!paths[0]) return
    cutDir.value = paths[0]
    const res = await api<{ root: string; files: string[]; truncated: boolean }>('import:scanCutDir', { dir: paths[0] })
    cutFiles.value = res.files
    if (res.truncated) ElMessage.warning('切图数量超过 2000，已截断；请缩小目录范围')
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
      return { key: t.key, label: t.label, fields: groupFieldsFor(t) }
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

  interface AiChoice { brand?: string; fragments?: string[]; missing?: string[] }

  /** 把 LLM 选择应用回向导（只接受 catalog 里真实存在的 id，防编造）；失败返回 false 保留本地结果。
   * v7 口径：AI 只出品牌 + 片段；模板保持当前选择（同品牌）或回落品牌内第一个模板。 */
  function applyAiChoice(choice: AiChoice): boolean {
    const cat = catalog.value
    if (!cat) return false
    const brand = cat.brands.find((b) => b.code === choice.brand)
    if (!brand) return false
    const find = (kind: 'templates' | 'fragments', id: string) => {
      const [fc, vd] = id.split('/')
      const fam = brand[kind].find((f) => f.code === fc)
      const ver = fam?.versions.find((v) => v.dir === vd)
      return fam && ver ? { brand, family: fam, version: ver } : null
    }
    brandTouched.value = true // AI 选定的品牌不随后续推导漂移（等同手动选择）
    selectedBrand.value = brand.code
    recommend.value = runRecommend(brand.code) // 卡片列表与 AI 品牌对齐（不走 autoSelect，防覆盖 AI 片段选择）
    // 模板：AI 不参与选择（空壳无参考意义）——同品牌保持现状，跨品牌回落品牌内第一个模板
    const tpl = selectedTemplate.value?.brand === brand
      ? selectedTemplate.value
      : brand.templates.flatMap((f) => f.versions.map((v) => ({ brand, family: f, version: v })))[0]
    if (tpl) setTemplateSilent(tpl)
    selectedFragments.value = (choice.fragments ?? [])
      .map((id) => find('fragments', id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
    return true
  }

  /** AI 视觉选片（plans/15 v7 §9.4：效果图是品牌/片段选择的唯一权威；sample.webp 是片段的视觉真相源）：
   * ① 拉所选品牌全部片段版本的 sample.webp（content:sampleShots 双查，无图版本剔除——宁缺毋滥不猜）；
   * ② canvas 拼成带红字序号的 contact sheet（拍板 D3）；
   * ③ 一次 LLM 调用：效果图（多张）+ 拼图 → 品牌 + 按组装顺序的片段序号；
   * ④ applyAiChoice 落地（只接受候选内 id，防编造）；失败静默保留本地结果。 */
  async function aiRefine(): Promise<boolean> {
    if (!providerId.value || !model.value || !catalog.value) return false
    refining.value = true
    try {
      // 候选只给「当前品牌」（候选面越小识别越准）
      const brand = selectedTemplate.value?.brand ?? catalog.value.brands.find((b) => b.code === selectedBrand.value)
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
        return false
      }
      const shots = (await api<{ id: string; dataUrl: string | null }[]>('content:sampleShots', {
        selectors: fragItems.map((f) => ({ id: f.id, source: f.source, selector: f.selector })),
      })).filter((s): s is { id: string; dataUrl: string } => Boolean(s.dataUrl))
      if (!shots.length) {
        ElMessage.warning('品牌内还没有任何片段示例截图——请先到内容管理右键版本「生成示例截图」，再重新推导')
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
        '你是 EDM 邮件组装助手。前 1~N 张附图是目标邮件的效果图，最后一张附图是「候选片段示例拼图」（每格左上角红字为序号）。',
        `拼图序号与候选片段的对应关系：${JSON.stringify(sheetNo)}；候选的结构信息（slot=插槽归属，order=同插槽排序）：${JSON.stringify(candMeta)}`,
        '任务：看效果图认出品牌（logo/文案），并从拼图中找出效果图里出现的每个区块对应的片段，按组装顺序（页头→正文→页尾）输出。',
        '认不出的区块宁缺毋滥放进 missing（输出区块描述），绝不猜一个相近片段凑数；只能从候选 id 中选择，不得编造。',
        `效果图文件名与 Excel 文案辅助线索：${JSON.stringify({
          excel: [...(excelBook.value?.sheets.find((s) => s.name === activeSheet.value)?.headers ?? []), ...cells.value.slice(0, 20).map((c) => c.value)],
          effectImageNames: effectImages.value.map((i) => i.name),
        })}`,
        '只输出 JSON：{"brand":"品牌code","fragments":["片段id", ...按组装顺序],"missing":["..."]}',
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
      const choice = JSON.parse(raw) as AiChoice
      const ok = applyAiChoice(choice)
      if (ok) {
        // AI 漏选头尾时本地按顶层 slot 兜底补齐（结构事实补齐，非语义猜测）
        ensureHeaderFooter()
        sortFragmentsBySlot()
        const missing = Array.isArray(choice.missing) ? choice.missing.filter(Boolean) : []
        if (missing.length) ElMessage.warning(`效果图中有 ${missing.length} 个区块未匹配到片段（宁缺毋滥未猜）：${missing.join('、')}；请手动勾选`)
      }
      return ok
    } catch {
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

  /** 推导总入口（进第二步 / 「重新推导」按钮）：本地只带出模板；已配模型时 AI 看效果图推导品牌与片段 */
  async function derive(): Promise<void> {
    rederiveLocal()
    if (!catalog.value) return
    if (providerId.value && model.value) {
      const ok = await aiRefine()
      if (ok) ElMessage.success('AI 已按效果图推导品牌与片段（认不出的块留空待人工勾选），请在下方核对与修正')
      else ElMessage.info('AI 推导不可用，已带出模板；片段请在卡片或「全部片段」中手动勾选')
    }
  }

  /**
   * 批量上传切图到目标源（plans/15 §2.3）：只上传切图，Excel/效果图留本地。
   * 单张失败 catch 后继续；重复跳过由 B 类 host-library 指纹去重拦截（uploader 抛特定标记时计 skipped）。
   * 汇总成功/跳过/失败，不中断整体导入。
   */
  async function uploadCuts(uploader: CutUploader): Promise<CutUploadSummary> {
    const tgt = uploadTarget.value
    if (!tgt) throw new Error('请先选择切图上传目标')
    const summary: CutUploadSummary = { ok: 0, skipped: 0, failed: 0, urls: [] }
    uploadingCuts.value = true
    try {
      for (const rel of cutFiles.value) {
        const abs = joinCutPath(cutDir.value, rel)
        const name = rel.split(/[\\/]/).pop() ?? rel
        try {
          const url = await uploader(abs, name)
          summary.urls.push(url)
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
   * 字段带完整声明（type/options/itemFields/default…），第三步按类型渲染对应控件而非全是文本框。 */
  function collectTargets(): { key: string; label: string; fields: RawField[] }[] {
    const tpl = selectedTemplate.value
    if (!tpl) return []
    const targets: { key: string; label: string; fields: RawField[] }[] = [
      {
        key: 'template',
        label: '模板字段',
        fields: (tpl.version.meta['fields'] as RawField[] | undefined) ?? [],
      },
      ...selectedFragments.value.map((f) => ({
        key: f.version.path,
        label: `片段 ${f.family.code}/${f.version.dir}`,
        fields: (f.version.meta['fields'] as RawField[] | undefined) ?? [],
      })),
    ]
    return targets.filter((t) => t.fields.some((f) => f.key))
  }

  /** 字段值兜底：label/同名在 Excel 首行匹配，命中即带 A1 坐标；声明了 default 的先落默认值（按表单设计回显） */
  function localMatch(fields: RawField[], cellList: ExcelCell[]): MappingField[] {
    return fields.filter((f) => f.key).map((f) => {
      const hit = cellList.find((c) => c.row === 0 && (c.value === f.label || c.value === f.key))
      const hasDefault = f.default != null && String(f.default) !== ''
      return {
        key: f.key!, label: f.label ?? f.key!, type: f.type ?? 'input',
        value: hit?.value ?? (hasDefault ? String(f.default) : ''),
        source: hit ? `Excel ${hit.ref}` : hasDefault ? '字段默认值' : '待填',
        required: Boolean(f.required),
        placeholder: typeof f.placeholder === 'string' ? f.placeholder : undefined,
        options: Array.isArray(f.options)
          ? (f.options as { label?: unknown; value?: unknown }[]).map((o) => ({
              label: String(o.label ?? o.value ?? ''), value: String(o.value ?? o.label ?? ''),
            }))
          : undefined,
        itemFields: Array.isArray(f.itemFields)
          ? (f.itemFields as RawField[]).filter((s) => s.key).map((s) => ({ key: s.key!, label: s.label ?? s.key!, type: s.type ?? 'input' }))
          : undefined,
        minRows: typeof f.minRows === 'number' ? f.minRows : undefined,
        maxRows: typeof f.maxRows === 'number' ? f.maxRows : undefined,
      }
    })
  }

  /**
   * 页头/页尾字段直填（plans/15 v7 §9.6 回填口径定稿）：
   * 固定内容几乎不变，直接带版本 sample.yaml（CatalogVersion.sample）→ 字段默认值 → 空；
   * 不走 Excel 匹配、不被 AI 覆盖。复合类型（repeater/image-list）样例值存 JSON 数组。
   */
  function fillFromSample(fields: RawField[], sample: Record<string, unknown>): MappingField[] {
    return fields.filter((f) => f.key).map((f) => {
      const v = sample[f.key!]
      const filled = v != null && v !== '' && !(Array.isArray(v) && v.length === 0)
      const hasDefault = f.default != null && String(f.default) !== ''
      return {
        key: f.key!, label: f.label ?? f.key!, type: f.type ?? 'input',
        value: filled ? (Array.isArray(v) ? JSON.stringify(v) : String(v)) : (hasDefault ? String(f.default) : ''),
        source: filled ? '示例数据' : hasDefault ? '字段默认值' : '待填',
        required: Boolean(f.required),
        placeholder: typeof f.placeholder === 'string' ? f.placeholder : undefined,
        options: Array.isArray(f.options)
          ? (f.options as { label?: unknown; value?: unknown }[]).map((o) => ({
              label: String(o.label ?? o.value ?? ''), value: String(o.value ?? o.label ?? ''),
            }))
          : undefined,
        itemFields: Array.isArray(f.itemFields)
          ? (f.itemFields as RawField[]).filter((s) => s.key).map((s) => ({ key: s.key!, label: s.label ?? s.key!, type: s.type ?? 'input' }))
          : undefined,
        minRows: typeof f.minRows === 'number' ? f.minRows : undefined,
        maxRows: typeof f.maxRows === 'number' ? f.maxRows : undefined,
      }
    })
  }

  /** 分组建字段初值（统一口径）：模板/正文片段走 Excel 同名匹配；页头/页尾片段 sample.yaml 直填 */
  function groupFieldsFor(t: { key: string; label: string; fields: RawField[] }): MappingField[] {
    if (t.key !== 'template') {
      const frag = selectedFragments.value.find((f) => f.version.path === t.key)
      if (frag && slotOf(frag.version) !== 'body') {
        return fillFromSample(t.fields, (frag.version.sample ?? {}) as Record<string, unknown>)
      }
    }
    return localMatch(t.fields, cells.value)
  }

  /**
   * 生成字段映射（plans/15 v7 §9.6 权威口径）：
   * 效果图管结构对应（LLM 决定字段与数据的对应关系）；Excel 管文案内容（值取 Excel 原文）；
   * 页头/页尾片段 sample.yaml 直填（固定内容，不走 Excel、不被 AI 覆盖）；Excel 缺失才 OCR 效果图补齐。
   */
  async function buildMapping(): Promise<void> {
    const targets = collectTargets()
    if (!targets.length) { ElMessage.warning('请先选择模板版本'); return }
    // 第三步插槽块装配态（uid=版本 path，与 mappingGroups key 对齐）
    buildPlacements()
    const headers = excelBook.value?.sheets.find((s) => s.name === activeSheet.value)?.headers ?? []
    const cellList = cells.value

    // 第一层（即时）：按组建初值（页头/页尾 sample 直填，其余 Excel 同名兜底）
    const groups: MappingGroup[] = targets.map((t) => ({
      key: t.key, label: t.label,
      fields: groupFieldsFor(t),
    }))
    mappingGroups.value = groups

    // 第二层 LLM 只覆盖「模板 + body 片段」：页头/页尾固定文案不让 AI 碰（防乱改 + 省 token）
    const llmGroups = groups.filter((g) => {
      if (g.key === 'template') return true
      const frag = selectedFragments.value.find((f) => f.version.path === g.key)
      return !frag || slotOf(frag.version) === 'body'
    })
    if (!providerId.value || !model.value) return
    // 第二层：LLM（多模态）——Excel 为主、效果图 OCR 为辅，覆盖 llmGroups 全部 target×字段
    try {
      const fieldSpec = JSON.stringify(
        llmGroups.map((g) => ({
          target: g.key,
          label: g.label,
          fields: g.fields.map((f) => ({ key: f.key, label: f.label, type: f.type })),
        })),
      )
      const prompt = [
        '你是 EDM 邮件内容填充助手。附图是目标邮件的效果图。任务：为「模板 + 每个正文片段」的全部字段填值。',
        '对应关系以效果图为准：看效果图判断每个字段应取哪条 Excel 文案（对号入座）；值本身取 Excel 原文（含坐标），Excel 缺失的字段才从效果图中识别对应文字/图片说明填充；两者都没有则留空字符串。',
        '每个字段的 source 标注来源：Excel 坐标（如 "Excel B3"）/「效果图识别」/空。',
        `字段清单（target=template 是模板字段，其余为对应片段的字段）：${fieldSpec}`,
        `Excel 首行表头：${JSON.stringify(headers)}`,
        `Excel 单元格（前 100 个）：${JSON.stringify(cellList.slice(0, 100).map((c) => ({ ref: c.ref, value: c.value })))}`,
        '复合字段（type=repeater/image-list/checkbox/select-multi）的 value 必须输出 JSON 数组（repeater 按其 itemFields 的 key 组对象数组），其余输出字符串。',
        '只输出 JSON 数组，元素形如 {"target":"template 或 片段path","key":"...","value":"...","source":"..."}，必须覆盖上面列出的全部 target×key。',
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
      const arr = JSON.parse(res.content.replace(/^```(?:json)?|```$/g, '').trim()) as { target?: string; key?: string; value?: unknown; source?: string }[]
      if (Array.isArray(arr) && arr.length) {
        // 只接受「已声明 target + 该 target 声明的 key」，防 LLM 自造
        let filled = 0
        for (const g of mappingGroups.value) {
          const allowed = new Set(g.fields.map((f) => f.key))
          for (const m of arr) {
            if (m.target !== g.key || !m.key || !allowed.has(m.key)) continue
            const f = g.fields.find((x) => x.key === m.key)!
            const v = String(m.value ?? '')
            if (v && (f.source === '待填' || m.source?.startsWith('Excel'))) {
              f.value = v
              f.source = String(m.source ?? 'AI')
              filled++
            }
          }
        }
        ElMessage.success(`AI 已填充 ${filled} 个字段（Excel 为主、效果图识别为辅），请逐组确认`)
      }
    } catch {
      ElMessage.warning('AI 映射失败，已保留 Excel 同名匹配结果，请人工校对')
    }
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
    // 推导（含 AI 升级）
    refining, derive,
    // 动作
    loadProviders, loadModelsFor, pickExcel, pickEffects, pickCutDir, loadCatalog, refreshRecommend, buildMapping,
  }
}
