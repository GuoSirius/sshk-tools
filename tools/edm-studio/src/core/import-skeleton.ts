/**
 * plans/15 §四：缺失品牌 / 模板 / 片段的创建建议（含完整骨架）。
 * 纯函数：输出目录树 + 每个文件的默认内容，供向导展示「建议」与一键调用 content:writeFile 落盘。
 * 命名规范：品牌 code=小写英文域名主体；族 code=kebab-case 2~3 词；
 * 版本目录=default 基线 / 语义变体 / vN 迭代；meta.name=中文人读名含区分点。
 */
import * as yaml from 'js-yaml'

export interface SkeletonFile {
  /** 相对 custom-edm 根的路径 */
  path: string
  content: string
}

export interface SkeletonSuggestion {
  kind: 'brand' | 'template-family' | 'template-version' | 'fragment-family' | 'fragment-version'
  reason: string
  files: SkeletonFile[]
}

function dump(o: Record<string, unknown>): string {
  return `${yaml.dump(o, { noRefs: true, lineWidth: 120 }).trimEnd()}\n`
}

/** 品牌族骨架：<brand>/meta.yaml */
export function brandSkeleton(code: string, name: string): SkeletonSuggestion {
  return {
    kind: 'brand',
    reason: `输入与所有候选品牌都不匹配，建议新建品牌族 ${code}`,
    files: [{
      path: `${code}/meta.yaml`,
      content: dump({ code, name, description: `${name}邮件模板体系`, defaultTemplateFamily: 'standard', tags: [], ai: { intent: 'brand', scenes: ['all'], keywords: [code, name] } }),
    }],
  }
}

/** 模板族骨架：<brand>/template/<family>/ + default 版本 */
export function templateFamilySkeleton(brand: string, family: string, name: string): SkeletonSuggestion {
  const base = `${brand}/template/${family}`
  return {
    kind: 'template-family',
    reason: `现有模板 slots 与效果图区块序列不兼容，建议新建模板族 ${family}`,
    files: [
      { path: `${base}/meta.yaml`, content: dump({ code: family, name, description: `${name}骨架`, tags: [], ai: { intent: 'layout', blocks: ['header', 'body', 'footer'], scenes: ['all'], slot: 'body', orderHint: 50, keywords: [family] } }) },
      { path: `${base}/default/meta.yaml`, content: dump({ version: 1, code: 'default', name: `${name}·默认版`, fields: [{ type: 'input', key: 'subject', label: '邮件主题', required: false }], ai: { intent: 'layout', blocks: ['header', 'body', 'footer'], scenes: ['all'], slot: 'body', orderHint: 50, imageRoles: [], textRoles: { subject: 'title' }, keywords: [family] } }) },
      { path: `${base}/default/template.njk`, content: '<div class="edm"><header>{% block header %}{% endblock %}</header><main>{% block body %}{{ subject }}{% endblock %}</main><footer>{% block footer %}{% endblock %}</footer></div>\n' },
      { path: `${base}/default/sample.yaml`, content: dump({ subject: '邮件主题' }) },
    ],
  }
}

/** 同族新版本骨架：default 保留基线，变体用语义名（非 vN） */
export function templateVersionSkeleton(brand: string, family: string, version: string, name: string): SkeletonSuggestion {
  const base = `${brand}/template/${family}/${version}`
  return {
    kind: 'template-version',
    reason: `slots 兼容但视觉/结构迭代，建议同族新建版本目录 ${version}（default 保留基线）`,
    files: [
      { path: `${base}/meta.yaml`, content: dump({ version: 1, code: version, name, fields: [], ai: { intent: 'layout', blocks: ['header', 'body', 'footer'], scenes: ['all'], slot: 'body', orderHint: 50, keywords: [family, version] } }) },
      { path: `${base}/template.njk`, content: '<div class="edm"><header>{% block header %}{% endblock %}</header><main>{% block body %}{% endblock %}</main><footer>{% block footer %}{% endblock %}</footer></div>\n' },
      { path: `${base}/sample.yaml`, content: dump({}) },
    ],
  }
}

/** 片段族骨架：<brand>/fragment/<family>/ + default 版本 */
export function fragmentFamilySkeleton(brand: string, family: string, name: string, aiIntent = 'content'): SkeletonSuggestion {
  const base = `${brand}/fragment/${family}`
  return {
    kind: 'fragment-family',
    reason: `效果图出现候选库没有的区块类型，建议新建片段族 ${family}`,
    files: [
      { path: `${base}/meta.yaml`, content: dump({ code: family, name, description: `${name}片段`, tags: [], policy: { blacklist: [], whitelist: [] }, ai: { intent: aiIntent, blocks: [family], scenes: ['all'], slot: 'body', orderHint: 50, keywords: [family] } }) },
      { path: `${base}/default/meta.yaml`, content: dump({ version: 1, code: 'default', name: `${name}·默认版`, fields: [{ type: 'input', key: 'title', label: '标题', required: false }], ai: { intent: aiIntent, blocks: [family], scenes: ['all'], slot: 'body', orderHint: 50, imageRoles: [], textRoles: { title: 'title' }, keywords: [family] } }) },
      { path: `${base}/default/fragment.njk`, content: '<section class="edm-fragment"><h2>{{ title }}</h2></section>\n' },
      { path: `${base}/default/sample.yaml`, content: dump({ title: name }) },
    ],
  }
}
