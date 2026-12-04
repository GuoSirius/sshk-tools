/**
 * plans/15 v7 §9.4：片段示例 contact sheet 拼图（renderer canvas，拍板 D3）。
 * 把品牌内全部片段版本的 sample.webp 缩略拼成一张带红字序号的网格图，
 * 连同「序号 → 候选 id」映射一起喂给多模态 LLM 做视觉比对。
 * 依赖 DOM canvas（vitest 跑不了，逻辑收敛在两个纯函数 + 一个绘制函数）。
 */

export interface SheetItem {
  /** 候选 id（族code/版本dir），与向导 applyAiChoice 的查找口径一致 */
  id: string
  /** sample.webp 的 dataURL（webp） */
  dataUrl: string
}

export interface ContactSheet {
  /** 拼图 dataURL（jpeg 0.85，体积小且 LLM 可读） */
  dataUrl: string
  /** 按拼图序号（1-based）排列的候选 id */
  ids: string[]
}

/** 网格列数（纯函数，便于回归）：≤4 列，单张也占 1 列 */
export function sheetColumns(count: number): number {
  return Math.max(1, Math.min(4, count))
}

const CELL_WIDTH = 320
const LABEL_H = 28

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('示例图加载失败'))
    img.src = dataUrl
  })
}

/**
 * 拼图：白底网格、等比缩到格宽、每格左上角红字序号（1-based）。
 * 行高 = 该行缩略图最大高度，避免不同长宽比的片段互相挤压。
 */
export async function buildContactSheet(items: SheetItem[]): Promise<ContactSheet> {
  if (!items.length) throw new Error('没有可用的示例图')
  const imgs = await Promise.all(items.map((i) => loadImage(i.dataUrl)))
  const cols = sheetColumns(imgs.length)
  const scaled = imgs.map((img) => ({
    img,
    w: CELL_WIDTH,
    h: Math.round((img.naturalHeight / img.naturalWidth) * CELL_WIDTH) || 1,
  }))
  const rows: typeof scaled[] = []
  for (let i = 0; i < scaled.length; i += cols) rows.push(scaled.slice(i, i + cols))
  const width = cols * CELL_WIDTH
  const height = rows.reduce((sum, row) => sum + LABEL_H + Math.max(...row.map((c) => c.h)), 0)

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas 不可用')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)

  let y = 0
  let index = 0
  for (const row of rows) {
    const rowH = Math.max(...row.map((c) => c.h))
    for (let c = 0; c < row.length; c++) {
      const cell = row[c]!
      const x = c * CELL_WIDTH
      // 红字序号（白底描边保证任何底色上可读）
      ctx.font = 'bold 22px sans-serif'
      ctx.lineWidth = 4
      ctx.strokeStyle = '#ffffff'
      ctx.strokeText(String(index + 1), x + 6, y + 22)
      ctx.fillStyle = '#e11d48'
      ctx.fillText(String(index + 1), x + 6, y + 22)
      ctx.drawImage(cell.img, x, y + LABEL_H, cell.w, cell.h)
      index++
    }
    y += LABEL_H + rowH
  }
  return { dataUrl: canvas.toDataURL('image/jpeg', 0.85), ids: items.map((i) => i.id) }
}
