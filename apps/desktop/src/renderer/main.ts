import {
  createApp, h, ref, reactive, computed, watch, watchEffect,
  onMounted, onUnmounted, onBeforeUnmount, nextTick,
  provide, inject, defineComponent, markRaw, shallowRef, shallowReactive,
  toRef, toRefs, isRef, unref, triggerRef, customRef,
} from 'vue'
import * as epFull from 'element-plus'
import * as epIcons from '@element-plus/icons-vue'
import * as uiKit from '@sshk/ui-kit'
import * as richText from '@sshk/rich-text'
import * as richTextPure from '@sshk/rich-text/pure'
import * as filePicker from '@sshk/file-picker'
import * as sharedApi from '@sshk/shared'
import * as vueRouter from 'vue-router'
import dayjs from 'dayjs'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
// FontAwesome（图标约定：EP icons 没有再用 FA；窗口四态类图标 fa-window-* 全局注册一次）
import '@fortawesome/fontawesome-free/css/all.min.css'
import 'virtual:uno.css'
import './styles/theme.css'
import App from './App.vue'
import { useTheme } from './composables/useTheme'
import { installPlainApi } from './ipc-plain/install'
import { installFrontLog } from './front-log'
import { setupDialogAutofocus } from './focus-on-dialog-open'
import { SSHK_DEV } from '@sshk/shared'
import { router } from './router'

// P0-1 冒烟断言：dev 判据唯一化——渲染层 __SSHK_DEV__ 注入值在此可见（dev/preview=true，打包=false）
console.debug(`[sshk] renderer __SSHK_DEV__ = ${SSHK_DEV}`)

// Vue Proxy 跨 contextBridge 传参会触发结构化克隆错误；必须在任何组件调用前脱壳
installPlainApi()
// 弹框打开自动聚焦首个输入（用户 2026-11-18）：全局 MutationObserver，一处安装全项目生效
setupDialogAutofocus()
// 全局拦截隐式表单提交（2026-11-25 用户反馈：弹框内单输入框回车导致整页刷新）：
// el-form 渲染原生 <form>，单文本输入回车会触发浏览器隐式 submit → 整页重载；
// 项目内无真实 form 提交（全部走 IPC），统一 preventDefault，一处安装全项目生效
document.addEventListener('submit', (e) => e.preventDefault())
// H3 渲染层日志：三处兜底捕获 + console.error 镜像 → 主进程落盘（挂在 app 实例上，见下方 mount 前）

/** 惰性动态 import 工厂：首次调用才拉 chunk，之后复用同一 Promise（重组件桥共享） */
function lazyImport(loader: () => Promise<unknown>): () => Promise<unknown> {
  let cached: Promise<unknown> | null = null
  return () => (cached ??= loader())
}

// 外部运行时包渲染层契约（T1 · A1 桥共享，D-A 已拍板）：产物不 import 任何模块（Blob
// URL 下裸导入无法解析），通过 window.SSHK 取全部依赖——Vue 全量 API + element-plus
// 全量组件 + @element-plus/icons-vue + @sshk/ui-kit / shared / rich-text(/pure) /
// file-picker + dayjs。桥共享让外部包体只含业务代码；版本约束 = requiresHost.ui 记录
// 最低 floor（安装时校验宿主桥版本 ≥ floor），不做相等校验。
;(window as unknown as { SSHK: Record<string, unknown> }).SSHK = {
  // Vue 全量 API（保持原有顶层形态，兼容已装旧包）
  h, ref, reactive, computed, watch, watchEffect,
  onMounted, onUnmounted, onBeforeUnmount, nextTick,
  provide, inject, defineComponent, markRaw, shallowRef, shallowReactive,
  toRef, toRefs, isRef, unref, triggerRef, customRef,
  // A1 桥共享命名空间（T1 新增；同步 = 宿主入口已在 bundle 内或体积极小）
  ep: epFull,
  epIcons,
  uiKit,
  richText,
  richTextPure,
  filePicker,
  shared: sharedApi,
  vueRouter,
  dayjs,
  // 桥能力面版本：外部工具特性探测用（安装 floor 校验锚点是应用版本，见 runtime-installer）
  bridgeVersion: sharedApi.TOOL_BRIDGE_UI_VERSION,
  // 异步懒加载桥（重组件专用）：惰性动态 import → 独立 chunk，不膨胀宿主入口；
  // 外部工具产物侧以模块顶层 await 消费（见 scripts/lib/external-bundler.mjs BRIDGE_ASYNC_MAP）
  loadCodeEditor: lazyImport(() => import('@sshk/code-editor')),
  loadCodeEditorFormat: lazyImport(() => import('@sshk/code-editor/format')),
  loadFormSchema: lazyImport(() => import('@sshk/form-schema')),
  loadFormSchemaUi: lazyImport(() => import('@sshk/form-schema/ui')),
  loadShareCoreUi: lazyImport(() => import('@sshk/share-core/ui')),
  loadVueDraggable: lazyImport(() => import('vue-draggable-plus')),
  loadSnapdom: lazyImport(() => import('@zumer/snapdom')),
  loadJsYaml: lazyImport(() => import('js-yaml')),
  loadCheerio: lazyImport(() => import('cheerio')),
}

const { init } = useTheme()
void init()

const app = createApp(App).use(router).use(ElementPlus, { locale: zhCn })
installFrontLog(app)
app.mount('#app')
