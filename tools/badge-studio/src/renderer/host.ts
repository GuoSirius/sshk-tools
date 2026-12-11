import { IPC_CHANNELS as C, createSafeHost } from '@sshk/shared'

/**
 * H2 零裸调：badge-studio 渲染层宿主代理。
 * 通道映射=方法名→IPC_CHANNELS；事件订阅类（upload.onProgress）不登记、直通具名方法。
 */
export const host = createSafeHost({
  // config get/set 已由 createSafeHost 内置默认映射（J-07），无需重复登记
  os: {
    pickFile: C.osPickFile,
    pickSave: C.osPickSave,
    readDataUri: C.osReadDataUri,
    clipboardWrite: C.osClipboardWrite,
  },
  llm: { providers: C.llmProviders, providerModels: C.llmProviderModels },
  /** N5：从 EDM 邮件选择源 HTML（mail:list 单通道） */
  edm: { api: C.edmApi },
  upload: { batch: C.uploadBatch },
  /** 产物回滚：列出/恢复/清空本工具的产物快照（宿主 snapshot:* 通道） */
  snapshots: { list: C.snapshotList, restore: C.snapshotRestore, clear: C.snapshotClear },
  badge: {
    generate: C.badgeGenerate,
    sourceState: C.badgeSourceState,
    parseDatasource: C.badgeParseDatasource,
    readHtml: C.badgeReadHtml,
    markBadges: C.badgeMarkBadges,
    savePosterPng: C.badgeSavePosterPng,
    listPosters: C.badgeListPosters,
    deletePoster: C.badgeDeletePoster,
    savePosterMeta: C.badgeSavePosterMeta,
    exportFiles: C.badgeExportFiles,
    parseImage: C.badgeParseImage,
    setVisionKey: C.badgeSetVisionKey,
    visionState: C.badgeVisionState,
    downloadPng: C.badgeDownloadPng,
    shareResolve: C.badgeShareResolve,
    templateDownload: C.badgeTemplateDownload,
  },
})
