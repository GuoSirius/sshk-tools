/**
 * plans/15 §六 P1-6：EDM 文件导入的 main 侧 action（只做本地读取/解析，不上传）。
 * - import:readExcel：主进程 xlsx 解析整本工作簿 → 全单元格 + A1 坐标；
 * - import:scanCutDir：扫目录下图片（白名单 isKindFileName('image')），保留相对路径；
 *   深度口径 2026-12-04 用户定版=本级 + 一级子目录，递归一级即止（更深不扫）；
 * - import:writeSkeleton：把缺失项建议的骨架文件写入 custom-edm 根（危险操作由 UI 二次确认）。
 * 选择文件/目录走宿主 fs:pickUpload（host.ts），不在本模块重复实现。
 */
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { AppError, isKindFileName } from '@sshk/shared'
import * as XLSX from 'xlsx'
import { parseExcelBook, type RawWorkbook } from '../../core/import-excel.js'
import { parseExcelImages } from '../../core/import-excel-images.js'
import { captureHtmlToWebp } from '../sample-shot.js'
import { cutDepthAllowed } from '../../core/import-cut.js'
import type { SkeletonFile } from '../../core/import-skeleton.js'
import { seedCustomContent } from '../edm-seed.js'
import type { ActionHandler, EdmIpcContext, Payload } from './context.js'

export function registerImportActions(ctx: EdmIpcContext, handlers: Map<string, ActionHandler>): void {
  /** 本地 Excel 解析（不上传）；路径必须存在且为 .xlsx/.xls，排除 ~$ 临时文件 */
  handlers.set('import:readExcel', async (data: Payload) => {
    const file = ctx.str(data, 'file')
    if (!file) throw new AppError('Excel 文件路径必填', 'validation')
    if (path.basename(file).startsWith('~$')) throw new AppError('不能读取 Excel 临时文件（~$ 开头）', 'validation')
    if (!/\.(xlsx|xls)$/i.test(file)) throw new AppError('仅支持 .xlsx / .xls 文件', 'validation')
    let buf: Buffer
    try {
      buf = await fs.readFile(file)
    } catch {
      throw new AppError('Excel 文件读取失败，请确认路径有效', 'io')
    }
    try {
      // cellStyles:true 保留富文本 runs 的颜色/加粗（2026-12-04 用户补充：局部样式辅助回填还原）；
      // cellHTML:false 避免 SheetJS 把富文本转成 <span> 混进纯文本 value。
      const wb = XLSX.read(buf, { type: 'buffer', cellFormula: false, cellHTML: false, cellStyles: true })
      const book = parseExcelBook(wb as unknown as RawWorkbook, path.basename(file))
      // 内嵌图片提取（2026-12-07 导入识别优化）：logo 横幅=品牌识别证据、封面/产品图=内容素材；
      // .xls 或解压失败返回空数组，不阻断文本解析主流程。
      const images = /\.xlsx$/i.test(file) ? parseExcelImages(buf) : []
      return { ...book, images }
    } catch (err) {
      throw new AppError(`Excel 解析失败：${(err as Error).message}`, 'validation')
    }
  })

  /** 扫切图目录：只收图片，保留相对路径（POSIX 分隔），单目录上限防卡死。
   * 深度口径（2026-12-04 用户定版）：本级 + 一级子目录，递归一级即止，再深不扫；
   * 由 core/import-cut 的 cutDepthAllowed 统一判定（纯函数可单测，与 UI 提示同源）。 */
  handlers.set('import:scanCutDir', async (data: Payload) => {
    const dir = ctx.str(data, 'dir')
    if (!dir) throw new AppError('切图目录必填', 'validation')
    // 目录存在性由 walk 内部兜底（读不到视为空），此处先做一次可访问性校验给明确提示
    try {
      await fs.access(dir)
    } catch {
      throw new AppError('切图目录读取失败', 'io')
    }
    const out: string[] = []
    const MAX = 2000
    const walk = async (cur: string, rel: string, depth: number): Promise<void> => {
      if (out.length >= MAX || !cutDepthAllowed(depth)) return
      let list: import('node:fs').Dirent[]
      try {
        list = await fs.readdir(cur, { withFileTypes: true })
      } catch {
        return
      }
      for (const e of list) {
        if (out.length >= MAX) break
        const abs = path.join(cur, e.name)
        const relPath = rel ? `${rel}/${e.name}` : e.name
        if (e.isDirectory()) {
          // 只递归一级：depth=0 根目录 → 子目录 depth=1 进入；depth=1 内的子目录 depth=2 不进入
          if (cutDepthAllowed(depth + 1)) await walk(abs, relPath, depth + 1)
        } else if (e.isFile() && isKindFileName('image', e.name)) {
          out.push(relPath)
        }
      }
    }
    await walk(dir, '', 0)
    return { root: dir, files: out.sort((a, b) => a.localeCompare(b)), truncated: out.length >= MAX }
  })

  /** 通用 HTML → 离屏截图（2026-12-07「看 Excel」：Excel 版面图走此入口；复用 sample-shot 链路，
   * width 可传更大值渲染宽表格）。html 来自 renderer 本地拼装（sheetToHtml），不上传不落盘（临时文件用完即删）。 */
  handlers.set('import:captureHtml', async (data: Payload) => {
    const html = ctx.str(data, 'html')
    if (!html) throw new AppError('html 必填', 'validation')
    const width = Number(data['width']) > 0 ? Number(data['width']) : undefined
    const buf = await captureHtmlToWebp(html, width)
    return { dataUrl: `data:image/webp;base64,${buf.toString('base64')}` }
  })

  /** 批量写骨架到 custom-edm 根；只接受相对路径且在根内，禁止 .. 越界 */
  handlers.set('import:writeSkeleton', async (data: Payload) => {
    const files = Array.isArray(data['files']) ? data['files'] as SkeletonFile[] : []
    if (!files.length) throw new AppError('骨架文件列表为空', 'validation')
    const root = ctx.resolveContentRoot('custom')
    for (const f of files) {
      const rel = String(f?.path ?? '')
      if (!rel || rel.startsWith('/') || rel.includes('..') || /^[A-Za-z]:/.test(rel)) {
        throw new AppError(`骨架路径非法：${rel}`, 'validation')
      }
      const abs = ctx.confine(root, rel)
      await fs.mkdir(path.dirname(abs), { recursive: true })
      await fs.writeFile(abs, String(f?.content ?? ''), 'utf8')
    }
    // 新建骨架后立即增量播种 custom 根，邮件组装下拉/推荐候选即时可见（免重启）。
    // seed 幂等：只新增/更新本次写入的族版本，不触碰既有内容。
    await seedCustomContent(ctx.repo, ctx.resolveContentRoot('custom'), ctx.resolveEdmRoot())
    return { written: files.length }
  })
}
