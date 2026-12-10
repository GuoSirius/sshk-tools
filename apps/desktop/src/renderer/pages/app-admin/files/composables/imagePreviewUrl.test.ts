import { describe, expect, it } from 'vitest'
import { localImageUrl, pickImageDirectUrl } from './imagePreviewUrl'

describe('localImageUrl（本地绝对路径 → localres:/// 直链）', () => {
  it('Windows 盘符 + 空格/中文路径逐段编码，盘符冒号保留', () => {
    const url = localImageUrl('D:\\上传目录', '/子目录/a b.png')
    expect(url).toBe('localres:///D:/%E4%B8%8A%E4%BC%A0%E7%9B%AE%E5%BD%95/%E5%AD%90%E7%9B%AE%E5%BD%95/a%20b.png')
    // 主进程 decodeURIComponent 后可还原为 path.resolve 可识别的路径
    expect(decodeURIComponent(new URL(url).pathname.replace(/^\//, ''))).toBe('D:/上传目录/子目录/a b.png')
  })

  it('POSIX 根路径保留双前导斜杠（handler 剥一个后仍是绝对路径），# 等保留字符被编码', () => {
    const url = localImageUrl('/home/user/uploads', '/a#1.jpg')
    expect(url).toBe('localres:////home/user/uploads/a%231.jpg')
    expect(decodeURIComponent(new URL(url).pathname.replace(/^\//, ''))).toBe('/home/user/uploads/a#1.jpg')
  })

  it('路径去冗余：root 尾斜杠与 rel 前导斜杠不会重复', () => {
    expect(localImageUrl('D:/root/', '///a/b.png')).toBe('localres:///D:/root/a/b.png')
  })

  it('root 或 rel 为空时不产出无效直链', () => {
    expect(localImageUrl('', '/a.png')).toBe('')
    expect(localImageUrl('D:/root', '')).toBe('')
  })
})

describe('pickImageDirectUrl（三通道直链决策）', () => {
  const baseArgs = { localRoot: 'D:/root', entryPath: '/a.png', remoteDirectUrl: 'https://cdn/a.png' }

  it('本地通道：恒用 localres 绝对路径，忽略 remoteDirectUrl', () => {
    expect(pickImageDirectUrl({ ...baseArgs, type: 'local' })).toBe('localres:///D:/root/a.png')
  })

  it('云/远程通道：用签名直链，不拼本地路径', () => {
    expect(pickImageDirectUrl({ ...baseArgs, type: 'cloud' })).toBe('https://cdn/a.png')
    expect(pickImageDirectUrl({ ...baseArgs, type: 'remote' })).toBe('https://cdn/a.png')
  })

  it('云/远程无直链（未配 baseUrl）：返回空串，交宿主走回退', () => {
    expect(pickImageDirectUrl({ ...baseArgs, type: 'cloud', remoteDirectUrl: '' })).toBe('')
  })

  it('本地通道缺 root：返回空串，交宿主走回退', () => {
    expect(pickImageDirectUrl({ ...baseArgs, type: 'local', localRoot: '' })).toBe('')
  })
})
