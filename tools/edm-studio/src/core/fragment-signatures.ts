/**
 * EDM 片段族「结构签名」（2026-12-04 用户要求：逐项核对 62 期历史 EDM 的 Excel + 成品 HTML + 效果图）。
 * 实证发现：59 期有 Excel 的样本里 literature 出现 15 期、summary 仅 1 期（20261203 全新类型），
 * 模型因此把文献类文案一律往 literature 归类；且 Excel 的「banner 图（元素…）banner 文案：…」
 * 是制作说明+文案混写，模型把说明文字当成独立区块 → 误判 summary/banner。
 *
 * 本模块把「片段族 → 字段结构 + Excel 标签 + 视觉锚点 + 易混排除」固化为常量，
 * 供选片 prompt（认区块）与回填 prompt（拆字段）共用。纯函数无 DOM，主/渲染层均可引用。
 */

export interface FragmentSignature {
  /** 族 code（与 catalog family.code 一致） */
  family: string
  /** 中文名（提示词里给模型看） */
  name: string
  /** 该片段字段结构骨架（来自 sample.yaml meta fields 的 key） */
  fields: string[]
  /** 成品视觉/文案锚点（效果图与 HTML 里可核对的具体内容） */
  anchors: string[]
  /** Excel 里指示该区块的制作标签（正则源码，大小写不敏感） */
  excelLabel: string
  /** 易混提醒：什么情况不要选本族 */
  avoid: string
}

/**
 * 按字段结构区分片段族——模型判定的硬依据。顺序按 slot 排（header→body→footer），
 * 与选片输出顺序一致；每次版本演进（新增族/字段改名）同步更新本表。
 */
export const FRAGMENT_SIGNATURES: readonly FragmentSignature[] = [
  {
    family: 'header', name: '页头（logo + 导航）',
    fields: [],
    anchors: ['品牌 logo', '顶部三栏导航', 'EDM 头部'],
    excelLabel: 'EDM\\s*头部|模版头部|页头',
    avoid: ' logo 与导航之外的内容（banner 图/文案）不属于页头',
  },
  {
    family: 'banner', name: '横幅大图（图片本身就是文案，片段字段只有图+链接）',
    fields: ['image', 'link'],
    anchors: ['顶部通栏大图', '图上大字标题', 'banner 加链接'],
    excelLabel: 'banner\\s*(图|文案|图片|加链接)|大标题（大字）|Banner处加上链接',
    avoid: ' Excel「banner 图（元素：…）banner 文案：…」整格是制作说明——「元素：…」是给设计的素材清单不是邮件正文；只有「banner 文案：」后的标题才算本区块文案，且它印在图片上、不填表单。不要把这段说明误判为 summary 区块',
  },
  {
    family: 'summary', name: '摘要信息（单篇文献/文章的导语 + learn about 要点列表 + 单个 CTA 按钮）',
    fields: ['summaryLists', 'buttonLink', 'buttonText', 'backgroundColor'],
    anchors: ['A study published in … reveals …', 'In this research highlight, learn about:', '• 项目符号要点 2~5 条', 'Read the Full Research Insights 按钮'],
    excelLabel: 'A study published|In this research highlight|learn about|Read the Full Research Insights',
    avoid: ' 没有封面图/期刊/IF/DOI/被引用产品列表——出现这些就是 literature，不是 summary',
  },
  {
    family: 'literature', name: '文献推广（单篇高分文献完整卡片：封面图 + 期刊 + IF + DOI + 摘要 + 产品列表 + View More）',
    fields: ['coverImage', 'literatureTitle', 'journal', 'impactFactor', 'doi', 'publicationDate', 'literatureAbstract', 'literatureProductLists', 'detailImageLists', 'abstractButtonText'],
    anchors: ['文献封面图', 'Literature Sharing:【IF xx.x】', 'Journal / Impact Factor / DOI / Publication Date', 'Elabscience® Product Cited in This Literature', 'View More Publications 按钮'],
    excelLabel: 'Literature Sharing|Impact Factor|文献封面图|Product Cited in This Literature|View More Publications|主旨栏',
    avoid: ' 只有一段导语 + 项目符号要点 + 一个 CTA（无封面图/IF/DOI/产品列表）的是 summary，不是 literature',
  },
  {
    family: 'image-card', name: '图文卡（栏目标题 + 2~4 张卡片，每卡 图/标题/描述/按钮）',
    fields: ['title', 'lists[image,title,description,link,buttonText]', 'imageColumnWidth', 'listGap'],
    anchors: ['Related Reading & Research Tools 等栏目标题', '多张并排卡片（左图右文）', 'Download / Learn More / Read More 按钮'],
    excelLabel: 'Related Reading|Research Tools|册子封面图|Download|Learn More|Read More|研究资料',
    avoid: ' 单篇文献完整卡片（有 IF/DOI/摘要）是 literature；单段导语+要点是 summary',
  },
  {
    family: 'new-arrivals', name: '上新推广（大标题 + 多产品条目）',
    fields: ['lists', 'title'],
    anchors: ['Empowering … Research 大标题', '多条产品条目', 'New Product Highlights'],
    excelLabel: '上新|New Product Highlights|Empowering.*Research',
    avoid: ' 文献解读文案（A study published / learn about）不是上新',
  },
  {
    family: 'webinar', name: '网络研讨会（封面图 + 主讲人头像 + 时间/题目）',
    fields: ['speaker', 'date', 'title', 'image'],
    anchors: ['直播预告封面图', 'Speaker Dr. …', '第 N 期 Webinar'],
    excelLabel: '直播主讲人|Webinar|Speaker|第\\d期直播',
    avoid: ' 没有主讲人头像/时间信息的不选',
  },
  {
    family: 'footer', name: '页尾（社交图标 + 虚线 + 公司联系信息）',
    fields: [],
    anchors: ['社交图标', '虚线分隔', '公司联系信息', 'EMD 尾部'],
    excelLabel: 'EMD\\s*尾部|页尾|EMD尾部',
    avoid: ' 页尾之外的正文内容不属于 footer',
  },
]

/**
 * 给选片 prompt 的紧凑签名文本（按族序列化，token 可控）。
 * 传入动态判据（aiHint + 真实字段骨架）时覆盖内置基线；不传=原样内置（向后兼容）。
 */
export function fragmentSignatureText(signatures?: readonly FragmentSignature[]): string {
  return (signatures ?? FRAGMENT_SIGNATURES).map((s) => {
    const fields = s.fields.length ? `字段=[${s.fields.join(',')}]` : '字段=无'
    const anchors = s.anchors.length ? s.anchors.join(' / ') : '（未提供，按效果图逐块核对）'
    const excel = s.excelLabel ? `；Excel标签(正则)=/${s.excelLabel}/i` : ''
    return `${s.family}（${s.name}）：${fields}；锚点=${anchors}${excel}；避免${s.avoid}`
  }).join('\n')
}

/**
 * 字段骨架驱动的拆分细则：告诉模型每个复合字段「按什么拆、拆成什么」，回填准确率的硬约束。
 * extra 为 aiHint 里各族的补充细则（追加，不删内置）。
 */
export function fieldSplitRules(extra?: readonly string[]): string {
  return [
    'summaryLists（摘要信息）：数组每项一个对象 {value,children}——value=一段导语或小标题，children=该段下属要点数组（每项 {value}）。「A study published…」导语=第 1 项 value；「In this research highlight, learn about:」=第 2 项 value；其下 • 要点逐条拆成第 2 项的 children（每条一个 {value}），绝不把整段要点塞进一个字符串。',
    'literatureProductLists / citedProductLists / recommendedProductLists（文献/被引用/推荐产品）：每个产品一行对象，按 itemFields 的 key（name/catNo/link/image…）逐项取 Excel 与效果图中该产品的值；产品数必须与效果图列出的产品数一致，不合并、不遗漏。',
    'detailImageLists（文献详情图）/ image-list（图片列表）：每个 URL/切图一项，顺序与效果图从上到下/从左到右一致。',
    'lists（图文卡 image-card）：每张卡片一行对象 {image,title,description,link,buttonText}——image 用切图清单对应 URL、title/description 取 Excel 对应文案、link 取该卡「XX 按钮加链接」的 URL、buttonText 取按钮文字（Download/Learn More/Read More）；卡片数=效果图并排卡片数。',
    '所有 repeater/table：行数由效果图实际记录数决定（不是由 Excel 单元格数决定）；每行必须是对象且键严格等于 itemFields/columns 的 key；缺值给空字符串，不许用「…」占位或编造。',
    '多段混合格（Excel 单元格内含多段文字，以换行/空行分隔）：逐段识别语义后分别回填，一段都不许丢——栏目标题填容器 title 字段；卡片大标题填行内 title；标题之外的正文段落（通常 1~3 段，可能含「型号 | 说明」行）整段保留换行填入行内 description；只有图/链接的说明文字（配图/加链接）不进 description。图卡素材常见形态「栏目标题⏎卡片标题⏎描述段落⏎⏎另一张卡…」同格混排多张卡时，按空行分界拆成多行，每行各自的标题/描述对号入座。',
    ...(extra ?? []),
  ].join('\n')
}

/**
 * CoDesign 规范原型（6 类模板）的区块结构——未来片段库的结构真相源（2026-12-04 逐页核对）。
 * 只作结构参考：候选库没有对应片段族时不要硬选；Banner 文案印图不写表单；
 * 同一张卡的图/标题/描述/链接必须作为 repeater 的一行对象。
 */
export function prototypeSectionText(): string {
  return [
    '活动 EDM：Banner（标题+有效期+CTA，文案印图）→ 概述 → 产品分类卡（图+标题+描述+CTA）→ Featured Products（产品名/货号/价格）。',
    '文献 EDM：封面+标题/日期/期刊/IF/DOI → 被引用产品表格（产品名/货号）→ Keywords → 详情图。',
    'Webinars：栏目标签+标题+时间+CTA → 概述 → learn 要点 → Speaker → Register Now → P.S.。',
    '产品上新：Banner → Product Features 要点+CTA → New Products（产品卡或产品名/Size 表格）→ 演示图。',
    '产品组合推广：Banner（主题+副标）→ 概述 → 产品分类卡（图+标题+描述+Get More Details）→ Featured Products。',
    '册子推广：Banner（主题+副标+Download now）→ 概述 → 分类标题 → 图文卡（图+标题+描述+Download now）。',
    '规范仅作结构参考，候选库没有对应片段族时不要硬选；Banner 上的标题/有效期/按钮文案都印在图上，不写入表单；同一张卡的图/标题/描述/链接是 repeater 的一行，不可拆散到不同控件。',
  ].join('\n')
}

/** 给回填 prompt 的 Excel 标签判据（哪些标签是制作说明、哪些是区块边界） */
export function excelLabelRules(): string {
  return [
    'Excel 是「按成品区块自上而下排列的制作素材清单」，行顺序≈邮件区块顺序；「EDM 头部」「EMD 尾部」「banner 加链接：」「按钮加链接：」「左侧图片和…按钮加链接：」等是给制作者看的边界/链接说明，绝不当邮件正文回填。',
    '「banner 图（元素：睡眠，…）banner 文案：XXX」同一格里：「元素：…」是素材清单不填表单，「banner 文案：」后的 XXX 才是横幅标题（印在图上，banner 片段只有 image+link 字段，文案不写入表单）。',
    'summary 与 literature 的硬区分：导语 +「learn about:」+ 项目符号要点 + 单个 CTA = summary（summaryLists 数组的 value/children 层级要按要点拆分）；封面图 + 期刊/IF/DOI/发表日期 + 摘要 + 被引用产品列表 + View More Publications = literature。',
    'Excel 里的「加链接：」说明文字后紧跟 URL，或另格以 https:// 开头——链接必须填到对应片段/对应行的 url 类字段（含按钮 link），说明文字本身不填。',
  ].join('\n')
}
