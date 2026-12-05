import { ref } from 'vue'
import type { BrandRow, MailRow, Named, VersionRow } from './tool-api'
import { api } from './tool-api'

/**
 * EDM 共享集合状态（模块级单例）：跨页面依赖（模板版本 → 邮件、品牌 → 模板/片段）
 * 全部收口在此，页面各自 import 所需集合；shell 挂载时 ensureLoaded 一次。
 */
export const brands = ref<BrandRow[]>([])
export const templates = ref<Named[]>([])
/** 全量模板/片段版本（R20 邮件编辑器跨品牌选择用） */
export const tplVersionsAll = ref<VersionRow[]>([])
export const frgvVersions = ref<VersionRow[]>([])
export const fragments = ref<Named[]>([])
export const mails = ref<MailRow[]>([])

async function loadBrands(): Promise<void> {
  brands.value = (await api('brand:list')) as BrandRow[]
}
async function loadTemplates(): Promise<void> {
  templates.value = (await api('tpl:list')) as Named[]
}
async function loadFragments(): Promise<void> {
  fragments.value = (await api('frg:list')) as Named[]
}
export async function loadMails(): Promise<void> {
  mails.value = (await api('mail:list')) as MailRow[]
}
async function loadTplVersionsAll(): Promise<void> {
  tplVersionsAll.value = (await api('tplv:list')) as VersionRow[]
}
async function loadFrgvVersions(): Promise<void> {
  frgvVersions.value = (await api('frgv:list')) as VersionRow[]
}

async function loadAll(): Promise<void> {
  await loadBrands()
  await loadTemplates()
  await loadFragments()
  await loadMails()
  await loadTplVersionsAll()
  await loadFrgvVersions()
}

let loaded = false
export async function ensureLoaded(): Promise<void> {
  if (loaded) return
  loaded = true
  await loadAll()
}

/** 刷新内容索引（新增/改动 assets/edm 文件后）：主进程重新播种 → 重读全部集合。
 *  邮件组装的片段版本来自 frgvVersions（DB 快照），不重播种就看不到新版本。 */
export async function refreshAll(): Promise<void> {
  await api('content:reseed')
  await loadAll()
  loaded = true
}
