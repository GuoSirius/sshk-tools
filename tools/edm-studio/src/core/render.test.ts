import { describe, expect, it } from 'vitest'
import { renderFragment, renderFragmentHtml, renderMail } from './render'
import { fillDeclaredFields } from './import-llm-spec.js'

describe('三阶段渲染管线（数据契约 §7）', () => {
  it('槽位注入 + CSS 内联 + 压缩', async () => {
    const stages = await renderMail({
      templateHtml: '<table><tr><td>{{ slot_header | safe }}</td></tr><tr><td>{{ name }}</td></tr><style>td{color:red}</style></table>',
      bindings: { header: '<b>12月营销</b>' },
      data: { name: '狼哥' },
      render: { strict: false, autoEscape: true },
    })
    expect(stages.assembled).toContain('<b>12月营销</b>')
    expect(stages.assembled).toContain('狼哥')
    // juice 内联后 style 标签内容落到元素 style 属性
    expect(stages.inlined).not.toContain('<style>')
    expect(stages.inlined.replace(/\s/g, '').toLowerCase()).toContain('color:red')
    // final 已压缩
    expect(stages.final.length).toBeLessThanOrEqual(stages.inlined.length)
    expect(stages.sourceHash).toMatch(/^sha256:/)
  })

  it('autoEscape 阻断数据中的 HTML 注入', async () => {
    const stages = await renderMail({
      templateHtml: '<p>{{ name }}</p>',
      bindings: {},
      data: { name: '<script>alert(1)</script>' },
      render: { strict: false, autoEscape: true },
    })
    expect(stages.assembled).not.toContain('<script>')
    expect(stages.assembled).toContain('&lt;script&gt;')
  })

  it('strict 模式未定义变量报错', async () => {
    await expect(
      renderMail({
        templateHtml: '<p>{{ missing }}</p>',
        bindings: {},
        data: {},
        render: { strict: true, autoEscape: true },
      }),
    ).rejects.toThrow()
  })

  it('strict 错误带模板名/行号/字段名（2026-12-04 用户：所有渲染点可定位）', async () => {
    const tpl = Array.from({ length: 21 }, (_, i) => (i === 20 ? '<title>{{ subject }}</title>' : `line${i + 1}`)).join('\n')
    await expect(
      renderMail({
        templateHtml: tpl, bindings: {}, data: {},
        render: { strict: true, autoEscape: true },
        label: '标准默认骨架', fields: [{ key: 'subject', label: '邮件主题' }],
      }),
    ).rejects.toThrow('模板「标准默认骨架」第 21 行字段「subject / 邮件主题」未填或缺失声明')
  })

  it('片段 strict 错误带片段名/字段名', async () => {
    expect(() => renderFragmentHtml({
      html: '<p>{{ title }}</p>', data: {},
      render: { strict: true, autoEscape: true },
      label: 'image-card（body）', fields: [{ key: 'title', label: '标题' }],
    })).toThrow('片段「image-card（body）」第 1 行字段「title / 标题」未填或缺失声明')
  })

  it('补齐字段声明后 strict 渲染通过（2026-12-04 导入向导生成失败回归）', async () => {
    const fields = [{ key: 'subject', type: 'input' }, { key: 'lists', type: 'repeater' }]
    const data = fillDeclaredFields(fields, {})
    const stages = await renderMail({
      templateHtml: '<title>{{ subject }}</title>{% for row in lists %}<p>{{ row.title }}</p>{% endfor %}',
      bindings: {},
      data,
      render: { strict: true, autoEscape: true },
    })
    expect(stages.assembled).toContain('<title></title>')
    expect(data).toEqual({ subject: '', lists: [] })
  })

  it('renderFragment 渲染片段数据', () => {
    expect(renderFragment('<li>{{ title }}</li>', { title: '产品A' })).toContain('产品A')
  })
})

describe('njk 分层上下文（2026-11-25 修订 1/13）', () => {
  it('模板 meta.* 命名空间注入 + favicon 继承链（版本→族→类型→品牌）', async () => {
    const stages = await renderMail({
      templateHtml: '<link rel="shortcut icon" href="{{ meta.favicon }}" /><p>{{ meta.family.code }}</p><p>{{ subject }}</p>',
      bindings: {},
      data: { subject: '标题' },
      render: { strict: false, autoEscape: true },
      meta: {
        brand: { code: 'elabscience', name: 'Elab', favicon: 'brand.ico' },
        family: { code: 'standard', name: '标准' },
        version: { code: 'v1', name: 'V1', favicon: 'v1.ico' },
      },
    })
    expect(stages.assembled).toContain('href="v1.ico"')
    expect(stages.assembled).toContain('<p>standard</p>')
    expect(stages.assembled).toContain('<p>标题</p>')
  })

  it('meta.favicon 无继承值时为空串，strict 模式不抛错', async () => {
    const stages = await renderMail({
      templateHtml: '<p>[{{ meta.favicon }}]</p>',
      bindings: {},
      data: {},
      render: { strict: true, autoEscape: true },
    })
    expect(stages.assembled).toContain('[]')
  })

  it('renderFragmentHtml：片段 meta.* + template.* 命名空间隔离，同名字段不覆盖', () => {
    const out = renderFragmentHtml({
      html: '<p>{{ title }}</p><p>{{ meta.family.code }}</p><p>{{ template.title }}</p><p>{{ template.meta.family.code }}</p>',
      data: { title: '片段标题' },
      meta: { family: { code: 'frag', name: '片段族' } },
      templateCtx: { title: '模板标题', meta: { family: { code: 'tpl', name: '模板族' } } },
      render: { strict: false, autoEscape: true },
    })
    expect(out).toContain('<p>片段标题</p>')
    expect(out).toContain('<p>frag</p>')
    expect(out).toContain('<p>模板标题</p>')
    expect(out).toContain('<p>tpl</p>')
  })

  it('片段独立渲染（无模板 ctx）：template 为空对象，if 守卫为假不抛', () => {
    const out = renderFragmentHtml({
      html: '<p>{{ title }}</p>{% if template %}<b>{{ template.title }}</b>{% endif %}',
      data: { title: '独立片段' },
      render: { strict: false, autoEscape: true },
    })
    expect(out).toContain('<p>独立片段</p>')
    expect(out).not.toContain('<b>')
  })
})

describe('富文本空值归一（2026-12-04 literatureSummary 空块误渲染）', () => {
  const tpl = 'A{% if summary %}B{% endif %}C'

  it('删空后回写的空标签在片段/模板里都判假', () => {
    expect(renderFragmentHtml({ html: tpl, data: { summary: '<p><br></p>' }, render: { strict: false, autoEscape: true } }))
      .toBe('AC')
    expect(renderFragmentHtml({ html: tpl, data: { summary: '<p>&nbsp;</p>' }, render: { strict: false, autoEscape: true } }))
      .toBe('AC')
  })

  it('有可见内容（含纯图片）仍判真', () => {
    expect(renderFragmentHtml({ html: tpl, data: { summary: '<p>文献小结</p>' }, render: { strict: false, autoEscape: true } }))
      .toBe('ABC')
    expect(renderFragmentHtml({ html: tpl, data: { summary: '<p><img src="x.png"></p>' }, render: { strict: false, autoEscape: true } }))
      .toBe('ABC')
  })

  it('模板渲染与 repeater 行内富文本同样归一', async () => {
    const stages = await renderMail({
      templateHtml: '{% if summary %}<p>{{ summary | safe }}</p>{% endif %}{% for row in rows %}{% if row.note %}X{% endif %}{% endfor %}',
      bindings: {},
      data: { summary: '<p><br></p>', rows: [{ note: '<p><br></p>' }, { note: '<p>有字</p>' }] },
      render: { strict: false, autoEscape: true },
    })
    expect(stages.assembled).toBe('X')
  })

  it('模板可显式调用 hasContent / isBlank filter（bindings 未归一也按视觉判空）', async () => {
    const empty = await renderMail({
      templateHtml: '{% if slot_x | hasContent %}有{% endif %}{% if slot_y | isBlank %}空{% endif %}',
      bindings: { x: '<p><br></p>', y: '<p><br></p>' },
      data: {},
      render: { strict: false, autoEscape: true },
    })
    expect(empty.assembled).toBe('空')
    const filled = await renderMail({
      templateHtml: '{% if slot_x | hasContent %}有{% endif %}{% if slot_y | isBlank %}空{% endif %}',
      bindings: { x: '<p>正文</p>', y: '<p>正文</p>' },
      data: {},
      render: { strict: false, autoEscape: true },
    })
    expect(filled.assembled).toBe('有')
  })

  it('strict 模式缺字段不被归一成空串，仍能定位错误', async () => {
    await expect(renderMail({
      templateHtml: '{{ missing }}', bindings: {}, data: {},
      render: { strict: true, autoEscape: true },
    })).rejects.toThrow()
  })
})

describe('juice 全套邮件兼容选项（#210，对齐 juice-email-cli 默认配置）', () => {
  it('img 宽高补 HTML 属性、table 样式转 bgcolor、CSS 变量解析、伪元素 span 化', async () => {
    const stages = await renderMail({
      templateHtml: `<style>
:root{--brand:#123456}
.badge::before{content:"★";color:red}
img.hero{width:120px;height:60px}
table.t{background-color:#eee}
</style><p class="badge" style="color:var(--brand)">Hi</p><img class="hero" src="x.png"><table class="t"><tr><td>c</td></tr></table>`,
      bindings: {},
      data: {},
      render: { strict: false, autoEscape: true },
    })
    // applyWidthAttributes / applyHeightAttributes
    expect(stages.inlined).toContain('width="120"')
    expect(stages.inlined).toContain('height="60"')
    // applyAttributesTableElements
    expect(stages.inlined.toLowerCase()).toMatch(/bgcolor="#eee"/)
    // resolveCSSVariables：var() 已被替换成具体色值
    expect(stages.inlined).not.toContain('var(--brand)')
    expect(stages.inlined).toContain('#123456')
    // inlinePseudoElements：::before 内容作为可见 span 插入
    expect(stages.inlined).toMatch(/<span[^>]*>★<\/span>/)
  })

  it('保留 @font-face/@keyframes/@media/伪类/preservedSelectors，其余 style 仍被移除内联', async () => {
    const stages = await renderMail({
      templateHtml: `<style>
td{color:red}
a:hover{color:blue}
.gmail-fix{letter-spacing:0}
@font-face{font-family:X;src:url(x.woff)}
@keyframes spin{to{transform:rotate(360deg)}}
@media screen and (max-width:600px){td{color:green}}
</style><table><tr><td>c</td></tr></table>`,
      bindings: {},
      data: {},
      render: { strict: false, autoEscape: true },
    })
    const kept = stages.inlined
    // 保留块存在（preserveFontFaces / preserveKeyFrames / preserveMediaQueries / preservePseudos / preservedSelectors）
    expect(kept).toContain('@font-face')
    expect(kept).toContain('@keyframes')
    expect(kept).toContain('@media')
    expect(kept).toContain(':hover')
    expect(kept).toContain('.gmail-fix')
    // 普通规则已内联到元素、未残留在 style 块
    expect(kept.replace(/\s/g, '').toLowerCase()).toContain('color:red')
  })
})
