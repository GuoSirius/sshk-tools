/**
 * plans/15 §二~§六：EDM 文件导入向导状态机（五项输入 → 推荐 → 字段映射 → 生成）。
 * 纯 UI 状态与编排，所有读盘/解析走 main action，所有上传走 B 类统一 library。
 */
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { api, llmApi, type LlmProviderLite } from '../tool-api'
import { host } from '../host'
import type { ExcelBook } from '../../core/import-excel'
import type { EdmCatalog, CatalogVersion, CatalogBrand, CatalogFamily } from '../../core/catalog-union'
import { recommendFromCatalog, type RecommendResult } from '../../core/import-recommend'
import type { SkeletonSuggestion } from '../../core/import-skeleton'

/** 效果图（仅本地预览留档，不参与上传）。url=dataURL 预览——localres:// 白名单不含任意本地路径，直读必加载失败 */
export interface WizardImage { path: string; name: string; url: string }export interface MappingField {
  key: string
  label: string
  type: string
  /** 用户确认后的值（可来自 Excel 单元格 / 手填） */
  value: string
  /** 值来源描述：Excel A1 坐标 / 手工 */
  source: string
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
  const mapping = ref<MappingField[]>([])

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

  /** 推导结果自动选中（2026-12-03 用户定版交互）：
   * 模板 = 推荐 Top1（当前选中不在候选内时重置）；片段 = 推导清单整体选中。
   * 用户随后可取消/新增片段、换模板（换模板触发 watch 重推片段）。 */
  function autoSelect(res: RecommendResult): void {
    const cur = selectedTemplate.value
    const ok = cur && res.templates.some((h) => h.item.version.path === cur.version.path)
    if (!ok && res.templates.length) setTemplateSilent(res.templates[0]!.item)
    selectedFragments.value = res.fragments.map((h) => h.item)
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

  // ── AI 升级推导（2026-12-03 用户提出：本地不准时接入模型能力）──
  const refining = ref(false)

  /** 本地置信度：模板 Top1 为 0 分低置信回填、或无模板候选、或片段空 → 值得升级 AI */
  function localLow(res: RecommendResult): boolean {
    return !res.templates.length || res.templates[0]!.score <= 0 || !res.fragments.length
  }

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

  /** AI 推导：候选资产（含 ai 语义段）+ 需求线索 → LLM 在候选内选品牌/模板/片段；失败静默保留本地结果 */
  async function aiRefine(): Promise<boolean> {
    if (!providerId.value || !model.value || !catalog.value) return false
    refining.value = true
    try {
      const cand = catalog.value.brands.map((b) => ({
        brand: b.code,
        templates: b.templates.flatMap((f) => f.versions.map((v) => ({ id: `${f.code}/${v.dir}`, ai: v.meta['ai'] ?? {} }))),
        fragments: b.fragments.flatMap((f) => f.versions.map((v) => ({ id: `${f.code}/${v.dir}`, ai: v.meta['ai'] ?? {} }))),
      }))
      const sheet = excelBook.value?.sheets.find((s) => s.name === activeSheet.value)
      const hints = {
        excel: [...(sheet?.headers ?? []), ...cells.value.slice(0, 20).map((c) => c.value)],
        effectImages: effectImages.value.map((i) => i.name),
      }
      const prompt = [
        '你是 EDM 邮件组装助手。根据需求线索从候选资产中推导：品牌、模板版本、以及按组装顺序（页头→正文→页尾）排列的片段版本。',
        '只能从候选 id（格式「族code/版本dir」）中选择，不得编造；片段数量按模板预期组成决定。',
        `候选资产：${JSON.stringify(cand)}`,
        `需求线索：${JSON.stringify(hints)}`,
        '只输出 JSON：{"brand":"...","template":"...","fragments":["...", ...]}',
      ].join('\n')
      const res = await llmApi().chat(
        providers.value.find((p) => p._id === providerId.value),
        [{ role: 'user', content: prompt }],
        { model: model.value },
      )
      const raw = res.content.replace(/^```(?:json)?|```$/g, '').trim()
      return applyAiChoice(JSON.parse(raw) as AiChoice)
    } catch {
      return false
    } finally {
      refining.value = false
    }
  }

  /** 推导总入口（进第二步 / 「重新推导」按钮）：本地推导 + 自动选中；本地低置信且已配模型时升级 AI */
  async function derive(): Promise<void> {
    rederiveLocal()
    if (!catalog.value) return
    if (localLow(recommend.value!) && providerId.value && model.value) {
      const ok = await aiRefine()
      if (ok) ElMessage.success('AI 已推导品牌/模板/片段，请在下方核对与修正')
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

  /** 生成字段映射：优先 LLM，失败回退「按 ai.textRoles + 表头同名匹配」 */
  async function buildMapping(): Promise<void> {
    const tpl = selectedTemplate.value
    if (!tpl) { ElMessage.warning('请先选择模板版本'); return }
    const fields = (tpl.version.meta['fields'] as { key?: string; label?: string; type?: string }[] | undefined) ?? []
    const headers = excelBook.value?.sheets.find((s) => s.name === activeSheet.value)?.headers ?? []
    const cellList = cells.value

    // 回退：按 label/同名在 Excel 首行匹配，命中即带 A1 坐标
    const fallback: MappingField[] = fields.filter((f) => f.key).map((f) => {
      const hit = cellList.find((c) => c.row === 0 && (c.value === f.label || c.value === f.key))
      return {
        key: f.key!, label: f.label ?? f.key!, type: f.type ?? 'input',
        value: hit?.value ?? '', source: hit ? `Excel ${hit.ref}` : '手工',
      }
    })
    mapping.value = fallback

    if (!providerId.value || !model.value) return
    try {
      const prompt = [
        '你是邮件字段映射助手。把 Excel 单元格映射到模板字段，只输出 JSON 数组，元素形如 {"key":"...","value":"...","source":"Excel A1"}。',
        `模板字段：${JSON.stringify(fields.map((f) => ({ key: f.key, label: f.label, type: f.type })))}`,
        `Excel 首行表头：${JSON.stringify(headers)}`,
        `Excel 单元格（前 100 个）：${JSON.stringify(cellList.slice(0, 100).map((c) => ({ ref: c.ref, value: c.value })))}`,
      ].join('\n')
      const res = await llmApi().chat(
        providers.value.find((p) => p._id === providerId.value),
        [{ role: 'user', content: prompt }],
        { model: model.value },
      )
      const arr = JSON.parse(res.content.replace(/^```(?:json)?|```$/g, '').trim()) as MappingField[]
      if (Array.isArray(arr) && arr.length) {
        // 只接受模板声明的 key，防止 LLM 自造字段
        const allowed = new Set(fields.map((f) => f.key))
        mapping.value = arr.filter((m) => allowed.has(m.key)).map((m) => ({
          key: m.key, label: fields.find((f) => f.key === m.key)?.label ?? m.key,
          type: fields.find((f) => f.key === m.key)?.type ?? 'input',
          value: String(m.value ?? ''), source: String(m.source ?? 'AI'),
        }))
        ElMessage.success('AI 字段映射完成，请逐字段确认')
      }
    } catch {
      ElMessage.warning('AI 映射失败，已回退为表头同名匹配，请人工校对')
    }
  }

  return {
    // 输入
    excelPath, excelBook, effectImages, cutDir, cutFiles, uploadTarget,
    providerId, model, providers, extraModels, sheetNames, activeSheet, cells,
    // 目录与推荐
    catalog, selectedBrand, recommend, brandTouched,
    selectedTemplate, selectedFragments, mapping, skeletons,
    // 切图上传
    cutUpload, uploadingCuts, uploadCuts,
    // 推导（含 AI 升级）
    refining, derive,
    // 动作
    loadProviders, loadModelsFor, pickExcel, pickEffects, pickCutDir, loadCatalog, refreshRecommend, buildMapping,
  }
}
