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
    // 已选模板的预期组成（ai.blocks）：片段推导的主信号（修正模板 → 片段跟随重推）
    const tplAi = (selectedTemplate.value?.version.meta['ai'] ?? {}) as { blocks?: unknown }
    const templateBlocks = Array.isArray(tplAi.blocks) ? tplAi.blocks.map(String) : []
    return recommendFromCatalog(catalog.value!, {
      brandCode,
      // 线索 = 效果图文件名全量（中文文件名如「文献解读…」是重要语义来源，勿按英文关键词 filter 丢弃）
      blocks: effectImages.value.map((i) => i.name),
      // 表头 + 前 20 个单元格文本：推荐打分为 tag 子串反向命中，自由文本进池即可，无需分词
      keywords: [...(sheet?.headers ?? []), ...cells.value.slice(0, 20).map((c) => c.value)],
      templateBlocks,
    })
  }

  /** 版本级 ai 段（slot/blocks/keywords 读取的小工具） */
  function aiOfVersion(v: CatalogVersion): { slot?: string; blocks: string[]; keywords: string[] } {
    const ai = (v.meta['ai'] ?? {}) as { slot?: unknown; blocks?: unknown; keywords?: unknown }
    return {
      slot: typeof ai.slot === 'string' ? ai.slot : undefined,
      blocks: Array.isArray(ai.blocks) ? ai.blocks.map(String) : [],
      keywords: Array.isArray(ai.keywords) ? ai.keywords.map(String) : [],
    }
  }

  /** 版本 orderHint（同 slot 排序：header → 正文 → footer） */
  function orderOf(v: CatalogVersion): number {
    const ai = v.meta['ai'] as { orderHint?: unknown } | undefined
    return typeof ai?.orderHint === 'number' ? ai.orderHint : 50
  }

  /** 泛化 block 标签：模板 ai.blocks 里的这类词不指向具体片段，块匹配时跳过 */
  const GENERIC_BLOCKS = new Set(['standard', 'layout', 'all', 'body'])

  /** 片段语义标签（块匹配用）：族 code + ai.blocks + ai.keywords + slot */
  function fragTags(it: { family: CatalogFamily; version: CatalogVersion }): string[] {
    const ai = aiOfVersion(it.version)
    return [it.family.code, ...ai.blocks, ...ai.keywords, ai.slot ?? '']
      .map((s) => s.toLowerCase())
      .filter(Boolean)
  }

  /** 按预期组成块在品牌内找片段（族code/ai.blocks/keywords/slot 含该块，orderHint 小者优先，已选的不重复） */
  function pickFragmentByBlock(
    brand: CatalogBrand,
    block: string,
    chosen: { version: CatalogVersion }[],
  ): { brand: CatalogBrand; family: CatalogFamily; version: CatalogVersion } | null {
    const b = block.toLowerCase()
    const cand = brand.fragments
      .flatMap((fam) => fam.versions.map((v) => ({ brand, family: fam, version: v })))
      .filter((it) => !chosen.some((c) => c.version.path === it.version.path) && fragTags(it).includes(b))
      .sort((x, y) => orderOf(x.version) - orderOf(y.version))
    return cand[0] ?? null
  }

  /** 片段排序：页头最前、页尾最后，中间按 orderHint（生成 bindings 的顺序也用它） */
  function sortFragmentsBySlot(): void {
    const weight = (f: { version: CatalogVersion }): number => {
      const s = aiOfVersion(f.version).slot
      if (s === 'header') return -1000 + orderOf(f.version)
      if (s === 'footer') return 1000 + orderOf(f.version)
      return orderOf(f.version)
    }
    selectedFragments.value.sort((a, b) => weight(a) - weight(b))
  }

  /** 推导结果自动选中（2026-12-03 定版交互）：
   * 模板 = 推荐 Top1；片段 = 按「模板预期组成（ai.blocks）」逐块匹配品牌内片段——
   * 旧口径「推荐候选全量选中」会把品牌下所有片段都带进第三步（用户实锤纠正）；
   * blocks 全是泛标签/未配 ai 时回退语义命中 Top3，页头（slot=header）/页尾（slot=footer）恒补齐。 */
  function autoSelect(res: RecommendResult): void {
    const cur = selectedTemplate.value
    const ok = cur && res.templates.some((h) => h.item.version.path === cur.version.path)
    if (!ok && res.templates.length) setTemplateSilent(res.templates[0]!.item)
    selectedFragments.value = []
    const tpl = selectedTemplate.value
    const brand = tpl?.brand
    const frags: NonNullable<typeof selectedTemplate.value>[] = []
    if (brand && tpl) {
      const blocks = aiOfVersion(tpl.version).blocks
        .map((b) => b.toLowerCase())
        .filter((b) => !GENERIC_BLOCKS.has(b))
      for (const blk of blocks) {
        const hit = pickFragmentByBlock(brand, blk, frags)
        if (hit) frags.push(hit)
      }
    }
    if (!frags.length) {
      frags.push(...res.fragments.filter((h) => h.score > 0).slice(0, 3).map((h) => h.item))
    }
    selectedFragments.value = frags
    ensureHeaderFooter()
    sortFragmentsBySlot()
  }

  /** 所选品牌（选中模板优先）的全部片段版本：「全部片段」手动增删的数据源（推荐漏了的也能勾进来） */
  const allBrandFragmentItems = computed(() => {
    const b = selectedTemplate.value?.brand ?? catalog.value?.brands.find((x) => x.code === selectedBrand.value)
    if (!b) return []
    return b.fragments.flatMap((fam) => fam.versions.map((v) => ({ brand: b, family: fam, version: v })))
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

  // ── 模板联动重推（用户定版：修正模板 → 片段跟随重推并选中）──
  // 程序性设置（autoSelect/AI 应用）不触发重推，只有用户点卡片换模板才触发；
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

  function rederiveLocal(): void {
    brandTouched.value = false
    selectedTemplate.value = null
    selectedFragments.value = []
    refreshRecommend(true)
  }

  // ── AI 推导（2026-12-03 用户拍板：模板/片段选择以效果图为主、Excel 为辅；尽量用模型）──
  const refining = ref(false)

  interface AiChoice { brand?: string; template?: string; fragments?: string[] }

  /** 把 LLM 选择应用回向导（只接受 catalog 里真实存在的 id，防编造）；失败返回 false 保留本地结果 */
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
    const tpl = choice.template ? find('templates', choice.template) : null
    if (!tpl) return false
    brandTouched.value = true // AI 选定的品牌不随后续推导漂移（等同手动选择）
    selectedBrand.value = brand.code
    recommend.value = runRecommend(brand.code) // 卡片列表与 AI 品牌对齐（不走 autoSelect，防覆盖 AI 片段选择）
    setTemplateSilent(tpl)
    selectedFragments.value = (choice.fragments ?? [])
      .map((id) => find('fragments', id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
    return true
  }

  /** AI 推导（2026-12-03 用户拍板口径：模板/片段选择以效果图为主、Excel 为辅）：
   * 效果图以 image_url 多模态直喂模型看版式区块；候选资产含 ai 语义段；
   * 只接受候选内 id（防编造）；失败静默保留本地结果。 */
  async function aiRefine(): Promise<boolean> {
    if (!providerId.value || !model.value || !catalog.value) return false
    refining.value = true
    try {
      // 候选只给「当前品牌」（2026-12-03 用户反馈：候选面越小识别越准）；模板预期组成（ai.blocks）作为硬约束喂给模型
      const brand = selectedTemplate.value?.brand ?? catalog.value.brands.find((b) => b.code === selectedBrand.value)
      const aiSeg = (v: CatalogVersion): Record<string, unknown> => (v.meta['ai'] ?? {}) as Record<string, unknown>
      const cand = brand
        ? [{
            brand: brand.code,
            templates: brand.templates.flatMap((f) => f.versions.map((v) => ({ id: `${f.code}/${v.dir}`, ai: aiSeg(v) }))),
            fragments: brand.fragments.flatMap((f) => f.versions.map((v) => ({ id: `${f.code}/${v.dir}`, ai: aiSeg(v) }))),
          }]
        : catalog.value.brands.map((b) => ({
            brand: b.code,
            templates: b.templates.flatMap((f) => f.versions.map((v) => ({ id: `${f.code}/${v.dir}`, ai: aiSeg(v) }))),
            fragments: b.fragments.flatMap((f) => f.versions.map((v) => ({ id: `${f.code}/${v.dir}`, ai: aiSeg(v) }))),
          }))
      const expectedBlocks = selectedTemplate.value ? aiOfVersion(selectedTemplate.value.version).blocks : []
      const sheet = excelBook.value?.sheets.find((s) => s.name === activeSheet.value)
      const hints = {
        excel: [...(sheet?.headers ?? []), ...cells.value.slice(0, 20).map((c) => c.value)],
        effectImageNames: effectImages.value.map((i) => i.name),
      }
      const text = [
        '你是 EDM 邮件组装助手。附图是目标邮件的效果图（可能多张）。请看图分析版式与区块，推导：品牌、模板版本、以及按组装顺序（页头→正文→页尾）排列的片段版本。',
        '推导口径：模板与片段的选择以效果图版式为主信号，Excel 文本为辅。',
        expectedBlocks.length
          ? `已选模板的预期组成（ai.blocks）=${JSON.stringify(expectedBlocks)}：fragments 必须逐块覆盖，输出顺序与 blocks 一致、数量一致；每个块从候选片段中挑 ai.blocks/keywords/slot 最匹配的版本。`
          : '片段按效果图版式选择：页头（slot=header）、正文各内容块、页尾（slot=footer）一个都不能少。',
        '看图时逐段核对：效果图里每个视觉区块（顶部 logo/导航、通栏图、正文栏目、底部落款）都要有对应片段，宁多勿漏。',
        '只能从候选 id（格式「族code/版本dir」）中选择，不得编造；候选里没有的区块在 fragments 输出「MISSING:<块描述>」占位。',
        `候选资产：${JSON.stringify(cand)}`,
        `辅助线索（Excel/文件名）：${JSON.stringify(hints)}`,
        '只输出 JSON：{"brand":"...","template":"...","fragments":["...", ...]}',
      ].join('\n')
      const images = effectImages.value.filter((i) => i.url).slice(0, 3)
      const userContent: string | LlmContentPart[] = images.length
        ? [
            { type: 'text', text },
            ...images.map((i) => ({ type: 'image_url' as const, image_url: { url: i.url } })),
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
        // AI 漏选头尾时本地兜底补齐（与 autoSelect 同口径）
        ensureHeaderFooter()
        sortFragmentsBySlot()
      }
      return ok
    } catch {
      return false
    } finally {
      refining.value = false
    }
  }

  /** 所选片段缺页头/页尾时从所选品牌补齐（AI 或本地推导都可能漏） */
  function ensureHeaderFooter(): void {
    const brand = selectedTemplate.value?.brand
    if (!brand) return
    for (const slot of ['header', 'footer'] as const) {
      if (selectedFragments.value.some((f) => aiOfVersion(f.version).slot === slot)) continue
      const cand = brand.fragments
        .flatMap((fam) => fam.versions.map((v) => ({ brand, family: fam, version: v })))
        .filter((it) => aiOfVersion(it.version).slot === slot && !selectedFragments.value.some((s) => s.version.path === it.version.path))
      if (cand[0]) selectedFragments.value.push(cand[0])
    }
  }

  /** 推导总入口（进第二步 / 「重新推导」按钮）：本地推导即时选中；已配模型时 AI 以效果图为主重推覆盖 */
  async function derive(): Promise<void> {
    rederiveLocal()
    if (!catalog.value) return
    if (providerId.value && model.value) {
      const ok = await aiRefine()
      if (ok) ElMessage.success('AI 已按效果图推导品牌/模板/片段（含页头页尾），请在下方核对与修正')
      else ElMessage.info('AI 推导不可用，已保留本地推导结果')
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
   * 生成字段映射（2026-12-03 用户拍板口径）：
   * 数据推导/填写以 Excel 为主；Excel 缺失的字段用效果图 OCR 文字补齐（多模态）；
   * 覆盖模板 + 每个选中片段的所有声明字段，第三步逐组人工确认。
   */
  async function buildMapping(): Promise<void> {
    const targets = collectTargets()
    if (!targets.length) { ElMessage.warning('请先选择模板版本'); return }
    const headers = excelBook.value?.sheets.find((s) => s.name === activeSheet.value)?.headers ?? []
    const cellList = cells.value

    // 第一层（即时）：Excel 表头同名兜底，逐组建组
    const groups: MappingGroup[] = targets.map((t) => ({
      key: t.key, label: t.label,
      fields: localMatch(t.fields, cellList),
    }))
    mappingGroups.value = groups

    if (!providerId.value || !model.value) return
    // 第二层：LLM（多模态）——Excel 为主、效果图 OCR 为辅，覆盖全部 target×字段
    try {
      const fieldSpec = JSON.stringify(
        targets.map((t) => ({
          target: t.key,
          label: t.label,
          fields: t.fields.map((f) => ({ key: f.key, label: f.label, type: f.type })),
        })),
      )
      const prompt = [
        '你是 EDM 邮件内容填充助手。附图是目标邮件的效果图。任务：为「模板 + 每个片段」的全部字段填值。',
        '取值口径：数据与文案尽量以 Excel 内容为准（含坐标）；Excel 缺失的字段，从效果图中识别对应文字/图片说明填充；两者都没有则留空字符串。',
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
    // 切图上传
    cutUpload, uploadingCuts, uploadCuts,
    // 推导（含 AI 升级）
    refining, derive,
    // 动作
    loadProviders, loadModelsFor, pickExcel, pickEffects, pickCutDir, loadCatalog, refreshRecommend, buildMapping,
  }
}
