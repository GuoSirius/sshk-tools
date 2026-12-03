import { describe, expect, it } from 'vitest'
import type { FilePickerSource } from './types'
import {
  defaultSourceId,
  displayDirPath,
  isRootDir,
  loadSettings,
  matchFileKeyword,
  normalizeDirInput,
  resolveLastUploadTarget,
  rootDirValue,
  saveSettings,
  settingsKey,
  sortSourcesByDefault,
  validateDirInput,
} from './picker-settings'

const sources: FilePickerSource[] = [
  { id: 'local-1', type: 'local', label: '本地' },
  { id: 'remote-1', type: 'remote', label: '远程' },
  { id: 'cloud-1', type: 'cloud', label: '云' },
  { id: 'cloud-2', type: 'cloud', label: '云2' },
]

function memoryStore(): Storage {
  const map = new Map<string, string>()
  return {
    get length() { return map.size },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => { map.delete(k) },
    setItem: (k: string, v: string) => { map.set(k, v) },
  }
}

const byId = (id: string): FilePickerSource => sources.find((s) => s.id === id) ?? sources[0]!
describe('picker-settings', () => {
  it('默认来源优先级：云 → 远程 → 本地', () => {
    expect(sortSourcesByDefault(sources).map((s) => s.id)).toEqual(['cloud-1', 'cloud-2', 'remote-1', 'local-1'])
    expect(defaultSourceId(sources)).toBe('cloud-1')
    expect(defaultSourceId([byId('local-1'), byId('remote-1')])).toBe('remote-1')
    expect(defaultSourceId([byId('local-1')])).toBe('local-1')
  })

  it('来源已删除时回落到优先级最高的可用来源', () => {
    expect(defaultSourceId(sources, 'deleted-profile')).toBe('cloud-1')
    expect(defaultSourceId(sources, 'remote-1')).toBe('remote-1')
  })

  it('按 stateKey 隔离存取，重启（新 store 对象同底层）可回显', () => {
    const store = memoryStore()
    const a = { sourceId: 'cloud-1', targets: { 'cloud-1': { bucket: 'a-bucket', prefix: 'a/b' } } }
    const b = { sourceId: 'local-1', targets: {} }
    saveSettings(store, 'instance-A', a)
    saveSettings(store, 'instance-B', b)
    expect(loadSettings(store, 'instance-A')).toEqual(a)
    expect(loadSettings(store, 'instance-B')).toEqual(b)
    expect(settingsKey('instance-A')).not.toBe(settingsKey('instance-B'))
  })

  it('resolveLastUploadTarget：读上次 source+target；无记录/来源失效回落默认源，空来源返回 null', async () => {
    const store = memoryStore()
    const library = { sources: async () => sources } as any
    // 无保存记录 → 回落最高优先级云源，target 为空
    const fallback = await resolveLastUploadTarget(library, 'fresh', store)
    expect(fallback).toEqual({ source: byId('cloud-1'), target: {} })
    // 有保存记录 → 还原选中的源与其专属 target；存量无前导目录自动补 /（plans/15 §1.5 迁移）
    saveSettings(store, 'inst', { sourceId: 'remote-1', targets: { 'remote-1': { remotePath: 'edm/mail' } } })
    expect(await resolveLastUploadTarget(library, 'inst', store)).toEqual({
      source: byId('remote-1'), target: { remotePath: '/edm/mail' },
    })
    // cloud 存量同样归一
    saveSettings(store, 'cloud-old', { sourceId: 'cloud-1', targets: { 'cloud-1': { prefix: 'a/b' } } })
    expect(await resolveLastUploadTarget(library, 'cloud-old', store)).toEqual({
      source: byId('cloud-1'), target: { prefix: '/a/b' },
    })
    // local 保持 FS 语义不被改写
    saveSettings(store, 'local-old', { sourceId: 'local-1', targets: { 'local-1': { localDir: 'D:\\a\\b' } } })
    expect(await resolveLastUploadTarget(library, 'local-old', store)).toEqual({
      source: byId('local-1'), target: { localDir: 'D:\\a\\b' },
    })
    // 保存的源已被删除 → 回落默认源
    saveSettings(store, 'gone', { sourceId: 'deleted', targets: {} })
    expect((await resolveLastUploadTarget(library, 'gone', store))?.source.id).toBe('cloud-1')
    // 无任何来源 → null
    expect(await resolveLastUploadTarget({ sources: async () => [] } as any, 'none', store)).toBeNull()
  })

  it('损坏数据返回 null，不抛错', () => {
    const store = memoryStore()
    store.setItem(settingsKey('x'), '{bad json')
    expect(loadSettings(store, 'x')).toBeNull()
  })

  it('旧版 rich-text 图片库键自动迁移读取（不丢已保存的来源/目录）', () => {
    const store = memoryStore()
    const legacy = { sourceId: 'remote-1', targets: { 'remote-1': { remotePath: 'edm' } }, tab: 'gallery' as const }
    store.setItem('sshk:rich-text:image-library:inst', JSON.stringify(legacy))
    expect(loadSettings(store, 'inst')).toEqual(legacy)
  })

  it('新键写入后优先于旧键（首次保存即完成迁移）', () => {
    const store = memoryStore()
    const legacy = { sourceId: 'local-1', targets: {}, tab: 'upload' as const }
    const fresh = { sourceId: 'cloud-1', targets: {}, tab: 'gallery' as const }
    store.setItem('sshk:rich-text:image-library:inst', JSON.stringify(legacy))
    expect(loadSettings(store, 'inst')).toEqual(legacy)
    saveSettings(store, 'inst', fresh)
    expect(loadSettings(store, 'inst')).toEqual(fresh)
  })

  it('文件名搜索：忽略大小写，命中 name / key / url 任一，空关键词全通过', () => {
    const file = { url: 'https://cdn/x/IMG_001.png', name: 'Banner.png', key: 'blog/2026/Banner.png' }
    expect(matchFileKeyword(file, '')).toBe(true)
    expect(matchFileKeyword(file, 'banner')).toBe(true)
    expect(matchFileKeyword(file, '2026')).toBe(true)
    expect(matchFileKeyword(file, 'img_001')).toBe(true)
    expect(matchFileKeyword(file, 'nope')).toBe(false)
  })
})

describe('normalizeDirInput（plans/15 §1.5：cloud/remote 收口 /a/b/c、local 保 FS）', () => {
  it('cloud/remote：首尾斜杠/重复斜杠/反斜杠统一为带前导 / 的规范路径', () => {
    expect(normalizeDirInput('/a/b/c', 'cloud')).toBe('/a/b/c')
    expect(normalizeDirInput('a/b/c/', 'cloud')).toBe('/a/b/c')
    expect(normalizeDirInput('//a//b//c//', 'remote')).toBe('/a/b/c')
    expect(normalizeDirInput('a\\b\\c', 'cloud')).toBe('/a/b/c')
  })
  it('三种写法归一后完全一致（作用域不再因写法不同而分裂）', () => {
    expect(normalizeDirInput('/a/b/c', 'cloud')).toBe(normalizeDirInput('a/b/c', 'cloud'))
    expect(normalizeDirInput('a/b/c', 'cloud')).toBe(normalizeDirInput('a/b/c/', 'cloud'))
  })
  it('cloud/remote 空串与全斜杠归一为根 /；local 只 trim、按原样保留各系统分隔符', () => {
    expect(normalizeDirInput('', 'cloud')).toBe('/')
    expect(normalizeDirInput('/', 'remote')).toBe('/')
    // local 平台中立：只去首尾空白，绝不把反斜杠统一成正斜杠（Windows 保留 \，Unix 保留 /）
    expect(normalizeDirInput('  D:\\a\\b  ', 'local')).toBe('D:\\a\\b')       // Windows
    expect(normalizeDirInput('/home/a/b', 'local')).toBe('/home/a/b')         // Linux
    expect(normalizeDirInput('/Users/me/Pictures', 'local')).toBe('/Users/me/Pictures')   // macOS
    expect(normalizeDirInput('/storage/users/me', 'local')).toBe('/storage/users/me')     // 鸿蒙
    expect(normalizeDirInput('a*b', 'local')).toBe('a*b') // 不改写用户路径里的任意字符
    expect(normalizeDirInput('/a/b', 'local')).toBe('/a/b') // local 根不能改 '/'（会绕过 defaultDir）
  })
  it('rootDirValue / isRootDir 判根口径：cloud/remote 根 /，local 根空串', () => {
    expect(rootDirValue('cloud')).toBe('/')
    expect(rootDirValue('remote')).toBe('/')
    expect(rootDirValue('local')).toBe('')
    expect(isRootDir('/', 'cloud')).toBe(true)
    expect(isRootDir('/a', 'cloud')).toBe(false)
    expect(isRootDir('', 'local')).toBe(true)
  })
})

describe('displayDirPath（内部值已是规范格式，显示层恒等）', () => {
  it('cloud/remote 的 /a/b/c 原样显示，与级联回显一致、无双斜杠', () => {
    expect(displayDirPath('/bt_backup', 'cloud')).toBe('/bt_backup')
    expect(displayDirPath('/a/b/c', 'cloud')).toBe('/a/b/c')
    expect(displayDirPath('/home/user', 'remote')).toBe('/home/user')
  })
  it('local 路径与空值原样返回', () => {
    expect(displayDirPath('D:\\a\\b', 'local')).toBe('D:\\a\\b')
    expect(displayDirPath('', 'cloud')).toBe('')
    expect(displayDirPath('', 'local')).toBe('')
  })
})

describe('validateDirInput', () => {
  it('空串合法', () => {
    expect(validateDirInput('', 'cloud').level).toBe('ok')
    expect(validateDirInput('   ', 'remote').level).toBe('ok')
  })
  it('控制字符在任何来源都报错', () => {
    expect(validateDirInput('a\nb', 'cloud').level).toBe('error')
    expect(validateDirInput('a\u0000b', 'local').level).toBe('error')
  })
  it('对象路径的 . / .. 段报错', () => {
    expect(validateDirInput('a/../b', 'cloud').level).toBe('error')
    expect(validateDirInput('./a', 'remote').level).toBe('error')
    expect(validateDirInput('a/./b', 'cloud').level).toBe('error')
  })
  it('反斜杠与尾/重复斜杠给归一化提示（warn 不阻断）；前导 / 已是规范格式不再提示', () => {
    expect(validateDirInput('a\\b', 'cloud').level).toBe('warn')
    expect(validateDirInput('/a/b/', 'cloud').level).toBe('warn')
    expect(validateDirInput('a//b', 'cloud').level).toBe('warn')
    expect(validateDirInput('/a/b', 'cloud').level).toBe('ok')
  })
  it('URL 敏感字符 ? # 给提示', () => {
    expect(validateDirInput('a?b', 'cloud').level).toBe('warn')
    expect(validateDirInput('a#b', 'cloud').level).toBe('warn')
  })
  it('本地路径平台中立：Windows / Linux / macOS / 鸿蒙 路径形态均通过，不写死任一系统规则', () => {
    expect(validateDirInput('D:\\a\\b', 'local').level).toBe('ok')       // Windows
    expect(validateDirInput('C:\\Users\\me\\Pictures', 'local').level).toBe('ok')
    expect(validateDirInput('/home/a/b', 'local').level).toBe('ok')       // Linux
    expect(validateDirInput('/Users/me/Pictures', 'local').level).toBe('ok') // macOS
    expect(validateDirInput('/storage/users/me/docs', 'local').level).toBe('ok') // 鸿蒙
    // Windows 保留字符在 Linux/macOS/鸿蒙 是合法文件名，渲染层一律放行，交主进程按运行时平台兜底
    expect(validateDirInput('a|b', 'local').level).toBe('ok')
    expect(validateDirInput('a*b', 'local').level).toBe('ok')
    expect(validateDirInput('q?x', 'local').level).toBe('ok')
    expect(validateDirInput('foo:bar', 'local').level).toBe('ok')
    expect(validateDirInput('a\u0000b', 'local').level).toBe('error') // NUL 控制字符全平台拦截
  })
  it('合法对象路径通过', () => {
    expect(validateDirInput('a/b/c', 'cloud')).toEqual({ level: 'ok', message: '' })
  })
})
