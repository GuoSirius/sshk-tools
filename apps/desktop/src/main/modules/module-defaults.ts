import { MODEL_MANAGER_PRESETS } from './llm/presets-data'

/**
 * app.modules.<moduleId>.* 配置默认值（P4-8c · C-3 · 台账#156）：
 * 三基础模块（file-manager / model-manager / share-manager）并入应用本体后，原工具 manifest
 * `defaults` 中的用户偏好默认值随迁至此（manifest → 数据对象语义等价），services.ts 装配时并入
 * ConfigService 默认值。键为 C-3 一次性迁移后的新前缀（旧键 tools.<oldToolId>.* 弃用不迁移）。
 *
 * - fileManager.editorMode：内容编辑器容器形态（原 file-manager manifest content-editor 组 default）；
 * - modelManager.*：网关偏好 3 字段 + 快速预设（原 model-console manifest defaults；
 *   defaultProviders 不在此处——播种数据在 modules/llm/presets-data.ts，密钥绝不默认播种）；
 * - shareManager：无配置段（分享服务参数在 app.shareHub.*，键不动）；
 * - 原 manifest 的 enabled / requiredGrant / dependsOn 为工具目录运行时策略，模块化后无对应物，不再保留。
 */
const APP_MODULE_DEFAULTS = {
  fileManager: {
    editorMode: 'dialog',
    /** 网格视图缩略图缓存：默认关（用户 2026-12-10 担心磁盘累积）。开=缩略图落临时目录复用，
     *  24h 启动清理 + 2000 张上限；关=图片直连显示（零磁盘占用，大图仍下载原图） */
    thumbnailCache: false,
  },
  modelManager: {
    defaultProviderId: '',
    chatTimeoutMs: 30000,
    streamEnabled: true,
    modelPresets: MODEL_MANAGER_PRESETS,
  },
  shareManager: {},
  /** 表单设计（plans/13 B1）：复合控件嵌套深度上限（默认 5，0 = 无限制），展开校验与工具设置页共用 */
  formManager: { maxCompositeDepth: 5 },
} as const

/** 把模块默认值并入 settings 基线（app.modules 段），供 ConfigService 构造使用 */
export function withAppModuleDefaults<T extends Record<string, unknown>>(base: T): T {
  const app = (base['app'] ?? {}) as Record<string, unknown>
  return { ...base, app: { ...app, modules: APP_MODULE_DEFAULTS } } as T
}
