import { describe, expect, it } from 'vitest'
import type { FieldDef } from '@sshk/form-schema'
import type { ExcelCell } from './import-excel.js'
import { coerceFieldValueFor, fillDeclaredFields, fieldSkeletonText, fieldSpecOf, groupExcelRows, stripUnknownImageUrls, versionSkeletonText } from './import-llm-spec.js'

describe('fieldSpecOf', () => {
  it('普通字段只带 key/label/type；容器字段展开 itemFields/columns 子结构', () => {
    const fields: FieldDef[] = [
      { key: 'title', label: '标题', type: 'input', required: true, placeholder: '请输入' },
      { key: 'sep', label: '分组', type: 'section' },
      {
        key: 'lists', label: '列表', type: 'repeater', minRows: 1, maxRows: 6,
        itemFields: [
          { key: 'title', label: '条目标题', type: 'input' },
          { key: 'url', label: '链接', type: 'url' },
          { key: 'sep2', label: 'x', type: 'section' },
        ],
      },
      {
        key: 'grid', label: '表格', type: 'table',
        columns: [{ key: 'name', label: '名称', cellType: 'input' }, { key: 'link', label: '链接', cellType: 'url' }],
      },
    ]
    const spec = fieldSpecOf(fields)
    expect(spec).toHaveLength(3) // section 剔除
    expect(spec[0]).toEqual({ key: 'title', label: '标题', type: 'input', required: true, placeholder: '请输入' })
    const rep = spec[1]!
    expect(rep.type).toBe('repeater')
    expect(rep.itemFields).toEqual([
      { key: 'title', label: '条目标题', type: 'input' },
      { key: 'url', label: '链接', type: 'url' },
    ])
    // columns 子规格统一为 LlmFieldSpec 形态（type 字段），递归展开可见
    expect(spec[2]!.columns).toEqual([
      { key: 'name', label: '名称', type: 'input' },
      { key: 'link', label: '链接', type: 'url' },
    ])
  })

  it('嵌套 repeater 递归展开（procell image-card 描述缺失实锤）：模型能看到子键 value', () => {
    const fields: FieldDef[] = [
      {
        key: 'lists', label: '列表', type: 'repeater',
        itemFields: [
          { key: 'title', label: '标题', type: 'input' },
          { key: 'description', label: '描述', type: 'repeater', itemFields: [{ key: 'value', label: '描述项', type: 'textarea' }] },
        ],
      },
    ]
    const spec = fieldSpecOf(fields)
    expect(spec[0]!.itemFields).toEqual([
      { key: 'title', label: '标题', type: 'input' },
      {
        key: 'description', label: '描述', type: 'repeater',
        itemFields: [{ key: 'value', label: '描述项', type: 'textarea' }],
      },
    ])
    // fieldSkeletonText 同口径递归
    const skeleton = fieldSkeletonText(fields)
    expect(skeleton).toEqual(['lists(repeater)[title(input),description(repeater)[value(textarea)]]'])
  })

  it('无 itemFields/columns 的字段输出 undefined（不给模型噪音）', () => {
    const spec = fieldSpecOf([{ key: 'img', label: '图', type: 'image' }])
    expect(spec[0]).toEqual({ key: 'img', label: '图', type: 'image' })
  })
})

describe('groupExcelRows', () => {
  const cell = (ref: string, row: number, col: number, value: string, link?: string): ExcelCell =>
    link ? { ref, row, col, value, link } : { ref, row, col, value }

  it('按行分组（row 转 1 基），单元格保留坐标与超链接', () => {
    const rows = groupExcelRows([
      cell('A1', 0, 0, '标题'),
      cell('B1', 0, 1, '链接'),
      cell('A2', 1, 0, '文献A'),
      cell('B2', 1, 1, '文献A标题', 'https://x.test/a'),
    ])
    expect(rows).toEqual([
      { row: 1, cells: [{ ref: 'A1', value: '标题' }, { ref: 'B1', value: '链接' }] },
      { row: 2, cells: [{ ref: 'A2', value: '文献A' }, { ref: 'B2', value: '文献A标题', link: 'https://x.test/a' }] },
    ])
  })

  it('maxCells 截断且行序稳定', () => {
    const cells: ExcelCell[] = []
    for (let r = 0; r < 10; r++) cells.push(cell(`A${r + 1}`, r, 0, `v${r}`))
    const rows = groupExcelRows(cells, 3)
    expect(rows).toHaveLength(3)
    expect(rows.map((r) => r.row)).toEqual([1, 2, 3])
  })

  it('空输入返回空数组', () => {
    expect(groupExcelRows([])).toEqual([])
  })
})

describe('coerceFieldValueFor', () => {
  const repeaterField: FieldDef = { key: 'lists', label: '列表', type: 'repeater', itemFields: [{ key: 'link', label: '链接', type: 'url' }] }
  const imageList: FieldDef = { key: 'imgs', label: '图集', type: 'image-list' }
  const input: FieldDef = { key: 'title', label: '标题', type: 'input' }

  it('repeater：对象行与字符串行混合 → 对象行优先，字符串行丢弃（混入噪音不救）', () => {
    const v = coerceFieldValueFor(repeaterField, [
      { link: 'https://x.test/a' },
      'https://x.test/bad-row',
      'https://x.test/another',
      { title: 'ok' },
    ])
    expect(v).toEqual([{ link: 'https://x.test/a' }, { title: 'ok' }])
  })

  it('repeater：全为字符串行且子字段有唯一文本子键 → 包装成对象行（嵌套描述 repeater 救回通道，2026-12-04 描述总是缺失实锤）', () => {
    expect(coerceFieldValueFor(repeaterField, 'https://x.test/only')).toEqual([{ link: 'https://x.test/only' }])
    expect(coerceFieldValueFor(repeaterField, ['a', 'b'])).toEqual([{ link: 'a' }, { link: 'b' }])
  })

  it('repeater：全为字符串行且多字段无唯一文本子键 → 空数组（无法可靠归属，宁缺毋滥）', () => {
    const cardField: FieldDef = {
      key: 'lists', label: '列表', type: 'repeater',
      itemFields: [
        { key: 'image', label: '图片', type: 'image' },
        { key: 'title', label: '标题', type: 'input' },
        { key: 'description', label: '描述', type: 'textarea' },
      ],
    }
    expect(coerceFieldValueFor(cardField, ['一段文字', '另一段'])).toEqual([])
  })

  it('repeater：JSON 字符串还原数组后再按行清洗', () => {
    expect(coerceFieldValueFor(repeaterField, '[{"link":"https://x.test/a"},{"link":"https://x.test/b"}]'))
      .toEqual([{ link: 'https://x.test/a' }, { link: 'https://x.test/b' }])
  })

  it('image-list：元素是字符串，裸单值包一层数组合法保留', () => {
    expect(coerceFieldValueFor(imageList, 'https://x.test/a.png')).toEqual(['https://x.test/a.png'])
    expect(coerceFieldValueFor(imageList, ['https://x.test/a.png', 'https://x.test/b.png'])).toEqual(['https://x.test/a.png', 'https://x.test/b.png'])
  })

  it('标量字段：对象/数组拒收返回 undefined（防 [object Object]）', () => {
    expect(coerceFieldValueFor(input, { a: 1 })).toBeUndefined()
    expect(coerceFieldValueFor(input, ['x'])).toBeUndefined()
    expect(coerceFieldValueFor(input, '标题文本')).toBe('标题文本')
  })

  it('repeater：模型用中文 label 当键（image-card 实测空行根因）→ 映射回 itemFields 的 key', () => {
    const cardField: FieldDef = {
      key: 'lists', label: '列表', type: 'repeater',
      itemFields: [
        { key: 'image', label: '图片', type: 'image' },
        { key: 'title', label: '标题', type: 'input' },
        { key: 'description', label: '描述', type: 'textarea' },
        { key: 'link', label: '链接', type: 'url' },
        { key: 'buttonText', label: '按钮文本', type: 'input' },
      ],
    }
    expect(coerceFieldValueFor(cardField, [
      { '图片': 'https://x.test/a.png', '标题': 'Free Energy Metabolism Guide', '描述': 'Complete workflows', '链接': 'https://x.test/guide', '按钮文本': 'Download' },
      { image: 'https://x.test/b.png', title: 'Cell Metabolism', link: 'https://x.test/b', buttonText: 'Read More' },
    ])).toEqual([
      { image: 'https://x.test/a.png', title: 'Free Energy Metabolism Guide', description: 'Complete workflows', link: 'https://x.test/guide', buttonText: 'Download' },
      { image: 'https://x.test/b.png', title: 'Cell Metabolism', link: 'https://x.test/b', buttonText: 'Read More' },
    ])
  })

  it('procell image-card 实锤场景：行内 description(repeater)[value] 被模型填成字符串 → 递归清洗包装成 [{value}] 而非丢弃', () => {
    const procellCard: FieldDef = {
      key: 'lists', label: '列表', type: 'repeater',
      itemFields: [
        { key: 'image', label: '图片', type: 'image' },
        { key: 'application', label: '应用', type: 'input' },
        { key: 'title', label: '标题', type: 'input' },
        { key: 'description', label: '描述', type: 'repeater', itemFields: [{ key: 'value', label: '描述项', type: 'textarea' }] },
        { key: 'link', label: '链接', type: 'url' },
        { key: 'buttonText', label: '按钮文本', type: 'input' },
      ],
    }
    const v = coerceFieldValueFor(procellCard, [
      {
        image: 'https://x.test/a.png',
        application: 'ANIMAL ORIGIN-FREE',
        title: 'Recombinant Trypsin Solutions',
        description: 'Support your animal origin–free workflow with mild dissociation.',
        link: 'https://x.test/a',
        buttonText: 'View More',
      },
    ]) as Record<string, unknown>[]
    expect(v).toHaveLength(1)
    expect(v[0]!['application']).toBe('ANIMAL ORIGIN-FREE')
    expect(v[0]!['description']).toEqual([{ value: 'Support your animal origin–free workflow with mild dissociation.' }])
  })

  it('repeater 行内子键递归清洗：嵌套 children 对象行保留、标量子键拒收对象', () => {
    const summaryField: FieldDef = {
      key: 'summaryLists', label: '摘要列表', type: 'repeater',
      itemFields: [
        { key: 'value', label: '摘要项', type: 'textarea' },
        { key: 'children', label: '子项', type: 'repeater', itemFields: [{ key: 'value', label: '值', type: 'textarea' }] },
      ],
    }
    const v = coerceFieldValueFor(summaryField, [
      { value: '导语', children: [{ value: '要点1' }, { value: { bad: 1 } }] },
      '裸字符串行',
    ]) as Record<string, unknown>[]
    expect(v).toHaveLength(1)
    expect(v[0]!['value']).toBe('导语')
    // children 递归清洗：合法对象行保留，标量子键是对象的脏行被丢弃
    expect(v[0]!['children']).toEqual([{ value: '要点1' }])
  })
})

describe('fillDeclaredFields', () => {
  const fields = [
    { key: 'subject', type: 'input' },
    { key: 'preheader', type: 'input' },
    { key: 'lists', type: 'repeater' },
    { key: 'images', type: 'image-list' },
    { key: 'sep', type: 'section' },
    { key: '', type: 'input' },
  ]

  it('缺失 key 补空串/空数组；已有值不覆盖；section/空 key 跳过', () => {
    const out = fillDeclaredFields(fields, { subject: '主题A', lists: [{ title: 'x' }] })
    expect(out).toEqual({
      subject: '主题A', preheader: '', lists: [{ title: 'x' }], images: [],
    })
    expect(out['sep']).toBeUndefined()
  })

  it('null 值也补（strict 渲染 null 同样抛错）', () => {
    expect(fillDeclaredFields(fields, { subject: null })['subject']).toBe('')
  })

  it('fields 为空/undefined 时原样返回副本', () => {
    expect(fillDeclaredFields(undefined, { a: 1 })).toEqual({ a: 1 })
    expect(fillDeclaredFields([], { a: 1 })).toEqual({ a: 1 })
  })
})

describe('stripUnknownImageUrls（切图 URL 硬校验，2026-12-04 编造地址实锤）', () => {
  const allowed = new Set(['https://oss.example.com/edm/serum-01-a1b2c3d4.png'])

  it('image 字段：编造 URL（剥 hash 原名）清空，清单内 URL 保留', () => {
    const f: FieldDef = { key: 'img', label: '图', type: 'image' }
    expect(stripUnknownImageUrls(f, 'https://oss.example.com/edm/serum-01.png', allowed))
      .toEqual({ value: '', stripped: 1 })
    expect(stripUnknownImageUrls(f, 'https://oss.example.com/edm/serum-01-a1b2c3d4.png', allowed))
      .toEqual({ value: 'https://oss.example.com/edm/serum-01-a1b2c3d4.png', stripped: 0 })
    // 空值不计数
    expect(stripUnknownImageUrls(f, '', allowed)).toEqual({ value: '', stripped: 0 })
  })

  it('image-list：剔除清单外元素、保留清单内元素与顺序', () => {
    const f: FieldDef = { key: 'imgs', label: '图集', type: 'image-list' }
    const r = stripUnknownImageUrls(f, [
      'https://oss.example.com/edm/serum-01-a1b2c3d4.png',
      'https://oss.example.com/edm/fake.png',
    ], allowed)
    expect(r).toEqual({ value: ['https://oss.example.com/edm/serum-01-a1b2c3d4.png'], stripped: 1 })
  })

  it('repeater 行内 image 子字段递归清洗，文本子键不动', () => {
    const f: FieldDef = {
      key: 'cards', label: '卡', type: 'repeater',
      itemFields: [
        { key: 'image', label: '图', type: 'image' },
        { key: 'title', label: '标题', type: 'input' },
      ],
    }
    const r = stripUnknownImageUrls(f, [
      { image: 'https://oss.example.com/edm/fake-01.png', title: '标题' },
      { image: 'https://oss.example.com/edm/serum-01-a1b2c3d4.png', title: '标题2' },
    ], allowed)
    expect(r.stripped).toBe(1)
    expect(r.value).toEqual([
      { image: '', title: '标题' },
      { image: 'https://oss.example.com/edm/serum-01-a1b2c3d4.png', title: '标题2' },
    ])
  })

  it('allowed 为空时不清洗（无已上传切图，避免误伤 Excel 真实图片 URL）', () => {
    const f: FieldDef = { key: 'img', label: '图', type: 'image' }
    expect(stripUnknownImageUrls(f, 'https://x.com/a.png', new Set()))
      .toEqual({ value: 'https://x.com/a.png', stripped: 0 })
  })

  it('非图片字段原样保留', () => {
    const f: FieldDef = { key: 'url', label: '链接', type: 'url' }
    expect(stripUnknownImageUrls(f, 'https://anywhere.com/page', allowed))
      .toEqual({ value: 'https://anywhere.com/page', stripped: 0 })
  })
})

describe('versionSkeletonText（同族多版本 + 同名字段不同结构，2026-12-04 用户补充）', () => {
  it('单版本族一行骨架；空骨架族不输出', () => {
    const text = versionSkeletonText([
      { family: 'header', versions: [{ dir: 'default', skeleton: ['logo(image)', 'nav(repeater)[label,url]'] }] },
      { family: 'empty', versions: [{ dir: 'v1', skeleton: [] }] },
    ])
    expect(text).toBe('族 header：字段骨架=[logo(image), nav(repeater)[label,url]]')
    expect(text).not.toContain('empty')
  })

  it('多版本族逐版本列骨架，突出同名字段跨版本类型不同', () => {
    const text = versionSkeletonText([
      {
        family: 'image-card',
        versions: [
          { dir: 'v1', skeleton: ['title(input)', 'description(input)', 'lists(repeater)[image,title]'] },
          { dir: 'v2', skeleton: ['title(input)', 'description(repeater)[value]', 'lists(repeater)[image,title,description]'] },
        ],
      },
    ])
    expect(text).toContain('族 image-card 共 2 个版本')
    expect(text).toContain('· 版本 v1：骨架=[')
    expect(text).toContain('· 版本 v2：骨架=[')
    expect(text).toContain('⚠️ 同名字段「description」跨版本结构不同')
    expect(text).toContain('v1=input、v2=repeater')
    expect(text).toContain('字符串/复合数组不可混用')
    // title 两版本都是 input，不应报警
    expect(text).not.toContain('同名字段「title」')
  })

  it('三版本同名字段结构各异全部列全', () => {
    const text = versionSkeletonText([
      {
        family: 'mixed',
        versions: [
          { dir: 'a', skeleton: ['body(input)'] },
          { dir: 'b', skeleton: ['body(repeater)[value]'] },
          { dir: 'c', skeleton: ['body(table)[text]'] },
        ],
      },
    ])
    expect(text).toContain('a=input、b=repeater、c=table')
  })

  it('输入为空返回空串', () => {
    expect(versionSkeletonText([])).toBe('')
  })
})
