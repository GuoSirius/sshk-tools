import path from 'node:path'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import { BrowserWindow } from 'electron'
import { AppError } from '@sshk/shared'

/**
 * plans/15 v7 §9.3：sample.webp 离屏截图（主进程，依赖 GUI，无法单测——真机走查项）。
 *
 * 链路：单渲 HTML → 隐藏窗口加载（临时 HTML 落 os.tmpdir()/sshk-media，与 localres 白名单对齐）→
 * 等字体/图片就绪 → 高度收敛 → capturePage → 借同窗口 canvas 转 webp（NativeImage 无 webp 编码，
 * Chromium canvas 原生支持）→ Buffer。用完即删临时文件。
 *
 * 首版两处缺陷（2026-12-04 实机截图走查实锤）：
 * ① 截图早于远程图片/字体加载 → 布局塌陷、底部截断、出现滚动条；
 * ② 初始视口 1000px 高：scrollHeight = max(内容高, 视口高)，短片段被撑出大片空白。
 * 修复：资源就绪等待 + 小初始视口（100px）+ 高度收敛循环 + 隐藏滚动条。
 */

/** 邮件标准宽度（与 EDM 预览一致） */
const CAPTURE_WIDTH = 680
/** 初始视口高度必须足够小：scrollHeight 含视口高度，视口大则短内容被撑出空白 */
const INITIAL_HEIGHT = 100
/** 高度上限防异常页面（20000px ≈ 28 张 720p） */
const MAX_HEIGHT = 20000

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/** HTML → webp Buffer（宽度默认 680=邮件标准宽度，可传更大值渲染宽版面如 Excel 表格；高度按内容自适应） */
export async function captureHtmlToWebp(html: string, width = CAPTURE_WIDTH): Promise<Buffer> {
  const CAPTURE_W = Math.max(200, Math.min(width, 2400))
  const tmpDir = path.join(os.tmpdir(), 'sshk-media', 'edm-sample-shot')
  await fs.mkdir(tmpDir, { recursive: true })
  const tmpFile = path.join(tmpDir, `shot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`)
  await fs.writeFile(tmpFile, html, 'utf8')

  const win = new BrowserWindow({
    show: false,
    width: CAPTURE_W,
    height: INITIAL_HEIGHT,
    webPreferences: { backgroundThrottling: false },
  })
  try {
    await win.loadFile(tmpFile)
    // ① 等资源就绪：字体（3s 上限）+ 全部图片 complete（10s 上限兜底，防单图挂起拖死）；
    // 截图早于远程图片加载是首版「效果与预览不一致」的根因
    await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms))
      try { await Promise.race([document.fonts.ready, wait(3000)]) } catch {}
      const deadline = Date.now() + 10000
      while (Date.now() < deadline) {
        const imgs = Array.from(document.images)
        if (imgs.every((i) => i.complete)) break
        await wait(120)
      }
      // ② 隐藏滚动条：布局宽度不被滚动条挤压（与应用预览同宽）；不用 overflow:hidden——会干扰 scrollHeight 语义
      const style = document.createElement('style')
      style.textContent = '::-webkit-scrollbar{width:0!important;height:0!important}'
      if (document.head) document.head.appendChild(style)
      else document.documentElement.appendChild(style)
      return true
    })()`)
    // ③ 高度收敛循环：图片加载/布局变动后再测，连续两次一致才认为收敛
    let prev = -1
    let height = 0
    for (let i = 0; i < 30; i++) {
      height = await win.webContents.executeJavaScript(
        'Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)',
      )
      if (height === prev && height > 0) break
      prev = height
      await win.webContents.executeJavaScript('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))')
    }
    win.setContentSize(CAPTURE_W, Math.min(Math.max(height, 100), MAX_HEIGHT))
    await delay(150) // 等重排完成
    const image = await win.webContents.capturePage()
    const png = image.toDataURL()
    // NativeImage 只能编码 png/jpeg；借页面内 canvas 转 webp（Chromium 原生支持，质量 0.9）
    const webp = await win.webContents.executeJavaScript(
      `(async () => {
        const img = new Image()
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = ${JSON.stringify(png)} })
        const c = document.createElement('canvas')
        c.width = img.naturalWidth
        c.height = img.naturalHeight
        c.getContext('2d').drawImage(img, 0, 0)
        return c.toDataURL('image/webp', 0.9)
      })()`,
    )
    const data = String(webp)
    const comma = data.indexOf(',')
    if (!data.startsWith('data:image/webp') || comma < 0) throw new AppError('webp 编码失败（canvas 返回非预期格式）', 'io')
    return Buffer.from(data.slice(comma + 1), 'base64')
  } finally {
    win.destroy()
    await fs.rm(tmpFile, { force: true }).catch(() => undefined)
  }
}
