import { IPC_CHANNELS as C, createSafeHost } from '@sshk/shared'

/**
 * H2 零裸调：edm-studio 渲染层宿主代理。
 * 事件订阅类（upload.onProgress）不登记、直通具名方法。
 */
export const host = createSafeHost({
  os: { clipboardWrite: C.osClipboardWrite, readDataUri: C.osReadDataUri, pickFile: C.osPickFile },
  // plans/15 §二：导入向导选切图目录 / 递归展平本地图片走宿主应用级能力（A 方案，改动最小）
  fs: { pickUpload: C.fsPickUpload, flattenLocal: C.fsFlattenLocal },
  upload: { single: C.uploadSingle, batch: C.uploadBatch, profiles: C.uploadProfiles, listImages: C.uploadListImages, listDirectories: C.uploadListDirectories, exists: C.uploadExists },
  /** 产物回滚：列出/恢复/清空本工具的产物快照（宿主 snapshot:* 通道） */
  snapshots: { list: C.snapshotList, restore: C.snapshotRestore, clear: C.snapshotClear },
})
