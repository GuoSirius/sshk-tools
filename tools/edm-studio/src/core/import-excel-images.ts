/**
 * Excel 内嵌图片提取（2026-12-07 导入识别优化）：xlsx 是 zip 包，媒体在 xl/media/，
 * 位置锚点在 xl/drawings/drawingN.xml（twoCellAnchor/oneCellAnchor 的 from.row/col）。
 * 此前导入链路只读单元格文本——logo 横幅/封面/产品图全部丢弃，无效果图时品牌识别失去最强证据。
 *
 * 用途边界（用户实锤口径）：内嵌 logo 横幅是品牌识别证据；封面/文献图/产品图是内容素材，
 * 不是邮件区块效果图，禁止与示例拼图做布局比对——prompt 侧负责声明，本模块只提取事实。
 *
 * 纯函数无 DOM：主进程（import:readExcel）与测试均可引用。
 * fflate 解压（edm-studio 已有依赖）；.xls（BIFF 非 zip）解压失败返回空数组，不阻断主流程。
 */
import { unzipSync, strFromU8 } from 'fflate'

export interface ExcelEmbeddedImage {
  /** 所属 sheet 名 */
  sheet: string
  /** 锚点起始行（0 基，与 ExcelCell.row 同口径） */
  row: number
  /** 锚点起始列（0 基） */
  col: number
  /** 文件扩展名（小写，如 png/jpg） */
  ext: string
  /** dataURL（可直接作 LLM image_url 与预览） */
  dataUrl: string
}

/** 提取上限与单图体积上限（防 token/内存失控；超限按序丢弃靠后的图） */
const MAX_EMBEDDED_IMAGES = 10
const MAX_IMAGE_BYTES = 3 * 1024 * 1024

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
}

/** 提取 media 路径的 dataURL mime；不支持的格式（emf/wmf/tiff 等）返回 null */
function mimeOf(path: string): string | null {
  const m = /\.([a-z0-9]+)$/i.exec(path)
  const ext = m ? m[1]!.toLowerCase() : ''
  return MIME_BY_EXT[ext] ?? null
}

/** 取某 zip 路径文本；不存在返回 null */
function readText(files: Record<string, Uint8Array>, path: string): string | null {
  const f = files[path]
  return f ? strFromU8(f) : null
}

/** xml 里第一个标签的文本内容（容忍命名空间前缀）；end = 开标签结束位置（便于在子元素内继续搜索） */
function tagText(xml: string, local: string, from = 0): { value: string; end: number } | null {
  const re = new RegExp(`<(?:[\\w.]+:)?${local}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.]+:)?${local}>`, 'i')
  const m = re.exec(xml.slice(from))
  if (!m) return null
  const openEnd = m[0].indexOf('>') + 1
  return { value: m[1]!.trim(), end: from + (m.index ?? 0) + openEnd }
}

interface SheetDrawingRef {
  sheetName: string
  sheetOrder: number
  drawingPath: string
}

/** workbook.xml + rels → 各 sheet 的 drawing 文件路径（按 workbook 内 sheet 顺序） */
function resolveSheetDrawings(files: Record<string, Uint8Array>): SheetDrawingRef[] {
  const wbXml = readText(files, 'xl/workbook.xml')
  const wbRels = readText(files, 'xl/_rels/workbook.xml.rels')
  if (!wbXml || !wbRels) return []
  // rId → worksheet 路径（rels Target 相对 xl/）
  const relTargets = new Map<string, string>()
  for (const m of wbRels.matchAll(/<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"[^>]*\/?>/gi)) {
    const target = m[2]!.replace(/^\.\.\//, '').replace(/^\//, '')
    relTargets.set(m[1]!, target.startsWith('xl/') ? target : `xl/${target}`)
  }
  const out: SheetDrawingRef[] = []
  let order = 0
  for (const m of wbXml.matchAll(/<sheet\b[^>]*\bname="([^"]+)"[^>]*\br:id="([^"]+)"[^>]*\/?>/gi)) {
    const sheetPath = relTargets.get(m[2]!)
    if (!sheetPath) continue
    order++
    // worksheet 里的 <drawing r:id="…"/> → sheet rels → drawing 路径
    const sheetXml = readText(files, sheetPath)
    if (!sheetXml) continue
    const dm = /<(?:[\w.]+:)?drawing\b[^>]*\br:id="([^"]+)"/i.exec(sheetXml)
    if (!dm) continue
    const relsPath = `${sheetPath.replace(/([^/]+)$/, '_rels/$1')}.rels`
    const relsXml = readText(files, relsPath)
    if (!relsXml) continue
    const relMatch = (() => {
      for (const r of relsXml.matchAll(/<Relationship\b[^>]*>/gi)) {
        const tag = r[0]
        const id = /\bId="([^"]+)"/.exec(tag)
        const target = /\bTarget="([^"]+)"/.exec(tag)
        if (id?.[1] === dm[1] && target?.[1]) return target[1]
      }
      return null
    })()
    if (!relMatch) continue
    const drawingPath = relMatch.replace(/^\.\.\//, '').replace(/^\//, '')
    const full = drawingPath.startsWith('xl/') ? drawingPath : `xl/${drawingPath}`
    if (files[full]) out.push({ sheetName: m[1]!, sheetOrder: order, drawingPath: full })
  }
  return out
}

interface AnchorImage {
  row: number
  col: number
  embedId: string
}

/** drawingN.xml → 锚点图片列表（每个 anchor 取 from 位置 + 第一个 blip embed） */
function parseDrawingAnchors(drawingXml: string): AnchorImage[] {
  const out: AnchorImage[] = []
  for (const am of drawingXml.matchAll(/<(?:[\w.]+:)?(?:twoCellAnchor|oneCellAnchor)\b[\s\S]*?<\/(?:[\w.]+:)?(?:twoCellAnchor|oneCellAnchor)>/gi)) {
    const anchor = am[0]
    // col/row 是 <from> 的子元素，在 from 开标签内部继续搜（from.end 指向其开标签结束处）
    const from = tagText(anchor, 'from')
    if (!from) continue
    const row = tagText(anchor, 'row', from.end)
    const col = tagText(anchor, 'col', from.end)
    const embed = /r:embed="([^"]+)"/i.exec(anchor)
    if (!row || !col || !embed) continue
    out.push({ row: Number(row.value), col: Number(col.value), embedId: embed[1]! })
  }
  return out
}

/**
 * 解析 xlsx 内嵌图片：按 workbook sheet 顺序 + 锚点行列排序。
 * - .xls（BIFF）或损坏 zip → 返回 []（静默降级，不阻断 Excel 文本解析主流程）；
 * - 超过 MAX_IMAGE_BYTES 的图与不支持的格式（emf/wmf 等）跳过；
 * - 数量截断 MAX_EMBEDDED_IMAGES（按位置序，保留靠前的）。
 */
export function parseExcelImages(buf: Uint8Array): ExcelEmbeddedImage[] {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(buf)
  } catch {
    return [] // .xls / 非 zip：无内嵌图提取能力，主流程不受影响
  }
  const drawings = resolveSheetDrawings(files)
  const out: ExcelEmbeddedImage[] = []
  for (const d of drawings.sort((a, b) => a.sheetOrder - b.sheetOrder)) {
    const drawingXml = readText(files, d.drawingPath)
    if (!drawingXml) continue
    const relsPath = `${d.drawingPath.replace(/([^/]+)$/, '_rels/$1')}.rels`
    const relsXml = readText(files, relsPath)
    // drawing rels：rId → media 路径
    const mediaOf = new Map<string, string>()
    for (const r of relsXml?.matchAll(/<Relationship\b[^>]*>/gi) ?? []) {
      const tag = r[0]
      const id = /\bId="([^"]+)"/.exec(tag)
      const target = /\bTarget="([^"]+)"/.exec(tag)
      if (!id?.[1] || !target?.[1]) continue
      const p = target[1]!.replace(/^\.\.\//, '').replace(/^\//, '')
      mediaOf.set(id[1]!, p.startsWith('xl/') ? p : `xl/${p}`)
    }
    for (const a of parseDrawingAnchors(drawingXml)) {
      const mediaPath = mediaOf.get(a.embedId)
      if (!mediaPath) continue
      const mime = mimeOf(mediaPath)
      const bytes = mediaPath ? files[mediaPath] : undefined
      if (!mime || !bytes || bytes.length > MAX_IMAGE_BYTES) continue
      out.push({
        sheet: d.sheetName,
        row: a.row,
        col: a.col,
        ext: (/\.([a-z0-9]+)$/i.exec(mediaPath)?.[1] ?? '').toLowerCase(),
        dataUrl: `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`,
      })
    }
  }
  out.sort((x, y) => x.row - y.row || x.col - y.col)
  // 同一原图被多个 sheet/位置引用（如封面原图见 sheet2 且 Sheet1 重复贴图）：按 dataURL 去重保留最靠前位置
  const seen = new Set<string>()
  return out.filter((img) => (seen.has(img.dataUrl) ? false : (seen.add(img.dataUrl), true))).slice(0, MAX_EMBEDDED_IMAGES)
}
