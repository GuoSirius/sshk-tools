/**
 * 文件卡片展示小工具（P6-3 自 FilePickerDialog 拆出）：
 * 扩展名解析与字节简短中文展示，上传池（大小拦截文案）与缩略网格（文件卡）共用。
 */
import { fsFormatSize } from '@sshk/shared'

/** 文件扩展名（小写、含点；无扩展名返回空串） */
export function extOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot).toLowerCase() : ''
}

/**
 * 字节数的简短中文展示（文件卡片用）。
 * 审计 B3（2026-12-10）：与 shared fsFormatSize 合一——空值语义保留本包约定（≤0 → 空串），
 * 格式化本身委托 shared 唯一实现（原本地实现已删）。
 */
export function formatSize(size?: number): string {
  if (!size || size <= 0) return ''
  return fsFormatSize(size)
}
