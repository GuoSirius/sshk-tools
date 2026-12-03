/**
 * 统一选择控件共享类型（2026-12-03 统一封装）：SFC script setup 不能导出类型，
 * 组件 props 引用这里的定义，入口从本文件转发。
 */

/** ProviderModelSelect 厂商项（宿主桥接各异，组件只依赖这一最小面） */
export interface ProviderLite {
  _id: string
  name: string
  hasApiKey?: boolean
  enabled?: boolean
}

/** ImagePickField 展示项：src 由使用方构造（dataURL / 远端 URL / localres:// 均可） */
export interface ImagePickItem {
  name: string
  src: string
}
