/**
 * plans/15 §二~§六：EDM 文件导入向导状态机（五项输入 → 推荐 → 字段映射 → 生成）。
 * 纯 UI 状态与编排，所有读盘/解析走 main action，所有上传走 B 类统一 library。
 */
import { computed, ref } from 'vue'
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
    return recommendFromCatalog(catalog.value!, {
      brandCode,
      // 线索 = 效果图文件名全量（中文文件名如「文献解读…」是重要语义来源，勿按英文关键词 filter 丢弃）
      blocks: effectImages.value.map((i) => i.name),
      // 表头 + 前 20 个单元格文本：推荐打分为 tag 子串反向命中，自由文本进池即可，无需分词
      keywords: [...(sheet?.headers ?? []), ...cells.value.slice(0, 20).map((c) => c.value)],
    })
  }

  function refreshRecommend(): void {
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
    // 动作
    loadProviders, loadModelsFor, pickExcel, pickEffects, pickCutDir, loadCatalog, refreshRecommend, buildMapping,
  }
}
