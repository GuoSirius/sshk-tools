/**
 * IPC 白名单通道契约。
 * 渲染进程只能通过 preload 暴露的 window.api.* 调用，密钥永不下发。
 */
export const IPC_CHANNELS = {
  configGet: 'config:get',
  configSet: 'config:set',
  configChanged: 'config:changed',
  appVersion: 'app:version',
  appOpenDataDir: 'app:openDataDir',
  appReload: 'app:reload',
  appToggleDevTools: 'app:toggleDevTools',
  /** 只校验访问密钥不打开 DevTools：供「开发者模式」等敏感开关复用同一套口令 */
  appVerifyDevtoolsKey: 'app:verifyDevtoolsKey',
  /** 主进程 → 渲染层：窗口即将关闭，请弹出主题色确认框 */
  appRequestClose: 'app:requestClose',
  /** 渲染层 → 主进程：用户已确认退出，置 quitting 并真正退出 */
  appConfirmClose: 'app:confirmClose',
  backupExport: 'backup:export',
  backupImport: 'backup:import',
  themeSystemChanged: 'theme:systemChanged',
  updateCheck: 'update:check',
  updateDownload: 'update:download',
  updateQuitAndInstall: 'update:quitAndInstall',
  /** 主进程 → 渲染层：autoUpdater 全生命周期状态推送（检查/发现/下载进度/完成/失败） */
  updateState: 'update:state',
  /** 渲染层启动时拉取主进程当前更新状态（订阅推送前主进程可能已推过 disabled/dev，推送落空需拉取兜底） */
  updateGetState: 'update:getState',
  /** ── ShareHub 常驻分享服务（plans/09）：单端口多路由，6 通道 ──
   *  create/list/revoke/renew/status 供工具与宿主共用；control 仅宿主「分享服务」tab 可用。
   *  生命周期/状态持久化由主进程 ShareHub 单例统一承担，工具不自建服务。 */
  shareHubCreate: 'shareHub:create',
  shareHubList: 'shareHub:list',
  shareHubRevoke: 'shareHub:revoke',
  shareHubRenew: 'shareHub:renew',
  shareHubStatus: 'shareHub:status',
  shareHubControl: 'shareHub:control',
  shareHubLogs: 'shareHub:logs',
  shareHubExportLogs: 'shareHub:exportLogs',
  shareHubDeleteLogs: 'shareHub:deleteLogs',
  shareHubClearLogs: 'shareHub:clearLogs',
  llmChat: 'llm:chat',
  /** 快速预设只下发代码内默认清单；不读持久化配置，避免老安装的旧端点残留（台账#255） */
  llmPresets: 'llm:presets',
  llmListModels: 'llm:listModels',
  llmHealthCheck: 'llm:healthCheck',
  /** Provider 弹框「测试连接」：可用未保存的表单 Key/端点，临时值不落盘、不进日志 */
  llmTest: 'llm:test',
  llmSetApiKey: 'llm:setApiKey',
  /** 编辑时按需查看已存密钥（用户主动点击，不默认下发） */
  llmGetApiKey: 'llm:getApiKey',
  /** 应用级 Provider 共享：所有工具只读元信息（绝不含密钥），按 id 调用 */
  llmProviders: 'llm:providers',
  llmProviderModels: 'llm:providerModels',
  /** R26 应用级上传能力：全局 profile 在 main 解析，密钥经 safeStorage，渲染层只拿元信息 */
  uploadSingle: 'upload:single',
  uploadBatch: 'upload:batch',
  /** 主进程 → 渲染层：单文件 / 批量进度（沿用 update:state 推送范式） */
  uploadProgress: 'upload:progress',
  uploadManagerGet: 'upload:manager:get',
  uploadManagerSet: 'upload:manager:set',
  uploadProfiles: 'upload:profiles',
  uploadSecretSet: 'upload:secret:set',
  uploadSecretState: 'upload:secret:state',
  /** 复用 llm:getApiKey 范式：用户主动点「查看」才下发已存密钥，不随列表默认下发 */
  uploadSecretGet: 'upload:secret:get',
  /** 每个 remote / cloud profile 独立连通性自检；可用表单里尚未保存的临时值，不落盘 */
  uploadTest: 'upload:test',
  /** 图库/文件库：按来源列出已有文件（kind=image/document/code 按白名单、all 全部；缺省 image），供选择弹框 */
  uploadListImages: 'upload:images:list',
  /** 图库/文件库：按来源列出真实目录（含空目录），供目录下拉；只读 */
  uploadListDirectories: 'upload:directories:list',
  /** B 类引用类上传判重：按存储名探测目标位置是否已有同名文件（hash 名下同名=同内容）；只读 */
  uploadExists: 'upload:exists',
  /** ── 文件系统（X6 · plans/08）：浏览/管理已配置上传通道。密钥只在 main 解析 ── */
  fsProfiles: 'fs:profiles',
  fsList: 'fs:list',
  fsStat: 'fs:stat',
  fsMkdir: 'fs:mkdir',
  fsRm: 'fs:rm',
  fsCp: 'fs:cp',
  fsMv: 'fs:mv',
  fsCrossCopy: 'fs:crossCopy',
  fsSearch: 'fs:search',
  /** 主进程 → 渲染层：递归搜索流式批次（边扫边推） */
  fsSearchEvent: 'fs:search:event',
  fsUsage: 'fs:usage',
  fsRead: 'fs:read',
  fsReadMedia: 'fs:readMedia',
  /** 主进程 → 渲染层：媒体边下边播下载进度（边下边写，供播放器进度条） */
  fsMediaEvent: 'fs:media:event',
  /** 网格视图图片缩略图（可配置缓存开/关）：返回 localres URL 或空串（渲染层回退直链） */
  fsThumbnail: 'fs:thumbnail',
  /** 重命名弹窗生成 hash 名：主进程算 SHA-256 + 冲突探测，返回名字与完整 hash */
  fsHashName: 'fs:hashName',
  /** E3/F1 切目录/切 profile：取消在途长读（bump 代次使结果作废）。可选 profileId，空=全部 */
  fsCancelReads: 'fs:cancelReads',
  fsWrite: 'fs:write',
  fsTransferStart: 'fs:transfer:start',
  fsTransferList: 'fs:transfer:list',
  /** plans/10：单通道控制（start/pause/resume/stop/retry/remove/startAll/pauseAll/stopAll/retryFailed/clearFinished）。
   *  取代旧 fsTransferCancel / fsTransferRetry / fsTransferClear 三通道（不做兼容，直接删除） */
  fsTransferControl: 'fs:transfer:control',
  /** 分片设置读取（含遗留 uploadId 数） */
  fsTransferMultipart: 'fs:transfer:multipart',
  fsTransferMultipartSet: 'fs:transfer:multipartSet',
  /** 遗留分片手动清理（二次确认后调用） */
  fsTransferOrphansClean: 'fs:transfer:orphansClean',
  /** 主进程 → 渲染层：传输任务全量形态推送（进度/状态变化节流后下发） */
  fsTransferEvent: 'fs:transfer:event',
  /** 打开本地文件/目录选择（文件夹上传入口），返回所选绝对路径 */
  fsPickUpload: 'fs:pickUpload',
  /** 递归展平本地待上传目录（保留相对结构），main 侧一次性完成 */
  fsFlattenLocal: 'fs:flattenLocal',
  /** 下载落点目录（app.fs.downloadDir，缺省 userData/downloads/<通道id>） */
  fsDownloadDir: 'fs:downloadDir',
  fsSetDownloadDir: 'fs:setDownloadDir',
  /** chmod（§十一 编辑权限，本地 / SFTP） */
  fsChmod: 'fs:chmod',
  /** 文本编码 / 换行符转换（§十一 转换格式 A，全通道） */
  fsConvertText: 'fs:convertText',
  /** 压缩 / 解压（§十一，仅本地通道，fflate） */
  fsZip: 'fs:zip',
  fsUnzip: 'fs:unzip',
  /** 压缩/解压上限设置（app.fs.zipFileCap / zipBytesCap，可配置） */
  fsZipLimits: 'fs:zipLimits',
  fsZipLimitsSet: 'fs:zipLimitsSet',
  /** 传输文件数上限（上传展平 / 下载目录递归展开共用，默认 10000） */
  fsTransferCaps: 'fs:transferCaps',
  fsTransferCapsSet: 'fs:transferCapsSet',
  /** 目录备注 / 收藏夹（§十一，应用侧 fsAnnotations / fsFavorites 集合） */
  fsAnnotationList: 'fs:annotation:list',
  fsAnnotationSet: 'fs:annotation:set',
  fsFavoriteList: 'fs:favorite:list',
  fsFavoriteAdd: 'fs:favorite:add',
  fsFavoriteRemove: 'fs:favorite:remove',
  /** 内容管理（plans/11）：文章 CRUD（NeDB contents 集合） */
  contentList: 'content:list',
  contentGet: 'content:get',
  contentSave: 'content:save',
  contentRemove: 'content:remove',
  /** 表单设计（plans/13）：表单 / 复合控件 CRUD（NeDB forms / formControls 集合） */
  formList: 'form:list',
  formGet: 'form:get',
  formSave: 'form:save',
  formRemove: 'form:remove',
  formControlList: 'formControl:list',
  formControlGet: 'formControl:get',
  formControlSave: 'formControl:save',
  formControlRemove: 'formControl:remove',
  osPickFile: 'os:pickFile',
  osPickDir: 'os:pickDir',
  osPickSave: 'os:pickSave',
  osReadDataUri: 'os:readDataUri',
  osWriteText: 'os:writeText',
  /** 二进制写盘（base64 → 文件；路径必须来自用户保存对话框），下载 PNG 等场景 */
  osWriteBinary: 'os:writeBinary',
  osClipboardWrite: 'os:clipboardWrite',
  osShellOpen: 'os:shellOpen',
  /** 是否管理员权限运行（Windows UIPI 拖放拦截提示用） */
  osIsElevated: 'os:isElevated',
  /** M4/M5：EDM 全量能力走单通道 action 白名单（brands/tpl/frg/mail/share）；旧三通道已删（死代码清理） */
  edmApi: 'edm:api',
  /** 工具目录：主进程单一裁决，渲染层只拿可见性结果 */
  toolsList: 'tools:list',
  toolsSetEnabled: 'tools:setEnabled',
  toolsSetGrant: 'tools:setGrant',
  toolsSetDependencies: 'tools:setDependencies',
  toolsSetOverrides: 'tools:setOverrides',
  toolsSetDistribution: 'tools:setDistribution',
  toolsCleanupOrphans: 'tools:cleanupOrphans',
  /** 开发者模式（仅源码开发环境可用）：工具清单编辑 / 构建 / 导出 / 校验 */
  devState: 'dev:state',
  devManifestGet: 'dev:manifestGet',
  devManifestSet: 'dev:manifestSet',
  devVerify: 'dev:verify',
  devBuild: 'dev:build',
  devBuildExternal: 'dev:buildExternal',
  /** 外部变体探测（#278）：该 id 是否手写了零 import 作者态源码（examples/<id>/src），决定「构建外部产物」按钮可用性 */
  devExternalVariant: 'dev:externalVariant',
  devPack: 'dev:pack',
  devToolCreate: 'dev:toolCreate',
  /** U1-1 L1 提示层（仅源码 dev）：扫描 tools/ 发现新工具，供渲染层横幅提示重启 */
  devToolScan: 'dev:toolScan',
  /** 应用访问密钥（写入 safeStorage，明文永不下发） */
  accessKeySet: 'accessKey:set',
  /** 运行时工具包（#35 阶段二）：导入 / 列表 / 卸载 */
  runtimeInstall: 'runtime:install',
  /** 安装前预览：内建冲突 / 升降级裁决（写盘前征求用户意见） */
  runtimePreview: 'runtime:preview',
  runtimeList: 'runtime:list',
  runtimeUninstall: 'runtime:uninstall',
  runtimeReadRenderer: 'runtime:readRenderer',
  runtimeKeysList: 'runtime:keysList',
  runtimeKeysImport: 'runtime:keysImport',
  runtimeKeysRevoke: 'runtime:keysRevoke',
  badgeGenerate: 'badge:generate',
  /** N5 源更新检测：对比 poster.sourceHash 与源邮件当前 sourceHash（mail 型衍生关系） */
  badgeSourceState: 'badge:sourceState',
  badgeParseDatasource: 'badge:parseDatasource',
  badgeReadHtml: 'badge:readHtml',
  badgeMarkBadges: 'badge:markBadges',
  badgeSavePosterPng: 'badge:savePosterPng',
  badgeListPosters: 'badge:listPosters',
  badgeDeletePoster: 'badge:deletePoster',
  badgeSavePosterMeta: 'badge:savePosterMeta',
  badgeExportFiles: 'badge:exportFiles',
  /** 图片数据源：读取图片 / 视觉识别 / 工具专属密钥（CF-5 终审：PaddleOCR 已彻底移除，仅云端模型） */
  badgeParseImage: 'badge:parseImage',
  badgeSetVisionKey: 'badge:setVisionKey',
  badgeVisionState: 'badge:visionState',
  /** 下载已截图海报 PNG：{ posterId, outPath }，outPath 来自 pickSave */
  badgeDownloadPng: 'badge:downloadPng',
  /** 海报分享解析（plans/09）：posterId → { root, entry, label } 绝对路径，交给 ShareDialog 创建路由 */
  badgeShareResolve: 'badge:shareResolve',
  /** 数据源模板下载（项4）：生成空表头+示例行的 xlsx/csv/json 模板，返回 base64 由渲染层落盘 */
  badgeTemplateDownload: 'badge:templateDownload',
  /** H3 日志落盘：渲染层 → 主进程（ipcRenderer.send 单向，不走 invoke） */
  logFrontend: 'log:frontend',
  /** 日志目录信息 / 清空（设置 → 系统与数据 → 日志） */
  logDirGet: 'log:dir',
  logClean: 'log:clean',
  /** N1 一键诊断：采集（预览，只含布尔/名称/计数）+ 导出 zip（report.md + logs/） */
  diagCollect: 'diag:collect',
  diagExport: 'diag:export',
  /** D-Q1 模型用量日志：统计（分组+最近明细）/ 清空 */
  usageStats: 'usage:stats',
  usageClear: 'usage:clear',
  /** N3 配置预设分享：导出（脱敏 JSON）/ 导入（按 id 合并，密钥不随预设走） */
  presetExport: 'preset:export',
  presetImport: 'preset:import',
  /** N4 回滚快照：列表 / 恢复 / 清空（开关 app.outputSnapshot 默认关，D19 行为零变化） */
  snapshotList: 'snapshot:list',
  snapshotRestore: 'snapshot:restore',
  snapshotClear: 'snapshot:clear',
  /** N2 工具健康度面板：聚合目录裁决 + 插件状态 + 日志 error 检索 */
  toolsHealth: 'tools:health',
  /** U2 验证引导：会话读/写/列表（userData/verify-sessions/<日期>.json）+ main 侧自动判定 */
  verifySessionLoad: 'verify:sessionLoad',
  verifySessionSave: 'verify:sessionSave',
  verifySessionList: 'verify:sessionList',
  verifyAutoCheck: 'verify:autoCheck',
  /** 关于页运行环境信息（版本/commit/Electron/Chrome/Node） */
  appRuntime: 'app:runtime',
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]
