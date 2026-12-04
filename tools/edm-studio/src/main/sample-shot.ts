import path from 'node:path'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import { BrowserWindow } from 'electron'
import { AppError } from '@sshk/shared'

/**
 * plans/15 v7 §9.3：sample.webp 离屏截图（主进程，依赖 GUI，无法单测——真机走查项）。
 *
 * 链路：单渲 HTML → 隐藏窗口加载（临时 HTML 落 os.tmpdir()/sshk-media，与 localres 白名单对齐）→
 * 量取内容高度 → setContentSize → capturePage → 借同窗口 canvas 转 webp（NativeImage 无 webp 编码，
 * Chromium canvas 原生支持）→ Buffer。用完即删临时文件。
 */

/** 邮件标准宽度（与 EDM 预览一致） */
const CAPTURE_WIDTH = 680
/** 高度上限防异常页面（20000px ≈ 28 张 720p） */
const MAX_HEIGHT = 20000

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/** HTML → webp Buffer（宽度 680，高度按内容自适应） */
export async function captureHtmlToWebp(html: string): Promise<Buffer> {
  const tmpDir = path.join(os.tmpdir(), 'sshk-media', 'edm-sample-shot')
  await fs.mkdir(tmpDir, { recursive: true })
  const tmpFile = path.join(tmpDir, `shot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`)
  await fs.writeFile(tmpFile, html, 'utf8')

  const win = new BrowserWindow({
    show: false,
    width: CAPTURE_WIDTH,
    height: 1000,
    webPreferences: { backgroundThrottling: false },
  })
  try {
    await win.loadFile(tmpFile)
    // 两轮 rAF：确保样式计算与图片布局完成
    await win.webContents.executeJavaScript(
      'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))',
    )
    const height = await win.webContents.executeJavaScript(
      'Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)',
    )
    win.setContentSize(CAPTURE_WIDTH, Math.min(Math.max(height, 100), MAX_HEIGHT))
    await delay(120) // 等重排完成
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
