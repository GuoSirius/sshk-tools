/**
 * R8 首次运行播种：系统内容（assets/edm）注册进 NeDB 查询索引。
 * - 文件为源真相：播种文档 origin='system' 且只读（ipc 层拒绝编辑/删除，改 = saveAsNew 派生副本）；
 * - 确定性 ID `<前缀>_sys_<code>`：与 ULID 天然不冲突；逐实体「存在即跳过」幂等，
 *   重启不重复播种，新增内置内容自动补种，用户归档的系统实体也不会被复活；
 * - css 按就近链（顶层 → 品牌 → 族 → 版本，R5）拼为 inline 内容进 source.css，
 *   邮件生成（collectCss inline 模式）无需感知 edm 根路径即可复用三阶段管线。
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type {
  BaseEntity,
  Brand,
  Fragment,
  FragmentVersion,
  Repository,
  Template,
  TemplateVersion,
} from '@sshk/repository'
import { loadEdmModel } from './edm-manifest.js'
import { collectSystemCssContent } from '../core/system-css.js'
import { resolveCssBundle } from '../core/css-resolve.js'
import { mergeFragmentPolicy } from '../core/fragment-policy.js'
import { extractSlotKeysFromTemplate } from '../core/template-loader.js'
import { unifiedBrandId } from './edm-brand-identity.js'
// plans/15 端到端修复：ID 拼装收口到 core/entity-ids 单一真相源，
// 与 catalog-union 给向导版本附着的 DB id 完全一致（原来这里是本地副本，易漂移）。
import {
  fragmentEntityId,
  fragmentVersionEntityId,
  templateEntityId,
  templateVersionEntityId,
} from '../core/entity-ids.js'

const sysBrandId = unifiedBrandId
const sysFragmentId = (brand: string, fam: string): string => fragmentEntityId(brand, fam, 'system')
const sysFragmentVersionId = (brand: string, fam: string, dir: string): string =>
  fragmentVersionEntityId(brand, fam, dir, 'system')
const sysTemplateId = (brand: string, fam: string): string => templateEntityId(brand, fam, 'system')
const sysTemplateVersionId = (brand: string, fam: string, dir: string): string =>
  templateVersionEntityId(brand, fam, dir, 'system')

export interface SeedCounts {
  brands: number
  fragments: number
  fragmentVersions: number
  templates: number
  templateVersions: number
}

async function readText(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, 'utf8')
  } catch {
    return null
  }
}

/**
 * 版本号恒取目录名 vN（default / 无数字记 1；2026-11-23 用户拍板只读派生）。
 * metaVersion 参数保留仅为兼容既有调用点，不再参与取值——手填 version 与目录漂移会
 * 让邮件编辑器显示错版本、latestVersionId 误判。system:derive 派生亦复用本函数。
 */
export function versionNumberOf(dir: string, _metaVersion?: unknown): number {
  const m = /v(\d+)/i.exec(dir)
  return m ? Number(m[1]) : 1
}

/** 版本 css 快照：显式 link 解析优先、无 link 回退就近链；内容级去重；不注入 uno（渲染时补） */
async function versionCss(
  root: string,
  systemRoot: string,
  customRoot: string,
  brandCode: string,
  kind: 'fragment' | 'template',
  familyCode: string,
  dir: string,
  html: string,
): Promise<string> {
  const selector = { brandCode, kind, familyCode, versionDir: dir }
  const versionDir = path.join(root, brandCode, kind, familyCode, dir || 'default')
  let inlineStyle = ''
  try {
    inlineStyle = await fs.readFile(path.join(versionDir, 'style.css'), 'utf8')
  } catch {
    /* 无 style.css 视为空 */
  }
  const bundle = await resolveCssBundle({
    sources: [{
      html,
      ctx: { sourceRoot: root, systemRoot, customRoot, versionDir },
      fallbackCss: await collectSystemCssContent(root, selector),
    }],
    inlineStyles: inlineStyle ? [inlineStyle] : undefined,
  })
  for (const w of bundle.warnings) console.warn(`[edm] 播种 css 引用警告：${w}`)
  return bundle.css
}

const systemVersionCss = (root: string, brandCode: string, kind: 'fragment' | 'template', familyCode: string, dir: string, html: string): Promise<string> =>
  versionCss(root, root, root, brandCode, kind, familyCode, dir, html)

/** 版本 slot 清单：extends 模板的 slot_* 在母版，须展开继承链（与 versionCss 同一套 roots 语义） */
function versionSlots(
  root: string,
  systemRoot: string,
  customRoot: string,
  brandCode: string,
  kind: 'fragment' | 'template',
  familyCode: string,
  dir: string,
  html: string,
): string[] {
  return extractSlotKeysFromTemplate(html, {
    sourceRoot: root,
    systemRoot,
    customRoot,
    versionDir: path.join(root, brandCode, kind, familyCode, dir || 'default'),
  })
}
const systemVersionSlots = (root: string, brandCode: string, kind: 'fragment' | 'template', familyCode: string, dir: string, html: string): string[] =>
  versionSlots(root, root, root, brandCode, kind, familyCode, dir, html)

/**
 * 播种系统内容进 NeDB（幂等；返回本次实际新增条数）。
 * 批次 0 刷新语义（plans/14）：文件为真相——已存在未归档系统实体按文件刷新 source / fields /
 * sample / 元数据；文件已删的未归档实体清理；archived 实体跳过不复活。
 */
export async function seedSystemContent(repo: Repository, root: string): Promise<SeedCounts & { removed: number }> {
  const counts: SeedCounts & { removed: number } = { brands: 0, fragments: 0, fragmentVersions: 0, templates: 0, templateVersions: 0, removed: 0 }
  const model = await loadEdmModel(root)
  const want = {
    brands: new Set<string>(),
    fragments: new Set<string>(),
    fragmentVersions: new Set<string>(),
    templates: new Set<string>(),
    templateVersions: new Set<string>(),
  }
  const upsert = async <T extends BaseEntity>(coll: Parameters<Repository['get']>[0], id: string, doc: T): Promise<boolean> => {
    const existing = await repo.get<T>(coll, id)
    if (existing?.archived) return false // 归档实体跳过，不复活
    if (existing) await repo.update<T>(coll, id, doc as Partial<T>)
    else await repo.insert<T>(coll, doc)
    return !existing
  }

  for (const b of model.brands) {
    const brandId = sysBrandId(b.code)
    if (await upsert<Brand>('brands', brandId, { _id: brandId, code: b.code, name: b.meta.name, origin: 'system' } as Brand)) {
      counts.brands++
    } else {
      const existing = await repo.get<Brand>('brands', brandId)
      if (existing?.archived) continue
    }
    want.brands.add(brandId)

    for (const fam of b.fragments) {
      const fragId = sysFragmentId(b.code, fam.code)
      const fragPatch = {
        _id: fragId, brandId, name: fam.meta.name, description: fam.meta.description,
        type: '' /* #213：片段无 type，DB 字段保留兼容 */, origin: 'system' as const,
      }
      if (await upsert<Fragment>('fragments', fragId, fragPatch as Fragment)) counts.fragments++
      const fragExisting = await repo.get<Fragment>('fragments', fragId)
      if (fragExisting?.archived) continue
      want.fragments.add(fragId)

      let latestFv: { id: string; version: number } | null = null
      for (const v of fam.versions) {
        const fvId = sysFragmentVersionId(b.code, fam.code, v.dir)
        const html = (await readText(v.sourcePath)) ?? ''
        const policy = mergeFragmentPolicy(fam.meta.policy, v.meta.policy)
        const patch = {
          _id: fvId, fragmentId: fragId, brandId,
          version: versionNumberOf(v.dir, v.meta.version),
          label: v.dir || 'default',
          type: '' /* #213：片段无 type，DB 字段保留兼容 */,
          source: {
            html,
            css: await systemVersionCss(root, b.code, 'fragment', fam.code, v.dir, html),
            cssMode: 'inline' as const,
          },
          policy: { blacklist: policy?.blacklist ?? [], whitelist: policy?.whitelist ?? [] },
          dataSchema: fam.meta.dataSchema,
          fields: v.meta.fields ?? fam.meta.fields ?? undefined,
          sampleData: v.sample ?? undefined,
          origin: 'system' as const,
        }
        if (await upsert<FragmentVersion>('fragmentVersions', fvId, patch as FragmentVersion)) counts.fragmentVersions++
        const existing = await repo.get<FragmentVersion>('fragmentVersions', fvId)
        if (existing?.archived) continue
        want.fragmentVersions.add(fvId)
        const n = versionNumberOf(v.dir, v.meta.version)
        if (!latestFv || n > latestFv.version) latestFv = { id: fvId, version: n }
      }
      if (latestFv) await repo.update<Fragment>('fragments', fragId, { latestVersionId: latestFv.id })
    }

    for (const fam of b.templates) {
      const tplId = sysTemplateId(b.code, fam.code)
      if (await upsert<Template>('templates', tplId, {
        _id: tplId, brandId, name: fam.meta.name, description: fam.meta.description, origin: 'system',
      } as Template)) counts.templates++
      const tplExisting = await repo.get<Template>('templates', tplId)
      if (tplExisting?.archived) continue
      want.templates.add(tplId)

      let latestTv: { id: string; version: number } | null = null
      for (const v of fam.versions) {
        const tvId = sysTemplateVersionId(b.code, fam.code, v.dir)
        const html = (await readText(v.sourcePath)) ?? ''
        const patch = {
          _id: tvId, templateId: tplId, brandId,
          version: versionNumberOf(v.dir, v.meta.version),
          label: v.dir || 'default',
          source: {
            html,
            css: await systemVersionCss(root, b.code, 'template', fam.code, v.dir, html),
            cssMode: 'inline' as const,
          },
          slots: systemVersionSlots(root, b.code, 'template', fam.code, v.dir, html).map((key) => ({ key, type: '', required: false, multiple: false })),
          dataSchema: fam.meta.dataSchema,
          fields: v.meta.fields ?? undefined,
          sampleData: v.sample ?? undefined,
          origin: 'system' as const,
        }
        if (await upsert<TemplateVersion>('templateVersions', tvId, patch as TemplateVersion)) counts.templateVersions++
        const existing = await repo.get<TemplateVersion>('templateVersions', tvId)
        if (existing?.archived) continue
        want.templateVersions.add(tvId)
        const n = versionNumberOf(v.dir, v.meta.version)
        if (!latestTv || n > latestTv.version) latestTv = { id: tvId, version: n }
      }
      if (latestTv) await repo.update<Template>('templates', tplId, { latestVersionId: latestTv.id })
    }
  }

  // 文件已删的未归档系统实体同步清理（archived 跳过）
  type SeedEntity = Brand | Fragment | Template | FragmentVersion | TemplateVersion
  for (const coll of ['brands', 'fragments', 'fragmentVersions', 'templates', 'templateVersions'] as const) {
    const existing = await repo.list<SeedEntity>(coll, { origin: 'system', archived: false })
    for (const doc of existing) {
      if (!want[coll].has(doc._id)) {
        await repo.remove(coll, doc._id)
        counts.removed++
      }
    }
  }

  // 归档旧随机 id 的同 code 品牌（垃圾数据）：早期经 brand:save 建的业务品牌用 entityId 随机 id，
  // 系统播种按确定性 id brd_<code> 又建一条 → 品牌下拉同名重复。仅命中「系统保留 code + 非确定性 id
  // + 无 origin 标记（非 system/custom）」的遗留项，软删除可逆，不误伤用户自建品牌。
  const systemCodes = new Set(model.brands.map((b) => b.code))
  for (const b of await repo.list<Brand>('brands', { archived: false })) {
    if (systemCodes.has(b.code) && b._id !== sysBrandId(b.code) && !b.origin) {
      await repo.archive('brands', b._id)
      counts.removed++
    }
  }
  return counts
}

/* ── R24 自定义根薄索引：文件为真相源，扫描 custom-edm 根 → 同步 NeDB origin='custom' ──
 * - 行为与系统播种一致（css 就近链内联进 source.css）；
 * - 幂等 + 刷新：已存在实体按文件更新；文件已删的实体从 NeDB 清理；
 * - 邮件编辑器 / 生成逻辑零改动（沿用 origin 字段区分）。 */
const cusFragmentId = (brand: string, fam: string): string => fragmentEntityId(brand, fam, 'custom')
const cusFragmentVersionId = (brand: string, fam: string, dir: string): string =>
  fragmentVersionEntityId(brand, fam, dir, 'custom')
const cusTemplateId = (brand: string, fam: string): string => templateEntityId(brand, fam, 'custom')
const cusTemplateVersionId = (brand: string, fam: string, dir: string): string =>
  templateVersionEntityId(brand, fam, dir, 'custom')

/** 播种 / 同步自定义内容进 NeDB（返回本次新增 / 更新 / 清理条数） */
export async function seedCustomContent(repo: Repository, root: string, systemRoot = root): Promise<SeedCounts & { removed: number }> {
  const counts: SeedCounts & { removed: number } = { brands: 0, fragments: 0, fragmentVersions: 0, templates: 0, templateVersions: 0, removed: 0 }
  const model = await loadEdmModel(root)
  // 期望实体 ID 集合（用于清理已删文件对应的 NeDB 实体）
  const want = {
    brands: new Set<string>(),
    fragments: new Set<string>(),
    fragmentVersions: new Set<string>(),
    templates: new Set<string>(),
    templateVersions: new Set<string>(),
  }

  for (const b of model.brands) {
    const brandId = unifiedBrandId(b.code)
    want.brands.add(brandId)
    const existing = await repo.get<Brand>('brands', brandId)
    if (!existing) {
      await repo.insert<Brand>('brands', { _id: brandId, code: b.code, name: b.meta.name, origin: 'custom' })
      counts.brands++
    } else {
      // 跨根同 code 品牌已由系统播种建立时只刷新名称，保留其 origin（否则清理逻辑会误删）
      await repo.update<Brand>('brands', brandId, { code: b.code, name: b.meta.name })
    }

    for (const fam of b.fragments) {
      const fragId = cusFragmentId(b.code, fam.code)
      want.fragments.add(fragId)
      const existingF = await repo.get<Fragment>('fragments', fragId)
      if (!existingF) {
        await repo.insert<Fragment>('fragments', {
          _id: fragId, brandId, name: fam.meta.name, description: fam.meta.description, type: '' /* #213：片段无 type，DB 字段保留兼容 */, origin: 'custom',
        })
        counts.fragments++
      } else {
        await repo.update<Fragment>('fragments', fragId, { brandId, name: fam.meta.name, description: fam.meta.description, type: '' /* #213：片段无 type，DB 字段保留兼容 */, origin: 'custom' })
      }
      let latestFv: { id: string; version: number } | null = null
      for (const v of fam.versions) {
        const fvId = cusFragmentVersionId(b.code, fam.code, v.dir)
        want.fragmentVersions.add(fvId)
        const n = versionNumberOf(v.dir, v.meta.version)
        const policy = mergeFragmentPolicy(fam.meta.policy, v.meta.policy)
        const patch = {
          fragmentId: fragId, brandId, version: n, label: v.dir || 'default', type: '' /* #213：片段无 type，DB 字段保留兼容 */,
          source: {
            html: (await readText(v.sourcePath)) ?? '',
            css: await versionCss(root, systemRoot, root, b.code, 'fragment', fam.code, v.dir, (await readText(v.sourcePath)) ?? ''),
            cssMode: 'inline' as const,
          },
          policy: { blacklist: policy?.blacklist ?? [], whitelist: policy?.whitelist ?? [] },
          dataSchema: fam.meta.dataSchema,
          fields: v.meta.fields ?? fam.meta.fields ?? undefined,
          sampleData: v.sample ?? undefined,
          origin: 'custom' as const,
        }
        if (!(await repo.get<FragmentVersion>('fragmentVersions', fvId))) {
          await repo.insert<FragmentVersion>('fragmentVersions', { _id: fvId, ...patch })
          counts.fragmentVersions++
        } else {
          await repo.update<FragmentVersion>('fragmentVersions', fvId, patch)
        }
        if (!latestFv || n > latestFv.version) latestFv = { id: fvId, version: n }
      }
      if (latestFv) await repo.update<Fragment>('fragments', fragId, { latestVersionId: latestFv.id })
    }

    for (const fam of b.templates) {
      const tplId = cusTemplateId(b.code, fam.code)
      want.templates.add(tplId)
      const existingT = await repo.get<Template>('templates', tplId)
      if (!existingT) {
        await repo.insert<Template>('templates', {
          _id: tplId, brandId, name: fam.meta.name, description: fam.meta.description, origin: 'custom',
        })
        counts.templates++
      } else {
        await repo.update<Template>('templates', tplId, { brandId, name: fam.meta.name, description: fam.meta.description, origin: 'custom' })
      }
      let latestTv: { id: string; version: number } | null = null
      for (const v of fam.versions) {
        const tvId = cusTemplateVersionId(b.code, fam.code, v.dir)
        want.templateVersions.add(tvId)
        const n = versionNumberOf(v.dir, v.meta.version)
        const html = (await readText(v.sourcePath)) ?? ''
        const patch = {
          templateId: tplId, brandId, version: n, label: v.dir || 'default',
          source: {
            html,
            css: await versionCss(root, systemRoot, root, b.code, 'template', fam.code, v.dir, html),
            cssMode: 'inline' as const,
          },
          slots: versionSlots(root, systemRoot, root, b.code, 'template', fam.code, v.dir, html).map((key) => ({ key, type: '', required: false, multiple: false })),
          dataSchema: fam.meta.dataSchema,
          fields: v.meta.fields ?? undefined,
          sampleData: v.sample ?? undefined,
          origin: 'custom' as const,
        }
        if (!(await repo.get<TemplateVersion>('templateVersions', tvId))) {
          await repo.insert<TemplateVersion>('templateVersions', { _id: tvId, ...patch })
          counts.templateVersions++
        } else {
          await repo.update<TemplateVersion>('templateVersions', tvId, patch)
        }
        if (!latestTv || n > latestTv.version) latestTv = { id: tvId, version: n }
      }
      if (latestTv) await repo.update<Template>('templates', tplId, { latestVersionId: latestTv.id })
    }
  }

  // 清理：NeDB 中 origin=custom 但文件中已不存在的实体（文件删除 → 索引同步清理）
  type SeedEntity = Brand | Fragment | Template | FragmentVersion | TemplateVersion
  for (const coll of ['brands', 'fragments', 'fragmentVersions', 'templates', 'templateVersions'] as const) {
    const existing = await repo.list<SeedEntity>(coll, { origin: 'custom', archived: false })
    for (const doc of existing) {
      if (!want[coll].has(doc._id)) {
        await repo.remove(coll, doc._id)
        counts.removed++
      }
    }
  }

  return counts
}
