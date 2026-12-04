import path from 'node:path'
import { promises as fs } from 'node:fs'
import * as yaml from 'js-yaml'
import { AppError, SSHK_DEV } from '@sshk/shared'
import { normalizeFields, validateModel } from '@sshk/form-schema'
import { loadEdmModel } from '../edm-manifest.js'
import { unionEdmCatalog } from '../../core/catalog-union.js'
import { seedCustomContent, seedSystemContent } from '../edm-seed.js'
import { validateMetaIdentity } from '../../core/meta-contract.js'
import { renderSystemPreview, renderSystemCompose, type SystemSelector } from '../../core/system-css.js'
import { resolveEntitySample } from '../../core/sample-data.js'
import { sampleShotReadCandidates, sampleShotWriteTarget, type SampleShotSelector } from '../../core/sample-shot.js'
import { resolveRenderMeta } from '../render-meta.js'
import { captureHtmlToWebp } from '../sample-shot.js'
import { hasSampleOverride, isSampleFile, readSampleOverride, resetSampleOverride, writeSampleOverride } from '../sample-overlay.js'
import { extractSlotKeysFromTemplate, type TemplateRoots } from '../../core/template-loader.js'
import { SYSTEM_FILE_EXTS, type ActionHandler, type EdmIpcContext, type Payload } from './context'

/**
 * R24 content:* 域 action：按 source 路由到系统 / 自定义文件根。
 * 门控口径（2026-11-24 收窄，台账 #189）：只读系统内容仅锁「设计」（meta/njk/css 写、改名、删除）；
 * 示例数据 sample.yaml 放开——写落 userData 覆盖层、读与渲染覆盖层优先，恢复默认=删覆盖文件。
 * 自定义根恒可写。
 */
export function registerContentActions(ctx: EdmIpcContext, handlers: Map<string, ActionHandler>): void {
  const { str, obj } = ctx

  /** 重新播种系统 + 自定义内容索引（新增/改动 assets/edm 文件后免重启，邮件组装等 DB 消费方即时可见） */
  handlers.set('content:reseed', async () => {
    await seedSystemContent(ctx.repo, ctx.resolveEdmRoot())
    await seedCustomContent(ctx.repo, ctx.resolveContentRoot('custom'), ctx.resolveEdmRoot())
    return true
  })

  handlers.set('content:load', async (data: Payload) => {
    const root = ctx.resolveContentRoot(str(data, 'source') === 'custom' ? 'custom' : 'system')
    return await loadEdmModel(root)
  })

  /**
   * plans/15 §三：system + custom 双根并集目录（品牌/模板/片段）。
   * 文件是真相源：分别 loadEdmModel 后合并，品牌按 code 去重、ID 统一 brd_<code>，
   * 自定义优先但保留 origin 供向导区分「系统 / 自定义」。纯读，不改 DB。
   */
  handlers.set('edm:catalog', async () => {
    const [sys, cus] = await Promise.all([
      loadEdmModel(ctx.resolveEdmRoot()),
      loadEdmModel(ctx.resolveContentRoot('custom')),
    ])
    return unionEdmCatalog(sys, cus)
  })

  handlers.set('content:readFile', async (data: Payload) => {
    const source = str(data, 'source') === 'custom' ? 'custom' : 'system'
    const root = ctx.resolveContentRoot(source)
    const file = str(data, 'file')
    const abs = path.resolve(root, file)
    if (!abs.startsWith(root)) throw new AppError('越权读取内容文件', 'permission')
    // 只读系统内容：示例数据覆盖层优先（用户在表单/数据模式改过的 sample.yaml），缺省回落系统根
    if (source === 'system') {
      const over = await readSampleOverride(ctx.resolveOverrideRoot(), file)
      if (over !== null) return over
    }
    try {
      return await fs.readFile(abs, 'utf8')
    } catch {
      return null
    }
  })

  /**
   * 继承感知的模板 slot 清单（2026-11-30 extends 模板插槽区消失修复）。
   * 子模板 `{% extends %}` 后 slot_* 只在母版，渲染器侧纯文本扫描看不见；
   * 统一由主进程展开继承链后提取，与 CSS 收集同一套 loader 前缀语义。
   */
  handlers.set('content:templateSlots', async (data: Payload) => {
    const source = str(data, 'source') === 'custom' ? 'custom' : 'system'
    const root = ctx.resolveContentRoot(source)
    const file = str(data, 'file')
    if (!file) throw new AppError('file 必填', 'validation')
    const abs = ctx.confine(root, file)
    let html: string
    try {
      html = await fs.readFile(abs, 'utf8')
    } catch {
      return []
    }
    const roots: TemplateRoots = {
      systemRoot: ctx.resolveContentRoot('system'),
      customRoot: ctx.resolveContentRoot('custom'),
      sourceRoot: root,
      versionDir: path.dirname(abs),
    }
    return extractSlotKeysFromTemplate(html, roots)
  })

  handlers.set('content:writeFile', async (data: Payload) => {
    const source = str(data, 'source') === 'custom' ? 'custom' : 'system'
    const file = str(data, 'file')
    const content = String(data['content'] ?? '')
    // 门控只拦设计写入；sample.yaml（示例数据）放开——只读模式下落覆盖层，系统根保持只读
    // （安装目录 resources/ 普通用户无写权限且升级被覆盖，不能作为用户数据落点）
    if (source === 'system' && !isSampleFile(file)) ctx.assertSystemEditable()
    if (!SYSTEM_FILE_EXTS.has(path.extname(file))) throw new AppError(`不允许的文件类型：${path.extname(file) || '(无扩展名)'}`, 'io')
    // 后端第二层校验（前端表单校验只拦正常路径，IPC 直接调用也必须挡住）：
    // ① 四级 meta.yaml 一律要求非空 code/name；② sample.yaml 必须是合法 YAML（空内容合法）。
    // 校验不过不写盘、不刷 unknown 堆栈。
    if (path.basename(file) === 'meta.yaml') {
      let parsed: unknown
      try {
        parsed = yaml.load(content)
      } catch (err) {
        throw new AppError(`meta.yaml 不是合法 YAML：${(err as Error).message}`, 'validation')
      }
      const errors = validateMetaIdentity(parsed)
      if (errors.length) throw new AppError(`元数据校验未通过：${errors.join('、')}`, 'validation')
    } else if (isSampleFile(file) && content.trim()) {
      let sample: unknown
      try {
        sample = yaml.load(content)
      } catch (err) {
        throw new AppError(`示例数据不是合法 YAML：${(err as Error).message}`, 'validation')
      }
      // #45 后端第二层：同目录 meta.yaml 声明了 fields 时按 schema 全量校验示例数据
      // （前端表单校验只拦正常路径；IPC 直调或 raw 模式写非法色值同样挡住，不刷 unknown 堆栈）
      const root = ctx.resolveContentRoot(source)
      let metaText: string | null = null
      try {
        metaText = await fs.readFile(ctx.confine(root, path.join(path.dirname(file), 'meta.yaml')), 'utf8')
      } catch {
        /* 无 meta.yaml / 路径越界：不做字段级校验（YAML 合法性已由上层保证） */
      }
      if (metaText) {
        let meta: unknown = null
        try { meta = yaml.load(metaText) } catch { /* 坏 meta 不阻塞 sample 写入 */ }
        const fields = normalizeFields((meta as Record<string, unknown> | null)?.fields)
        if (fields.length) {
          const errors = validateModel(fields, (sample ?? {}) as Record<string, unknown>)
          const first = Object.entries(errors)[0]
          if (first) throw new AppError(`示例数据校验未通过：${first[1]}`, 'validation')
        }
      }
    }
    if (source === 'system' && !ctx.systemEditable()) {
      await writeSampleOverride(ctx.resolveOverrideRoot(), file, content)
      return true
    }
    const root = ctx.resolveContentRoot(source)
    const abs = ctx.confine(root, file)
    await fs.mkdir(path.dirname(abs), { recursive: true })
    await fs.writeFile(abs, content, 'utf8')
    return true
  })

  handlers.set('content:rename', async (data: Payload) => {
    const source = str(data, 'source') === 'custom' ? 'custom' : 'system'
    if (source === 'system') ctx.assertSystemEditable()
    const root = ctx.resolveContentRoot(source)
    const file = str(data, 'file')
    const newName = str(data, 'newName').trim()
    if (!newName || /[/\\]|\.\./.test(newName)) throw new AppError('新名称非法（不得含路径分隔符）', 'io')
    const abs = ctx.confine(root, file)
    const dst = path.join(path.dirname(abs), newName)
    if (dst !== abs && !dst.startsWith(root + path.sep)) throw new AppError('越权路径', 'permission')
    let exists = false
    try {
      await fs.access(dst)
      exists = true
    } catch {
      /* 不存在即目标可用 */
    }
    if (exists) throw new AppError(`「${newName}」已存在，请先处理同名冲突`, 'io')
    await fs.rename(abs, dst)
    return path.resolve(root, dst).split(path.sep).join('/')
  })

  handlers.set('content:remove', async (data: Payload) => {
    const source = str(data, 'source') === 'custom' ? 'custom' : 'system'
    if (source === 'system') ctx.assertSystemEditable()
    const root = ctx.resolveContentRoot(source)
    const abs = ctx.confine(root, str(data, 'file'))
    if (abs === root) throw new AppError('不能删除内容根目录', 'io')
    let exists = false
    try {
      await fs.access(abs)
      exists = true
    } catch {
      /* 不存在即视为已删除（幂等，#7） */
    }
    if (exists) await fs.rm(abs, { recursive: true, force: true })
    return true
  })

  handlers.set('content:listDir', async (data: Payload) => {
    const source = str(data, 'source') === 'custom' ? 'custom' : 'system'
    // 列目录是只读操作（另存为跨根复制 / 版本整拷需要列系统根），不设编辑门控（2026-11-24 #189：
    // 原实现连带拦掉打包版「版本另存为」的源列目录，属门控过宽）
    const root = ctx.resolveContentRoot(source)
    const dir = str(data, 'dir').replace(/[\\/]+/g, '/').replace(/^\/+|\/+$/g, '')
    const abs = ctx.confine(root, dir)
    type DirEnt = { name: string; isDirectory(): boolean; isFile(): boolean }
    const out: string[] = []
    const walk = async (rel: string): Promise<void> => {
      let entries: DirEnt[]
      try {
        entries = await fs.readdir(path.resolve(abs, rel), { withFileTypes: true })
      } catch {
        return
      }
      for (const e of entries) {
        const childRel = rel ? `${rel}/${e.name}` : e.name
        if (e.isDirectory()) await walk(childRel)
        else if (e.isFile()) out.push(childRel)
      }
    }
    await walk('')
    return out
  })

  /**
   * 单渲（content:render 单渲分支 / content:genSampleShot 示例截图共用同一真相源）：
   * 四级 meta 反查 + #212 resolveEntitySample（覆盖层优先）+ renderSystemPreview。
   */
  async function renderSingleContent(source: 'system' | 'custom', sel: SystemSelector) {
    if (!sel?.brandCode || !sel?.kind || !sel?.familyCode) throw new AppError('selector 需含 brandCode/kind/familyCode')
    const root = ctx.resolveContentRoot(source)
    // R28：显式 link 的 @system / @custom 需要两个来源根（密钥/连接信息不涉及，纯路径）
    const cssRoots = {
      systemRoot: ctx.resolveContentRoot('system'),
      customRoot: ctx.resolveContentRoot('custom'),
      outputRoot: ctx.outputRoot,
    }
    // 四级 meta 反查（修订 1/13）：真相源在磁盘 meta.yaml，缺失层级 graceful 降级；root 已按 source 解析
    const meta = await resolveRenderMeta({
      sourceRoot: root,
      brandCode: sel.brandCode,
      kind: sel.kind,
      familyCode: sel.familyCode,
      versionDir: sel.versionDir
        ? path.join(root, sel.brandCode, sel.kind, sel.familyCode, sel.versionDir)
        : path.join(root, sel.brandCode, sel.kind, sel.familyCode),
    })
    // #212：单渲/组合共用 resolveEntitySample——覆盖层优先、回落版本目录 sample.yaml
    const templateData = await resolveEntitySample(root, sel, { source, overrideRoot: ctx.resolveOverrideRoot() })
    return await renderSystemPreview(root, sel, { ...cssRoots, meta, sampleOverride: templateData })
  }

  handlers.set('content:render', async (data: Payload) => {
    const source = str(data, 'source') === 'custom' ? 'custom' : 'system'
    const sel = obj(data, 'selector') as unknown as SystemSelector
    if (!sel?.brandCode || !sel?.kind || !sel?.familyCode) throw new AppError('selector 需含 brandCode/kind/familyCode')
    const root = ctx.resolveContentRoot(source)
    const raw = Array.isArray(data['placements']) ? (data['placements'] as Payload[]) : []
    // 跨品牌硬规定（第三层 · 渲染前）：组合预览的片段 selector.brandCode 必须与模板一致
    for (const p of raw) {
      const ps = p['selector'] as unknown as SystemSelector
      if (ps?.brandCode && ps.brandCode !== sel.brandCode) {
        throw new AppError('片段与模板不属于同一品牌，禁止跨品牌混用', 'validation')
      }
    }
    if (raw.length === 0) return await renderSingleContent(source, sel)
    const metaOf = (s: SystemSelector) => resolveRenderMeta({
      sourceRoot: root,
      brandCode: s.brandCode,
      kind: s.kind,
      familyCode: s.familyCode,
      versionDir: s.versionDir
        ? path.join(root, s.brandCode, s.kind, s.familyCode, s.versionDir)
        : path.join(root, s.brandCode, s.kind, s.familyCode),
    })
    const templateMeta = await metaOf(sel)
    const overrideRoot = ctx.resolveOverrideRoot()
    // #212：单渲/组合共用 resolveEntitySample——覆盖层优先、回落版本目录 sample.yaml，
    // 保证模板 njk 的 {{ leftGap }} 与片段 {{ template.leftGap }} 在任意组合下同一语法生效
    const templateData = await resolveEntitySample(root, sel, { source, overrideRoot })
    return await renderSystemCompose(
      root,
      sel,
      await Promise.all(
        raw.map(async (p) => {
          const ps = p['selector'] as unknown as SystemSelector
          let d = (p['data'] as Record<string, unknown> | undefined) ?? undefined
          // placement 未带独立数据时，只读系统内容优先用覆盖层 sample（片段自身的示例数据改动参与组合）
          if (!d) d = await resolveEntitySample(root, ps, { source, overrideRoot })
          return {
            selector: ps,
            slot: String(p['slot'] ?? ''),
            order: typeof p['order'] === 'number' ? p['order'] : undefined,
            repeat: typeof p['repeat'] === 'number' ? p['repeat'] : undefined,
            data: d,
            meta: await metaOf(ps),
          }
        }),
      ),
      { ...cssRootsOf(), meta: templateMeta, templateData },
    )
  })

  /** R28 cssRoots（组合分支用） */
  function cssRootsOf() {
    return {
      systemRoot: ctx.resolveContentRoot('system'),
      customRoot: ctx.resolveContentRoot('custom'),
      outputRoot: ctx.outputRoot,
    }
  }

  // ── 示例截图生成（plans/15 v7 §9.3）：右键「生成示例截图」——单渲 sample.yaml → 离屏截图 → webp 落盘 ──
  // 免确认（定稿 D2）：派生缓存可随时重生成；存储混合（定稿 D1）：custom/dev 落版本目录，build·system 落 userData 镜像
  handlers.set('content:genSampleShot', async (data: Payload) => {
    const source = str(data, 'source') === 'custom' ? 'custom' : 'system'
    const sel = obj(data, 'selector') as unknown as SystemSelector
    const html = await renderSingleContent(source, sel)
    const webp = await captureHtmlToWebp(html.html)
    const target = sampleShotWriteTarget({
      source,
      isDev: SSHK_DEV,
      systemRoot: ctx.resolveEdmRoot(),
      customRoot: ctx.resolveContentRoot('custom'),
      samplesRoot: ctx.resolveSamplesRoot(),
      sel,
    })
    await fs.mkdir(path.dirname(target.abs), { recursive: true })
    await fs.writeFile(target.abs, webp)
    return { path: target.abs, bytes: webp.length, inUserData: target.inUserData }
  })

  /**
   * 一键批量生成全部片段示例图（2026-12-04 用户需求，替代逐个右键）：
   * system + custom 并集目录的全部片段版本逐个「单渲 → 离屏截图 → webp 落盘」。
   * 单版本失败继续、汇总 ok/failed 不中断整体（口径同切图上传）；重生成免确认（D2：派生缓存可随时重生成）。
   */
  handlers.set('content:genAllSampleShots', async () => {
    const [sys, cus] = await Promise.all([
      loadEdmModel(ctx.resolveEdmRoot()),
      loadEdmModel(ctx.resolveContentRoot('custom')),
    ])
    const cat = unionEdmCatalog(sys, cus)
    const targets: { source: 'system' | 'custom'; sel: SystemSelector }[] = []
    for (const b of cat.brands) {
      for (const fam of b.fragments) {
        for (const v of fam.versions) {
          targets.push({
            source: v.origin === 'custom' ? 'custom' : 'system',
            sel: { brandCode: b.code, kind: 'fragment', familyCode: fam.code, versionDir: v.dir },
          })
        }
      }
    }
    let ok = 0
    const failed: string[] = []
    for (const t of targets) {
      try {
        const html = await renderSingleContent(t.source, t.sel)
        const webp = await captureHtmlToWebp(html.html)
        const target = sampleShotWriteTarget({
          source: t.source,
          isDev: SSHK_DEV,
          systemRoot: ctx.resolveEdmRoot(),
          customRoot: ctx.resolveContentRoot('custom'),
          samplesRoot: ctx.resolveSamplesRoot(),
          sel: t.sel,
        })
        await fs.mkdir(path.dirname(target.abs), { recursive: true })
        await fs.writeFile(target.abs, webp)
        ok++
      } catch (err) {
        failed.push(`${t.sel.brandCode}/${t.sel.familyCode}/${t.sel.versionDir || 'default'}：${(err as Error).message}`)
        console.warn('[edm] 批量生成示例图失败', t.sel, err)
      }
    }
    return { total: targets.length, ok, failed }
  })

  // ── 示例截图批量读取（plans/15 v7 §9.4）：向导视觉选片的 contact sheet 数据源 ──
  // 渲染层不知道三个根的绝对路径，双查收口在 main；无图的版本 dataUrl=null（宁缺毋滥：没图不进比对）
  handlers.set('content:sampleShots', async (data: Payload) => {
    const arr = Array.isArray(data['selectors']) ? (data['selectors'] as Payload[]) : []
    const out: { id: string; dataUrl: string | null }[] = []
    for (const item of arr) {
      const source = String(item['source']) === 'custom' ? 'custom' : 'system'
      const sel = (item['selector'] ?? {}) as unknown as SampleShotSelector
      const candidates = sampleShotReadCandidates({
        source,
        isDev: SSHK_DEV,
        systemRoot: ctx.resolveEdmRoot(),
        customRoot: ctx.resolveContentRoot('custom'),
        samplesRoot: ctx.resolveSamplesRoot(),
        sel,
      })
      let dataUrl: string | null = null
      for (const p of candidates) {
        try {
          const buf = await fs.readFile(p)
          dataUrl = `data:image/webp;base64,${buf.toString('base64')}`
          break
        } catch { /* 候选缺失试下一个 */ }
      }
      out.push({ id: String(item['id'] ?? ''), dataUrl })
    }
    return out
  })

  // ── 示例数据覆盖层（2026-11-24 #189）：查询 / 恢复系统默认（删除覆盖文件；自定义根无覆盖概念）──
  handlers.set('content:sampleOverrideState', async (data: Payload) => {
    if (str(data, 'source') !== 'system') return { overridden: false }
    return { overridden: await hasSampleOverride(ctx.resolveOverrideRoot(), str(data, 'file')) }
  })

  handlers.set('content:resetSampleOverride', async (data: Payload) => {
    if (str(data, 'source') !== 'system') return { reset: false }
    return { reset: await resetSampleOverride(ctx.resolveOverrideRoot(), str(data, 'file')) }
  })
}
