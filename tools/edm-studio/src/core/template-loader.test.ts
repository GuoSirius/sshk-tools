import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { TemplateLoader, expandTemplateRefs, extractSlotKeysFromTemplate, memTemplateName, resolveTemplatePath, type TemplateRoots } from './template-loader'
import { renderMail } from './render'
import { resolveCssBundle } from './css-resolve'
import { extractCssHrefs, stripCssLinks } from './css-refs'

const dirs: string[] = []
function tmp(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'sshk-tpl-loader-'))
  dirs.push(d)
  return d
}
function put(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function rootsOf(root: string): TemplateRoots {
  return {
    systemRoot: path.join(root, 'system'),
    customRoot: path.join(root, 'custom'),
    sourceRoot: path.join(root, 'custom'),
    versionDir: path.join(root, 'custom/elab/template/std/v1'),
  }
}

describe('模板 loader 逻辑 URI（需求 2）', () => {
  it('@system/@custom/@root/./ 前缀解析到对应根', () => {
    const root = tmp()
    const r = rootsOf(root)
    expect(resolveTemplatePath('@system/base/master.njk', r)).toBe(path.join(r.systemRoot, 'base/master.njk'))
    expect(resolveTemplatePath('@custom/x.njk', r)).toBe(path.join(r.customRoot, 'x.njk'))
    expect(resolveTemplatePath('@root/y.njk', r)).toBe(path.join(r.sourceRoot, 'y.njk'))
    expect(resolveTemplatePath('./css/z.njk', r)).toBe(path.join(r.versionDir, 'css/z.njk'))
  })

  it('允许 .. 上溯但兜底限根内；越界拒绝；外链拒绝', () => {
    const root = tmp()
    const r = rootsOf(root)
    expect(resolveTemplatePath('@system/base/../master.njk', r)).toBe(path.join(r.systemRoot, 'master.njk'))
    expect(() => resolveTemplatePath('@system/../../outside.njk', r)).toThrow('越出')
    expect(resolveTemplatePath('https://x/y.njk', r)).toBeNull()
  })

  it('磁盘优先、内存回落（Q2）', () => {
    const root = tmp()
    const r = rootsOf(root)
    const mem = new Map<string, string>()
    const key = memTemplateName('child')
    mem.set('child', '<b>from-memory</b>')
    const loader = new TemplateLoader(r, mem)
    // 内存命中
    expect(loader.getSource(key)?.src).toBe('<b>from-memory</b>')
    // 磁盘命中
    const disk = path.join(r.systemRoot, 'disk.njk')
    put(disk, '<i>from-disk</i>')
    expect(loader.getSource('@system/disk.njk')?.src).toBe('<i>from-disk</i>')
    // 都不存在 → nunjucks Loader 契约抛 Template not found
    expect(() => loader.getSource('@system/nope.njk')).toThrow('Template not found')
  })
})

describe('extends / include 跨文件渲染（需求 2）', () => {
  it('extends 母版 + block 覆盖走 loader 解析 @system 路径', async () => {
    const root = tmp()
    const r = rootsOf(root)
    put(path.join(r.systemRoot, 'base/master.njk'), '<html><head>{{ meta.favicon }}</head><body>{% block content %}默认{% endblock %}</body></html>')
    const stages = await renderMail({
      templateHtml: "{% extends '@system/base/master.njk' %}{% block content %}子模板内容{% endblock %}",
      bindings: {},
      data: {},
      render: { strict: false, autoEscape: true },
      roots: r,
      meta: { brand: { code: 'b', name: 'B', favicon: 'x.ico' } },
    })
    expect(stages.assembled).toContain('x.ico')
    expect(stages.assembled).toContain('子模板内容')
    expect(stages.assembled).not.toContain('默认')
  })

  it('磁盘优先：templateName 提供时以磁盘源码为准', async () => {
    const root = tmp()
    const r = rootsOf(root)
    put(path.join(r.customRoot, 'main.njk'), '<p>磁盘源码</p>')
    const stages = await renderMail({
      templateHtml: '<p>内存源码</p>',
      bindings: {},
      data: {},
      render: { strict: false, autoEscape: true },
      roots: r,
      templateName: '@root/main.njk',
    })
    expect(stages.assembled).toContain('磁盘源码')
    expect(stages.assembled).not.toContain('内存源码')
  })

  it('include 嵌套解析（内存注册子模板）', async () => {
    const root = tmp()
    const r = rootsOf(root)
    const mem = new Map<string, string>()
    mem.set('frag', '<em>{{ title }}</em>')
    const stages = await renderMail({
      templateHtml: `<div>{% include '${memTemplateName('frag')}' %}</div>`,
      bindings: {},
      data: { title: '嵌套' },
      render: { strict: false, autoEscape: true },
      roots: r,
      memoryTemplates: mem,
    })
    expect(stages.assembled).toContain('<em>嵌套</em>')
  })
})

describe('extends + block css 收集（2026-11-30 修复）', () => {
  it('母版 block 的 <link> 经展开后能被 CSS 提取；slot 变量不被展开求值', async () => {
    const root = tmp()
    const r = rootsOf(root)
    // 母版：block 内放 base.css，block 外放 layout.css
    put(path.join(r.systemRoot, 'base/master.njk'),
      '<head><link rel="stylesheet" href="@system/css/layout.css" />{% block css %}<link rel="stylesheet" href="@system/css/base.css" />{% endblock %}</head><body class="child">{{ slot_body | safe }}</body>')
    put(path.join(r.systemRoot, 'css/layout.css'), '.layout{color:red}')
    put(path.join(r.systemRoot, 'css/base.css'), '.base{color:blue}')

    const child = "{% extends '@system/base/master.njk' %}{% block css %}<link rel=\"stylesheet\" href=\"@system/css/child.css\" />{% endblock %}"
    put(path.join(r.systemRoot, 'css/child.css'), '.child{color:green}')

    // ① 展开：母版 block 已被子模板 block 覆盖 → 子模板的 link 可见，母版 block 里的 link 被替换
    const expanded = expandTemplateRefs(child, r)
    expect(expanded).toContain('child.css')
    expect(expanded).not.toContain('base.css')
    // block 外的 layout.css 仍保留（母版全局样式）
    expect(expanded).toContain('layout.css')

    // ② CSS 提取走展开源码，剥离走原始源码（slot 占位符不被求值成空）
    const bundle = await resolveCssBundle({
      sources: [{ html: child, ctx: r, extractHtml: expanded }],
    })
    expect(extractCssHrefs(bundle.htmls[0]!)).toEqual([])
    expect(bundle.htmls[0]).toContain('{% block css %}')
    expect(bundle.css).toContain('.child{color:green}')
    expect(bundle.css).toContain('.layout{color:red}')
    expect(bundle.css).not.toContain('.base{color:blue}')

    // ③ 渲染仍走原始源码（slot 保留）；渲染后剥离母版逻辑 URI link
    const stages = await renderMail({
      templateHtml: bundle.htmls[0]!,
      bindings: { body: '<b>正文</b>' },
      data: {},
      render: { strict: false, autoEscape: true },
      cssBundle: bundle.css,
      roots: r,
    })
    expect(stages.assembled).toContain('<b>正文</b>')
    expect(stripCssLinks(stages.assembled)).toBe(stages.assembled)
    expect(stages.inlined).not.toContain('<style>')
    expect(stages.final.replace(/\s/g, '')).toContain('color:green')
  })

  it('展开失败（母版缺失）时回退原始源码，CSS 提取不中断', () => {
    const root = tmp()
    const r = rootsOf(root)
    const child = "{% extends '@system/not-exist.njk' %}<link rel=\"stylesheet\" href=\"@system/css/fallback.css\" />"
    const expanded = expandTemplateRefs(child, r)
    expect(expanded).toBe(child)
  })
})

describe('继承感知的 slot 提取（2026-11-30 extends 模板插槽区消失修复）', () => {
  it('子模板 extends 母版时，slot 清单来自母版且保持出现顺序', () => {
    const root = tmp()
    const r = rootsOf(root)
    put(path.join(r.systemRoot, 'base/master.njk'),
      '<head>{% block css %}<link rel="stylesheet" href="@system/css/base.css" />{% endblock %}</head>' +
      '<body>{{ slot_header | safe }}{{ slot_body | safe }}{{ slot_footer | safe }}</body>')
    const child = "{% extends '@system/base/master.njk' %}{% block css %}<link rel=\"stylesheet\" href=\"@root/procell.css\" />{% endblock %}"
    expect(extractSlotKeysFromTemplate(child, r)).toEqual(['header', 'body', 'footer'])
  })

  it('无 extends 时行为与原 extractSlotKeysFromSource 一致（slot 表达式不被求值）', () => {
    const root = tmp()
    const r = rootsOf(root)
    const src = '<div>{{ slot_body | safe }}</div><div>{{ slot_header }}</div>'
    expect(extractSlotKeysFromTemplate(src, r)).toEqual(['body', 'header'])
  })

  it('include 引入的 slot 也能提取', () => {
    const root = tmp()
    const r = rootsOf(root)
    put(path.join(r.versionDir, 'slots.njk'), '{{ slot_promo | safe }}')
    const src = "<div>{% include './slots.njk' %}</div><div>{{ slot_body | safe }}</div>"
    expect(extractSlotKeysFromTemplate(src, r)).toEqual(['promo', 'body'])
  })

  it('母版缺失时回退原始源码提取，不抛错', () => {
    const root = tmp()
    const r = rootsOf(root)
    const child = "{% extends '@system/not-exist.njk' %}{{ slot_body | safe }}"
    expect(extractSlotKeysFromTemplate(child, r)).toEqual(['body'])
  })
})
