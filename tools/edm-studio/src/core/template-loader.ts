/**
 * Nunjucks 模板 loader（2026-11-25 需求 2：extends / include / import）：
 * 复用 CSS 逻辑 URI 同一套前缀语义，让用户心智一致：
 *   @system/…  系统资产根
 *   @custom/…  自定义资产根
 *   @root/…    当前来源根（系统/自定义自动判断）
 *   ./…        当前版本目录（允许 ../ 上溯，兜底限来源根内）
 * 无落盘路径的模板（DB 字符串源码）注册进内存表，磁盘优先、内存回落（Q2 已拍板）。
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import nunjucks from 'nunjucks'
import { extractSlotKeysFromSource } from './slots.js'
import { registerRenderFilters } from './render-data.js'

export interface TemplateRoots {
  systemRoot: string
  customRoot: string
  sourceRoot: string
  /** 当前模板所在版本目录（./ 与裸路径基准） */
  versionDir: string
}

/** 内存模板表：name → njk 源码（磁盘无落盘路径时的回落，Q2） */
export type MemoryTemplates = Map<string, string>

const MEM_PREFIX = '@mem/'

/**
 * 逻辑模板名 → 绝对路径；越出对应根拒绝（防目录穿越），外链一律拒绝。
 * 与 css-refs.resolveCssRef 同口径：允许 .. 上溯，normalize 后兜底限根。
 */
export function resolveTemplatePath(name: string, roots: TemplateRoots): string | null {
  const n = name.trim()
  if (/^(https?:|data:|file:)/i.test(n)) return null
  const pick = (base: string, rest: string, scope: string, guardRoot = base): string => {
    const resolved = path.resolve(path.resolve(base), rest.replace(/^\/+/, ''))
    const root = path.resolve(guardRoot)
    if (resolved !== root && !resolved.startsWith(root + path.sep)) {
      throw new Error(`模板引用越出 ${scope} 根：${name}`)
    }
    return resolved
  }
  if (n.startsWith('@system/')) return pick(roots.systemRoot, n.slice('@system/'.length), '@system')
  if (n.startsWith('@custom/')) return pick(roots.customRoot, n.slice('@custom/'.length), '@custom')
  if (n.startsWith('@root/')) return pick(roots.sourceRoot, n.slice('@root/'.length), '@root')
  return pick(roots.versionDir, n.replace(/^\.\//, ''), '@root', roots.sourceRoot)
}

/** 磁盘优先 + 内存回落的 nunjucks Loader（getSource 同步，符合 nunjucks Loader 契约） */
export class TemplateLoader implements nunjucks.ILoader {
  constructor(
    private readonly roots: TemplateRoots,
    private readonly memory: MemoryTemplates = new Map(),
  ) {}

  getSource(name: string): { src: string; path: string; noCache: boolean } {
    // 内存模板显式优先命中（@mem/xxx 或注册名）
    const memKey = name.startsWith(MEM_PREFIX) ? name.slice(MEM_PREFIX.length) : name
    const mem = this.memory.get(memKey)
    if (mem !== undefined) return { src: mem, path: `${MEM_PREFIX}${memKey}`, noCache: true }
    try {
      const abs = resolveTemplatePath(name, this.roots)
      if (abs && existsSync(abs)) return { src: readFileSync(abs, 'utf8'), path: abs, noCache: true }
    } catch {
      // 越权路径按找不到处理（nunjucks Loader 契约：找不到抛错，不返回 null）
    }
    throw new Error(`Template not found: ${name}`)
  }
}

/** 生成一个内存模板注册名（与主模板 sourcePath 区分，避免磁盘路径冲突） */
export function memTemplateName(key: string): string {
  return `${MEM_PREFIX}${key}`
}

/**
 * 展开模板继承链（extends / include / import）为完整 HTML，**仅用于 CSS 引用提取**。
 *
 * 背景（2026-11-30 block css 失效修复）：CSS 预处理必须看到母版 block 里的 <link>。
 * 若在原始子模板源码上直接提取，extends 未展开 → 只看到子模板 block 内容，
 * stripCssLinks 剥离后又会让 nunjucks 渲染时空 block 覆盖母版 —— CSS 彻底丢失。
 *
 * 口径：
 * - 独立 Environment（strict=false / autoescape=false）+ 空 ctx，只展开结构不求值数据；
 * - 结果**不可**作为渲染输入（{{ slot_* }} / {{ leftGap }} 等已被求值成空），渲染仍走原始源码；
 * - 展开失败（母版缺失/语法错）回退原始源码并告警，保证 CSS 提取不中断。
 */
export function expandTemplateRefs(
  source: string,
  roots: TemplateRoots,
  memory: MemoryTemplates = new Map(),
): string {
  if (!/\{%\s*(extends|include|import)\b/.test(source)) return source
  try {
    const env = new nunjucks.Environment(new TemplateLoader(roots, memory), {
      throwOnUndefined: false,
      autoescape: false,
    })
    // 模板若用 hasContent/isBlank 做结构判断，展开阶段也要认识 filter，否则整链回退原始源码
    registerRenderFilters(env)
    return env.renderString(source, {})
  } catch (err) {
    console.warn(`[edm] 模板继承展开失败，CSS 引用按原始源码收集：${(err as Error).message.split('\n')[0]}`)
    return source
  }
}

/**
 * 插槽表达式在「结构展开」阶段的临时哨兵：把 `{{ slot_x | safe }}` 换成纯文本，
 * 避免空 ctx 的 nunjucks 展开把 slot 求值成空（结果便无法再提取 slot_*）。
 * 母版 njk 经 loader 读入时同样 masking，故 extends 继承来的 slot 也保留。
 */
const SLOT_EXPR_RE = /\{\{\s*slot_([A-Za-z_][\w-]*)\s*(?:\|[^\}]*)?\}\}/g
const SLOT_SENTINEL_PREFIX = '@@EDMSLOT_'
const SLOT_SENTINEL_SUFFIX = '@@'

function maskSlotExprs(src: string): string {
  return src.replace(SLOT_EXPR_RE, (_all, key: string) => `${SLOT_SENTINEL_PREFIX}${key}${SLOT_SENTINEL_SUFFIX}`)
}

/** 哨兵 → slot key，展开后按出现顺序去重；同时兼容未被 mask 的真实 `{{ slot_* }}` */
function slotKeysFromExpanded(html: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const re = new RegExp(`${SLOT_SENTINEL_PREFIX}([A-Za-z_][\\w-]*)${SLOT_SENTINEL_SUFFIX}`, 'g')
  for (const m of html.matchAll(re)) {
    const key = m[1]
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(key)
  }
  // 母版/子模板里若有 mask 正则未覆盖的写法（如带空白的过滤器链），回落原始提取作为补充
  for (const key of extractSlotKeysFromSource(html)) {
    if (!seen.has(key)) { seen.add(key); out.push(key) }
  }
  return out
}

/**
 * 继承感知的 slot 提取（2026-11-30 extends 模板插槽区消失修复）。
 *
 * 背景：#213 定「njk 源码为 slot 唯一真相源」，但 `extractSlotKeysFromSource` 只扫单文件源码；
 * 子模板改为 `{% extends %}` 后 slot_* 只在母版，静态扫描得到空清单 → 片段预览不显示插槽区。
 *
 * 口径：与 CSS 提取（expandTemplateRefs）同样先展开继承结构，但**不能**用其空 ctx 结果——
 * 那会把 `{{ slot_x | safe }}` 求值成空。此处用带哨兵的 loader，把每个 slot 表达式替换为纯文本后
 * 再展开，母版继承来的 slot 同样以哨兵形式出现在结果里，最后按出现顺序还原为 key。
 * 失败（母版缺失/语法错）回退原始源码提取，保证不中断。
 */
export function extractSlotKeysFromTemplate(
  source: string,
  roots: TemplateRoots,
  memory: MemoryTemplates = new Map(),
): string[] {
  if (!/\{%\s*(extends|include|import)\b/.test(source)) return extractSlotKeysFromSource(source)
  try {
    const base = new TemplateLoader(roots, memory)
    const loader: nunjucks.ILoader = {
      getSource(name) {
        const got = base.getSource(name)
        return { ...got, src: maskSlotExprs(got.src) }
      },
    }
    const env = new nunjucks.Environment(loader, { throwOnUndefined: false, autoescape: false })
    registerRenderFilters(env)
    const expanded = env.renderString(maskSlotExprs(source), {})
    return slotKeysFromExpanded(expanded)
  } catch (err) {
    console.warn(`[edm] 插槽继承展开失败，按原始源码提取：${(err as Error).message.split('\n')[0]}`)
    return extractSlotKeysFromSource(source)
  }
}
