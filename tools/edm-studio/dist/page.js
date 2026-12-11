// \0rolldown/runtime.js
var __defProp = Object.defineProperty;
var __esmMin = (fn, res, err) => () => {
	if (err) throw err[0];
	try {
		return fn && (res = fn(fn = 0)), res;
	} catch (e) {
		throw err = [e], e;
	}
};
var __exportAll = (all, flags) => {
	let target = Object.setPrototypeOf({}, null);
	for (var name in all) __defProp(target, name, {
		get: all[name],
		enumerable: true
	});
	if (!(flags & 1)) __defProp(target, Symbol.toStringTag, { value: "Module" });
	return flags & 2 ? target : Object.preventExtensions(target);
};
// tools/edm-studio/src/renderer/tool-api.ts
var tool_api_exports = /* @__PURE__ */ __exportAll({
	AI_MODEL_KEY: () => AI_MODEL_KEY,
	AI_PROVIDER_KEY: () => AI_PROVIDER_KEY,
	api: () => api,
	configApi: () => configApi,
	configOnChanged: () => configOnChanged,
	confirmRemove: () => confirmRemove,
	llmApi: () => llmApi,
	osApi: () => osApi
});
function sshkApi() {
	return window.api;
}
/** 统一删除确认（危险操作二次确认） */
async function confirmRemove(title, name, run) {
	try {
		await ElMessageBox$3.confirm(`确定删除「${name}」？记录将归档。`, title, {
			type: "warning",
			confirmButtonText: "删除",
			cancelButtonText: "取消",
			closeOnClickModal: false,
			closeOnPressEscape: false
		});
	} catch {
		return;
	}
	await run();
}
var ElMessageBox$3, api, osApi, llmApi, configApi, configOnChanged, AI_PROVIDER_KEY, AI_MODEL_KEY;
var init_tool_api = __esmMin((() => {
	({ElMessageBox: ElMessageBox$3} = window.SSHK.ep);
	api = (action, data) => sshkApi().edm.api(action, data);
	osApi = () => sshkApi().os;
	llmApi = () => sshkApi().llm;
	configApi = () => sshkApi().config;
	configOnChanged = (callback) => sshkApi().config.onChanged(callback);
	AI_PROVIDER_KEY = "tools.edm-studio.ai.providerId";
	AI_MODEL_KEY = "tools.edm-studio.ai.model";
}));
// tools/edm-studio/src/core/inline-images.ts
init_tool_api();
var IMG_SRC_RE = /(<img\b[^>]*?\bsrc\s*=\s*)(["'])(data:image\/([a-zA-Z0-9.+-]+);base64,([^"']+))\2/gi;
function extractInlineImages(html) {
	const out = [];
	for (const m of html.matchAll(IMG_SRC_RE)) {
		const subtype = m[4] ?? "png";
		const base64 = m[5] ?? "";
		const ext = subtype.replace(/\+xml$/, "").replace(/[^a-zA-Z0-9]/g, "") || "png";
		const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
		out.push({
			raw: m[0],
			head: m[1] ?? "",
			quote: m[2] ?? "\"",
			dataUrl: m[3] ?? "",
			mime: `image/${subtype}`,
			name: `inline.${ext}`,
			size: Math.max(0, Math.floor(base64.length * 3 / 4) - padding)
		});
	}
	return out;
}
function replacementFor(img, url) {
	return `${img.head}${img.quote}${url}${img.quote}`;
}
/**
* data: URL → File（内联图片静默转存用；纯 base64 解码，不依赖 fetch）。
* 渲染进程 File/atob 均可用；Node 测试环境（18+）也支持。
*/
function dataUrlToFile(dataUrl, name, mime) {
	const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
	const bin = atob(base64);
	const bytes = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
	return new File([bytes], name, { type: mime });
}
/** 全部替换用 split/join，避免 $ 等特殊字符在 String.replace 里被当替换模式 */
function replaceInlineImages(html, pairs) {
	let out = html;
	for (const pair of pairs) out = out.split(pair.raw).join(pair.replacement);
	return out;
}
// tools/edm-studio/src/renderer/upload-progress.ts
var { reactive: reactive$1 } = window.SSHK;
var uploadSession = reactive$1({
	active: false,
	total: 0,
	items: [],
	/** 汇总 0-100 */
	percent: 0,
	succeeded: 0,
	failed: 0,
	errors: []
});
var subscribed = false;
/** EdmStudioPage 挂载时调用一次；幂等 */
function subscribeUploadProgress() {
	if (subscribed || typeof window === "undefined" || !window.api?.upload?.onProgress) return;
	subscribed = true;
	window.api.upload.onProgress((p) => {
		const session = uploadSession;
		if (!session.active) return;
		let item = [...session.items].reverse().find((i) => i.name === p.name && i.status !== "success" && i.status !== "failed");
		if (!item) {
			item = {
				name: p.name,
				percent: 0,
				status: "uploading"
			};
			session.items.push(item);
		}
		item.percent = p.percent;
		item.status = p.status;
		item.error = p.error;
		if (p.status === "failed" && p.error) session.errors.push(`${p.name}：${p.error}`);
		recompute();
	});
}
function beginUploadSession(total) {
	uploadSession.active = true;
	uploadSession.total = total;
	uploadSession.items = [];
	uploadSession.percent = 0;
	uploadSession.succeeded = 0;
	uploadSession.failed = 0;
	uploadSession.errors = [];
}
var hideTimer = null;
/** 上传结束：成功立即算好汇总，3s 后自动隐藏（让用户看到 100%） */
function endUploadSession() {
	recompute();
	if (hideTimer) clearTimeout(hideTimer);
	hideTimer = setTimeout(() => {
		uploadSession.active = false;
		hideTimer = null;
	}, 3e3);
}
function recompute() {
	const session = uploadSession;
	if (session.items.length === 0) return;
	const sum = session.items.reduce((acc, i) => acc + (i.status === "success" ? 100 : i.percent), 0);
	session.percent = session.total > 0 ? Math.min(100, Math.round(sum / session.total)) : 0;
	session.succeeded = session.items.filter((i) => i.status === "success").length;
	session.failed = session.items.filter((i) => i.status === "failed").length;
}
// tools/edm-studio/src/renderer/host.ts
var { IPC_CHANNELS: C, createSafeHost } = window.SSHK.shared;
/**
* H2 零裸调：edm-studio 渲染层宿主代理。
* 事件订阅类（upload.onProgress）不登记、直通具名方法。
*/
var host = createSafeHost({
	os: {
		clipboardWrite: C.osClipboardWrite,
		readDataUri: C.osReadDataUri,
		pickFile: C.osPickFile
	},
	fs: {
		pickUpload: C.fsPickUpload,
		flattenLocal: C.fsFlattenLocal
	},
	upload: {
		single: C.uploadSingle,
		batch: C.uploadBatch,
		profiles: C.uploadProfiles,
		listImages: C.uploadListImages,
		listDirectories: C.uploadListDirectories,
		exists: C.uploadExists
	}
});
// tools/edm-studio/src/renderer/upload.ts
var { createHostImageLibrary, resolveLastUploadTarget } = window.SSHK.filePicker;
/**
* C2 唯一注入点：EDM 把共享上传能力全部收敛到 @sshk/file-picker。
* 富文本工具栏 / 粘贴上传 / 图片字段 / favicon 均走 FilePickerDialog + library.upload（请求级目标），
* 不再依赖工具级上传配置（targetType/profileId/overrides 已从 manifest 删除，只留 validation）。
*
* toolId 由宿主 :tool-id 注入、经 useToolId() 取用后传入，源码不硬编码工具 ID。
* 图片库桥接：本地默认项 id 用 __local__（type=local 时 profileId 不下发）；
* EDM 历史行为把 local 型 profile 也列为独立来源，故 includeLocalProfiles=true。
*/
/** 富文本「图片库」桥接：收敛到 @sshk/file-picker 单一实现（plans/11 §七 S2）。 */
function createImageLibrary(toolId) {
	return createHostImageLibrary(toolId, host.upload, { includeLocalProfiles: true });
}
/**
* T8：把历史数据里残留的内联 data: 图片批量上传，并回写为内容资源 URL。
* 无用户交互时机（保存流程内静默执行），故复用 FilePicker 上次保存的目标
* （resolveLastUploadTarget：无记录回落默认源）；单张失败保留原 data: 不阻断保存。
* 全批走 library.upload（请求级 target），彻底摆脱工具级上传配置。
*/
async function uploadInlineImages(html, toolId) {
	const images = extractInlineImages(html);
	if (images.length === 0) return html;
	const library = createImageLibrary(toolId);
	const picked = await resolveLastUploadTarget(library, "edm::image-field");
	if (!picked) return html;
	beginUploadSession(images.length);
	const pairs = [];
	try {
		for (const img of images) try {
			const url = await library.upload(dataUrlToFile(img.dataUrl, img.name, img.mime), picked.source, picked.target);
			pairs.push({
				raw: img.raw,
				replacement: replacementFor(img, url)
			});
		} catch {}
	} finally {
		endUploadSession();
	}
	return replaceInlineImages(html, pairs);
}
// tools/edm-studio/src/renderer/ai-copy.ts
var { isValidCssColor: isValidCssColor$1 } = await window.SSHK.loadFormSchema();
/**
* D-Q2 AI 文案助手（plans/05 §七）：
* - buildSamplePrompt：fields schema → 示例数据生成 Prompt（schema 序列化 + 输出契约）
* - extractJson / coerceSample：模型返回 → 合法 sample 数据（按 schema 转型 + 选项收紧）
* - 富文本润色（extractHtml / polishRichText / ChatMessage）已下沉 @sshk/form-schema 共享
*   （2026-11-24 表单设计模块接线 AI 润色，≥2 消费方抽包），此处 re-export 保持旧导入路径。
* 纯函数不触 window；chat 调用由 SampleForm 注入（便于单测与无 Provider 降级）。
*/
/** 示例数据生成 Prompt：schema 序列化 + 明确输出契约（纯 JSON、选项白名单、数量约束） */
function buildSamplePrompt(fields, context) {
	const spec = fields.filter((f) => f.type !== "section").map((f) => {
		const item = {
			key: f.key,
			label: f.label,
			type: f.type,
			required: Boolean(f.required)
		};
		if (f.options?.length) item.allowedValues = f.options.map((o) => o.value);
		if (f.max) item.maxCount = f.max;
		if (f.maxRows) item.maxRows = f.maxRows;
		if (f.min != null) item.min = f.min;
		if (f.columns?.length) item.columns = f.columns.map((c) => ({
			key: c.key,
			label: c.label,
			cellType: c.cellType
		}));
		if (f.itemFields?.length) item.itemFields = f.itemFields.map((s) => ({
			key: s.key,
			label: s.label,
			type: s.type,
			required: Boolean(s.required),
			...s.options?.length ? { allowedValues: s.options.map((o) => o.value) } : {}
		}));
		return item;
	});
	return [
		"你是 EDM 邮件示例数据生成器。根据字段 schema 生成一版真实可信的中文示例数据。",
		"只输出一个 JSON 对象，不要 markdown 围栏，不要任何解释文字。",
		"要求：文案贴合 label 语义、专业克制；radio / select 只能取 allowedValues 中的值；checkbox / select-multi 输出字符串数组；url 输出 http 或 https 开头的链接，number 输出数字，date 输出 YYYY-MM-DD，color 输出合法 CSS 颜色字符串（#RRGGBB 或 rgb() / hsl()，需要透明时用 rgba()），switch 输出 true/false。",
		"image / image-list 输出 http 开头的占位图片 URL；list / repeater 输出 2-3 行对象数组（行结构遵循 itemFields，repeater 每行是一个产品/图文组合卡）；table 输出 2-3 行对象数组，每行按 columns 的 key 平铺单元格值。",
		context ? `主题背景：${context}` : "",
		`字段 schema：${JSON.stringify(spec)}`
	].filter(Boolean).join("\n");
}
/** 从模型返回剥出首个 JSON 对象（容忍 ```json 围栏与前后解释文字）；无法定位返回 null */
function extractJson(text) {
	const body = (/```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1] ?? text).trim();
	const start = body.indexOf("{");
	const end = body.lastIndexOf("}");
	if (start < 0 || end <= start) return null;
	return body.slice(start, end + 1);
}
/** 按 schema 把模型返回 coerce 成合法 sample：未知键丢弃、选项收紧到 allowedValues、数量截断 */
function coerceSample(fields, data) {
	const out = {};
	for (const f of fields) {
		if (f.type === "section") continue;
		const raw = data[f.key];
		switch (f.type) {
			case "input":
			case "textarea":
			case "richtext":
			case "url":
			case "image":
				out[f.key] = raw == null ? "" : String(raw);
				break;
			case "number": {
				const n = Number(raw);
				out[f.key] = raw == null || !Number.isFinite(n) ? 0 : n;
				break;
			}
			case "date": {
				const s = raw == null ? "" : String(raw);
				out[f.key] = /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
				break;
			}
			case "color": {
				const s = raw == null ? "" : String(raw);
				out[f.key] = isValidCssColor$1(s) ? s : "#409EFF";
				break;
			}
			case "switch":
				out[f.key] = raw === true || raw === "true";
				break;
			case "radio":
			case "select": {
				const allowed = (f.options ?? []).map((o) => o.value);
				const v = raw == null ? "" : String(raw);
				out[f.key] = allowed.length > 0 && !allowed.includes(v) ? allowed[0] : v;
				break;
			}
			case "checkbox":
			case "select-multi": {
				const allowed = (f.options ?? []).map((o) => o.value);
				const list = Array.isArray(raw) ? raw.map(String) : [];
				out[f.key] = allowed.length > 0 ? list.filter((v) => allowed.includes(v)) : list;
				break;
			}
			case "image-list": {
				const list = (Array.isArray(raw) ? raw.map(String) : raw == null ? [] : [String(raw)]).filter(Boolean);
				out[f.key] = f.max ? list.slice(0, f.max) : list;
				break;
			}
			case "repeater": {
				const coerced = (Array.isArray(raw) ? raw : []).filter((r) => Boolean(r) && typeof r === "object" && !Array.isArray(r)).map((r) => coerceSample(f.itemFields ?? [], r));
				out[f.key] = f.maxRows ? coerced.slice(0, f.maxRows) : coerced;
				break;
			}
			case "table": {
				const rows = Array.isArray(raw) ? raw : [];
				const cols = f.columns ?? [];
				const coerced = rows.filter((r) => Boolean(r) && typeof r === "object" && !Array.isArray(r)).map((r) => {
					const row = {};
					for (const c of cols) {
						const v = r[c.key];
						row[c.key] = v == null ? "" : String(v);
					}
					return row;
				});
				out[f.key] = f.maxRows ? coerced.slice(0, f.maxRows) : coerced;
				break;
			}
		}
	}
	return out;
}
/** 生成 sample 数据（chat 注入式；解析失败抛带指引的错误，调用方走结构化提示） */
async function generateSample(fields, chat, context) {
	const json = extractJson(await chat([{
		role: "user",
		content: buildSamplePrompt(fields, context)
	}]));
	if (!json) throw new Error("模型没有返回可解析的 JSON，请重试或换用其他模型");
	let parsed;
	try {
		parsed = JSON.parse(json);
	} catch {
		throw new Error("模型返回的 JSON 不合法，请重试");
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("模型返回的不是 JSON 对象，请重试");
	return coerceSample(fields, parsed);
}
// tools/edm-studio/src/renderer/components/SampleForm.vue?vue&type=script&setup=true&lang.ts
var { withAsyncContext: _withAsyncContext$6, defineComponent: _defineComponent$14 } = window.SSHK;
var SampleForm_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$14({
	__name: "SampleForm",
	props: {
		fields: {
			type: Array,
			required: true
		},
		modelValue: {
			type: Object,
			required: true
		},
		readonly: {
			type: Boolean,
			required: false,
			default: false
		},
		showAiFill: {
			type: Boolean,
			required: false,
			default: true
		}
	},
	emits: ["update:modelValue"],
	async setup(__props, { expose: __expose, emit: __emit }) {
		__expose();
		let __temp, __restore;
		const { computed, onMounted, ref } = window.SSHK;
		const { ElMessage } = window.SSHK.ep;
		const { AiPolishDialog, FormFieldRenderer, ImageField, useAiChat } = ([__temp, __restore] = _withAsyncContext$6(() => window.SSHK.loadFormSchemaUi()), __temp = await __temp, __restore(), __temp);
		const { CodeEditor } = ([__temp, __restore] = _withAsyncContext$6(() => window.SSHK.loadCodeEditor()), __temp = await __temp, __restore(), __temp);
		const { useToolId } = window.SSHK.uiKit;
		const { polishRichText } = ([__temp, __restore] = _withAsyncContext$6(() => window.SSHK.loadFormSchema()), __temp = await __temp, __restore(), __temp);
		/**
		* 示例数据表单壳（plans/13 B0 拆壳后 EDM 侧只剩 EDM 特有逻辑）：
		* - 通用递归渲染移交 @sshk/form-schema/ui 的 FormFieldRenderer（17 类控件、行级校验标红）；
		* - 本组件经 props/slot/事件注入 EDM 特有部分：图片库桥接 + ImageField 单图控件、
		*   D-Q2 AI 文案助手（顶层「AI 填充」按钮 + richtext「AI 润色」，均为 diff 预览后写回）。
		*/
		const props = __props;
		const emit = __emit;
		/** 图片库桥接：富文本工具栏/粘贴上传/图片字段全走 FilePicker（请求级目标，不依赖工具级配置） */
		const toolId = useToolId();
		const library = computed(() => createImageLibrary(toolId.value));
		function set(key, val) {
			emit("update:modelValue", {
				...props.modelValue,
				[key]: val
			});
		}
		function strVal(key) {
			const v = props.modelValue[key];
			return v == null || Array.isArray(v) || typeof v === "object" ? "" : String(v);
		}
		const { loading: aiLoading, noProvider, ensureProvider, chat } = useAiChat({
			providerKey: AI_PROVIDER_KEY,
			modelKey: AI_MODEL_KEY,
			channels: {
				configGet: (key) => configApi().get(key),
				providers: () => llmApi().providers(),
				chat: (provider, messages, opts) => llmApi().chat(provider, messages, opts)
			}
		});
		onMounted(() => {
			ensureProvider();
		});
		/** AI 填充：schema → 示例数据 → diff 预览（接受 / 放弃） */
		const aiPreview = ref({
			open: false,
			prev: "",
			next: {}
		});
		async function aiFill() {
			if (props.readonly) return;
			if (!await ensureProvider()) {
				ElMessage.warning("未配置可用模型 Provider：请先在「模型管理」配置并启用");
				return;
			}
			aiLoading.value = true;
			try {
				const next = await generateSample(props.fields, chat);
				aiPreview.value = {
					open: true,
					prev: JSON.stringify(props.modelValue, null, 2),
					next
				};
			} catch (err) {
				ElMessage.error(err.message);
			} finally {
				aiLoading.value = false;
			}
		}
		function acceptAiFill() {
			emit("update:modelValue", {
				...props.modelValue,
				...aiPreview.value.next
			});
			aiPreview.value.open = false;
			ElMessage.success("AI 示例数据已写入");
		}
		/** AI 润色：richtext 字段旧/新并排预览，接受才写回 */
		const polish = ref({
			open: false,
			key: "",
			label: "",
			before: "",
			after: ""
		});
		async function aiPolish(f) {
			if (props.readonly) return;
			const before = strVal(f.key);
			if (!before.trim()) {
				ElMessage.warning("该字段还没有内容，先填一些文字再润色");
				return;
			}
			if (!await ensureProvider()) {
				ElMessage.warning("未配置可用模型 Provider：请先在「模型管理」配置并启用");
				return;
			}
			aiLoading.value = true;
			try {
				const after = await polishRichText(before, chat);
				polish.value = {
					open: true,
					key: f.key,
					label: f.label,
					before,
					after
				};
			} catch (err) {
				ElMessage.error(err.message);
			} finally {
				aiLoading.value = false;
			}
		}
		function acceptPolish() {
			set(polish.value.key, polish.value.after);
			polish.value.open = false;
			ElMessage.success("润色结果已写回");
		}
		const __returned__ = {
			computed,
			onMounted,
			ref,
			ElMessage,
			AiPolishDialog,
			FormFieldRenderer,
			ImageField,
			useAiChat,
			CodeEditor,
			useToolId,
			polishRichText,
			props,
			emit,
			toolId,
			library,
			set,
			strVal,
			aiLoading,
			noProvider,
			ensureProvider,
			chat,
			aiPreview,
			aiFill,
			acceptAiFill,
			polish,
			aiPolish,
			acceptPolish
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// \0sshk-bridge:vue
var SSHK_NS = window.SSHK;
SSHK_NS["compile"];
var Transition = SSHK_NS["Transition"];
SSHK_NS["TransitionGroup"];
SSHK_NS["VueElement"];
SSHK_NS["createApp"];
SSHK_NS["createSSRApp"];
SSHK_NS["defineCustomElement"];
SSHK_NS["defineSSRCustomElement"];
SSHK_NS["hydrate"];
SSHK_NS["initDirectivesForSSR"];
SSHK_NS["nodeOps"];
SSHK_NS["patchProp"];
SSHK_NS["render"];
SSHK_NS["useCssModule"];
SSHK_NS["useCssVars"];
SSHK_NS["useHost"];
SSHK_NS["useShadowRoot"];
SSHK_NS["vModelCheckbox"];
SSHK_NS["vModelDynamic"];
SSHK_NS["vModelRadio"];
SSHK_NS["vModelSelect"];
SSHK_NS["vModelText"];
var vShow = SSHK_NS["vShow"];
var withKeys = SSHK_NS["withKeys"];
var withModifiers = SSHK_NS["withModifiers"];
SSHK_NS["EffectScope"];
SSHK_NS["ReactiveEffect"];
SSHK_NS["TrackOpTypes"];
SSHK_NS["TriggerOpTypes"];
SSHK_NS["customRef"];
SSHK_NS["effect"];
SSHK_NS["effectScope"];
SSHK_NS["getCurrentScope"];
SSHK_NS["getCurrentWatcher"];
SSHK_NS["isProxy"];
SSHK_NS["isReactive"];
SSHK_NS["isReadonly"];
SSHK_NS["isRef"];
SSHK_NS["isShallow"];
SSHK_NS["markRaw"];
SSHK_NS["onScopeDispose"];
SSHK_NS["onWatcherCleanup"];
SSHK_NS["proxyRefs"];
SSHK_NS["reactive"];
SSHK_NS["readonly"];
SSHK_NS["ref"];
SSHK_NS["shallowReactive"];
SSHK_NS["shallowReadonly"];
SSHK_NS["shallowRef"];
SSHK_NS["stop"];
SSHK_NS["toRaw"];
SSHK_NS["toRef"];
SSHK_NS["toRefs"];
SSHK_NS["toValue"];
SSHK_NS["triggerRef"];
SSHK_NS["unref"];
SSHK_NS["camelize"];
SSHK_NS["capitalize"];
var normalizeClass = SSHK_NS["normalizeClass"];
SSHK_NS["normalizeProps"];
var normalizeStyle = SSHK_NS["normalizeStyle"];
var toDisplayString = SSHK_NS["toDisplayString"];
SSHK_NS["toHandlerKey"];
SSHK_NS["BaseTransition"];
SSHK_NS["BaseTransitionPropsValidators"];
SSHK_NS["Comment"];
SSHK_NS["DeprecationTypes"];
SSHK_NS["ErrorCodes"];
SSHK_NS["ErrorTypeStrings"];
var Fragment = SSHK_NS["Fragment"];
SSHK_NS["KeepAlive"];
SSHK_NS["Static"];
SSHK_NS["Suspense"];
var Teleport = SSHK_NS["Teleport"];
SSHK_NS["Text"];
SSHK_NS["assertNumber"];
SSHK_NS["callWithAsyncErrorHandling"];
SSHK_NS["callWithErrorHandling"];
SSHK_NS["cloneVNode"];
SSHK_NS["compatUtils"];
SSHK_NS["computed"];
var createBlock = SSHK_NS["createBlock"];
var createCommentVNode = SSHK_NS["createCommentVNode"];
var createElementBlock = SSHK_NS["createElementBlock"];
var createElementVNode = SSHK_NS["createElementVNode"];
SSHK_NS["createHydrationRenderer"];
SSHK_NS["createPropsRestProxy"];
SSHK_NS["createRenderer"];
SSHK_NS["createSlots"];
SSHK_NS["createStaticVNode"];
var createTextVNode = SSHK_NS["createTextVNode"];
var createVNode = SSHK_NS["createVNode"];
SSHK_NS["defineAsyncComponent"];
SSHK_NS["defineComponent"];
SSHK_NS["defineEmits"];
SSHK_NS["defineExpose"];
SSHK_NS["defineModel"];
SSHK_NS["defineOptions"];
SSHK_NS["defineProps"];
SSHK_NS["defineSlots"];
SSHK_NS["devtools"];
SSHK_NS["getCurrentInstance"];
SSHK_NS["getTransitionRawChildren"];
SSHK_NS["guardReactiveProps"];
SSHK_NS["h"];
SSHK_NS["handleError"];
SSHK_NS["hasInjectionContext"];
SSHK_NS["hydrateOnIdle"];
SSHK_NS["hydrateOnInteraction"];
SSHK_NS["hydrateOnMediaQuery"];
SSHK_NS["hydrateOnVisible"];
SSHK_NS["initCustomFormatter"];
SSHK_NS["inject"];
SSHK_NS["isMemoSame"];
SSHK_NS["isRuntimeOnly"];
SSHK_NS["isVNode"];
SSHK_NS["mergeDefaults"];
SSHK_NS["mergeModels"];
SSHK_NS["mergeProps"];
SSHK_NS["nextTick"];
SSHK_NS["onActivated"];
SSHK_NS["onBeforeMount"];
SSHK_NS["onBeforeUnmount"];
SSHK_NS["onBeforeUpdate"];
SSHK_NS["onDeactivated"];
SSHK_NS["onErrorCaptured"];
SSHK_NS["onMounted"];
SSHK_NS["onRenderTracked"];
SSHK_NS["onRenderTriggered"];
SSHK_NS["onServerPrefetch"];
SSHK_NS["onUnmounted"];
SSHK_NS["onUpdated"];
var openBlock = SSHK_NS["openBlock"];
SSHK_NS["popScopeId"];
SSHK_NS["provide"];
SSHK_NS["pushScopeId"];
SSHK_NS["queuePostFlushCb"];
SSHK_NS["registerRuntimeCompiler"];
var renderList = SSHK_NS["renderList"];
var renderSlot = SSHK_NS["renderSlot"];
var resolveComponent = SSHK_NS["resolveComponent"];
var resolveDirective = SSHK_NS["resolveDirective"];
var resolveDynamicComponent = SSHK_NS["resolveDynamicComponent"];
SSHK_NS["resolveFilter"];
SSHK_NS["resolveTransitionHooks"];
SSHK_NS["setBlockTracking"];
SSHK_NS["setDevtoolsHook"];
SSHK_NS["setTransitionHooks"];
SSHK_NS["ssrContextKey"];
SSHK_NS["ssrUtils"];
SSHK_NS["toHandlers"];
SSHK_NS["transformVNodeArgs"];
SSHK_NS["useAttrs"];
SSHK_NS["useId"];
SSHK_NS["useModel"];
SSHK_NS["useSSRContext"];
SSHK_NS["useSlots"];
SSHK_NS["useTemplateRef"];
SSHK_NS["useTransitionState"];
SSHK_NS["version"];
SSHK_NS["warn"];
SSHK_NS["watch"];
SSHK_NS["watchEffect"];
SSHK_NS["watchPostEffect"];
SSHK_NS["watchSyncEffect"];
SSHK_NS["withAsyncContext"];
var withCtx = SSHK_NS["withCtx"];
SSHK_NS["withDefaults"];
var withDirectives = SSHK_NS["withDirectives"];
SSHK_NS["withMemo"];
SSHK_NS["withScopeId"];
// \0plugin-vue:export-helper
var _plugin_vue_export_helper_default = (sfc, props) => {
	const target = sfc.__vccOpts || sfc;
	for (const [key, val] of props) target[key] = val;
	return target;
};
// tools/edm-studio/src/renderer/components/SampleForm.vue
var _hoisted_1$11 = { class: "sample-form" };
var _hoisted_2$11 = {
	key: 0,
	class: "ai-bar"
};
var _hoisted_3$8 = { class: "ai-hint" };
var _hoisted_4$7 = { class: "diff-grid" };
function _sfc_render$14(_ctx, _cache, $props, $setup, $data, $options) {
	const _component_el_button = resolveComponent("el-button");
	const _component_el_dialog = resolveComponent("el-dialog");
	return openBlock(), createElementBlock("div", _hoisted_1$11, [
		createVNode($setup["FormFieldRenderer"], {
			fields: $props.fields,
			"model-value": $props.modelValue,
			readonly: $props.readonly,
			"image-library": $setup.library,
			"rich-state-key-prefix": "edm:",
			"image-field": $setup.ImageField,
			"image-state-key": "edm::image-field",
			polishable: "",
			"polish-loading": $setup.aiLoading,
			"onUpdate:modelValue": _cache[0] || (_cache[0] = (v) => $setup.emit("update:modelValue", v)),
			onPolish: $setup.aiPolish
		}, {
			toolbar: withCtx(() => [createCommentVNode(" D-Q2 顶层工具行：AI 填充按钮（正式组装场景 showAiFill=false 隐藏） "), $props.showAiFill && $props.fields.length > 0 ? (openBlock(), createElementBlock("div", _hoisted_2$11, [createElementVNode("span", _hoisted_3$8, toDisplayString($setup.noProvider ? "需在「模型管理」配置并启用 Provider 后使用" : "按字段 schema 生成示例数据，预览确认后才写入"), 1), createVNode(_component_el_button, {
				size: "small",
				type: "primary",
				plain: "",
				loading: $setup.aiLoading,
				disabled: $props.readonly,
				title: $setup.noProvider ? "未配置可用模型 Provider：请先在「模型管理」配置并启用" : "按字段 schema 生成一版示例数据（预览确认后写入）",
				onClick: $setup.aiFill
			}, {
				default: withCtx(() => [..._cache[4] || (_cache[4] = [createTextVNode(" AI 填充 ", -1)])]),
				_: 1
			}, 8, [
				"loading",
				"disabled",
				"title"
			])])) : createCommentVNode("v-if", true)]),
			_: 1
		}, 8, [
			"fields",
			"model-value",
			"readonly",
			"image-library",
			"image-field",
			"polish-loading"
		]),
		createCommentVNode(" AI 填充 diff 预览：旧 / 新并排，接受才写入（放弃零改动） "),
		createVNode(_component_el_dialog, {
			modelValue: $setup.aiPreview.open,
			"onUpdate:modelValue": _cache[2] || (_cache[2] = ($event) => $setup.aiPreview.open = $event),
			title: "AI 示例数据预览（接受才写入，放弃零改动）",
			width: "720px",
			"close-on-click-modal": false,
			"close-on-press-escape": false
		}, {
			footer: withCtx(() => [createVNode(_component_el_button, {
				size: "small",
				onClick: _cache[1] || (_cache[1] = ($event) => $setup.aiPreview.open = false)
			}, {
				default: withCtx(() => [..._cache[7] || (_cache[7] = [createTextVNode("放弃", -1)])]),
				_: 1
			}), createVNode(_component_el_button, {
				size: "small",
				type: "primary",
				onClick: $setup.acceptAiFill
			}, {
				default: withCtx(() => [..._cache[8] || (_cache[8] = [createTextVNode("接受并写入", -1)])]),
				_: 1
			})]),
			default: withCtx(() => [createElementVNode("div", _hoisted_4$7, [createElementVNode("div", null, [_cache[5] || (_cache[5] = createElementVNode("div", { class: "diff-cap" }, "当前数据", -1)), createVNode($setup["CodeEditor"], {
				"model-value": $setup.aiPreview.prev,
				language: "json",
				height: "240px",
				readonly: ""
			}, null, 8, ["model-value"])]), createElementVNode("div", null, [_cache[6] || (_cache[6] = createElementVNode("div", { class: "diff-cap" }, "AI 生成", -1)), createVNode($setup["CodeEditor"], {
				"model-value": JSON.stringify($setup.aiPreview.next, null, 2),
				language: "json",
				height: "240px",
				readonly: ""
			}, null, 8, ["model-value"])])])]),
			_: 1
		}, 8, ["modelValue"]),
		createCommentVNode(" AI 润色 diff 预览（共享 AiPolishDialog）：旧 / 新并排，接受才写回 "),
		createVNode($setup["AiPolishDialog"], {
			open: $setup.polish.open,
			"onUpdate:open": _cache[3] || (_cache[3] = ($event) => $setup.polish.open = $event),
			label: $setup.polish.label,
			before: $setup.polish.before,
			after: $setup.polish.after,
			onAccept: $setup.acceptPolish
		}, null, 8, [
			"open",
			"label",
			"before",
			"after"
		])
	]);
}
var SampleForm_default = /*#__PURE__*/ _plugin_vue_export_helper_default(SampleForm_vue_vue_type_script_setup_true_lang_default, [
	["render", _sfc_render$14],
	["__scopeId", "data-v-494c3b40"],
	["__file", "D:/workspace/code/sshk-tools/tools/edm-studio/src/renderer/components/SampleForm.vue"]
]);
// tools/edm-studio/src/renderer/components/ComposeEditor.vue?vue&type=script&setup=true&lang.ts
var { withAsyncContext: _withAsyncContext$5, defineComponent: _defineComponent$13 } = window.SSHK;
var ComposeEditor_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$13({
	__name: "ComposeEditor",
	props: {
		slots: {
			type: Array,
			required: true
		},
		fragmentOptions: {
			type: Array,
			required: true
		},
		modelValue: {
			type: Array,
			required: true
		},
		readonly: {
			type: Boolean,
			required: false,
			default: false
		},
		mailMode: {
			type: Boolean,
			required: false,
			default: false
		},
		inlineData: {
			type: Boolean,
			required: false,
			default: false
		},
		aliasErrors: {
			type: Set,
			required: false,
			default: () => /* @__PURE__ */ new Set()
		}
	},
	emits: ["update:modelValue", "editData"],
	async setup(__props, { expose: __expose, emit: __emit }) {
		__expose();
		let __temp, __restore;
		const { ref, watch } = window.SSHK;
		const { VueDraggable } = ([__temp, __restore] = _withAsyncContext$5(() => window.SSHK.loadVueDraggable()), __temp = await __temp, __restore(), __temp);
		const { ElMessage, ElMessageBox } = window.SSHK.ep;
		const { ArrowDown, ArrowRight, Delete, Rank } = window.SSHK.epIcons;
		const { FormHint } = window.SSHK.uiKit;
		/**
		* 统一组合编辑器（R19/R20）：区块布局 + 片段摆放 —— 拖拽排序 / 备注名 / 移动区块。
		* 区块清单（slots）= 模板 njk 源码 slot_*（#213 唯一真相源，增删即时生效）；fragmentOptions 已由父级按黑白名单过滤；
		* placement.data 的编辑由父级处理（edit-data 事件），本组件只管布局。
		* mailMode（2026-11-25 用户反馈）：备注名输入与「片段数据」仅邮件组装场景出现——
		* 模板/片段的布局配置为内存态、无处保存，出现可编辑项反而误导。
		*/
		const props = __props;
		const emit = __emit;
		/** 每个区块头部各自的片段选择（#198 ⑦：下拉收进区块头、sticky 吸顶，滚动时仍可就地添加） */
		const pickBySlot = ref({});
		let uidSeed = 0;
		/** 区块展开折叠（2026-11-25 需求 3.12）：本地态、默认全展开，不影响 placement 数据 */
		const collapsedKeys = ref(/* @__PURE__ */ new Set());
		function toggleBlock(key) {
			const next = new Set(collapsedKeys.value);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			collapsedKeys.value = next;
		}
		/** 行内数据面板展开态（inlineData 模式）：uid 集合，本地态不影响 placement 数据 */
		const expandedUids = ref(/* @__PURE__ */ new Set());
		function toggleDataPanel(uid) {
			const next = new Set(expandedUids.value);
			if (next.has(uid)) next.delete(uid);
			else next.add(uid);
			expandedUids.value = next;
		}
		watch(() => props.modelValue, (list) => {
			const alive = new Set(list.map((p) => p.uid));
			if ([...expandedUids.value].some((u) => !alive.has(u))) expandedUids.value = new Set([...expandedUids.value].filter((u) => alive.has(u)));
		});
		/** #213：slot 类型已取消，所有片段可应用到任何插槽（可用范围由 policy 在来源侧限定） */
		function pickOptions(_slotKey) {
			return props.fragmentOptions;
		}
		/** 源码新增/删除 slot 后清理失效的按区块选择（有效选择保留，不因连续添加而清空） */
		watch(() => props.slots, (slots) => {
			const keys = new Set(slots.map((s) => s.key));
			const next = {};
			for (const [k, v] of Object.entries(pickBySlot.value)) if (keys.has(k)) next[k] = v;
			pickBySlot.value = next;
		}, { immediate: true });
		function itemsOf(slot) {
			return props.modelValue.filter((p) => p.slot === slot).sort((a, b) => a.order - b.order);
		}
		function emitChange(list) {
			emit("update:modelValue", list.map((p) => ({ ...p })));
		}
		/** 区块内重排：重设该区块 order（其余区块不动） */
		function onSlotReorder(slotKey, arr) {
			const others = props.modelValue.filter((p) => p.slot !== slotKey);
			const reordered = arr.map((p, i) => ({
				...p,
				slot: slotKey,
				order: i
			}));
			emitChange([...others, ...reordered]);
		}
		function addPlacement(slotKey) {
			if (props.readonly) return;
			const opt = pickOptions(slotKey).find((o) => o.id === pickBySlot.value[slotKey]);
			if (!opt) {
				ElMessage.warning("请先选择片段");
				return;
			}
			const uid = props.inlineData ? opt.id : `p_${Date.now()}_${uidSeed++}`;
			if (props.inlineData && props.modelValue.some((p) => p.uid === uid)) {
				ElMessage.warning("该片段已在装配中");
				return;
			}
			emitChange([...props.modelValue, {
				uid,
				fragmentId: opt.id,
				label: opt.label,
				slot: slotKey,
				order: itemsOf(slotKey).length
			}]);
		}
		function moveTo(p, slotKey) {
			if (slotKey === p.slot) return;
			emitChange(props.modelValue.map((x) => x.uid === p.uid ? {
				...x,
				slot: slotKey,
				order: itemsOf(slotKey).length
			} : x));
		}
		async function removePlacement(p) {
			if (props.readonly) return;
			try {
				await ElMessageBox.confirm(`确定删除布局中的「${p.label}」？`, "删除片段", {
					type: "warning",
					confirmButtonText: "删除",
					cancelButtonText: "取消",
					closeOnClickModal: false,
					closeOnPressEscape: false
				});
			} catch {
				return;
			}
			const rest = props.modelValue.filter((x) => x.uid !== p.uid).map((x) => ({ ...x }));
			for (const s of props.slots) rest.filter((x) => x.slot === s.key).sort((a, b) => a.order - b.order).forEach((x, i) => {
				x.order = i;
			});
			emitChange(rest);
		}
		function setAlias(p, v) {
			emitChange(props.modelValue.map((x) => x.uid === p.uid ? {
				...x,
				alias: v
			} : x));
		}
		const __returned__ = {
			ref,
			watch,
			VueDraggable,
			ElMessage,
			ElMessageBox,
			ArrowDown,
			ArrowRight,
			Delete,
			Rank,
			FormHint,
			props,
			emit,
			pickBySlot,
			get uidSeed() {
				return uidSeed;
			},
			set uidSeed(v) {
				uidSeed = v;
			},
			collapsedKeys,
			toggleBlock,
			expandedUids,
			toggleDataPanel,
			pickOptions,
			itemsOf,
			emitChange,
			onSlotReorder,
			addPlacement,
			moveTo,
			removePlacement,
			setAlias
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// tools/edm-studio/src/renderer/components/ComposeEditor.vue
var _hoisted_1$10 = { class: "blocks" };
var _hoisted_2$10 = { class: "block-head" };
var _hoisted_3$7 = { class: "block-name" };
var _hoisted_4$6 = { class: "block-key" };
var _hoisted_5$6 = { class: "block-count" };
var _hoisted_6$6 = { class: "placement" };
var _hoisted_7$6 = {
	class: "handle",
	title: "拖拽排序"
};
var _hoisted_8$5 = ["title"];
var _hoisted_9$4 = { class: "data-panel" };
var _hoisted_10$3 = {
	key: 1,
	class: "block-empty"
};
function _sfc_render$13(_ctx, _cache, $props, $setup, $data, $options) {
	const _component_el_icon = resolveComponent("el-icon");
	const _component_el_button = resolveComponent("el-button");
	const _component_el_option = resolveComponent("el-option");
	const _component_el_select = resolveComponent("el-select");
	const _component_el_input = resolveComponent("el-input");
	return openBlock(), createElementBlock("div", { class: normalizeClass(["compose", { readonly: $props.readonly }]) }, [
		createCommentVNode(" 说明按场景分化（2026-11-25 反馈：非 mail 场景无「片段数据」，提示重复且误导；非 mail 由宿主给一行说明） "),
		$props.mailMode ? (openBlock(), createBlock($setup["FormHint"], {
			key: 0,
			inline: ""
		}, {
			default: withCtx(() => [..._cache[0] || (_cache[0] = [createTextVNode("拖拽 ≡ 区块内排序；「片段数据」= 该片段独立表单数据（留空回落模板数据）；备注名用于区分同片段的多次使用，必填", -1)])]),
			_: 1
		})) : createCommentVNode("v-if", true),
		createElementVNode("div", _hoisted_1$10, [(openBlock(true), createElementBlock(Fragment, null, renderList($props.slots, (s) => {
			return openBlock(), createElementBlock("div", {
				key: s.key,
				class: "block"
			}, [
				createCommentVNode(" 区块头 sticky 吸顶（#198 ⑦）：片段下拉 + 添加随滚动常驻，就地添加不用来回滚 "),
				createElementVNode("div", _hoisted_2$10, [
					createVNode(_component_el_button, {
						size: "small",
						text: "",
						class: "fold-btn",
						"aria-label": $setup.collapsedKeys.has(s.key) ? "展开区块" : "折叠区块",
						onClick: ($event) => $setup.toggleBlock(s.key)
					}, {
						default: withCtx(() => [createVNode(_component_el_icon, null, {
							default: withCtx(() => [!$setup.collapsedKeys.has(s.key) ? (openBlock(), createBlock($setup["ArrowDown"], { key: 0 })) : (openBlock(), createBlock($setup["ArrowRight"], { key: 1 }))]),
							_: 2
						}, 1024)]),
						_: 2
					}, 1032, ["aria-label", "onClick"]),
					createElementVNode("span", _hoisted_3$7, toDisplayString(s.label || s.key), 1),
					createElementVNode("code", _hoisted_4$6, toDisplayString(s.key), 1),
					createVNode(_component_el_select, {
						modelValue: $setup.pickBySlot[s.key],
						"onUpdate:modelValue": ($event) => $setup.pickBySlot[s.key] = $event,
						size: "small",
						filterable: "",
						clearable: "",
						placeholder: "选择片段",
						class: "head-pick",
						onChange: () => {}
					}, {
						default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.pickOptions(s.key), (f) => {
							return openBlock(), createBlock(_component_el_option, {
								key: f.id,
								value: f.id,
								label: f.label
							}, null, 8, ["value", "label"]);
						}), 128))]),
						_: 2
					}, 1032, ["modelValue", "onUpdate:modelValue"]),
					createVNode(_component_el_button, {
						size: "small",
						type: "primary",
						plain: "",
						disabled: $props.readonly || !$setup.pickBySlot[s.key],
						onClick: ($event) => $setup.addPlacement(s.key)
					}, {
						default: withCtx(() => [..._cache[1] || (_cache[1] = [createTextVNode("添加", -1)])]),
						_: 1
					}, 8, ["disabled", "onClick"]),
					createElementVNode("span", _hoisted_5$6, toDisplayString($setup.itemsOf(s.key).length) + " 项", 1)
				]),
				$setup.itemsOf(s.key).length ? withDirectives((openBlock(), createBlock($setup["VueDraggable"], {
					key: 0,
					"model-value": $setup.itemsOf(s.key),
					handle: ".handle",
					animation: 180,
					disabled: $props.readonly,
					"ghost-class": "drag-ghost",
					class: "block-body",
					"onUpdate:modelValue": (arr) => $setup.onSlotReorder(s.key, arr)
				}, {
					default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.itemsOf(s.key), (p) => {
						return openBlock(), createElementBlock("div", {
							key: p.uid,
							class: "placement-wrap"
						}, [
							createElementVNode("div", _hoisted_6$6, [
								createElementVNode("span", _hoisted_7$6, [createVNode(_component_el_icon, null, {
									default: withCtx(() => [createVNode($setup["Rank"])]),
									_: 1
								})]),
								createElementVNode("span", {
									class: "lbl",
									title: p.label
								}, toDisplayString(p.label), 9, _hoisted_8$5),
								createCommentVNode(" 备注名（2026-11-25 用户反馈：替代原「次数」，区分同片段多次使用；仅 mail 场景可编辑保存 "),
								$props.mailMode ? (openBlock(), createBlock(_component_el_input, {
									key: 0,
									"model-value": p.alias,
									size: "small",
									clearable: "",
									placeholder: "备注名",
									class: normalizeClass(["alias", { "alias-error": $props.aliasErrors.has(p.uid) }]),
									"onUpdate:modelValue": (v) => $setup.setAlias(p, v)
								}, null, 8, [
									"model-value",
									"class",
									"onUpdate:modelValue"
								])) : createCommentVNode("v-if", true),
								createVNode(_component_el_select, {
									"model-value": p.slot,
									size: "small",
									class: "slot-sel",
									"onUpdate:modelValue": (v) => $setup.moveTo(p, v)
								}, {
									default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($props.slots, (s2) => {
										return openBlock(), createBlock(_component_el_option, {
											key: s2.key,
											value: s2.key,
											label: `→ ${s2.label || s2.key}`
										}, null, 8, ["value", "label"]);
									}), 128))]),
									_: 1
								}, 8, ["model-value", "onUpdate:modelValue"]),
								$props.mailMode || $props.inlineData ? (openBlock(), createBlock(_component_el_button, {
									key: 1,
									size: "small",
									type: $props.inlineData && $setup.expandedUids.has(p.uid) ? "warning" : "primary",
									text: "",
									onClick: () => {
										if ($props.inlineData) $setup.toggleDataPanel(p.uid);
										else $setup.emit("editData", p);
									}
								}, {
									default: withCtx(() => [..._cache[2] || (_cache[2] = [createTextVNode("片段数据", -1)])]),
									_: 1
								}, 8, ["type", "onClick"])) : createCommentVNode("v-if", true),
								!$props.readonly ? (openBlock(), createBlock(_component_el_button, {
									key: 2,
									size: "small",
									text: "",
									type: "danger",
									icon: $setup.Delete,
									onClick: ($event) => $setup.removePlacement(p)
								}, null, 8, ["icon", "onClick"])) : createCommentVNode("v-if", true)
							]),
							createCommentVNode(" 行内数据面板（inlineData 模式）：内容由宿主提供（导入向导=字段映射表） "),
							withDirectives(createElementVNode("div", _hoisted_9$4, [renderSlot(_ctx.$slots, "data", { item: p }, void 0, true)], 512), [[vShow, $props.inlineData && $setup.expandedUids.has(p.uid)]])
						]);
					}), 128))]),
					_: 2
				}, 1032, [
					"model-value",
					"disabled",
					"onUpdate:modelValue"
				])), [[vShow, !$setup.collapsedKeys.has(s.key)]]) : !$setup.collapsedKeys.has(s.key) ? (openBlock(), createElementBlock("div", _hoisted_10$3, "空区块 —— 在上方选择片段后「添加」")) : createCommentVNode("v-if", true)
			]);
		}), 128))])
	], 2);
}
var ComposeEditor_default = /*#__PURE__*/ _plugin_vue_export_helper_default(ComposeEditor_vue_vue_type_script_setup_true_lang_default, [
	["render", _sfc_render$13],
	["__scopeId", "data-v-657ee5e7"],
	["__file", "D:/workspace/code/sshk-tools/tools/edm-studio/src/renderer/components/ComposeEditor.vue"]
]);
// tools/edm-studio/src/renderer/components/PlacementDataDialog.vue?vue&type=script&setup=true&lang.ts
var { withAsyncContext: _withAsyncContext$4, defineComponent: _defineComponent$12 } = window.SSHK;
var PlacementDataDialog_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$12({
	__name: "PlacementDataDialog",
	props: {
		open: {
			type: Boolean,
			required: true
		},
		fields: {
			type: Array,
			required: true
		},
		data: {
			type: Object,
			required: true
		}
	},
	emits: ["update:open", "save"],
	async setup(__props, { expose: __expose, emit: __emit }) {
		__expose();
		let __temp, __restore;
		const { ref, watch } = window.SSHK;
		const { ElMessage } = window.SSHK.ep;
		const { CodeEditor } = ([__temp, __restore] = _withAsyncContext$4(() => window.SSHK.loadCodeEditor()), __temp = await __temp, __restore(), __temp);
		const props = __props;
		const emit = __emit;
		const activeTab = ref("form");
		const formObj = ref({});
		const jsonText = ref("{}");
		watch(() => props.open, (o) => {
			if (!o) return;
			formObj.value = { ...props.data };
			jsonText.value = JSON.stringify(formObj.value, null, 2);
			activeTab.value = props.fields.length ? "form" : "json";
		});
		/** 切 tab 双向同步：进 JSON 从表单序列化；回表单前反解析，失败留在 JSON tab 提示 */
		watch(activeTab, (t, prev) => {
			if (prev === "form" && t === "json") jsonText.value = JSON.stringify({ ...formObj.value }, null, 2);
			if (prev === "json" && t === "form") try {
				formObj.value = parseJson();
			} catch (err) {
				ElMessage.error(`JSON 解析失败，暂不能切回表单：${err.message}`);
				activeTab.value = "json";
			}
		});
		function parseJson() {
			const parsed = JSON.parse(jsonText.value || "{}");
			if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("顶层必须是 JSON 对象");
			return parsed;
		}
		function doSave() {
			let data;
			if (activeTab.value === "json") try {
				data = parseJson();
			} catch (err) {
				ElMessage.error(`JSON 解析失败：${err.message}`);
				return;
			}
			else data = { ...formObj.value };
			emit("save", data);
		}
		const __returned__ = {
			ref,
			watch,
			ElMessage,
			CodeEditor,
			props,
			emit,
			activeTab,
			formObj,
			jsonText,
			parseJson,
			doSave,
			SampleForm: SampleForm_default
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// tools/edm-studio/src/renderer/components/PlacementDataDialog.vue
function _sfc_render$12(_ctx, _cache, $props, $setup, $data, $options) {
	const _component_el_tab_pane = resolveComponent("el-tab-pane");
	const _component_el_tabs = resolveComponent("el-tabs");
	const _component_el_button = resolveComponent("el-button");
	const _component_el_dialog = resolveComponent("el-dialog");
	return openBlock(), createBlock(_component_el_dialog, {
		"model-value": $props.open,
		title: "片段数据",
		width: "800px",
		class: "pd-dialog",
		"append-to-body": "",
		"close-on-click-modal": false,
		"close-on-press-escape": false,
		"onUpdate:modelValue": _cache[4] || (_cache[4] = (v) => $setup.emit("update:open", v))
	}, {
		footer: withCtx(() => [createVNode(_component_el_button, { onClick: _cache[3] || (_cache[3] = ($event) => $setup.emit("update:open", false)) }, {
			default: withCtx(() => [..._cache[5] || (_cache[5] = [createTextVNode("取消", -1)])]),
			_: 1
		}), createVNode(_component_el_button, {
			type: "primary",
			onClick: $setup.doSave
		}, {
			default: withCtx(() => [..._cache[6] || (_cache[6] = [createTextVNode("保存并刷新预览", -1)])]),
			_: 1
		})]),
		default: withCtx(() => [createVNode(_component_el_tabs, {
			modelValue: $setup.activeTab,
			"onUpdate:modelValue": _cache[2] || (_cache[2] = ($event) => $setup.activeTab = $event),
			class: "pd-tabs"
		}, {
			default: withCtx(() => [$props.fields.length ? (openBlock(), createBlock(_component_el_tab_pane, {
				key: 0,
				label: "表单",
				name: "form"
			}, {
				default: withCtx(() => [createVNode($setup["SampleForm"], {
					modelValue: $setup.formObj,
					"onUpdate:modelValue": _cache[0] || (_cache[0] = ($event) => $setup.formObj = $event),
					fields: $props.fields,
					"show-ai-fill": false
				}, null, 8, ["modelValue", "fields"])]),
				_: 1
			})) : createCommentVNode("v-if", true), createVNode(_component_el_tab_pane, {
				label: "JSON",
				name: "json"
			}, {
				default: withCtx(() => [createVNode($setup["CodeEditor"], {
					"model-value": $setup.jsonText,
					language: "json",
					height: "100%",
					"onUpdate:modelValue": _cache[1] || (_cache[1] = (v) => $setup.jsonText = v)
				}, null, 8, ["model-value"])]),
				_: 1
			})]),
			_: 1
		}, 8, ["modelValue"])]),
		_: 1
	}, 8, ["model-value"]);
}
var PlacementDataDialog_default = /*#__PURE__*/ _plugin_vue_export_helper_default(PlacementDataDialog_vue_vue_type_script_setup_true_lang_default, [
	["render", _sfc_render$12],
	["__scopeId", "data-v-c571fcdb"],
	["__file", "D:/workspace/code/sshk-tools/tools/edm-studio/src/renderer/components/PlacementDataDialog.vue"]
]);
// tools/edm-studio/src/renderer/store.ts
init_tool_api();
var { ref: ref$10 } = window.SSHK;
/**
* EDM 共享集合状态（模块级单例）：跨页面依赖（模板版本 → 邮件、品牌 → 模板/片段）
* 全部收口在此，页面各自 import 所需集合；shell 挂载时 ensureLoaded 一次。
*/
var brands = ref$10([]);
var templates = ref$10([]);
/** 全量模板/片段版本（R20 邮件编辑器跨品牌选择用） */
var tplVersionsAll = ref$10([]);
var frgvVersions = ref$10([]);
var fragments = ref$10([]);
var mails = ref$10([]);
async function loadBrands() {
	brands.value = await api("brand:list");
}
async function loadTemplates() {
	templates.value = await api("tpl:list");
}
async function loadFragments() {
	fragments.value = await api("frg:list");
}
async function loadMails() {
	mails.value = await api("mail:list");
}
async function loadTplVersionsAll() {
	tplVersionsAll.value = await api("tplv:list");
}
async function loadFrgvVersions() {
	frgvVersions.value = await api("frgv:list");
}
async function loadAll() {
	await loadBrands();
	await loadTemplates();
	await loadFragments();
	await loadMails();
	await loadTplVersionsAll();
	await loadFrgvVersions();
}
var loaded$1 = false;
async function ensureLoaded() {
	if (loaded$1) return;
	loaded$1 = true;
	await loadAll();
}
/** 刷新内容索引（新增/改动 assets/edm 文件后）：主进程重新播种 → 重读全部集合。
*  邮件组装的片段版本来自 frgvVersions（DB 快照），不重播种就看不到新版本。 */
async function refreshAll() {
	await api("content:reseed");
	await loadAll();
	loaded$1 = true;
}
// packages/form-schema/src/schema.ts
var FIELD_TYPES = /* @__PURE__ */ new Set([
	"input",
	"textarea",
	"richtext",
	"url",
	"number",
	"date",
	"color",
	"switch",
	"radio",
	"checkbox",
	"select",
	"select-multi",
	"image",
	"image-list",
	"repeater",
	"table",
	"section"
]);
/** 容器控件：内部含子字段 itemFields，可递归组合原子控件（产品卡/图文卡/表格行）；
*  历史 list 与 repeater 行为/数据/校验完全一致，2026-11-24 彻底合并为 repeater（不做旧 type 兼容，normalizeFields 白名单直接丢弃） */
var CONTAINER_TYPES = ["repeater", "table"];
Object.fromEntries([
	{
		type: "input",
		label: "单行文本",
		group: "基础",
		description: "一行短文本，可限长度与正则"
	},
	{
		type: "textarea",
		label: "多行文本",
		group: "基础",
		description: "多行长文本，可限长度"
	},
	{
		type: "richtext",
		label: "富文本",
		group: "基础",
		description: "图文混排编辑器（wangEditor）"
	},
	{
		type: "url",
		label: "链接 URL",
		group: "基础",
		description: "链接地址"
	},
	{
		type: "number",
		label: "数字",
		group: "基础",
		description: "数值输入，可限范围"
	},
	{
		type: "date",
		label: "日期",
		group: "基础",
		description: "日期选择（YYYY-MM-DD）"
	},
	{
		type: "color",
		label: "颜色",
		group: "基础",
		description: "颜色选择器"
	},
	{
		type: "switch",
		label: "开关",
		group: "基础",
		description: "布尔开关"
	},
	{
		type: "section",
		label: "分组标题",
		group: "基础",
		description: "纯展示分隔条；其后字段归为本组直到下一个分组标题，可折叠"
	},
	{
		type: "radio",
		label: "单选",
		group: "选择",
		description: "单选组（自定选项）"
	},
	{
		type: "checkbox",
		label: "多选",
		group: "选择",
		description: "多选组（自定选项，可限勾选数）"
	},
	{
		type: "select",
		label: "下拉单选",
		group: "选择",
		description: "下拉选一项"
	},
	{
		type: "select-multi",
		label: "下拉多选",
		group: "选择",
		description: "下拉选多项（可限数量）"
	},
	{
		type: "image",
		label: "单图",
		group: "媒体",
		description: "单张图片（上传/选择 + 预览）"
	},
	{
		type: "image-list",
		label: "多图",
		group: "媒体",
		description: "多张图片列表（可限张数）"
	},
	{
		type: "repeater",
		label: "动态列表",
		group: "容器",
		description: "一组固定字段作为一个整块反复出现，行数不限（如联系人组、产品卡）；复合控件插入后就是它"
	},
	{
		type: "table",
		label: "数据表格",
		group: "容器",
		description: "按列定义平铺的表格（input/url/richtext 单元格）"
	}
].map((t) => [t.type, t.label]));
/** 按类型的属性白名单：切换类型时只保留新类型适用属性（体检 #3）；controlKey 仅容器类型可携带 */
var BASE_KEYS = [
	"key",
	"label",
	"type",
	"group",
	"required",
	"default"
];
var CONTAINER_KEYS = [
	...BASE_KEYS,
	"minRows",
	"maxRows",
	"controlKey"
];
var TYPE_KEYS = {
	input: [
		...BASE_KEYS,
		"placeholder",
		"minLength",
		"maxLength",
		"pattern"
	],
	textarea: [
		...BASE_KEYS,
		"placeholder",
		"minLength",
		"maxLength"
	],
	richtext: [
		...BASE_KEYS,
		"minLength",
		"maxLength"
	],
	url: [...BASE_KEYS, "placeholder"],
	number: [
		...BASE_KEYS,
		"placeholder",
		"min",
		"max"
	],
	date: [...BASE_KEYS, "placeholder"],
	color: [...BASE_KEYS],
	switch: [...BASE_KEYS],
	section: [
		"key",
		"label",
		"type"
	],
	radio: [...BASE_KEYS, "options"],
	checkbox: [
		...BASE_KEYS,
		"options",
		"maxChecked"
	],
	select: [
		...BASE_KEYS,
		"placeholder",
		"options"
	],
	"select-multi": [
		...BASE_KEYS,
		"placeholder",
		"options",
		"maxSelected"
	],
	image: [...BASE_KEYS],
	"image-list": [...BASE_KEYS, "max"],
	repeater: [...CONTAINER_KEYS, "itemFields"],
	table: [...CONTAINER_KEYS, "columns"]
};
/** 默认值的值类型白名单（与 FormFieldRenderer 各控件的取值形态严格对齐） */
var TEXTUAL_TYPES = /* @__PURE__ */ new Set([
	"input",
	"textarea",
	"richtext",
	"url",
	"date",
	"color",
	"image"
]);
var SINGLE_CHOICE_TYPES = /* @__PURE__ */ new Set(["radio", "select"]);
var MULTI_CHOICE_TYPES = /* @__PURE__ */ new Set(["checkbox", "select-multi"]);
/**
* 按字段类型清洗默认值（#211）：值类型必须与 FormFieldRenderer 的控件取值形态一致，
* 否则切类型/改选项后会留下渲染器读不出来的脏默认值。
* - 文本类/单图 → string；number → number；switch → boolean；
* - radio/select → options 中的 value（string）；
* - checkbox/select-multi → options 中 value 的 string[]（单个合法 string 容错升为数组，兼容单选切多选）；
* - image-list → string[]（逗号分隔串由 UI 拆好传入）；
* - repeater/table 容器 → 不提供默认值（applyDefaults 兜底 []）。
* 空值（undefined/null/''）一律视为「未设置」返回 undefined。
*/
function coerceDefault(type, value, options) {
	if (value === void 0 || value === null || value === "") return void 0;
	const allowed = new Set((options ?? []).map((o) => o.value));
	if (TEXTUAL_TYPES.has(type)) return typeof value === "string" ? value : void 0;
	if (type === "number") return typeof value === "number" && Number.isFinite(value) ? value : void 0;
	if (type === "switch") return typeof value === "boolean" ? value : void 0;
	if (SINGLE_CHOICE_TYPES.has(type)) return typeof value === "string" && allowed.has(value) ? value : void 0;
	if (MULTI_CHOICE_TYPES.has(type)) {
		const raw = typeof value === "string" ? [value] : value;
		if (!Array.isArray(raw)) return void 0;
		const picked = raw.filter((v) => typeof v === "string" && allowed.has(v));
		return picked.length ? picked : void 0;
	}
	if (type === "image-list") {
		if (!Array.isArray(value)) return void 0;
		const urls = value.filter((v) => typeof v === "string" && v.trim() !== "");
		return urls.length ? urls : void 0;
	}
}
/** 切换类型后只保留新类型适用属性（体检 #3）：调用方传完整旧字段，返回干净的新类型字段。
*  #211：default 按新类型清洗——BASE_KEYS 含 default，旧类型的值（如 input 的字符串）切到
*  checkbox/select-multi 会变成渲染器读不出来的非法值，必须在此收口。 */
function retypeField(f, type) {
	const keep = TYPE_KEYS[type];
	const out = { type };
	for (const k of keep) if (k !== "type" && f[k] !== void 0) out[k] = f[k];
	const coerced = coerceDefault(type, f.default, f.options);
	if (coerced === void 0) delete out.default;
	else out.default = coerced;
	return out;
}
// packages/form-schema/src/color.ts
var clamp = (n, min, max) => Math.min(max, Math.max(min, n));
/** 通道：百分比按 0-100 映射到 0-max；数字直接取，NaN/Infinity 视为非法 */
function parseChannel(raw, max) {
	const s = raw.trim();
	if (!s) return null;
	if (s.endsWith("%")) {
		const n = Number(s.slice(0, -1));
		return Number.isFinite(n) ? clamp(n / 100 * max, 0, max) : null;
	}
	const n = Number(s);
	return Number.isFinite(n) ? clamp(n, 0, max) : null;
}
/** alpha：百分比或 0-1 小数；传统 rgba(..., 50) 友好归一为 0.5 */
function parseAlpha(raw) {
	const s = raw.trim();
	if (!s) return 1;
	if (s.endsWith("%")) return clamp(Number(s.slice(0, -1)) / 100, 0, 1) || 0;
	const n = Number(s);
	if (!Number.isFinite(n)) return 1;
	return clamp(n > 1 ? n / 100 : n, 0, 1);
}
/** 色相：deg / turn / rad / grad，无单位按 deg，归一到 0-360 */
function parseHue(raw) {
	const s = raw.trim().toLowerCase();
	const m = /^(-?(?:\d+\.?\d*|\.\d+))(deg|turn|rad|grad)?$/.exec(s);
	if (!m) return null;
	const n = Number(m[1]);
	const unit = m[2] ?? "deg";
	return ((unit === "turn" ? n * 360 : unit === "rad" ? n * 180 / Math.PI : unit === "grad" ? n * .9 : n) % 360 + 360) % 360;
}
/** 拆函数参数：兼容逗号写法与空格 + `/` 斜杠写法（如 `rgb(1 2 3 / 50%)`） */
function splitArgs(body) {
	const [head, ...rest] = body.split("/");
	const parts = (head ?? "").includes(",") ? (head ?? "").split(",").map((s) => s.trim()) : (head ?? "").trim().split(/\s+/).filter(Boolean);
	if (rest.length) parts.push(rest.join("/").trim());
	return parts;
}
/** HSL → RGB（h:0-360, s/l:0-100） */
function hslToRgb(h, s, l) {
	const sn = s / 100;
	const ln = l / 100;
	const c = (1 - Math.abs(2 * ln - 1)) * sn;
	const x = c * (1 - Math.abs(h / 60 % 2 - 1));
	const m = ln - c / 2;
	const sextant = Math.floor(h / 60) % 6;
	const [r, g, b] = [
		[
			c,
			x,
			0
		],
		[
			x,
			c,
			0
		],
		[
			0,
			c,
			x
		],
		[
			0,
			x,
			c
		],
		[
			x,
			0,
			c
		],
		[
			c,
			0,
			x
		]
	][sextant];
	return {
		r: Math.round((r + m) * 255),
		g: Math.round((g + m) * 255),
		b: Math.round((b + m) * 255)
	};
}
/** 解析任意受支持的 CSS 颜色字符串；非法返回 null */
function parseCssColor(input) {
	if (typeof input !== "string") return null;
	const s = input.trim();
	if (!s) return null;
	if (/^transparent$/i.test(s)) return {
		r: 0,
		g: 0,
		b: 0,
		a: 0
	};
	const hex = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(s);
	if (hex) {
		let h = hex[1];
		if (h.length === 3 || h.length === 4) h = h.split("").map((c) => c + c).join("");
		return {
			r: parseInt(h.slice(0, 2), 16),
			g: parseInt(h.slice(2, 4), 16),
			b: parseInt(h.slice(4, 6), 16),
			a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
		};
	}
	const rgb = /^rgba?\(([\s\S]*)\)$/i.exec(s);
	if (rgb) {
		const parts = splitArgs(rgb[1] ?? "");
		if (parts.length < 3 || parts.length > 4) return null;
		const r = parseChannel(parts[0], 255);
		const g = parseChannel(parts[1], 255);
		const b = parseChannel(parts[2], 255);
		if (r === null || g === null || b === null) return null;
		return {
			r,
			g,
			b,
			a: parts[3] === void 0 ? 1 : parseAlpha(parts[3])
		};
	}
	const hsl = /^hsla?\(([\s\S]*)\)$/i.exec(s);
	if (hsl) {
		const parts = splitArgs(hsl[1] ?? "");
		if (parts.length < 3 || parts.length > 4) return null;
		const h = parseHue(parts[0]);
		const sat = parseChannel(parts[1], 100);
		const light = parseChannel(parts[2], 100);
		if (h === null || sat === null || light === null) return null;
		return {
			...hslToRgb(h, sat, light),
			a: parts[3] === void 0 ? 1 : parseAlpha(parts[3])
		};
	}
	return null;
}
function isValidCssColor(input) {
	return parseCssColor(input) !== null;
}
// packages/form-schema/src/validate.ts
/**
* ③ 校验层（plans/13 B0 重组）：schema 合法性校验（设计器红字 + 保存层共用）
* 与数据模型校验（保存前逐字段标红）。纯函数，无 DOM 依赖。
*/
var { isEmptyHtml } = window.SSHK.richTextPure;
/** 合法 key：字母/下划线开头，仅字母数字下划线（防止空格/中文/正则元字符污染 njk 变量） */
var KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** njk / JS 保留字：作为变量名会引发模板或原型链问题 */
var KEY_RESERVED = /* @__PURE__ */ new Set([
	"__proto__",
	"prototype",
	"constructor",
	"true",
	"false",
	"null",
	"undefined"
]);
var CHOICE_TYPES = /* @__PURE__ */ new Set([
	"radio",
	"checkbox",
	"select",
	"select-multi"
]);
/** schema 合法性校验（体检 #5）：设计器红字与保存层共用；返回错误映射，键为字段下标字符串 */
function validateSchema(fields) {
	const errors = {};
	const keys = /* @__PURE__ */ new Set();
	fields.forEach((f, i) => {
		const k = String(f.key ?? "").trim();
		if (!k) errors[`${i}.key`] = "key 不能为空";
		else if (!KEY_RE.test(k) || KEY_RESERVED.has(k)) errors[`${i}.key`] = "key 只能含字母/数字/下划线，且不以数字开头";
		else if (keys.has(k)) errors[`${i}.key`] = "key 重复";
		else keys.add(k);
		if (!String(f.label ?? "").trim()) errors[`${i}.label`] = "标签不能为空";
		if (f.type === "color" && f.default !== void 0 && f.default !== "" && !isValidCssColor(f.default)) errors[`${i}.default`] = "默认颜色格式不正确（支持 HEX / rgb() / hsl()）";
		if (f.minLength != null && f.maxLength != null && f.minLength > f.maxLength) errors[`${i}.maxLength`] = "最大长度不能小于最小长度";
		if (CONTAINER_TYPES.includes(f.type) && f.minRows != null && f.maxRows != null && f.minRows > f.maxRows) errors[`${i}.maxRows`] = "最多行不能少于最少行";
		if (CHOICE_TYPES.has(f.type)) {
			const vals = (f.options ?? []).map((o) => String(o.value ?? "").trim());
			if (!vals.length) errors[`${i}.options`] = "至少配置一个选项";
			else if (vals.some((v) => !v)) errors[`${i}.options`] = "选项值不能为空";
			else if (new Set(vals).size !== vals.length) errors[`${i}.options`] = "选项值不能重复";
		}
		if (CONTAINER_TYPES.includes(f.type)) for (const [subKey, msg] of Object.entries(validateSchema(f.itemFields ?? []))) errors[`${i}.itemFields.${subKey}`] = msg;
	});
	return errors;
}
/** 视觉为空即空值（2026-12-04）：仅对「含 HTML 标签」的串走富文本判空口径，
* 普通文本（含纯空格）原样判非空，避免误伤 input/textarea 的字面输入 */
function isEmpty(v) {
	if (v == null || v === "" || Array.isArray(v) && v.length === 0) return true;
	if (typeof v === "string" && /<[a-z][^>]*>/i.test(v)) return isEmptyHtml(v);
	return false;
}
function asArray(v) {
	return Array.isArray(v) ? v : [v];
}
/**
* 数据模型校验（原 v5 §5.2）：返回错误映射。
* 顶层键 = 字段 key；list 行内错误键 = `<key>.<行号>.<子键>`（渲染层用于行级标红）。
*/
function validateModel$1(fields, model) {
	const errors = {};
	for (const f of fields) {
		if (f.type === "section") continue;
		const v = model[f.key];
		if (f.required && isEmpty(v)) {
			errors[f.key] = `${f.label}必填`;
			continue;
		}
		if (isEmpty(v)) {
			if (CONTAINER_TYPES.includes(f.type) && f.minRows) errors[f.key] = `${f.label}至少 ${f.minRows} 行`;
			continue;
		}
		switch (f.type) {
			case "input":
			case "textarea":
			case "url": {
				const s = String(v);
				const msgs = [];
				if (f.minLength && s.length < f.minLength) msgs.push(`至少 ${f.minLength} 字`);
				if (f.maxLength && s.length > f.maxLength) msgs.push(`最多 ${f.maxLength} 字`);
				if (f.pattern) try {
					if (!new RegExp(f.pattern).test(s)) msgs.push("格式不正确");
				} catch {}
				if (msgs.length) errors[f.key] = `${f.label}${msgs.join("、")}`;
				break;
			}
			case "richtext": {
				const text = String(v).replace(/<[^>]*>/g, "");
				const msgs = [];
				if (f.minLength && text.length < f.minLength) msgs.push(`至少 ${f.minLength} 字`);
				if (f.maxLength && text.length > f.maxLength) msgs.push(`最多 ${f.maxLength} 字`);
				if (msgs.length) errors[f.key] = `${f.label}${msgs.join("、")}`;
				break;
			}
			case "color":
				if (!isValidCssColor(v)) errors[f.key] = `${f.label}颜色格式不正确（支持 HEX / rgb() / hsl()）`;
				break;
			case "number": {
				const n = Number(v);
				if (!Number.isFinite(n)) errors[f.key] = `${f.label}必须是数字`;
				else if (f.min != null && n < f.min) errors[f.key] = `${f.label}不能小于 ${f.min}`;
				else if (f.max != null && n > f.max) errors[f.key] = `${f.label}不能大于 ${f.max}`;
				break;
			}
			case "checkbox": {
				const n = asArray(v).length;
				if (f.maxChecked && n > f.maxChecked) errors[f.key] = `${f.label}最多选 ${f.maxChecked} 项`;
				break;
			}
			case "select-multi": {
				const n = asArray(v).length;
				if (f.maxSelected && n > f.maxSelected) errors[f.key] = `${f.label}最多选 ${f.maxSelected} 项`;
				break;
			}
			case "image-list": {
				const n = asArray(v).length;
				if (f.max && n > f.max) errors[f.key] = `${f.label}最多上传 ${f.max} 张`;
				break;
			}
			case "repeater":
			case "table": {
				const rows = asArray(v);
				if (f.minRows && rows.length < f.minRows) errors[f.key] = `${f.label}至少 ${f.minRows} 行`;
				else if (f.maxRows && rows.length > f.maxRows) errors[f.key] = `${f.label}最多 ${f.maxRows} 行`;
				if (f.type === "table") {
					const cols = f.columns ?? [];
					rows.forEach((row, i) => {
						cols.forEach((c) => {
							const cell = row?.[c.key];
							if (cell == null || cell === "") return;
							if (c.cellType === "url" && !/^https?:\/\//i.test(String(cell))) errors[`${f.key}.${i}.${c.key}`] = `${c.label}需为 http(s) 链接`;
						});
					});
				} else {
					const subFields = f.itemFields ?? [];
					rows.forEach((row, i) => {
						const sub = validateModel$1(subFields, row ?? {});
						for (const [k, msg] of Object.entries(sub)) errors[`${f.key}.${i}.${k}`] = msg;
					});
				}
				break;
			}
		}
	}
	return errors;
}
// packages/form-schema/src/normalize.ts
/**
* ④ 归一化层（plans/13 B0 重组）：容错解析 yaml 载入 / NeDB 读出的脏 fields，
* 按类型白名单收口，得到干净的 FieldDef[]；外加数据模型默认值补齐。
*/
function toNum(v) {
	const n = Number(v);
	return Number.isFinite(n) && n > 0 ? n : void 0;
}
function normalizeOptions(raw) {
	if (!Array.isArray(raw)) return void 0;
	const out = [];
	for (const o of raw) if (typeof o === "string") out.push({
		label: o,
		value: o
	});
	else if (o && typeof o === "object") {
		const rec = o;
		if (rec.value != null) out.push({
			label: String(rec.label ?? rec.value),
			value: String(rec.value)
		});
	}
	return out.length ? out : void 0;
}
/** 表格列定义归一化：丢弃无 key 的列；cellType 非法回落 input */
function normalizeColumns(raw) {
	if (!Array.isArray(raw)) return void 0;
	const out = [];
	for (const c of raw) {
		if (!c || typeof c !== "object" || Array.isArray(c)) continue;
		const rec = c;
		const key = String(rec.key ?? "").trim();
		if (!key) continue;
		const cellType = rec.cellType === "url" || rec.cellType === "richtext" ? rec.cellType : "input";
		out.push({
			key,
			label: String(rec.label ?? key),
			cellType
		});
	}
	return out.length ? out : void 0;
}
/** 容错解析 yaml / 数据库载入的 fields 段：丢弃缺 key / 未知 type 的项 */
function normalizeFields$1(raw) {
	if (!Array.isArray(raw)) return [];
	const out = [];
	for (const item of raw) {
		if (!item || typeof item !== "object" || Array.isArray(item)) continue;
		const f = item;
		const key = String(f.key ?? "").trim();
		const type = String(f.type ?? "").trim();
		if (!key || !FIELD_TYPES.has(type)) continue;
		const typed = type;
		const options = normalizeOptions(f.options);
		const defaultVal = coerceDefault(typed, f.default, options);
		const full = {
			key,
			label: String(f.label ?? key),
			type: typed,
			group: f.group ? String(f.group) : void 0,
			required: f.required === true,
			options,
			default: defaultVal,
			placeholder: f.placeholder ? String(f.placeholder) : void 0,
			minLength: toNum(f.minLength),
			maxLength: toNum(f.maxLength),
			pattern: f.pattern ? String(f.pattern) : void 0,
			maxChecked: toNum(f.maxChecked),
			maxSelected: toNum(f.maxSelected),
			min: toNum(f.min),
			max: toNum(f.max),
			minRows: toNum(f.minRows),
			maxRows: toNum(f.maxRows),
			itemFields: CONTAINER_TYPES.includes(typed) ? normalizeFields$1(f.itemFields) : void 0,
			columns: typed === "table" ? normalizeColumns(f.columns) : void 0,
			upload: f.upload ? String(f.upload) : void 0,
			controlKey: CONTAINER_TYPES.includes(typed) && f.controlKey ? String(f.controlKey) : void 0
		};
		out.push(retypeField(full, typed));
	}
	return out;
}
var ARRAY_TYPES = /* @__PURE__ */ new Set([
	"repeater",
	"table",
	"image-list",
	"select-multi",
	"checkbox"
]);
/** 未声明值的字段补默认值：显式 default 优先；数组类控件兜底空数组 */
function applyDefaults$1(fields, model) {
	const out = { ...model };
	for (const f of fields) {
		if (f.type === "section") continue;
		if (out[f.key] !== void 0) continue;
		if (f.default !== void 0) out[f.key] = f.default;
		else if (ARRAY_TYPES.has(f.type)) out[f.key] = [];
	}
	return out;
}
// packages/form-schema/src/yaml.ts
/**
* ⑤ 文件域解析辅助（plans/13 B0 重组）：示例 / 元数据 / 片段数据的 YAML 容错解析。
* （js-yaml 仅在此文件引入；纯入口不触碰 Node 专有模块）
*/
var { load: yamlLoad } = await window.SSHK.loadJsYaml();
/**
* 「数据为空」是完全合法的初始状态：空文件、纯空白、纯注释、显式 null
* 一律视为空模型 {}，绝不弹「YAML 解析失败」。只有真正的语法错误才抛出；
* 顶层不是键值映射时给出明确原因，而不是把异常笼统包装成 YAML 问题。
*/
function parseYamlObject(text) {
	const raw = typeof text === "string" ? text.trim() : "";
	if (!raw) return {};
	let parsed;
	try {
		parsed = yamlLoad(raw);
	} catch (err) {
		if (/expected a document|input is empty/i.test(err.message)) return {};
		throw err;
	}
	if (parsed == null) return {};
	if (typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("YAML 顶层必须是键值映射（object），不能是数组或标量");
	return parsed;
}
// tools/edm-studio/src/renderer/composables/node-label.ts
/**
* 左树标签统一格式（2026-11-23 用户拍板）：真实目录名 +（meta.name）。
* - meta.name 为空、或与目录名相同 → 只显示目录名，不出现重复括号
* - 目录名恒为第一段：真实文件系统身份；meta.name 只影响显示，不改路径
*/
function formatNodeLabel(dirName, metaName) {
	const dir = String(dirName ?? "").trim();
	const name = typeof metaName === "string" ? metaName.trim() : "";
	return name && name !== dir ? `${dir}（${name}）` : dir;
}
// tools/edm-studio/src/renderer/composables/useComposeLabels.ts
init_tool_api();
/**
* 组装弹框三级下拉的统一标签来源（#198 ④）：品牌 / 模板族 / 版本一律「目录名（meta.name）」。
* 与左树 formatNodeLabel 同一口径，避免下拉显示 name（code）反序或只有裸目录名。
*
* 为什么需要它：repo 实体里品牌有 code+name，但模板族只有 name（meta.name，缺目录名）、
* 版本只有 label（目录名，缺 meta.name）。两者都补齐不了「目录名（meta.name）」，
* 故从内容树（system + custom 双根，真相源）按实体 ID 规则建映射，模块级单例缓存。
*/
var { ref: ref$9 } = window.SSHK;
var labels = ref$9({
	brands: /* @__PURE__ */ new Map(),
	templates: /* @__PURE__ */ new Map(),
	versions: /* @__PURE__ */ new Map()
});
var loaded = false;
var loading = null;
/** 与 edm-seed / template.ts 一致的实体 ID 规则 */
var brandId = (code) => `brd_${code}`;
var tplId = (source, brand, fam) => `${source === "system" ? "tpl_sys" : "cus_tpl"}_${brand}_${fam}`;
var tplvId = (source, brand, fam, dir) => `${source === "system" ? "tplv_sys" : "cus_tplv"}_${brand}_${fam}_${dir || "default"}`;
async function doLoad() {
	const next = {
		brands: /* @__PURE__ */ new Map(),
		templates: /* @__PURE__ */ new Map(),
		versions: /* @__PURE__ */ new Map()
	};
	for (const source of ["system", "custom"]) {
		let model = null;
		try {
			model = await api("content:load", { source });
		} catch {
			continue;
		}
		for (const b of model?.brands ?? []) {
			next.brands.set(brandId(b.code), formatNodeLabel(b.code, b.meta?.name));
			for (const fam of b.templates ?? []) {
				next.templates.set(tplId(source, b.code, fam.code), formatNodeLabel(fam.code, fam.meta?.name));
				for (const v of fam.versions ?? []) next.versions.set(tplvId(source, b.code, fam.code, v.dir ?? ""), formatNodeLabel(v.dir || "default", v.meta?.name));
			}
		}
	}
	labels.value = next;
	loaded = true;
}
/** 首次调用加载双根内容树建映射；并发复用同一个 Promise，失败允许下次重试 */
async function ensureComposeLabels() {
	if (loaded) return;
	if (!loading) loading = doLoad().finally(() => {
		loading = null;
	});
	await loading;
}
/** 取实体显示名；未命中时回落到传入兜底（实体自身的 name / label） */
function composeLabel(kind, id, fallback) {
	return labels.value[kind].get(id) ?? (fallback || id);
}
// tools/edm-studio/src/renderer/composables/useComposeDialog.ts
init_tool_api();
/**
* 统一组装弹框逻辑（2026-11-25 需求 3.9-3.13 / 修订 7/14）：
* 一处实现三场景（mail 邮件组装 / template 模板预览 / fragment 片段预览）的联动选择、
* 插槽编辑、预览与底部场景差异操作。本 composable 承载 mail 场景主干；
* template/fragment 场景的树选择器由 ContentManagePage 侧适配后以 props 传入 ComposeDialog。
*
* 底部语义（修订 14）：
* - mail：确认=保存数据；生成=先保存再生成；导出=依赖生成（未生成提示引导）；复制=final
* - template/fragment：确认=保存并刷新预览（#189，不关弹框）；无生成；导出/复制当前预览
*/
var { computed: computed$7, ref: ref$8, watch: watch$5 } = window.SSHK;
var { ElMessage: ElMessage$7 } = window.SSHK.ep;
function policyAllows$1(policy, ids) {
	if (!policy) return true;
	if ((policy.blacklist ?? []).some((x) => ids.includes(x))) return false;
	const wl = policy.whitelist ?? [];
	if (wl.length === 0) return true;
	return wl.some((x) => ids.includes(x));
}
/** 顶部级联：来源(自定义/系统)→品牌→模板→版本；来源按实体 origin 过滤 */
function useComposeDialog(deps) {
	const draft = ref$8({
		_id: "",
		name: "",
		origin: "custom",
		brandId: "",
		templateId: "",
		templateVersionId: ""
	});
	const placements = ref$8([]);
	const mailDataText = ref$8("{}");
	const previewHtml = ref$8("");
	const previewing = ref$8(false);
	const saving = ref$8(false);
	const activeTab = ref$8("slots");
	let uidSeed = 0;
	/** 来源切换：品牌选项按 origin 过滤；清空品牌/模板/布局/预览（联动铁律：上级变清空下级） */
	const originOptions = [{
		value: "custom",
		label: "自定义"
	}, {
		value: "system",
		label: "系统自带"
	}];
	const brandOptions = computed$7(() => brands.value.filter((b) => b.origin === draft.value.origin).map((b) => ({
		value: b._id,
		label: composeLabel("brands", b._id, formatNodeLabel(b.code, b.name))
	})));
	const allBrands = computed$7(() => brands.value.map((b) => ({
		value: b._id,
		label: composeLabel("brands", b._id, formatNodeLabel(b.code, b.name))
	})));
	/** 模板族下拉（#198 ④）：目录名（meta.name），按来源+品牌过滤 */
	const templateOptions = computed$7(() => templates.value.filter((t) => t.origin === draft.value.origin).filter((t) => t.brandId === draft.value.brandId).map((t) => ({
		value: t._id,
		label: composeLabel("templates", t._id, t.name)
	})));
	/** 版本下拉（#198 ④）：与模板拆开，目录名（meta.name），按所选模板族过滤 */
	const versionOptions = computed$7(() => tplVersionsAll.value.filter((v) => v.templateId === draft.value.templateId && v.brandId === draft.value.brandId).map((v) => ({
		value: v._id,
		label: composeLabel("versions", v._id, formatNodeLabel(v.label || `v${v.version}`, v.name))
	})));
	const currentTv = computed$7(() => tplVersionsAll.value.find((v) => v._id === draft.value.templateVersionId));
	const templateSlots = computed$7(() => (currentTv.value?.slots ?? []).map((s) => ({
		key: s.key,
		label: s.key
	})));
	const fragmentOptions = computed$7(() => {
		const tv = currentTv.value;
		if (!tv) return [];
		const ids = [tv._id, tv.templateId ?? ""];
		const fragName = (fid) => fragments.value.find((f) => f._id === fid)?.name ?? fid.slice(0, 10);
		return frgvVersions.value.filter((v) => v.brandId === draft.value.brandId).filter((v) => policyAllows$1(v.policy, ids)).map((v) => ({
			id: v._id,
			label: `${fragName(v.fragmentId ?? "")} / ${v.label ?? `v${v.version}`}`
		}));
	});
	function toPlacements(bindings) {
		return (bindings ?? []).map((b, i) => {
			const fv = frgvVersions.value.find((v) => v._id === b.fragmentVersionId);
			const fragName = fragments.value.find((f) => f._id === fv?.fragmentId)?.name ?? b.fragmentVersionId.slice(0, 10);
			return {
				uid: `p_${Date.now()}_${uidSeed++}`,
				fragmentId: b.fragmentVersionId,
				label: `${fragName} / ${fv?.label ?? ""}`,
				slot: b.slot,
				order: b.order ?? i,
				alias: b.alias,
				data: b.data
			};
		});
	}
	watch$5(() => deps.visible(), (open) => {
		if (!open) return;
		ensureComposeLabels();
		const m = deps.mail();
		const tv = m ? tplVersionsAll.value.find((v) => v._id === m.templateVersionId) : void 0;
		const origin = m?.templateVersionId ? m.templateVersionId.startsWith("cus_") ? "custom" : "system" : m?.origin ?? "custom";
		draft.value = m ? {
			_id: m._id,
			name: String(m.name ?? ""),
			origin,
			brandId: m.brandId ?? "",
			templateId: tv?.templateId ?? "",
			templateVersionId: m.templateVersionId ?? ""
		} : {
			_id: "",
			name: "",
			origin: "custom",
			brandId: "",
			templateId: "",
			templateVersionId: ""
		};
		placements.value = m ? toPlacements(m.bindings) : [];
		aliasTouched.value = false;
		mailDataText.value = m?.data ? JSON.stringify(m.data, null, 2) : "{}";
		syncMailDataObj();
		previewHtml.value = "";
		activeTab.value = "slots";
	});
	function onOriginChange() {
		draft.value.brandId = "";
		draft.value.templateId = "";
		draft.value.templateVersionId = "";
		placements.value = [];
		previewHtml.value = "";
	}
	/** 跨品牌硬规定：切品牌清空模板族/版本与片段布局 */
	function onBrandChange() {
		draft.value.templateId = "";
		draft.value.templateVersionId = "";
		placements.value = [];
		previewHtml.value = "";
	}
	/** 切模板族：清空版本（上级变清空下级），保留布局待版本定了再按 slot 校正 */
	function onTemplateFamilyChange() {
		draft.value.templateVersionId = "";
		previewHtml.value = "";
	}
	function onTemplateChange() {
		const first = templateSlots.value[0]?.key ?? "";
		placements.value = placements.value.map((p, i) => ({
			...p,
			slot: templateSlots.value.some((s) => s.key === p.slot) ? p.slot : first,
			order: i
		}));
		if (activeTab.value === "preview") refreshPreview();
	}
	function parseMailData() {
		try {
			return JSON.parse(mailDataText.value) ?? {};
		} catch {
			return {};
		}
	}
	async function refreshPreview() {
		if (!draft.value.templateVersionId) return;
		previewing.value = true;
		try {
			const res = await api("mail:preview", {
				templateVersionId: draft.value.templateVersionId,
				placements: placements.value.map((p) => ({
					fragmentVersionId: p.fragmentId,
					slot: p.slot,
					order: p.order,
					data: p.data
				})),
				mailData: parseMailData()
			});
			previewHtml.value = res.html;
		} catch (err) {
			ElMessage$7.warning(`预览失败：${err.message}`);
		} finally {
			previewing.value = false;
		}
	}
	function buildPayload() {
		return {
			_id: draft.value._id,
			name: draft.value.name.trim(),
			origin: draft.value.origin,
			brandId: draft.value.brandId,
			templateVersionId: draft.value.templateVersionId,
			bindings: placements.value.map((p) => ({
				slot: p.slot,
				fragmentVersionId: p.fragmentId,
				order: p.order,
				alias: p.alias,
				data: p.data
			})),
			data: parseMailData()
		};
	}
	async function persist() {
		await api("mail:save", buildPayload());
		return draft.value._id;
	}
	/** 备注名校验（2026-11-25 用户反馈）：每个 placement 必填别名，保存尝试后未填的标红；
	*  前端校验失败直接停留、不发 IPC（双层校验铁律） */
	const aliasTouched = ref$8(false);
	const aliasErrors = computed$7(() => {
		if (!aliasTouched.value) return /* @__PURE__ */ new Set();
		return new Set(placements.value.filter((p) => !p.alias?.trim()).map((p) => p.uid));
	});
	function checkAlias() {
		aliasTouched.value = true;
		const missing = placements.value.filter((p) => !p.alias?.trim()).length;
		if (missing) {
			ElMessage$7.warning(`${missing} 个片段未填备注名，无法区分同片段的多次使用`);
			return false;
		}
		return true;
	}
	/** 确认（修订 14）：mail 场景=保存数据（不刷新预览、不关弹框由调用方决定） */
	async function doConfirm() {
		if (!draft.value.name.trim() || !draft.value.brandId || !draft.value.templateVersionId) {
			ElMessage$7.warning("名称、品牌、模板版本必填");
			return;
		}
		if (!checkAlias()) return;
		saving.value = true;
		try {
			const id = await persist();
			ElMessage$7.success("邮件数据已保存");
			deps.onSaved(id);
		} catch (err) {
			ElMessage$7.error(`保存失败：${err.message}`);
		} finally {
			saving.value = false;
		}
	}
	/** 生成（修订 14）：先保存再生成 */
	async function doGenerate() {
		if (!draft.value.name.trim() || !draft.value.brandId || !draft.value.templateVersionId) {
			ElMessage$7.warning("名称、品牌、模板版本必填");
			return;
		}
		if (!checkAlias()) return;
		saving.value = true;
		try {
			const id = await persist();
			await api("mail:generate", { _id: id });
			ElMessage$7.success("已保存并生成四阶段产物");
			deps.onSaved(id);
		} catch (err) {
			ElMessage$7.error(`生成失败：${err.message}`);
		} finally {
			saving.value = false;
		}
	}
	/** 导出（修订 14）：依赖生成——未生成提示引导，已生成走 osApi 选路径导出四形态 */
	async function doExport(row) {
		const id = row?._id || draft.value._id;
		if (!id) {
			ElMessage$7.warning("请先保存邮件");
			return;
		}
		const { osApi } = await Promise.resolve().then(() => (init_tool_api(), tool_api_exports));
		const save = await osApi().pickSave({
			fileName: `${draft.value.name || "mail"}.zip`,
			extensions: ["zip"]
		});
		if (!save) return;
		try {
			const res = await api("mail:export", {
				ids: [id],
				outPath: save
			});
			ElMessage$7.success(`已导出 ${res.count} 封：${res.outPath}`);
		} catch (err) {
			ElMessage$7.warning(`导出失败（请先生成产物）：${err.message}`);
		}
	}
	/** 复制（修订 7）：固定复制最终压缩产物 final */
	async function doCopy(row) {
		const id = row?._id || draft.value._id;
		if (!id) {
			ElMessage$7.warning("请先保存邮件");
			return;
		}
		const { osApi } = await Promise.resolve().then(() => (init_tool_api(), tool_api_exports));
		try {
			const html = await api("mail:readOutput", {
				_id: id,
				form: "final"
			});
			await osApi().clipboardWrite(html);
			ElMessage$7.success(`已复制最终代码（${html.length} 字符）`);
		} catch (err) {
			ElMessage$7.warning(`复制失败（请先生成产物）：${err.message}`);
		}
	}
	/** 切到预览 tab 时即时渲染（模板数据 JSON 的 Ctrl+S 也走此）；切模板数据 tab 时同步表单态 */
	function switchTab(tab) {
		activeTab.value = tab;
		if (tab === "preview") refreshPreview();
		if (tab === "mailData") syncMailDataObj();
	}
	function onDataEditorSave() {
		refreshPreview();
	}
	const mailDataFields = computed$7(() => normalizeFields$1(currentTv.value?.fields ?? []));
	const mailDataObj = ref$8({});
	function syncMailDataObj() {
		try {
			mailDataObj.value = JSON.parse(mailDataText.value) ?? {};
		} catch {}
	}
	function onMailDataFormChange(v) {
		mailDataObj.value = v ?? {};
		mailDataText.value = JSON.stringify(mailDataObj.value, null, 2);
	}
	const placementData = ref$8({
		open: false,
		uid: "",
		fields: [],
		data: {}
	});
	function openPlacementData(item) {
		const fv = frgvVersions.value.find((v) => v._id === item.fragmentId);
		const fields = normalizeFields$1(fv?.fields ?? []);
		placementData.value = {
			open: true,
			uid: item.uid,
			fields,
			data: { ...item.data ?? fv?.sampleData ?? {} }
		};
	}
	function savePlacementData(data) {
		const st = placementData.value;
		placements.value = placements.value.map((p) => p.uid === st.uid ? {
			...p,
			data
		} : p);
		st.open = false;
		refreshPreview();
	}
	return {
		scene: "mail",
		draft,
		placements,
		mailDataText,
		previewHtml,
		previewing,
		saving,
		activeTab,
		originOptions,
		brandOptions,
		allBrands,
		templateOptions,
		versionOptions,
		templateSlots,
		fragmentOptions,
		currentTv,
		aliasErrors,
		mailDataFields,
		mailDataObj,
		onMailDataFormChange,
		onOriginChange,
		onBrandChange,
		onTemplateFamilyChange,
		onTemplateChange,
		switchTab,
		onDataEditorSave,
		refreshPreview,
		buildPayload,
		doConfirm,
		doGenerate,
		doExport,
		doCopy,
		placementData,
		openPlacementData,
		savePlacementData,
		/**
		* 供 MailsPage 查询当前邮件是否有产物（导出依赖生成的前置提示用）；
		* 这里不直接访问 store，由调用方传入 mail 行判断。
		*/
		hasOutput: (row) => Boolean(row?.outputs?.final)
	};
}
// tools/edm-studio/src/renderer/components/ComposeDialog.vue?vue&type=script&setup=true&lang.ts
var { withAsyncContext: _withAsyncContext$3, defineComponent: _defineComponent$11 } = window.SSHK;
var ComposeDialog_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$11({
	__name: "ComposeDialog",
	props: {
		visible: {
			type: Boolean,
			required: true
		},
		scene: {
			type: String,
			required: true
		},
		mail: {
			type: null,
			required: false,
			default: null
		},
		slots: {
			type: Array,
			required: false,
			default: () => []
		},
		fragmentOptions: {
			type: Array,
			required: false,
			default: () => []
		},
		placements: {
			type: Array,
			required: false,
			default: () => []
		},
		previewHtml: {
			type: String,
			required: false,
			default: ""
		},
		title: {
			type: String,
			required: false,
			default: ""
		}
	},
	emits: [
		"update:visible",
		"saved",
		"update:placements",
		"editData",
		"confirm",
		"export",
		"copy",
		"close"
	],
	async setup(__props, { expose: __expose, emit: __emit }) {
		__expose();
		let __temp, __restore;
		/**
		* 统一组装弹框（2026-11-25 需求 3.9-3.13）：邮件组装 / 模板预览 / 片段预览三场景共用一套布局。
		* - 顶部两行联动下拉：来源+品牌 / 模板+版本（mail 场景；template/fragment 由外部受控适配）
		* - tab：插槽块（默认，ComposeEditor 含折叠）/ 组装预览（iframe srcdoc）
		* - 底部：mail=[取消/确认(保存数据)/生成(先存再生成)/导出(依赖生成)/复制(final)]
		*          template/fragment=[取消/关闭/确认(保存并刷新预览)/导出/复制]
		* mail 场景内部走 useComposeDialog 自管；template/fragment 由外部 props 受控。
		*/
		const { computed, ref } = window.SSHK;
		const { FormHint } = window.SSHK.uiKit;
		const { CodeEditor } = ([__temp, __restore] = _withAsyncContext$3(() => window.SSHK.loadCodeEditor()), __temp = await __temp, __restore(), __temp);
		const props = __props;
		const emit = __emit;
		const mailDeps = useComposeDialog({
			visible: () => props.visible && props.scene === "mail",
			mail: () => props.mail ?? null,
			onSaved: (id) => emit("saved", id)
		});
		const { draft, mailDataText, previewing, saving, activeTab: innerTab, originOptions, brandOptions, templateOptions, versionOptions, placementData, aliasErrors, mailDataFields, mailDataObj } = mailDeps;
		const slots = computed(() => props.scene === "mail" ? mailDeps.templateSlots.value : props.slots);
		const fragmentOptions = computed(() => props.scene === "mail" ? mailDeps.fragmentOptions.value : props.fragmentOptions);
		const placements = computed(() => props.scene === "mail" ? mailDeps.placements.value : props.placements);
		const previewHtml = computed(() => props.scene === "mail" ? mailDeps.previewHtml.value : props.previewHtml);
		/** tab 可写代理：mail 走内部态，template/fragment 外部受控也存一份本地态 */
		const activeTab = computed({
			get: () => innerTab.value,
			set: (v) => {
				innerTab.value = v;
			}
		});
		/** 模板数据 tab 内部双形态：表单（fields schema）/ JSON（#201） */
		const dataTab = ref("form");
		function updatePlacements(v) {
			if (props.scene === "mail") mailDeps.placements.value = v;
			else emit("update:placements", v);
		}
		function switchTab(tab) {
			if (props.scene === "mail") mailDeps.switchTab(tab);
			else if (tab === "preview") emit("confirm");
		}
		const titleText = computed(() => props.title || (props.scene === "mail" ? props.mail ? "编辑邮件" : "新增邮件" : props.scene === "template" ? "模板预览" : "片段预览"));
		const isMail = computed(() => props.scene === "mail");
		function doClose() {
			emit("update:visible", false);
			emit("close");
		}
		function onConfirm() {
			if (isMail.value) mailDeps.doConfirm();
			else emit("confirm");
		}
		async function onGenerate() {
			if (!isMail.value) return;
			await mailDeps.doGenerate();
		}
		function onExport() {
			if (isMail.value) mailDeps.doExport(props.mail ?? null);
			else emit("export");
		}
		function onCopy() {
			if (isMail.value) mailDeps.doCopy(props.mail ?? null);
			else emit("copy");
		}
		function openEditData(item) {
			if (isMail.value) mailDeps.openPlacementData(item);
			else emit("editData", item);
		}
		function saveEditData(data) {
			if (isMail.value) mailDeps.savePlacementData(data);
		}
		const __returned__ = {
			computed,
			ref,
			FormHint,
			CodeEditor,
			props,
			emit,
			mailDeps,
			draft,
			mailDataText,
			previewing,
			saving,
			innerTab,
			originOptions,
			brandOptions,
			templateOptions,
			versionOptions,
			placementData,
			aliasErrors,
			mailDataFields,
			mailDataObj,
			slots,
			fragmentOptions,
			placements,
			previewHtml,
			activeTab,
			dataTab,
			updatePlacements,
			switchTab,
			titleText,
			isMail,
			doClose,
			onConfirm,
			onGenerate,
			onExport,
			onCopy,
			openEditData,
			saveEditData,
			ComposeEditor: ComposeEditor_default,
			PlacementDataDialog: PlacementDataDialog_default,
			SampleForm: SampleForm_default
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// tools/edm-studio/src/renderer/components/ComposeDialog.vue
var _hoisted_1$9 = {
	key: 0,
	class: "selector-grid"
};
var _hoisted_2$9 = { class: "slot-layout" };
var _hoisted_3$6 = { class: "slot-editor" };
var _hoisted_4$5 = { class: "mail-data" };
var _hoisted_5$5 = { class: "md-head mx-[1px]" };
var _hoisted_6$5 = { class: "md-body" };
var _hoisted_7$5 = { class: "preview-bar" };
var _hoisted_8$4 = ["srcdoc"];
var _hoisted_9$3 = { class: "footer" };
function _sfc_render$11(_ctx, _cache, $props, $setup, $data, $options) {
	const _component_el_option = resolveComponent("el-option");
	const _component_el_select = resolveComponent("el-select");
	const _component_el_form_item = resolveComponent("el-form-item");
	const _component_el_empty = resolveComponent("el-empty");
	const _component_el_tab_pane = resolveComponent("el-tab-pane");
	const _component_el_radio_button = resolveComponent("el-radio-button");
	const _component_el_radio_group = resolveComponent("el-radio-group");
	const _component_el_button = resolveComponent("el-button");
	const _component_el_tabs = resolveComponent("el-tabs");
	const _component_el_dialog = resolveComponent("el-dialog");
	return openBlock(), createElementBlock(Fragment, null, [
		createVNode(_component_el_dialog, {
			"model-value": $props.visible,
			title: $setup.titleText,
			width: "1060px",
			top: "4vh",
			class: "compose-dialog",
			"close-on-click-modal": false,
			"close-on-press-escape": false,
			"onUpdate:modelValue": _cache[9] || (_cache[9] = (v) => {
				if (!v) $setup.doClose();
			})
		}, {
			footer: withCtx(() => [createElementVNode("div", _hoisted_9$3, [
				$setup.isMail ? (openBlock(), createElementBlock(Fragment, { key: 0 }, [createVNode(_component_el_button, {
					type: "primary",
					loading: $setup.saving,
					onClick: $setup.onConfirm
				}, {
					default: withCtx(() => [..._cache[15] || (_cache[15] = [createTextVNode("保存", -1)])]),
					_: 1
				}, 8, ["loading"]), createVNode(_component_el_button, {
					type: "success",
					loading: $setup.saving,
					onClick: $setup.onGenerate
				}, {
					default: withCtx(() => [..._cache[16] || (_cache[16] = [createTextVNode("生成", -1)])]),
					_: 1
				}, 8, ["loading"])], 64)) : (openBlock(), createBlock(_component_el_button, {
					key: 1,
					type: "primary",
					onClick: $setup.onConfirm
				}, {
					default: withCtx(() => [..._cache[17] || (_cache[17] = [createTextVNode("保存并刷新预览", -1)])]),
					_: 1
				})),
				createVNode(_component_el_button, {
					type: "warning",
					onClick: $setup.onExport
				}, {
					default: withCtx(() => [..._cache[18] || (_cache[18] = [createTextVNode("导出", -1)])]),
					_: 1
				}),
				createVNode(_component_el_button, {
					type: "warning",
					onClick: $setup.onCopy
				}, {
					default: withCtx(() => [..._cache[19] || (_cache[19] = [createTextVNode("复制", -1)])]),
					_: 1
				}),
				createVNode(_component_el_button, { onClick: $setup.doClose }, {
					default: withCtx(() => [..._cache[20] || (_cache[20] = [createTextVNode("取消", -1)])]),
					_: 1
				})
			])]),
			default: withCtx(() => [
				renderSlot(_ctx.$slots, "selector-extra", {}, void 0, true),
				$setup.isMail ? (openBlock(), createElementBlock("div", _hoisted_1$9, [
					createVNode(_component_el_form_item, {
						label: "来源",
						class: "sel-item"
					}, {
						default: withCtx(() => [createVNode(_component_el_select, {
							modelValue: $setup.draft.origin,
							"onUpdate:modelValue": _cache[0] || (_cache[0] = ($event) => $setup.draft.origin = $event),
							size: "small",
							onChange: $setup.mailDeps.onOriginChange
						}, {
							default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.originOptions, (o) => {
								return openBlock(), createBlock(_component_el_option, {
									key: o.value,
									value: o.value,
									label: o.label
								}, null, 8, ["value", "label"]);
							}), 128))]),
							_: 1
						}, 8, ["modelValue", "onChange"])]),
						_: 1
					}),
					createVNode(_component_el_form_item, {
						label: "品牌",
						class: "sel-item"
					}, {
						default: withCtx(() => [createVNode(_component_el_select, {
							modelValue: $setup.draft.brandId,
							"onUpdate:modelValue": _cache[1] || (_cache[1] = ($event) => $setup.draft.brandId = $event),
							size: "small",
							filterable: "",
							placeholder: "选择品牌",
							onChange: $setup.mailDeps.onBrandChange
						}, {
							default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.brandOptions, (b) => {
								return openBlock(), createBlock(_component_el_option, {
									key: b.value,
									value: b.value,
									label: b.label
								}, null, 8, ["value", "label"]);
							}), 128))]),
							_: 1
						}, 8, ["modelValue", "onChange"])]),
						_: 1
					}),
					createVNode(_component_el_form_item, {
						label: "模板",
						class: "sel-item"
					}, {
						default: withCtx(() => [createVNode(_component_el_select, {
							modelValue: $setup.draft.templateId,
							"onUpdate:modelValue": _cache[2] || (_cache[2] = ($event) => $setup.draft.templateId = $event),
							size: "small",
							filterable: "",
							placeholder: "选择模板",
							disabled: !$setup.draft.brandId,
							onChange: $setup.mailDeps.onTemplateFamilyChange
						}, {
							default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.templateOptions, (t) => {
								return openBlock(), createBlock(_component_el_option, {
									key: t.value,
									value: t.value,
									label: t.label
								}, null, 8, ["value", "label"]);
							}), 128))]),
							_: 1
						}, 8, [
							"modelValue",
							"disabled",
							"onChange"
						])]),
						_: 1
					}),
					createVNode(_component_el_form_item, {
						label: "版本",
						class: "sel-item"
					}, {
						default: withCtx(() => [createVNode(_component_el_select, {
							modelValue: $setup.draft.templateVersionId,
							"onUpdate:modelValue": _cache[3] || (_cache[3] = ($event) => $setup.draft.templateVersionId = $event),
							size: "small",
							filterable: "",
							placeholder: "选择版本",
							disabled: !$setup.draft.templateId,
							onChange: $setup.mailDeps.onTemplateChange
						}, {
							default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.versionOptions, (v) => {
								return openBlock(), createBlock(_component_el_option, {
									key: v.value,
									value: v.value,
									label: v.label
								}, null, 8, ["value", "label"]);
							}), 128))]),
							_: 1
						}, 8, [
							"modelValue",
							"disabled",
							"onChange"
						])]),
						_: 1
					})
				])) : createCommentVNode("v-if", true),
				createVNode(_component_el_tabs, {
					modelValue: $setup.activeTab,
					"onUpdate:modelValue": _cache[7] || (_cache[7] = ($event) => $setup.activeTab = $event),
					class: normalizeClass(["compose-tabs", { "no-tabs": !$setup.isMail }]),
					onTabChange: _cache[8] || (_cache[8] = (name) => $setup.switchTab(name))
				}, {
					default: withCtx(() => [
						createVNode(_component_el_tab_pane, {
							label: "插槽块",
							name: "slots"
						}, {
							default: withCtx(() => [createElementVNode("div", _hoisted_2$9, [createElementVNode("div", _hoisted_3$6, [$setup.slots.length ? (openBlock(), createBlock($setup["ComposeEditor"], {
								key: 0,
								"model-value": $setup.placements,
								slots: $setup.slots,
								"fragment-options": $setup.fragmentOptions,
								"mail-mode": $setup.isMail,
								"alias-errors": $setup.aliasErrors,
								"onUpdate:modelValue": $setup.updatePlacements,
								onEditData: $setup.openEditData
							}, null, 8, [
								"model-value",
								"slots",
								"fragment-options",
								"mail-mode",
								"alias-errors"
							])) : (openBlock(), createBlock(_component_el_empty, {
								key: 1,
								description: "请先选择模板版本（模板未声明 slots 区块）",
								"image-size": 70
							}))])])]),
							_: 1
						}),
						createCommentVNode(" 模板数据 tab（#201）：邮件级模板变量（主题/preheader 等）每封邮件独立，表单默认 + JSON 兜底 "),
						$setup.isMail ? (openBlock(), createBlock(_component_el_tab_pane, {
							key: 0,
							label: "模板数据",
							name: "mailData"
						}, {
							default: withCtx(() => [createElementVNode("div", _hoisted_4$5, [createElementVNode("div", _hoisted_5$5, [createVNode($setup["FormHint"], { detail: "邮件级模板变量（如主题、preheader），每封邮件独立；模板 njk 里的同名变量从这里取值，片段未填「片段数据」时也回落到这里。" }), createVNode(_component_el_radio_group, {
								modelValue: $setup.dataTab,
								"onUpdate:modelValue": _cache[4] || (_cache[4] = ($event) => $setup.dataTab = $event),
								size: "small",
								class: "flex-none"
							}, {
								default: withCtx(() => [createVNode(_component_el_radio_button, { value: "form" }, {
									default: withCtx(() => [..._cache[11] || (_cache[11] = [createTextVNode("表单", -1)])]),
									_: 1
								}), createVNode(_component_el_radio_button, { value: "json" }, {
									default: withCtx(() => [..._cache[12] || (_cache[12] = [createTextVNode("JSON", -1)])]),
									_: 1
								})]),
								_: 1
							}, 8, ["modelValue"])]), createElementVNode("div", _hoisted_6$5, [$setup.dataTab === "form" && $setup.mailDataFields.length ? (openBlock(), createBlock($setup["SampleForm"], {
								key: 0,
								"model-value": $setup.mailDataObj,
								fields: $setup.mailDataFields,
								"show-ai-fill": false,
								"onUpdate:modelValue": $setup.mailDeps.onMailDataFormChange
							}, null, 8, [
								"model-value",
								"fields",
								"onUpdate:modelValue"
							])) : $setup.dataTab === "form" ? (openBlock(), createBlock(_component_el_empty, {
								key: 1,
								description: "当前模板未声明 fields（meta.yaml fields:），请切 JSON 编辑",
								"image-size": 70
							})) : createCommentVNode("v-if", true), $setup.dataTab === "json" ? (openBlock(), createBlock($setup["CodeEditor"], {
								key: 2,
								"model-value": $setup.mailDataText,
								language: "json",
								height: "100%",
								"onUpdate:modelValue": _cache[5] || (_cache[5] = (v) => $setup.mailDataText = v),
								onSave: _cache[6] || (_cache[6] = ($event) => $setup.mailDeps.refreshPreview())
							}, null, 8, ["model-value"])) : createCommentVNode("v-if", true)])])]),
							_: 1
						})) : createCommentVNode("v-if", true),
						$setup.isMail ? (openBlock(), createBlock(_component_el_tab_pane, {
							key: 1,
							label: "组装预览",
							name: "preview"
						}, {
							default: withCtx(() => [createElementVNode("div", _hoisted_7$5, [createVNode($setup["FormHint"], { inline: "" }, {
								default: withCtx(() => [..._cache[13] || (_cache[13] = [createTextVNode("草稿渲染（不落库）", -1)])]),
								_: 1
							}), $setup.isMail ? (openBlock(), createBlock(_component_el_button, {
								key: 0,
								size: "small",
								type: "success",
								plain: "",
								loading: $setup.previewing,
								onClick: $setup.mailDeps.refreshPreview
							}, {
								default: withCtx(() => [..._cache[14] || (_cache[14] = [createTextVNode("刷新预览", -1)])]),
								_: 1
							}, 8, ["loading", "onClick"])) : createCommentVNode("v-if", true)]), $setup.previewHtml ? (openBlock(), createElementBlock("iframe", {
								key: 0,
								class: "preview-frame",
								srcdoc: $setup.previewHtml
							}, null, 8, _hoisted_8$4)) : (openBlock(), createBlock(_component_el_empty, {
								key: 1,
								description: "切到本 tab 自动生成预览",
								"image-size": 70
							}))]),
							_: 1
						})) : createCommentVNode("v-if", true)
					]),
					_: 1
				}, 8, ["modelValue", "class"])
			]),
			_: 3
		}, 8, ["model-value", "title"]),
		createCommentVNode(" placement 独立数据编辑（mail 场景；#200 双 tab：表单/JSON） "),
		$setup.isMail ? (openBlock(), createBlock($setup["PlacementDataDialog"], {
			key: 0,
			open: $setup.placementData.open,
			fields: $setup.placementData.fields,
			data: $setup.placementData.data,
			"onUpdate:open": _cache[10] || (_cache[10] = (v) => $setup.placementData.open = v),
			onSave: $setup.saveEditData
		}, null, 8, [
			"open",
			"fields",
			"data"
		])) : createCommentVNode("v-if", true)
	], 64);
}
var ComposeDialog_default = /*#__PURE__*/ _plugin_vue_export_helper_default(ComposeDialog_vue_vue_type_script_setup_true_lang_default, [
	["render", _sfc_render$11],
	["__scopeId", "data-v-4a80c1a6"],
	["__file", "D:/workspace/code/sshk-tools/tools/edm-studio/src/renderer/components/ComposeDialog.vue"]
]);
// tools/edm-studio/src/renderer/components/CssTabsEditor.vue?vue&type=script&setup=true&lang.ts
var { withAsyncContext: _withAsyncContext$2, defineComponent: _defineComponent$10 } = window.SSHK;
var CssTabsEditor_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$10({
	__name: "CssTabsEditor",
	props: {
		tabs: {
			type: Array,
			required: true
		},
		active: {
			type: String,
			required: true
		},
		canEdit: {
			type: Boolean,
			required: true
		}
	},
	emits: [
		"update:active",
		"edit",
		"format",
		"save",
		"save-all",
		"close"
	],
	async setup(__props, { expose: __expose, emit: __emit }) {
		__expose();
		let __temp, __restore;
		/**
		* css 多 tab 编辑容器（P6-4 自 ContentManagePage 拆出）：tab 条切换 + 工具栏 + 单实例 CodeEditor。
		* 隐藏 pane 内挂载 Monaco 会失效，故编辑器常驻、tab 只做切换（原注释迁移）。
		*/
		const { computed } = window.SSHK;
		const { MagicStick } = window.SSHK.epIcons;
		const { CodeEditor } = ([__temp, __restore] = _withAsyncContext$2(() => window.SSHK.loadCodeEditor()), __temp = await __temp, __restore(), __temp);
		const { FormHint } = window.SSHK.uiKit;
		const props = __props;
		const emit = __emit;
		/** 当前激活 tab 对象（tab 条只做切换，编辑器单实例常驻） */
		const activeTab = computed(() => props.tabs.find((t) => t.id === props.active) ?? null);
		/** 路径末段（与 useContentTree.basename 同实现） */
		function basename(p) {
			return p.split(/[/\\]/).pop() ?? p;
		}
		const __returned__ = {
			computed,
			MagicStick,
			CodeEditor,
			FormHint,
			props,
			emit,
			activeTab,
			basename
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// tools/edm-studio/src/renderer/components/CssTabsEditor.vue
var _hoisted_1$8 = { class: "css-editor" };
var _hoisted_2$8 = { class: "editor-toolbar" };
function _sfc_render$10(_ctx, _cache, $props, $setup, $data, $options) {
	const _component_el_tab_pane = resolveComponent("el-tab-pane");
	const _component_el_tabs = resolveComponent("el-tabs");
	const _component_el_button = resolveComponent("el-button");
	return openBlock(), createElementBlock("div", _hoisted_1$8, [createVNode(_component_el_tabs, {
		"model-value": $props.active,
		type: "card",
		closable: "",
		"onUpdate:modelValue": _cache[0] || (_cache[0] = (v) => $setup.emit("update:active", String(v))),
		onTabRemove: _cache[1] || (_cache[1] = ($event) => $setup.emit("close", String($event)))
	}, {
		default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($props.tabs, (t) => {
			return openBlock(), createBlock(_component_el_tab_pane, {
				key: t.id,
				name: t.id,
				label: `${t.source === "custom" ? "自定义·" : "系统·"}${$setup.basename(t.file)}${t.dirty ? " ●" : ""}`
			}, null, 8, ["name", "label"]);
		}), 128))]),
		_: 1
	}, 8, ["model-value"]), $setup.activeTab ? (openBlock(), createElementBlock(Fragment, { key: 0 }, [createElementVNode("div", _hoisted_2$8, [
		createVNode($setup["FormHint"], { inline: "" }, {
			default: withCtx(() => [..._cache[7] || (_cache[7] = [createTextVNode("外置 css：渲染时 <link> 引入（就近链，越深优先级越高）", -1)])]),
			_: 1
		}),
		createVNode(_component_el_button, {
			size: "small",
			type: "warning",
			plain: "",
			icon: $setup.MagicStick,
			disabled: !$props.canEdit,
			class: "push-right",
			onClick: _cache[2] || (_cache[2] = ($event) => $setup.emit("format", $setup.activeTab))
		}, {
			default: withCtx(() => [..._cache[8] || (_cache[8] = [createTextVNode("格式化", -1)])]),
			_: 1
		}, 8, ["icon", "disabled"]),
		createVNode(_component_el_button, {
			size: "small",
			type: "success",
			plain: "",
			disabled: !$props.tabs.some((x) => x.dirty),
			class: "!ml-0",
			onClick: _cache[3] || (_cache[3] = ($event) => $setup.emit("save-all"))
		}, {
			default: withCtx(() => [..._cache[9] || (_cache[9] = [createTextVNode("保存全部", -1)])]),
			_: 1
		}, 8, ["disabled"]),
		createVNode(_component_el_button, {
			size: "small",
			type: "primary",
			class: "!ml-0",
			onClick: _cache[4] || (_cache[4] = ($event) => $setup.emit("save", $setup.activeTab))
		}, {
			default: withCtx(() => [..._cache[10] || (_cache[10] = [createTextVNode("保存", -1)])]),
			_: 1
		})
	]), createVNode($setup["CodeEditor"], {
		"model-value": $setup.activeTab.content,
		path: $setup.activeTab.file,
		language: "css",
		readonly: !$props.canEdit,
		height: "calc(100% - 80px)",
		"onUpdate:modelValue": _cache[5] || (_cache[5] = (v) => $setup.emit("edit", $setup.activeTab.id, v)),
		onSave: _cache[6] || (_cache[6] = ($event) => $setup.activeTab && $setup.emit("save", $setup.activeTab))
	}, null, 8, [
		"model-value",
		"path",
		"readonly"
	])], 64)) : createCommentVNode("v-if", true)]);
}
var CssTabsEditor_default = /*#__PURE__*/ _plugin_vue_export_helper_default(CssTabsEditor_vue_vue_type_script_setup_true_lang_default, [
	["render", _sfc_render$10],
	["__scopeId", "data-v-511f9707"],
	["__file", "D:/workspace/code/sshk-tools/tools/edm-studio/src/renderer/components/CssTabsEditor.vue"]
]);
// tools/edm-studio/src/renderer/composables/save-as-routing.ts
/**
* 另存为路由口径（纯函数，便于回归）：
* - 只有实体（品牌/族/版本）system→custom 才走 system:derive 整棵派生；
* - css 目录/文件无论源与目标根如何组合，一律逐文件拷贝——css 不属于品牌模型，
*   旧实现把它送进 derive 会拿不到 brandCode，报「系统品牌「」不存在」。
* - 是否允许另存为只看**目标根**的编辑权（系统根 dev 门控 / 自定义恒可写），源只读不影响复制。
*/
function isEntityKind(kind) {
	return kind === "brand" || kind === "family" || kind === "version";
}
/** 是否走 system:derive 派生通道 */
function shouldDerive(fromSource, origin, kind) {
	return fromSource === "system" && origin === "custom" && isEntityKind(kind);
}
/** 默认新名称：css 文件保持 .css 后缀（foo.css → foo-copy.css），其余沿用 <末段>-copy */
function defaultSaveAsName(kind, p) {
	const base = p.split(/[/\\]/).filter(Boolean).pop() ?? p;
	if (kind !== "cssFile") return `${base}-copy`;
	return `${base.replace(/\.css$/i, "")}-copy.css`;
}
/** 切换目标根后，旧目标路径若不在新候选集中则回落到首个候选 */
function pickValidTarget(target, candidates) {
	return candidates.includes(target) ? target : candidates[0] ?? "";
}
// tools/edm-studio/src/renderer/components/SaveAsDialog.vue?vue&type=script&setup=true&lang.ts
var { defineComponent: _defineComponent$9 } = window.SSHK;
var SaveAsDialog_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$9({
	__name: "SaveAsDialog",
	props: {
		state: {
			type: null,
			required: true
		},
		targetOptions: {
			type: Array,
			required: true
		},
		cssDirs: {
			type: Array,
			required: true
		}
	},
	emits: ["confirm"],
	setup(__props, { expose: __expose, emit: __emit }) {
		__expose();
		/**
		* 另存为弹框（P6-4 自 ContentManagePage 拆出）：一屏简化版——实体（品牌/族/版本）走名称/目录/目标根，
		* css（目录/文件）走目标 css 目录 + 新文件名；state 对象由 useSaveAs 域持有（含 visible 与确认逻辑）。
		*/
		const { computed } = window.SSHK;
		const { FormHint } = window.SSHK.uiKit;
		const props = __props;
		const __returned__ = {
			computed,
			FormHint,
			props,
			emit: __emit,
			isEntity: computed(() => isEntityKind(props.state.node?.kind ?? "")),
			isCssFile: computed(() => props.state.node?.kind === "cssFile")
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// tools/edm-studio/src/renderer/components/SaveAsDialog.vue
function _sfc_render$9(_ctx, _cache, $props, $setup, $data, $options) {
	const _component_el_input = resolveComponent("el-input");
	const _component_el_form_item = resolveComponent("el-form-item");
	const _component_el_option = resolveComponent("el-option");
	const _component_el_select = resolveComponent("el-select");
	const _component_el_radio = resolveComponent("el-radio");
	const _component_el_radio_group = resolveComponent("el-radio-group");
	const _component_el_form = resolveComponent("el-form");
	const _component_el_button = resolveComponent("el-button");
	const _component_el_dialog = resolveComponent("el-dialog");
	return openBlock(), createBlock(_component_el_dialog, {
		"model-value": $props.state.visible,
		title: "另存为",
		width: "480px",
		"close-on-click-modal": false,
		"close-on-press-escape": false,
		"onUpdate:modelValue": _cache[9] || (_cache[9] = (v) => $props.state.visible = v)
	}, {
		footer: withCtx(() => [createVNode(_component_el_button, { onClick: _cache[7] || (_cache[7] = ($event) => $props.state.visible = false) }, {
			default: withCtx(() => [..._cache[18] || (_cache[18] = [createTextVNode("取消", -1)])]),
			_: 1
		}), createVNode(_component_el_button, {
			type: "primary",
			onClick: _cache[8] || (_cache[8] = ($event) => $setup.emit("confirm"))
		}, {
			default: withCtx(() => [..._cache[19] || (_cache[19] = [createTextVNode("确定", -1)])]),
			_: 1
		})]),
		default: withCtx(() => [createVNode(_component_el_form, { "label-width": "auto" }, {
			default: withCtx(() => [$setup.isEntity ? (openBlock(), createElementBlock(Fragment, { key: 0 }, [
				createVNode(_component_el_form_item, { label: "新名称" }, {
					default: withCtx(() => [createVNode(_component_el_input, {
						clearable: "",
						modelValue: $props.state.name,
						"onUpdate:modelValue": _cache[0] || (_cache[0] = ($event) => $props.state.name = $event),
						placeholder: "默认带 -copy 后缀"
					}, null, 8, ["modelValue"])]),
					_: 1
				}),
				$props.state.node?.kind !== "version" && $props.state.origin === "system" ? (openBlock(), createBlock(_component_el_form_item, {
					key: 0,
					label: "code"
				}, {
					default: withCtx(() => [createVNode(_component_el_input, {
						clearable: "",
						modelValue: $props.state.code,
						"onUpdate:modelValue": _cache[1] || (_cache[1] = ($event) => $props.state.code = $event),
						placeholder: "留空则用新名称"
					}, null, 8, ["modelValue"]), createVNode($setup["FormHint"], null, {
						default: withCtx(() => [..._cache[10] || (_cache[10] = [createTextVNode("真实目录名，留空则用新名称", -1)])]),
						_: 1
					})]),
					_: 1
				})) : createCommentVNode("v-if", true),
				$props.state.node?.kind === "family" || $props.state.node?.kind === "version" ? (openBlock(), createBlock(_component_el_form_item, {
					key: 1,
					label: "目标位置"
				}, {
					default: withCtx(() => [createVNode(_component_el_select, {
						modelValue: $props.state.target,
						"onUpdate:modelValue": _cache[2] || (_cache[2] = ($event) => $props.state.target = $event),
						filterable: "",
						style: { "width": "100%" }
					}, {
						default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($props.targetOptions, (t) => {
							return openBlock(), createBlock(_component_el_option, {
								key: t.path,
								value: t.path,
								label: t.label
							}, null, 8, ["value", "label"]);
						}), 128))]),
						_: 1
					}, 8, ["modelValue"])]),
					_: 1
				})) : createCommentVNode("v-if", true),
				createVNode(_component_el_form_item, { label: "保存目标" }, {
					default: withCtx(() => [createVNode(_component_el_radio_group, {
						modelValue: $props.state.origin,
						"onUpdate:modelValue": _cache[3] || (_cache[3] = ($event) => $props.state.origin = $event)
					}, {
						default: withCtx(() => [createVNode(_component_el_radio, { value: "system" }, {
							default: withCtx(() => [..._cache[11] || (_cache[11] = [createTextVNode("系统自带（文件域）", -1)])]),
							_: 1
						}), createVNode(_component_el_radio, { value: "custom" }, {
							default: withCtx(() => [..._cache[12] || (_cache[12] = [createTextVNode("自定义（文件域）", -1)])]),
							_: 1
						})]),
						_: 1
					}, 8, ["modelValue"])]),
					_: 1
				}),
				$props.state.origin === "custom" && $props.state.node?.data.source === "system" ? (openBlock(), createBlock(_component_el_form_item, {
					key: 2,
					label: "携带内容"
				}, {
					default: withCtx(() => [createVNode($setup["FormHint"], null, {
						default: withCtx(() => [..._cache[13] || (_cache[13] = [createTextVNode("派生为自定义副本：整棵内容（meta/源码/示例/css）写入自定义文件根，可在邮件编辑器直接使用", -1)])]),
						_: 1
					})]),
					_: 1
				})) : createCommentVNode("v-if", true),
				$props.state.node?.kind === "version" ? (openBlock(), createBlock(_component_el_form_item, {
					key: 3,
					label: "携带内容"
				}, {
					default: withCtx(() => [createVNode($setup["FormHint"], null, {
						default: withCtx(() => [..._cache[14] || (_cache[14] = [createTextVNode("版本内全部文件 + 版本级 css 目录（品牌/族级 css 与元数据不跟）", -1)])]),
						_: 1
					})]),
					_: 1
				})) : createCommentVNode("v-if", true)
			], 64)) : (openBlock(), createElementBlock(Fragment, { key: 1 }, [
				createVNode(_component_el_form_item, { label: "保存目标" }, {
					default: withCtx(() => [createVNode(_component_el_radio_group, {
						modelValue: $props.state.origin,
						"onUpdate:modelValue": _cache[4] || (_cache[4] = ($event) => $props.state.origin = $event)
					}, {
						default: withCtx(() => [createVNode(_component_el_radio, { value: "system" }, {
							default: withCtx(() => [..._cache[15] || (_cache[15] = [createTextVNode("系统自带", -1)])]),
							_: 1
						}), createVNode(_component_el_radio, { value: "custom" }, {
							default: withCtx(() => [..._cache[16] || (_cache[16] = [createTextVNode("自定义", -1)])]),
							_: 1
						})]),
						_: 1
					}, 8, ["modelValue"])]),
					_: 1
				}),
				createVNode(_component_el_form_item, { label: "目标 css 目录" }, {
					default: withCtx(() => [createVNode(_component_el_select, {
						modelValue: $props.state.target,
						"onUpdate:modelValue": _cache[5] || (_cache[5] = ($event) => $props.state.target = $event),
						filterable: "",
						style: { "width": "100%" }
					}, {
						default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($props.cssDirs.filter((x) => x.source === $props.state.origin), (d) => {
							return openBlock(), createBlock(_component_el_option, {
								key: d.path,
								value: d.path,
								label: d.label
							}, null, 8, ["value", "label"]);
						}), 128))]),
						_: 1
					}, 8, ["modelValue"])]),
					_: 1
				}),
				$setup.isCssFile ? (openBlock(), createBlock(_component_el_form_item, {
					key: 0,
					label: "新文件名"
				}, {
					default: withCtx(() => [createVNode(_component_el_input, {
						clearable: "",
						modelValue: $props.state.name,
						"onUpdate:modelValue": _cache[6] || (_cache[6] = ($event) => $props.state.name = $event)
					}, null, 8, ["modelValue"])]),
					_: 1
				})) : (openBlock(), createBlock(_component_el_form_item, {
					key: 1,
					label: "携带内容"
				}, {
					default: withCtx(() => [createVNode($setup["FormHint"], null, {
						default: withCtx(() => [..._cache[17] || (_cache[17] = [createTextVNode("目录下全部 css 文件（目录名恒为 css，文件名不变，冲突时询问）", -1)])]),
						_: 1
					})]),
					_: 1
				}))
			], 64))]),
			_: 1
		})]),
		_: 1
	}, 8, ["model-value"]);
}
var SaveAsDialog_default = /*#__PURE__*/ _plugin_vue_export_helper_default(SaveAsDialog_vue_vue_type_script_setup_true_lang_default, [
	["render", _sfc_render$9],
	["__scopeId", "data-v-0c3cbc08"],
	["__file", "D:/workspace/code/sshk-tools/tools/edm-studio/src/renderer/components/SaveAsDialog.vue"]
]);
// tools/edm-studio/src/core/meta-contract.ts
/**
* EDM 元数据统一契约（2026-11-23 用户拍板）：
* - 品牌 / 类型 / 族 / 版本四级元数据一律有 code、name（必填）与 favicon（可继承）
* - code 当前 = 真实目录名的只读镜像；保留 META_CODE_MODE 单点开关，后续要独立编辑成业务编码
*   只需把模式切到 independent（数据层、后端校验均已按可独立值设计），无需再改调用方
* - favicon 允许所有能当图标的图片类型（复用 shared 的 IMAGE_EXTS，含 ico/png/svg/webp/avif…）
* - 品牌旧 logo 字段不做兼容，直接丢弃（读取、表单、schema 都不再出现）
*/
var { IMAGE_EXTS } = window.SSHK.shared;
/** 单点开关：未来开放业务编码独立编辑时改这里（同步调整 rename 时的 code 自动写入策略） */
var META_CODE_MODE = "mirror";
/** 所有可作为 favicon 的扩展名（与上传图片库白名单同源，避免两处漂移） */
var FAVICON_EXTS = IMAGE_EXTS;
/** code 取值：mirror=目录名；independent=meta 里的业务编码（空则回落目录名） */
function resolveMetaCode(dirName, metaCode, mode = META_CODE_MODE) {
	if (mode === "mirror") return dirName;
	return typeof metaCode === "string" && metaCode.trim() ? metaCode.trim() : dirName;
}
/** 表单 code 控件是否只读（只受单点开关控制） */
function isCodeReadonly(mode = META_CODE_MODE) {
	return mode === "mirror";
}
/** 四级元数据必填校验（前端表单 + 后端 IPC 共用同一份口径） */
function validateMetaIdentity(data) {
	const obj = data && typeof data === "object" ? data : {};
	const errors = [];
	if (typeof obj["code"] !== "string" || !obj["code"].trim()) errors.push("code 必填");
	if (typeof obj["name"] !== "string" || !obj["name"].trim()) errors.push("name 必填");
	return errors;
}
/** favicon 继承：版本 → 族 → 类型 → 品牌；自身有值优先，否则回退上级 */
function resolveFavicon(own, parentFavicon = "") {
	return typeof own === "string" && own.trim() ? own.trim() : parentFavicon;
}
// tools/edm-studio/src/renderer/components/FaviconField.vue?vue&type=script&setup=true&lang.ts
var { defineComponent: _defineComponent$8 } = window.SSHK;
var FaviconField_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$8({
	__name: "FaviconField",
	props: {
		modelValue: {
			type: String,
			required: false,
			default: ""
		},
		readonly: {
			type: Boolean,
			required: false,
			default: false
		},
		inheritHint: {
			type: String,
			required: false,
			default: ""
		},
		inheritedValue: {
			type: String,
			required: false,
			default: ""
		}
	},
	emits: ["update:modelValue"],
	setup(__props, { expose: __expose, emit: __emit }) {
		__expose();
		/**
		* 四级元数据 favicon 字段（2026-11-23 定版）：
		* - 走共享 FilePickerDialog（图片库，允许所有可当图标的图片类型，含 ico/png/svg/webp/avif）
		* - 保留 URL 直填兜底（沿用 ImageField 的既有范式）
		* - 旧 logo 字段不兼容读取：只读写 favicon
		* - 空值时按 版本 → 族 → 类型 → 品牌 继承（继承提示由调用方传入）
		*/
		const { computed, ref } = window.SSHK;
		const { FilePickerDialog } = window.SSHK.filePicker;
		const { FormHint, openImageViewer, useToolId } = window.SSHK.uiKit;
		const { toDisplaySrc } = window.SSHK.richText;
		const props = __props;
		const emit = __emit;
		const toolId = useToolId();
		const library = computed(() => createImageLibrary(toolId.value));
		const pickerOpen = ref(false);
		const displaySrc = computed(() => toDisplaySrc(String(props.modelValue ?? "").trim()));
		const inheritedSrc = computed(() => toDisplaySrc(String(props.inheritedValue ?? "").trim()));
		function onConfirm(items) {
			const url = items[0]?.url;
			if (url) emit("update:modelValue", url);
			pickerOpen.value = false;
		}
		const __returned__ = {
			computed,
			ref,
			FilePickerDialog,
			FormHint,
			openImageViewer,
			useToolId,
			toDisplaySrc,
			props,
			emit,
			toolId,
			library,
			pickerOpen,
			displaySrc,
			inheritedSrc,
			onConfirm,
			get FAVICON_EXTS() {
				return FAVICON_EXTS;
			}
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// tools/edm-studio/src/renderer/components/FaviconField.vue
var _hoisted_1$7 = { class: "favicon-field" };
var _hoisted_2$7 = { class: "favicon-row" };
var _hoisted_3$5 = ["title"];
function _sfc_render$8(_ctx, _cache, $props, $setup, $data, $options) {
	const _component_el_image = resolveComponent("el-image");
	const _component_el_button = resolveComponent("el-button");
	const _component_el_input = resolveComponent("el-input");
	return openBlock(), createElementBlock("div", _hoisted_1$7, [
		createElementVNode("div", _hoisted_2$7, [
			$props.modelValue ? (openBlock(), createBlock(_component_el_image, {
				key: $setup.displaySrc,
				src: $setup.displaySrc,
				fit: "contain",
				class: "favicon-thumb",
				onClick: _cache[0] || (_cache[0] = ($event) => $setup.openImageViewer({ sources: [$setup.displaySrc] }))
			}, {
				error: withCtx(() => [..._cache[4] || (_cache[4] = [createElementVNode("div", {
					class: "favicon-broken",
					title: "预览失败，存储值仍有效"
				}, "?", -1)])]),
				_: 1
			}, 8, ["src"])) : $setup.inheritedSrc ? (openBlock(), createElementBlock("div", {
				key: 1,
				class: "favicon-inherited",
				title: `继承上级图标：${$setup.inheritedSrc}`
			}, [createVNode(_component_el_image, {
				src: $setup.inheritedSrc,
				fit: "contain",
				class: "favicon-thumb is-inherited"
			}, null, 8, ["src"]), _cache[5] || (_cache[5] = createElementVNode("span", null, "继承", -1))], 8, _hoisted_3$5)) : createCommentVNode("v-if", true),
			createVNode(_component_el_button, {
				size: "small",
				disabled: $props.readonly,
				onClick: _cache[1] || (_cache[1] = ($event) => $setup.pickerOpen = true)
			}, {
				default: withCtx(() => [..._cache[6] || (_cache[6] = [createTextVNode("选择图标", -1)])]),
				_: 1
			}, 8, ["disabled"]),
			createVNode(_component_el_input, {
				clearable: "",
				size: "small",
				"model-value": $props.modelValue,
				placeholder: "图片 URL（可直填），留空则继承上级",
				disabled: $props.readonly,
				"onUpdate:modelValue": _cache[2] || (_cache[2] = (v) => $setup.emit("update:modelValue", v))
			}, null, 8, ["model-value", "disabled"])
		]),
		$props.inheritHint ? (openBlock(), createBlock($setup["FormHint"], { key: 0 }, {
			default: withCtx(() => [createTextVNode(toDisplayString($props.inheritHint), 1)]),
			_: 1
		})) : createCommentVNode("v-if", true),
		!$props.readonly ? (openBlock(), createBlock($setup["FilePickerDialog"], {
			key: 1,
			open: $setup.pickerOpen,
			"onUpdate:open": _cache[3] || (_cache[3] = ($event) => $setup.pickerOpen = $event),
			mode: "image",
			title: "选择 favicon",
			"confirm-text": "使用所选图标",
			library: $setup.library,
			"allowed-exts": [...$setup.FAVICON_EXTS],
			multiple: false,
			"resolve-src": $setup.toDisplaySrc,
			"state-key": "edm::favicon",
			onConfirm: $setup.onConfirm
		}, null, 8, [
			"open",
			"library",
			"allowed-exts",
			"resolve-src"
		])) : createCommentVNode("v-if", true)
	]);
}
var FaviconField_default = /*#__PURE__*/ _plugin_vue_export_helper_default(FaviconField_vue_vue_type_script_setup_true_lang_default, [
	["render", _sfc_render$8],
	["__scopeId", "data-v-498602df"],
	["__file", "D:/workspace/code/sshk-tools/tools/edm-studio/src/renderer/components/FaviconField.vue"]
]);
// tools/edm-studio/src/renderer/components/CodeNameDialog.vue?vue&type=script&setup=true&lang.ts
var { defineComponent: _defineComponent$7 } = window.SSHK;
var CodeNameDialog_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$7({
	__name: "CodeNameDialog",
	props: { state: {
		type: null,
		required: true
	} },
	emits: ["confirm", "cancel"],
	setup(__props, { expose: __expose, emit: __emit }) {
		__expose();
		/**
		* 一步式新建弹框（品牌 / 族共用）：code + name 同屏，一次确认即完成。
		* 替代原先两次 ElMessageBox.prompt 串联（用户误以为要点两次才成功）。
		* state 由 useContentTree 域持有；校验错误文案由域内 confirmCodeName 填入（不发 IPC）。
		*/
		const { FormHint } = window.SSHK.uiKit;
		const __returned__ = {
			FormHint,
			emit: __emit
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// tools/edm-studio/src/renderer/components/CodeNameDialog.vue
var _hoisted_1$6 = {
	key: 0,
	class: "code-name-tip"
};
var _hoisted_2$6 = {
	key: 0,
	class: "code-name-tip"
};
function _sfc_render$7(_ctx, _cache, $props, $setup, $data, $options) {
	const _component_el_input = resolveComponent("el-input");
	const _component_el_form_item = resolveComponent("el-form-item");
	const _component_el_form = resolveComponent("el-form");
	const _component_el_button = resolveComponent("el-button");
	const _component_el_dialog = resolveComponent("el-dialog");
	return openBlock(), createBlock(_component_el_dialog, {
		"model-value": $props.state.visible,
		title: $props.state.title,
		width: "460px",
		"close-on-click-modal": false,
		"close-on-press-escape": false
	}, {
		footer: withCtx(() => [createVNode(_component_el_button, { onClick: _cache[3] || (_cache[3] = ($event) => $setup.emit("cancel")) }, {
			default: withCtx(() => [..._cache[6] || (_cache[6] = [createTextVNode("取消", -1)])]),
			_: 1
		}), createVNode(_component_el_button, {
			type: "primary",
			onClick: _cache[4] || (_cache[4] = ($event) => $setup.emit("confirm"))
		}, {
			default: withCtx(() => [..._cache[7] || (_cache[7] = [createTextVNode("确定", -1)])]),
			_: 1
		})]),
		default: withCtx(() => [createVNode(_component_el_form, {
			"label-width": "auto",
			onSubmit: _cache[2] || (_cache[2] = withModifiers(() => {}, ["prevent"]))
		}, {
			default: withCtx(() => [createVNode(_component_el_form_item, {
				label: $props.state.codeHint || "code",
				required: ""
			}, {
				default: withCtx(() => [
					createVNode(_component_el_input, {
						modelValue: $props.state.code,
						"onUpdate:modelValue": _cache[0] || (_cache[0] = ($event) => $props.state.code = $event),
						"data-autofocus": "",
						placeholder: "英文目录名，如 my-brand"
					}, null, 8, ["modelValue"]),
					createVNode($setup["FormHint"], null, {
						default: withCtx(() => [..._cache[5] || (_cache[5] = [createTextVNode("真实目录名；后续重命名会自动同步", -1)])]),
						_: 1
					}),
					$props.state.codeError ? (openBlock(), createElementBlock("div", _hoisted_1$6, toDisplayString($props.state.codeError), 1)) : createCommentVNode("v-if", true)
				]),
				_: 1
			}, 8, ["label"]), createVNode(_component_el_form_item, {
				label: "名称",
				required: ""
			}, {
				default: withCtx(() => [createVNode(_component_el_input, {
					modelValue: $props.state.name,
					"onUpdate:modelValue": _cache[1] || (_cache[1] = ($event) => $props.state.name = $event),
					placeholder: "人可读显示名，如 双十一横幅"
				}, null, 8, ["modelValue"]), $props.state.nameError ? (openBlock(), createElementBlock("div", _hoisted_2$6, toDisplayString($props.state.nameError), 1)) : createCommentVNode("v-if", true)]),
				_: 1
			})]),
			_: 1
		})]),
		_: 1
	}, 8, ["model-value", "title"]);
}
var CodeNameDialog_default = /*#__PURE__*/ _plugin_vue_export_helper_default(CodeNameDialog_vue_vue_type_script_setup_true_lang_default, [
	["render", _sfc_render$7],
	["__scopeId", "data-v-36b83478"],
	["__file", "D:/workspace/code/sshk-tools/tools/edm-studio/src/renderer/components/CodeNameDialog.vue"]
]);
// tools/edm-studio/src/renderer/composables/useContentTree.ts
init_tool_api();
var { computed: computed$6, nextTick: nextTick$1, ref: ref$7, watch: watch$4 } = window.SSHK;
var { ElMessage: ElMessage$6, ElMessageBox: ElMessageBox$2 } = window.SSHK.ep;
var NODE_ICON = {
	root: {
		path: "M12 2L2 7v10l10 5 10-5V7z",
		color: "#909399"
	},
	brand: {
		path: "M4 21V6l8-4 8 4v15h-6v-6h-4v6H4zM7 8h2v2H7zm8 0h2v2h-2z",
		color: "#409eff"
	},
	fragment: {
		path: "M10 3a3 3 0 016 0v1h3a2 2 0 012 2v3h-1a2 2 0 100 4h1v3a2 2 0 01-2 2h-3v-1a2 2 0 10-4 0v1H6a2 2 0 01-2-2v-3h1a2 2 0 100-4H4V6a2 2 0 012-2h4V3z",
		color: "#67c23a"
	},
	template: {
		path: "M6 2h9l5 5v15H6V2zm8 1.5V8h4.5L14 3.5zM9 12h6v2H9v-2zm0 4h6v2H9v-2z",
		color: "#b882e8"
	},
	family: {
		path: "M3 6h6l2 2h10v11H3V6zm2 2v9h14V9h-9.8L7.8 8H5z",
		color: "#13a8a8"
	},
	version: {
		path: "M6 3a3 3 0 100 6 3 3 0 000-6zm0 8a3 3 0 100 6 3 3 0 000-6zm12-8a3 3 0 110 6 3 3 0 010-6zM8 6h3a4 4 0 014 4v4M8 14h3a4 4 0 004-4V6",
		color: "#e6a23c"
	},
	cssDir: {
		path: "M12 3a9 9 0 000 18h1.2a1.8 1.8 0 000-3.6H12a2.4 2.4 0 010-4.8h1.2a1.8 1.8 0 000-3.6H12a2.4 2.4 0 010-4.8h.6A9 9 0 0012 3z",
		color: "#409eff"
	},
	cssFile: {
		path: "M6 2h9l5 5v15H6V2zm8 1.5V8h4.5L14 3.5zM9 12h6v2H9v-2zm0 4h4v2H9v-2z",
		color: "#909399"
	}
};
/** 类型节点按 fragment/template 分形分色，其余按 kind；未知 kind 回退版本图标 */
function nodeIcon(kind, cat) {
	return NODE_ICON[kind === "category" && cat === "fragment" ? "fragment" : kind === "category" && cat === "template" ? "template" : kind in NODE_ICON ? kind : "version"];
}
function cssDirNode(parentPath, files, idPrefix, source) {
	const dirPath = parentPath ? `${parentPath}/css` : "css";
	const names = files.map((f) => storagePathSplit(f).pop() ?? f);
	return {
		id: `${idPrefix}:css`,
		label: "css",
		kind: "cssDir",
		data: {
			kind: "cssDir",
			source,
			path: dirPath,
			cssFiles: [...names],
			label: "css"
		},
		children: names.map((f) => ({
			id: `${idPrefix}:css:${f}`,
			label: f,
			kind: "cssFile",
			data: {
				kind: "cssFile",
				source,
				path: `${dirPath}/${f}`,
				label: f
			}
		}))
	};
}
function versionNode(brand, cat, fam, v, source) {
	const famPath = `${brand}/${cat}/${fam}`;
	const verPath = v.dir ? `${famPath}/${v.dir}` : famPath;
	const verCss = v.css.filter((c) => c.startsWith("css/"));
	return {
		id: `ver:${source}:${brand}:${cat}:${fam}:${v.dir || "default"}`,
		label: formatNodeLabel(v.dir || "default", v.meta?.name),
		kind: "version",
		data: {
			kind: "version",
			source,
			path: verPath,
			brandCode: brand,
			cat,
			familyCode: fam,
			versionDir: v.dir ?? "",
			metaPath: `${verPath}/meta.yaml`,
			sourcePath: v.sourcePath,
			samplePath: `${verPath}/sample.yaml`
		},
		children: [cssDirNode(verPath, verCss, `ver:${source}:${brand}:${cat}:${fam}:${v.dir || "default"}`, source)]
	};
}
function familyNode(brand, cat, f, source) {
	const famPath = `${brand}/${cat}/${f.code}`;
	const id = `fam:${source}:${brand}:${cat}:${f.code}`;
	return {
		id,
		label: formatNodeLabel(f.code, f.meta?.name),
		kind: "family",
		data: {
			kind: "family",
			source,
			path: famPath,
			brandCode: brand,
			cat,
			familyCode: f.code,
			metaPath: `${famPath}/meta.yaml`
		},
		children: [cssDirNode(famPath, f.css ?? [], id, source), ...(f.versions ?? []).map((v) => versionNode(brand, cat, f.code, v, source))]
	};
}
function brandNode(b, source) {
	const id = `brand:${source}:${b.code}`;
	const catNode = (cat, cssFiles, families, metaPath, catMeta) => {
		const cid = `cat:${source}:${b.code}:${cat}`;
		const label = formatNodeLabel(cat, catMeta?.name);
		return {
			id: cid,
			label,
			kind: "category",
			data: {
				kind: "category",
				source,
				path: `${b.code}/${cat}`,
				brandCode: b.code,
				cat,
				metaPath,
				label
			},
			children: [cssDirNode(`${b.code}/${cat}`, cssFiles, cid, source), ...families.map((f) => familyNode(b.code, cat, f, source))]
		};
	};
	return {
		id,
		label: formatNodeLabel(b.code, b.meta?.name),
		kind: "brand",
		data: {
			kind: "brand",
			source,
			path: b.code,
			brandCode: b.code,
			metaPath: `${b.code}/meta.yaml`
		},
		children: [
			cssDirNode(b.code, b.css ?? [], id, source),
			catNode("template", b.templateCss ?? [], b.templates ?? [], `${b.code}/template/meta.yaml`, b.templateMeta),
			catNode("fragment", b.fragmentCss ?? [], b.fragments ?? [], `${b.code}/fragment/meta.yaml`, b.fragmentMeta)
		]
	};
}
function storagePathSplit(p) {
	return p.split(/[/\\]/);
}
function useContentTree(deps = {}) {
	const sysModel = ref$7({
		topCss: [],
		brands: []
	});
	const cusModel = ref$7({
		topCss: [],
		brands: []
	});
	/** 系统自带可编辑门控（dev / 打包版 developerMode）；自定义恒可写 */
	const canEditSystem = ref$7(false);
	const loading = ref$7(false);
	const selected = ref$7(null);
	const canEdit = computed$6(() => !selected.value || selected.value.data.source === "custom" || canEditSystem.value);
	/** R24 双顶层树：自定义（source=custom，上）/ 系统自带（source=system，下），下层结构不变 */
	const tree = computed$6(() => [{
		id: "custom",
		label: "自定义",
		kind: "root",
		data: {
			kind: "root",
			source: "custom",
			path: "",
			label: "自定义"
		},
		children: [cssDirNode("", cusModel.value.topCss ?? [], "custom", "custom"), ...cusModel.value.brands.map((b) => brandNode(b, "custom"))]
	}, {
		id: "system",
		label: "系统自带",
		kind: "root",
		data: {
			kind: "root",
			source: "system",
			path: "",
			label: "系统自带"
		},
		children: [cssDirNode("", sysModel.value.topCss ?? [], "system", "system"), ...sysModel.value.brands.map((b) => brandNode(b, "system"))]
	}]);
	/** R24 收尾：默认展开到「模板 / 片段」类目层——根 → 品牌 → 类目；族 / 版本 / css 目录保持折叠 */
	const defaultExpandedKeys = computed$6(() => {
		const keys = [];
		const walk = (nodes) => {
			for (const n of nodes) if (n.kind === "root" || n.kind === "brand" || n.kind === "category") {
				keys.push(n.id);
				if (n.children) walk(n.children);
			}
		};
		walk(tree.value);
		return keys;
	});
	/** el-tree 的 default-expanded-keys 仅在首次渲染生效；tree 恒返回两个根（空骨架也会渲染），
	*  故等 content:load 数据就绪后再挂载树，否则数据到达后展开配置不会重新应用。 */
	const treeReady = ref$7(false);
	const stats = computed$6(() => {
		const brands = ((selected.value?.data.source ?? "system") === "custom" ? cusModel.value : sysModel.value).brands;
		return {
			brands: brands.length,
			fragments: brands.reduce((n, b) => n + (b.fragments?.length ?? 0), 0),
			templates: brands.reduce((n, b) => n + (b.templates?.length ?? 0), 0)
		};
	});
	/** 全部 css 目录（css 另存为目标下拉；携带 source 以便定位根） */
	const allCssDirs = computed$6(() => {
		const out = [];
		const walk = (nodes) => {
			for (const n of nodes) {
				if (n.kind === "cssDir") out.push({
					path: n.data.path,
					label: n.data.path,
					source: n.data.source
				});
				if (n.children) walk(n.children);
			}
		};
		walk(tree.value);
		return out;
	});
	async function read(file, source = "system") {
		return await api("content:readFile", {
			source,
			file
		}) ?? "";
	}
	async function existsIn(file, source = "system") {
		return await api("content:readFile", {
			source,
			file
		}) !== null;
	}
	async function write(file, content, source = "system") {
		await api("content:writeFile", {
			source,
			file,
			content
		});
	}
	function splitPath(p) {
		return storagePathSplit(p);
	}
	function basename(p) {
		return storagePathSplit(p).pop() ?? p;
	}
	function splitList(s) {
		return (s ?? "").split(/[,，、]+/).map((x) => x.trim()).filter(Boolean);
	}
	/** 版本目录名 → 版本号（vN / 纯数字；否则 1） */
	function parseVersion(dir) {
		const m = /v?(\d+)/.exec(dir);
		return m ? Number(m[1]) : 1;
	}
	/** R24：取某族当前最大版本号 +1（基于内存树，已加载） */
	function nextVersionOf(famPath, source) {
		const root = tree.value.find((r) => r.data.source === source);
		let max = 0;
		const walk = (nodes) => {
			for (const n of nodes) {
				if (n.kind === "family" && n.data.path === famPath) {
					for (const v of n.children ?? []) if (v.kind === "version") {
						const num = parseVersion(v.data.versionDir ?? "");
						if (num > max) max = num;
					}
				}
				if (n.children) walk(n.children);
			}
		};
		walk(root?.children ?? []);
		return max + 1;
	}
	/** 代码合法性（目录名）：字母数字下划线连字符 */
	function validCode(code) {
		return /^[\w-]+$/.test(code);
	}
	/**
	* 一步式「代码 + 名称」弹框：原先两次 ElMessageBox.prompt 串起来，用户点完第一次确认又弹第二次，
	* 误以为要点两次才算创建成功。现在同屏两个输入，一次确认即返回。
	*/
	const codeNameState = ref$7({
		visible: false,
		title: "",
		codeHint: "",
		code: "",
		name: "",
		codeError: "",
		nameError: ""
	});
	let codeNameResolve = null;
	function promptCodeAndName(title, codeHint, nameDefault) {
		return new Promise((resolve) => {
			codeNameResolve = resolve;
			codeNameState.value = {
				visible: true,
				title,
				codeHint,
				code: "",
				name: nameDefault ?? "",
				codeError: "",
				nameError: ""
			};
		});
	}
	function confirmCodeName() {
		const s = codeNameState.value;
		const code = s.code.trim();
		const name = s.name.trim();
		s.codeError = !code ? "代码必填" : !validCode(code) ? "代码仅限字母 / 数字 / 下划线 / 连字符" : "";
		s.nameError = !name ? "名称必填" : "";
		if (s.codeError || s.nameError) return;
		s.visible = false;
		codeNameResolve?.({
			code,
			name
		});
		codeNameResolve = null;
	}
	function cancelCodeName() {
		codeNameState.value.visible = false;
		codeNameResolve?.(null);
		codeNameResolve = null;
	}
	let treeRef = null;
	function setTreeRef(el) {
		treeRef = el;
	}
	/** 选中键 (source:path) 跨 load 保留：重命名后 id 变了也能按真实路径找回节点 */
	let lastSelectedKey = "";
	watch$4(selected, (n) => {
		lastSelectedKey = n ? `${n.data.source}:${n.data.path}` : "";
	}, { immediate: true });
	function findInTree(nodes, match) {
		for (const n of nodes) {
			if (match(n)) return n;
			const hit = n.children ? findInTree(n.children, match) : null;
			if (hit) return hit;
		}
		return null;
	}
	async function load(silent = false) {
		if (!silent) loading.value = true;
		try {
			const [sys, cus] = await Promise.all([api("content:load", { source: "system" }), api("content:load", { source: "custom" })]);
			sysModel.value = sys;
			cusModel.value = cus;
			const prevId = selected.value?.id;
			await nextTick$1();
			if (prevId ? findInTree(tree.value, (n) => n.id === prevId) : null) treeRef?.setCurrentKey(prevId);
			else if (lastSelectedKey) {
				const found = findInTree(tree.value, (n) => `${n.data.source}:${n.data.path}` === lastSelectedKey);
				if (found) {
					selected.value = found;
					treeRef?.setCurrentKey(found.id);
				}
			}
			deps.onLoaded?.();
		} catch (err) {
			ElMessage$6.error(err.message);
		} finally {
			treeReady.value = true;
			loading.value = false;
		}
	}
	async function uniqueName(dir, name) {
		const m = name.match(/^(\.*[^.]*?)(\.[^.]+)?$/);
		const stem = m?.[1] || name;
		const ext = m?.[2] ?? "";
		let cand = name;
		let i = 1;
		while (await existsIn(dir ? `${dir}/${cand}` : cand)) {
			cand = `${stem}-${i}${ext}`;
			i++;
		}
		return cand;
	}
	/** 冲突抉择：覆盖（原名）/ 自动改名保留两者（唯一名）/ 关闭 = 放弃 */
	async function resolveConflict(dir, name) {
		try {
			await ElMessageBox$2.confirm(`「${name}」已存在`, "同名冲突", {
				type: "warning",
				distinguishCancelAndClose: true,
				confirmButtonText: "覆盖",
				cancelButtonText: "自动改名保留两者",
				closeOnClickModal: false,
				closeOnPressEscape: false
			});
			return name;
		} catch (action) {
			if (action === "cancel") return uniqueName(dir, name);
			return null;
		}
	}
	async function pasteFileInto(dir, name, src, dest, srcSource) {
		let finalName = name;
		if (await existsIn(dir ? `${dir}/${name}` : name, dest)) {
			const resolved = await resolveConflict(dir, name);
			if (!resolved) return false;
			finalName = resolved;
		}
		await write(dir ? `${dir}/${finalName}` : finalName, await read(src, srcSource), dest);
		return true;
	}
	return {
		sysModel,
		cusModel,
		canEditSystem,
		canEdit,
		loading,
		selected,
		tree,
		defaultExpandedKeys,
		treeReady,
		stats,
		allCssDirs,
		setTreeRef,
		load,
		read,
		existsIn,
		write,
		splitPath,
		basename,
		splitList,
		parseVersion,
		nextVersionOf,
		validCode,
		codeNameState,
		confirmCodeName,
		cancelCodeName,
		promptCodeAndName,
		uniqueName,
		resolveConflict,
		pasteFileInto
	};
}
// tools/edm-studio/src/renderer/meta-fields.ts
var yaml$5 = await window.SSHK.loadJsYaml();
/**
* meta.yaml 的 fields 块序列化 / 替换（R15 字段设计器写回用）。
* 采用「外科手术式」文本替换：只动顶层 `fields:` 块，保留其余键与手写注释，
* 避免整文件 yaml.dump 把注释和既有结构全冲掉。
*/
/** 序列化为顶层 `fields:` 块（2 空格缩进） */
function fieldsBlock(fields) {
	if (fields.length === 0) return "fields: []";
	return `fields:\n${yaml$5.dump(fields, {
		indent: 2,
		lineWidth: -1,
		noRefs: true
	}).split("\n").filter((l) => l !== "").map((l) => `  ${l}`).join("\n")}`;
}
/**
* 外科手术式替换 meta.yaml 顶层标量字段（重命名时同步 code 用）：保留注释与其余键。
* 值统一 JSON 引号写出，避免特殊字符破坏 YAML；缺失则追加到文末。
*/
function replaceTopLevelField(raw, key, value) {
	const lines = raw.replace(/\r\n/g, "\n").split("\n");
	const idx = lines.findIndex((l) => new RegExp(`^${key}:(\\s|$)`).test(l));
	const line = `${key}: ${JSON.stringify(value)}`;
	if (idx === -1) return `${raw.replace(/\s+$/, "")}\n${line}\n`;
	lines[idx] = line;
	return `${lines.join("\n")}\n`;
}
/** 补齐 meta.yaml 缺失的 code/name（保留注释与其余键），供后端必填校验前的兜底 */
function withMetaIdentity(raw, code, name) {
	let out = raw;
	let parsed = {};
	try {
		parsed = yaml$5.load(out) ?? {};
	} catch {
		return out;
	}
	if (typeof parsed["code"] !== "string" || !parsed["code"].trim()) out = replaceTopLevelField(out, "code", code);
	if (typeof parsed["name"] !== "string" || !parsed["name"].trim()) out = replaceTopLevelField(out, "name", name);
	return out;
}
/** 在 meta.yaml 原文中替换顶层 `fields:` 块；不存在则追加到文末 */
function replaceFieldsInMeta(raw, fields) {
	const lines = raw.replace(/\r\n/g, "\n").split("\n");
	let start = -1;
	for (let i = 0; i < lines.length; i++) {
		const ln = lines[i];
		if (ln !== void 0 && /^fields:(\s.*)?$/.test(ln)) {
			start = i;
			break;
		}
	}
	const replacement = fieldsBlock(fields);
	if (start === -1) return `${raw.replace(/\s+$/, "")}\n\n${replacement}\n`;
	let end = start + 1;
	while (end < lines.length) {
		const ln = lines[end];
		if (ln === void 0 || !/^ {1,}\S/.test(ln)) break;
		end++;
	}
	lines.splice(start, end - start, replacement);
	return `${lines.join("\n")}\n`;
}
// tools/edm-studio/src/core/fragment-policy.ts
function uniq(list) {
	return [...new Set(list.filter((x) => typeof x === "string" && x.trim()))];
}
/**
* 合并族与版本 policy → 最终生效 policy（可直接喂 policyAllows / 播种进 NeDB）。
* 族白名单为空 = 本品牌全部模板可用，此时版本白名单不能反过来变成「只允许这些」的限制。
*/
function mergeFragmentPolicy(fam, ver) {
	const famW = uniq(fam?.whitelist ?? []);
	const famB = uniq(fam?.blacklist ?? []);
	const verW = uniq(ver?.whitelist ?? []);
	const verB = uniq(ver?.blacklist ?? []);
	const blacklist = uniq([...famB, ...verB]).filter((x) => verB.includes(x) || !verW.includes(x));
	return {
		whitelist: famW.length ? uniq([...famW, ...verW]) : [],
		blacklist
	};
}
/** 是否允许：黑名单优先；白名单为空 = 全允许；否则只认白名单内 ID */
function policyAllows(policy, ids) {
	if (!policy) return true;
	if ((policy.blacklist ?? []).some((x) => ids.includes(x))) return false;
	const wl = policy.whitelist ?? [];
	if (wl.length === 0) return true;
	return wl.some((x) => ids.includes(x));
}
/** 名单文本 / 旧数组兼容 → 去重字符串数组（表单值类型统一为 string[]） */
function toStringList(v) {
	if (Array.isArray(v)) return uniq(v.map((x) => String(x).trim()));
	if (typeof v !== "string" || !v.trim()) return [];
	return uniq(v.split(/[,，、]+/).map((x) => x.trim()));
}
/**
* 跨品牌硬规定（2026-11-23）：片段只能用本品牌模板。
* 从模板族/版本 ID 提取品牌 code：`tpl_sys_<brand>_…` / `tplv_sys_<brand>_…` / `cus_tpl_<brand>_…` / `cus_tplv_<brand>_…`。
* 非标准 ID 返回 null（无法判定品牌，交由调用方忽略，不误杀）。
*/
function brandCodeOfTemplateId(id) {
	const m = /^(?:tpl_sys|tplv_sys|cus_tpl|cus_tplv)_([^_]+)_/.exec(id);
	return m ? m[1] : null;
}
/** policy 中属于其它品牌的模板 ID 列表（双根同 code 属同一品牌，按 code 判定） */
function foreignPolicyIds(policy, brandCode) {
	if (!policy || !brandCode) return [];
	return [...policy.whitelist ?? [], ...policy.blacklist ?? []].filter((id) => {
		const b = brandCodeOfTemplateId(id);
		return b !== null && b !== brandCode;
	});
}
// tools/edm-studio/src/renderer/composables/useNodeDetail.ts
init_tool_api();
var { computed: computed$5, ref: ref$6 } = window.SSHK;
var { ElMessage: ElMessage$5 } = window.SSHK.ep;
var yaml$4 = await window.SSHK.loadJsYaml();
var { formatCss: formatCss$1, formatNjk } = await window.SSHK.loadCodeEditorFormat();
/** 节点真实目录名：类型取 cat，版本取版本目录（折叠版 = default），其余取路径末段 */
function dirNameOf(node) {
	if (node.kind === "category") return node.data.cat ?? "";
	if (node.kind === "version") return node.data.versionDir || "default";
	return (node.data.path || "").split(/[/\\]/).pop() ?? "";
}
/**
* 版本号只读派生（用户 2026-11-23 拍板）：恒取版本目录名 vN（default=1），
* 手改 meta.yaml 的 version 会与目录名漂移、邮件编辑器误判最新版本，故表单不再手填。
* 与 edm-manifest.versionOfDir / edm-seed.versionNumberOf 同口径。
*/
function versionOfDirName(dir) {
	const m = /v(\d+)/i.exec(dir);
	return m ? Number(m[1]) : 1;
}
/** 仅供必填校验使用：非法 YAML 当作空对象，由后续正规 parse 抛出可读错误 */
function safeParseYaml(text) {
	try {
		return yaml$4.load(text) ?? {};
	} catch {
		return {};
	}
}
function useNodeDetail(deps) {
	const metaRaw = ref$6(null);
	const metaMode = ref$6("form");
	const metaText = ref$6("");
	const sourceText = ref$6("");
	const sampleText = ref$6("");
	const styleText = ref$6("");
	const previewHtml = ref$6("");
	const previewing = ref$6(false);
	const sampleMode = ref$6("form");
	const sampleSchema = ref$6([]);
	const sampleObj = ref$6({});
	const form = ref$6({
		name: "",
		code: "",
		description: "",
		favicon: "",
		tags: [],
		version: 1,
		changelog: "",
		policyB: [],
		policyW: [],
		aiHintText: ""
	});
	const showForm = computed$5(() => {
		const k = deps.selected.value?.kind;
		const isFragment = deps.selected.value?.data.cat === "fragment";
		return {
			catBase: k === "category",
			brandBase: k === "brand" || k === "family",
			base: k === "brand" || k === "category" || k === "family" || k === "version",
			codeReadonly: isCodeReadonly(META_CODE_MODE),
			favicon: k === "brand" || (k === "category" || k === "family" || k === "version") && !isFragment,
			tags: k === "brand" || k === "category" || k === "family",
			policy: (k === "family" || k === "version") && isFragment,
			version: k === "version",
			aiHint: k === "family" && isFragment
		};
	});
	/** aiHint 必须是映射对象或空；数组/标量/语法错都拦（前端层，失败不发 IPC） */
	const aiHintError = computed$5(() => {
		const text = form.value.aiHintText.trim();
		if (!text) return "";
		try {
			const parsed = yaml$4.load(text);
			if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return "aiHint 必须是一段 YAML 映射（name/anchors/excelLabel/avoid/splitRules）";
			return "";
		} catch (err) {
			return `aiHint 不是合法 YAML：${err.message}`;
		}
	});
	const faviconHint = computed$5(() => {
		const k = deps.selected.value?.kind;
		if (k === "brand") return "品牌图标；无上级可继承";
		if (k === "category") return "留空回退所属品牌 favicon";
		if (k === "family") return "留空回退所属类型 favicon（再回退品牌）";
		if (k === "version") return "留空回退所属族 favicon（再回退类型 / 品牌）";
		return "";
	});
	async function renderPreview(node) {
		if (node.kind !== "version") return;
		previewing.value = true;
		try {
			const res = await api("content:render", {
				source: node.data.source,
				selector: {
					brandCode: node.data.brandCode,
					kind: node.data.cat,
					familyCode: node.data.familyCode,
					versionDir: node.data.versionDir
				}
			});
			previewHtml.value = res.html;
		} catch (err) {
			previewHtml.value = "";
			ElMessage$5.warning(`预览渲染失败：${err.message}`);
		} finally {
			previewing.value = false;
		}
	}
	/**
	* 保存后刷新预览：由壳按组合预览态决定单渲还是组合渲染。
	* 直接单渲会把共享 previewHtml 冲成「本版本单渲」，表现为配好的片段布局失效；
	* 组合态下由壳调 renderComposePreview，placements 内存态保持不动。
	*/
	async function refreshPreviewAfterSave(node) {
		if (deps.afterSavePreview) await deps.afterSavePreview(node);
		else await renderPreview(node);
	}
	function fillForm(raw, node) {
		const policy = raw.policy ?? {};
		form.value = {
			name: String(raw.name ?? ""),
			code: String(raw.code ?? ""),
			description: String(raw.description ?? ""),
			favicon: String(raw.favicon ?? ""),
			tags: toStringList(raw.tags),
			version: node && node.kind === "version" ? versionOfDirName(dirNameOf(node)) : Number(raw.version ?? 1),
			changelog: String(raw.changelog ?? ""),
			policyB: toStringList(policy.blacklist),
			policyW: toStringList(policy.whitelist),
			aiHintText: raw["aiHint"] ? yaml$4.dump(raw["aiHint"], { lineWidth: -1 }).trim() : ""
		};
	}
	async function loadNode(node) {
		metaMode.value = "form";
		metaRaw.value = null;
		metaText.value = "";
		sourceText.value = "";
		sampleText.value = "";
		styleText.value = "";
		previewHtml.value = "";
		if (node.data.metaPath) {
			metaText.value = await deps.read(node.data.metaPath, node.data.source);
			try {
				metaRaw.value = parseYamlObject(metaText.value);
				fillForm(metaRaw.value, node);
				form.value.code = resolveMetaCode(dirNameOf(node), metaRaw.value?.code);
			} catch {
				metaRaw.value = null;
				metaMode.value = "data";
			}
		}
		if (node.kind === "version") {
			sourceText.value = await deps.read(node.data.sourcePath ?? "", node.data.source);
			sampleText.value = await deps.read(node.data.samplePath ?? "", node.data.source);
			styleText.value = await deps.read(`${node.data.path}/style.css`, node.data.source);
			let parsedSample = {};
			try {
				parsedSample = parseYamlObject(sampleText.value);
			} catch {
				parsedSample = {};
			}
			const famPath = node.data.path.split("/").slice(0, 3).join("/");
			const fields = normalizeFields$1(metaRaw.value?.["fields"] ?? await readFamilyFields(famPath, node.data.source));
			sampleSchema.value = fields;
			sampleObj.value = applyDefaults$1(fields, parsedSample);
			sampleMode.value = fields.length ? "form" : "data";
		}
	}
	/** 族级 meta.yaml 的 fields 段（版本未声明时兜底） */
	async function readFamilyFields(famPath, source) {
		const txt = await deps.read(`${famPath}/meta.yaml`, source);
		try {
			return (yaml$4.load(txt) ?? {})["fields"];
		} catch {
			return;
		}
	}
	/** 示例数据 表单↔数据 切换（R15） */
	function switchSampleMode(mode) {
		if (mode === sampleMode.value) return;
		if (mode === "design") {
			sampleMode.value = "design";
			return;
		}
		if (mode === "data") sampleText.value = yaml$4.dump(sampleObj.value ?? {}, { lineWidth: -1 });
		else {
			let parsed;
			try {
				parsed = parseYamlObject(sampleText.value);
			} catch (err) {
				ElMessage$5.error(`示例数据不是合法 YAML：${err.message}`);
				sampleMode.value = "data";
				return;
			}
			sampleObj.value = applyDefaults$1(sampleSchema.value, parsed);
		}
		sampleMode.value = mode;
	}
	function syncFormToRaw() {
		const patch = {};
		const s = showForm.value;
		const node = deps.selected.value;
		const foldedVersion = node?.kind === "version" && !node.data.versionDir;
		if (s.base) {
			if (!foldedVersion && node) {
				patch.name = form.value.name.trim();
				patch.code = resolveMetaCode(dirNameOf(node), form.value.code);
			}
			if (s.favicon) patch.favicon = form.value.favicon.trim() || void 0;
			patch.description = form.value.description.trim() || void 0;
		}
		if (s.tags) patch.tags = form.value.tags.filter((t) => t.trim());
		if (s.policy) patch.policy = {
			blacklist: [...form.value.policyB],
			whitelist: [...form.value.policyW]
		};
		if (s.version) {
			patch.version = node ? versionOfDirName(dirNameOf(node)) : form.value.version;
			patch.changelog = form.value.changelog.trim() || void 0;
		}
		if (s.aiHint) {
			const text = form.value.aiHintText.trim();
			if (!text) patch.aiHint = void 0;
			else if (!aiHintError.value) patch.aiHint = yaml$4.load(text);
		}
		return {
			...metaRaw.value ?? {},
			...patch
		};
	}
	function switchMetaMode(mode) {
		if (mode === metaMode.value) return;
		if (mode === "data") metaText.value = yaml$4.dump(syncFormToRaw(), { lineWidth: -1 });
		else {
			let parsed;
			try {
				parsed = parseYamlObject(metaText.value);
			} catch (err) {
				ElMessage$5.error(`元数据不是合法 YAML：${err.message}`);
				metaMode.value = "data";
				return;
			}
			metaRaw.value = parsed;
			fillForm(parsed, deps.selected.value);
		}
		metaMode.value = mode;
	}
	async function saveMeta() {
		const node = deps.selected.value;
		if (!node?.data.metaPath) return;
		if (showForm.value.aiHint && metaMode.value === "form" && aiHintError.value) {
			ElMessage$5.error(`AI 识别提示未通过：${aiHintError.value}`);
			return;
		}
		if (!(node.kind === "version" && !node.data.versionDir)) {
			const errors = metaMode.value === "form" ? validateMetaIdentity({
				code: form.value.code,
				name: form.value.name
			}) : validateMetaIdentity(safeParseYaml(metaText.value));
			if (errors.length) {
				ElMessage$5.error(`元数据校验未通过：${errors.join("、")}`);
				return;
			}
		}
		let out = "";
		try {
			if (metaMode.value === "form") out = yaml$4.dump(syncFormToRaw(), { lineWidth: -1 });
			else {
				parseYamlObject(metaText.value);
				out = metaText.value;
			}
		} catch (err) {
			ElMessage$5.error(`元数据不是合法 YAML：${err.message}`);
			return;
		}
		if (showForm.value.policy) {
			const rawOut = parseYamlObject(out);
			const foreign = foreignPolicyIds({
				whitelist: toStringList(rawOut.policy?.whitelist),
				blacklist: toStringList(rawOut.policy?.blacklist)
			}, node.data.brandCode ?? "");
			if (foreign.length) {
				ElMessage$5.error(`黑白名单含跨品牌模板（${foreign.join("、")}），片段只能使用本品牌模板`);
				return;
			}
		}
		try {
			await deps.write(node.data.metaPath, out, node.data.source);
			if (node.kind !== "root") await deps.load(true);
			await deps.onAfterSave?.("meta");
			ElMessage$5.success("元数据已保存");
			if (node.kind === "version") await refreshPreviewAfterSave(node);
		} catch (err) {
			ElMessage$5.error(`保存失败：${err.message}`);
		}
	}
	async function formatSource() {
		const next = await formatNjk(sourceText.value);
		if (next === sourceText.value) {
			ElMessage$5.info("源码格式无需调整");
			return;
		}
		sourceText.value = next;
		ElMessage$5.success("源码已格式化，点「保存」写盘");
	}
	async function saveSource() {
		const node = deps.selected.value;
		if (!node?.data.sourcePath) return;
		try {
			await deps.write(node.data.sourcePath, sourceText.value, node.data.source);
			await deps.onAfterSave?.("source");
			ElMessage$5.success("源码已保存");
			await refreshPreviewAfterSave(node);
		} catch (err) {
			ElMessage$5.error(`保存失败：${err.message}`);
		}
	}
	async function formatStyle() {
		const next = await formatCss$1(styleText.value);
		if (next === styleText.value) {
			ElMessage$5.info("样式格式无需调整");
			return;
		}
		styleText.value = next;
		ElMessage$5.success("样式已格式化，点「保存」写盘");
	}
	/** 版本级内联样式：<verDir>/style.css，渲染时最后注入（优先级最高） */
	async function saveStyle() {
		const node = deps.selected.value;
		if (!node || node.kind !== "version") return;
		try {
			await deps.write(`${node.data.path}/style.css`, styleText.value, node.data.source);
			ElMessage$5.success("样式已保存");
			await refreshPreviewAfterSave(node);
		} catch (err) {
			ElMessage$5.error(`保存失败：${err.message}`);
		}
	}
	async function saveSample() {
		const node = deps.selected.value;
		if (!node?.data.samplePath) return;
		if (sampleMode.value === "form") {
			const errors = validateModel$1(sampleSchema.value, sampleObj.value);
			if (Object.keys(errors).length > 0) {
				ElMessage$5.error(`示例数据校验未通过（${Object.keys(errors).length} 处），请检查标红项`);
				return;
			}
			sampleText.value = yaml$4.dump(sampleObj.value, { lineWidth: -1 });
		} else try {
			parseYamlObject(sampleText.value);
		} catch (err) {
			ElMessage$5.error(`示例数据不是合法 YAML：${err.message}`);
			return;
		}
		try {
			const uploaded = await uploadInlineImages(sampleText.value, deps.toolId.value);
			if (uploaded !== sampleText.value) {
				sampleText.value = uploaded;
				if (sampleMode.value === "form") sampleObj.value = parseYamlObject(uploaded);
			}
			await deps.write(node.data.samplePath, sampleText.value, node.data.source);
			ElMessage$5.success("示例数据已保存");
			await refreshPreviewAfterSave(node);
		} catch (err) {
			ElMessage$5.error(`保存失败：${err.message}`);
		}
	}
	/** 字段设计器写回：把 fields 外科手术式替换进 meta.yaml（保留其余键与注释） */
	async function saveFields() {
		const node = deps.selected.value;
		if (!node?.data.metaPath) return;
		const fields = normalizeFields$1(sampleSchema.value);
		if (fields.length !== sampleSchema.value.length) {
			ElMessage$5.warning(`已忽略 ${sampleSchema.value.length - fields.length} 个非法字段（缺 key 或未知类型）`);
			sampleSchema.value = fields;
		}
		const errors = validateSchema(fields);
		const first = Object.entries(errors)[0];
		if (first) {
			const idx = Number(first[0].split(".")[0]);
			ElMessage$5.error(`第 ${idx + 1} 个字段定义有误：${first[1]}，请修正后再保存`);
			return;
		}
		try {
			const raw = metaText.value || await deps.read(node.data.metaPath, node.data.source);
			const updated = node.kind === "version" && !node.data.versionDir ? replaceFieldsInMeta(raw, fields) : withMetaIdentity(replaceFieldsInMeta(raw, fields), dirNameOf(node), form.value.name || dirNameOf(node));
			await deps.write(node.data.metaPath, updated, node.data.source);
			metaText.value = updated;
			metaRaw.value = yaml$4.load(updated) ?? {};
			ElMessage$5.success("字段定义已保存（meta.yaml fields:）");
			await refreshPreviewAfterSave(node);
		} catch (err) {
			ElMessage$5.error(`保存失败：${err.message}`);
		}
	}
	return {
		metaRaw,
		metaMode,
		metaText,
		sourceText,
		sampleText,
		styleText,
		previewHtml,
		previewing,
		sampleMode,
		sampleSchema,
		sampleObj,
		form,
		showForm,
		faviconHint,
		aiHintError,
		dirNameOf,
		loadNode,
		renderPreview,
		switchSampleMode,
		switchMetaMode,
		saveMeta,
		formatSource,
		saveSource,
		formatStyle,
		saveStyle,
		saveSample,
		saveFields
	};
}
// tools/edm-studio/src/renderer/composables/useComposePreview.ts
init_tool_api();
var { computed: computed$4, ref: ref$5, watch: watch$3 } = window.SSHK;
var { ElMessage: ElMessage$4 } = window.SSHK.ep;
var yaml$3 = await window.SSHK.loadJsYaml();
/** 模板族/版本播种 ID：统一品牌身份后双根同 code 属同品牌，policy 可配任一根 ID */
function templateIds(brand, fam, dir) {
	const d = dir || "default";
	return [
		`tpl_sys_${brand}_${fam}`,
		`tplv_sys_${brand}_${fam}_${d}`,
		`cus_tpl_${brand}_${fam}`,
		`cus_tplv_${brand}_${fam}_${d}`
	];
}
function useComposePreview(deps) {
	const composeTemplate = ref$5("");
	const composeSlots = ref$5([]);
	const composePlacements = ref$5([]);
	const familyMetaCache = ref$5({});
	/** 版本级 policy 缓存：key = <族路径>/<版本目录>，与族 policy 叠加后参与过滤 */
	const versionPolicyCache = ref$5({});
	/** 模板 njk 源码里的 slot_* 缓存：key = <source>:<sourcePath>，源码保存后由 prefetch 刷新 */
	const templateSourceSlotCache = ref$5({});
	const composeOpen = ref$5(false);
	const composeHostLabel = computed$4(() => {
		const node = deps.selected.value;
		if (!node) return "";
		if (node.data.cat !== "fragment") return node.label;
		return hostTemplateOptions.value.find((t) => t.id === composeTemplate.value)?.label ?? "未选（单渲本片段）";
	});
	/** 预读全部族 meta（policy / slots / fields），组合预览选项构造用（后台不阻塞 load） */
	async function prefetchFamilyMetas() {
		const out = {};
		const vpol = {};
		const tslots = {};
		const walk = async (nodes) => {
			for (const n of nodes) {
				if (n.kind === "family" && n.data.metaPath) try {
					out[n.data.path] = yaml$3.load(await deps.read(n.data.metaPath, n.data.source)) ?? {};
					for (const ver of n.children ?? []) {
						if (ver.kind !== "version" || !ver.data.sourcePath) continue;
						if (n.data.cat === "fragment" && ver.data.metaPath) try {
							const vm = yaml$3.load(await deps.read(ver.data.metaPath, ver.data.source)) ?? {};
							vpol[`${n.data.path}/${ver.data.versionDir || "default"}`] = vm.policy ?? {};
						} catch {}
						if (n.data.cat === "template") try {
							tslots[slotCacheKey(ver)] = await api("content:templateSlots", {
								file: ver.data.sourcePath,
								source: ver.data.source
							});
						} catch {}
					}
				} catch {}
				if (n.children) await walk(n.children);
			}
		};
		await walk(deps.tree.value);
		familyMetaCache.value = out;
		versionPolicyCache.value = vpol;
		templateSourceSlotCache.value = tslots;
	}
	/** R24：按 source 定位品牌节点（双顶层树，根不再恒为 tree.value[0]） */
	function brandNodeOf(brandCode, source) {
		return deps.tree.value.find((r) => r.data.source === source)?.children?.find((n) => n.kind === "brand" && n.data.brandCode === brandCode);
	}
	function versionSelector(node) {
		return {
			brandCode: node.data.brandCode ?? "",
			kind: node.data.cat ?? "",
			familyCode: node.data.familyCode ?? "",
			versionDir: node.data.versionDir ?? ""
		};
	}
	/** 双根同路径需带 source 区分缓存键 */
	const slotCacheKey = (node) => `${node.data.source}:${node.data.sourcePath ?? node.data.path}`;
	/** #213：插槽唯一真相源 = njk 源码（按出现顺序），meta 声明与 type 已取消 */
	function slotDefsOf(versionNode) {
		return (versionNode ? templateSourceSlotCache.value[slotCacheKey(versionNode)] ?? [] : []).map((key) => ({
			key,
			label: key
		}));
	}
	/** 片段预览：宿主模板选项（本品牌模板族×版本，按当前片段黑白名单过滤） */
	const hostTemplateOptions = computed$4(() => {
		const node = deps.selected.value;
		if (node?.kind !== "version" || node.data.cat !== "fragment") return [];
		const brand = node.data.brandCode ?? "";
		const policy = mergeFragmentPolicy(familyMetaCache.value[`${brand}/fragment/${node.data.familyCode}`]?.policy, deps.metaRaw.value?.policy);
		const out = [];
		const tplCat = brandNodeOf(brand, node.data.source)?.children?.find((n) => n.kind === "category" && n.data.cat === "template");
		for (const fam of tplCat?.children?.filter((n) => n.kind === "family") ?? []) {
			const famCode = fam.data.familyCode ?? "";
			for (const ver of fam.children?.filter((n) => n.kind === "version") ?? []) {
				const dir = ver.data.versionDir ?? "";
				if (!policyAllows(policy, templateIds(brand, famCode, dir))) continue;
				out.push({
					id: JSON.stringify({
						brandCode: brand,
						kind: "template",
						familyCode: famCode,
						versionDir: dir
					}),
					label: `${fam.label} / ${ver.label}`,
					slots: slotDefsOf(ver)
				});
			}
		}
		return out;
	});
	/**
	* 组合编辑器的片段选项（用户 2026-11-26：片段配置预览要能选其他片段看出效果）：
	* - 片段预览：本品牌全部片段版本（自身置顶；片段间组合不受模板 policy 约束——宿主模板另选，布局是内存态）
	* - 模板预览：本品牌片段版本，按当前模板族/版本 ID 做 policy 过滤（黑白名单）
	*/
	const composeFragmentOptions = computed$4(() => {
		const node = deps.selected.value;
		if (node?.kind !== "version") return [];
		const brand = node.data.brandCode ?? "";
		const selfId = node.data.cat === "fragment" ? JSON.stringify(versionSelector(node)) : "";
		const fragCat = brandNodeOf(brand, node.data.source)?.children?.find((n) => n.kind === "category" && n.data.cat === "fragment");
		const self = selfId ? [{
			id: selfId,
			label: node.label
		}] : [];
		const out = [];
		for (const fam of fragCat?.children?.filter((n) => n.kind === "family") ?? []) {
			const famPolicy = familyMetaCache.value[fam.data.path]?.policy;
			for (const ver of fam.children?.filter((n) => n.kind === "version") ?? []) {
				const dir = ver.data.versionDir || "default";
				const id = JSON.stringify(versionSelector(ver));
				if (id === selfId) continue;
				if (node.data.cat === "template") {
					if (!policyAllows(mergeFragmentPolicy(famPolicy, versionPolicyCache.value[`${fam.data.path}/${dir}`]), templateIds(brand, node.data.familyCode ?? "", node.data.versionDir ?? ""))) continue;
				}
				out.push({
					id,
					label: `${fam.label} / ${ver.label}`
				});
			}
		}
		return [...self, ...out];
	});
	/** 区块清单：片段预览=宿主模板 slots（选定后填充）；模板预览=本族 slots */
	const composeSlotDefs = computed$4(() => {
		if (composeSlots.value.length) return composeSlots.value;
		const node = deps.selected.value;
		if (node?.kind === "version" && node.data.cat === "template") return slotDefsOf(node);
		return [];
	});
	/** 宿主模板源码保存后 hostTemplateOptions 的 slots 变了，已选模板的落点下拉同步刷新（不清空选择） */
	watch$3(hostTemplateOptions, (options) => {
		if (!composeTemplate.value) return;
		composeSlots.value = options.find((t) => t.id === composeTemplate.value)?.slots ?? [];
	});
	/** R19 组合预览初始化（原 onNode version 分支尾段）：片段=预置自身 placement（待选宿主模板）；模板=空布局 */
	function resetForNode(node) {
		composeSlots.value = [];
		composeTemplate.value = "";
		composePlacements.value = node.data.cat === "fragment" ? [{
			uid: `p_${Date.now()}_0`,
			fragmentId: JSON.stringify(versionSelector(node)),
			label: node.label,
			slot: "",
			order: 0
		}] : [];
	}
	function onHostTemplateChange(id) {
		composeSlots.value = hostTemplateOptions.value.find((t) => t.id === id)?.slots ?? [];
		const first = composeSlots.value[0]?.key ?? "";
		composePlacements.value = composePlacements.value.map((p, i) => ({
			...p,
			slot: composeSlots.value.some((s) => s.key === p.slot) ? p.slot : first,
			order: i
		}));
		renderComposePreview();
	}
	async function renderComposePreview() {
		const node = deps.selected.value;
		if (node?.kind !== "version") return;
		deps.previewing.value = true;
		try {
			const templateSel = node.data.cat === "fragment" ? JSON.parse(composeTemplate.value || "null") : versionSelector(node);
			if (!templateSel?.familyCode) {
				ElMessage$4.warning("请先选择宿主模板");
				return;
			}
			const placements = composePlacements.value.map((p) => ({
				selector: JSON.parse(p.fragmentId),
				slot: p.slot,
				order: p.order,
				data: p.data
			}));
			const res = await api("content:render", {
				source: deps.selected.value?.data.source ?? "system",
				selector: templateSel,
				placements
			});
			deps.previewHtml.value = res.html;
		} catch (err) {
			ElMessage$4.warning(`组合预览失败：${err.message}`);
		} finally {
			deps.previewing.value = false;
		}
	}
	/** 完成布局配置：关弹框并刷新组合预览 */
	function closeComposeDialog() {
		composeOpen.value = false;
		renderComposePreview();
	}
	const placementData = ref$5({
		open: false,
		uid: "",
		fields: [],
		data: {}
	});
	async function openPlacementData(item) {
		let fields = [];
		try {
			const sel = JSON.parse(item.fragmentId);
			const famPath = `${sel.brandCode}/${sel.kind}/${sel.familyCode}`;
			const verPath = sel.versionDir ? `${famPath}/${sel.versionDir}` : famPath;
			fields = normalizeFields$1((yaml$3.load(await deps.read(`${verPath}/meta.yaml`, deps.selected.value?.data.source ?? "system")) ?? {})["fields"] ?? familyMetaCache.value[famPath]?.fields ?? []);
		} catch {}
		placementData.value = {
			open: true,
			uid: item.uid,
			fields,
			data: { ...item.data ?? {} }
		};
	}
	function savePlacementData(data) {
		const st = placementData.value;
		composePlacements.value = composePlacements.value.map((p) => p.uid === st.uid ? {
			...p,
			data
		} : p);
		st.open = false;
		renderComposePreview();
	}
	return {
		composeTemplate,
		composeSlots,
		composePlacements,
		composeOpen,
		composeHostLabel,
		hostTemplateOptions,
		composeFragmentOptions,
		composeSlotDefs,
		resetForNode,
		onHostTemplateChange,
		renderComposePreview,
		closeComposeDialog,
		placementData,
		openPlacementData,
		savePlacementData,
		prefetchFamilyMetas
	};
}
// tools/edm-studio/src/renderer/composables/useCssTabs.ts
var { computed: computed$3, ref: ref$4 } = window.SSHK;
var { ElMessage: ElMessage$3, ElMessageBox: ElMessageBox$1 } = window.SSHK.ep;
var { formatCss } = await window.SSHK.loadCodeEditorFormat();
function useCssTabs(deps) {
	const cssTabs = ref$4([]);
	const activeCss = ref$4("");
	const activeTab = computed$3(() => cssTabs.value.find((t) => t.id === activeCss.value) ?? null);
	function tabId(source, file) {
		return `${source}:${file}`;
	}
	async function openCssTab(file, source = "system") {
		const id = tabId(source, file);
		if (!cssTabs.value.some((t) => t.id === id)) cssTabs.value.push({
			id,
			file,
			source,
			content: await deps.read(file, source),
			dirty: false
		});
		activeCss.value = id;
	}
	function dropTabsUnder(pathPrefix) {
		cssTabs.value = cssTabs.value.filter((t) => !t.file.startsWith(`${pathPrefix}/`));
		if (!cssTabs.value.some((t) => t.id === activeCss.value)) activeCss.value = cssTabs.value[0]?.id ?? "";
	}
	function renameTabsUnder(oldPath, newPath) {
		for (const tab of cssTabs.value) if (tab.file === oldPath || tab.file.startsWith(`${oldPath}/`)) {
			tab.file = `${newPath}${tab.file.slice(oldPath.length)}`;
			tab.id = tabId(tab.source, tab.file);
		}
		const active = cssTabs.value.find((t) => t.file.startsWith(newPath));
		if (active) activeCss.value = active.id;
	}
	function onCssEdit(id, v) {
		const tab = cssTabs.value.find((t) => t.id === id);
		if (tab) {
			tab.content = v;
			tab.dirty = true;
		}
	}
	async function formatCssTab(tab) {
		const next = await formatCss(tab.content);
		if (next === tab.content) {
			ElMessage$3.info("样式格式无需调整");
			return;
		}
		tab.content = next;
		tab.dirty = true;
		ElMessage$3.success("样式已格式化，点「保存」写盘");
	}
	async function saveCss(tab) {
		try {
			await deps.write(tab.file, tab.content, tab.source);
			tab.dirty = false;
			ElMessage$3.success("样式已保存");
			if (deps.selected.value?.kind === "version") await deps.renderPreview(deps.selected.value);
		} catch (err) {
			ElMessage$3.error(`保存失败：${err.message}`);
		}
	}
	async function saveAllCss() {
		for (const t of cssTabs.value.filter((x) => x.dirty)) await saveCss(t);
	}
	async function closeCssTab(id) {
		const tab = cssTabs.value.find((t) => t.id === id);
		if (tab?.dirty) try {
			await ElMessageBox$1.confirm(`「${basename(tab.file)}」有未保存修改，关闭将丢弃`, "提示", {
				type: "warning",
				confirmButtonText: "丢弃并关闭",
				cancelButtonText: "取消",
				closeOnClickModal: false,
				closeOnPressEscape: false
			});
		} catch {
			return;
		}
		cssTabs.value = cssTabs.value.filter((t) => t.id !== id);
		if (activeCss.value === id) activeCss.value = cssTabs.value[0]?.id ?? "";
	}
	return {
		cssTabs,
		activeCss,
		activeTab,
		openCssTab,
		dropTabsUnder,
		renameTabsUnder,
		onCssEdit,
		formatCssTab,
		saveCss,
		saveAllCss,
		closeCssTab
	};
}
/** 路径末段（本地 helper：与 useContentTree.basename 同实现） */
function basename(p) {
	return p.split(/[/\\]/).pop() ?? p;
}
// tools/edm-studio/src/renderer/composables/useDetailTab.ts
var { ref: ref$3, watch: watch$2 } = window.SSHK;
/**
* 详情 tab 选中态（2026-11-24）：示例/预览/源码/样式是版本专属 pane（v-if）。
* el-tabs 只在 modelValue 变化时更新 currentName，活动 pane 被 v-if 移除后不会自行回落——
* 版本节点停在「源码」再切品牌/类目/族，currentName 悬空，仅剩的元数据 pane 也不显示（内容区整块塌陷）。
* 故选中态由本域显式持有：离开版本节点一律回落元数据（meta）；版本之间切换保持当前 tab。
* 页面须把它 v-model 到 el-tabs，且各 el-tab-pane 显式写 name。
*/
function useDetailTab(selected) {
	const tab = ref$3("meta");
	watch$2(() => selected.value?.kind, (kind) => {
		if (kind !== "version") tab.value = "meta";
	});
	return tab;
}
// tools/edm-studio/src/renderer/composables/context-menu-items.ts
/**
* 右键菜单项构造（纯函数，便于回归）。
* editable=false（只读系统节点）：只保留不写源根的「复制 / 另存为」——
* 用户可以把只读系统 css 另存到可写目标根，旧实现整节点禁用右键，拦住了这个合法场景。
* editable=true：功能与顺序不变（复制 → 粘贴 → 删除 → 重命名 → 另存为 → 新建）。
*/
function contextMenuItems(node, editable) {
	const k = node.kind;
	const items = [];
	if (k === "cssDir" || k === "cssFile") items.push({
		key: "copy",
		label: "复制"
	});
	if (editable) {
		if (k === "cssDir") items.push({
			key: "paste",
			label: "粘贴"
		});
		if (k !== "root") items.push({
			key: "remove",
			label: "删除",
			danger: true
		});
		if (k !== "root" && k !== "category" && k !== "cssDir") items.push({
			key: "rename",
			label: "重命名"
		});
	}
	if (isSaveAsKind(k)) items.push({
		key: "saveAs",
		label: "另存为"
	});
	if (k === "version") items.push({
		key: "genSampleShot",
		label: "生成示例截图"
	});
	if (!editable) return items;
	if (k === "root") items.push({
		key: "newBrand",
		label: "新建品牌"
	});
	if (k === "brand") {
		items.push({
			key: "newBrand",
			label: "新建品牌（同级）"
		});
		items.push({
			key: "newFragmentFamily",
			label: "新建片段族"
		});
		items.push({
			key: "newTemplateFamily",
			label: "新建模板族"
		});
	}
	if (k === "category") items.push(node.data.cat === "fragment" ? {
		key: "newFragmentFamily",
		label: "新建片段族"
	} : {
		key: "newTemplateFamily",
		label: "新建模板族"
	});
	if (k === "family") {
		items.push({
			key: "newVersion",
			label: "新建版本"
		});
		items.push(node.data.cat === "fragment" ? {
			key: "newFragmentFamily",
			label: "新建片段族（同级）"
		} : {
			key: "newTemplateFamily",
			label: "新建模板族（同级）"
		});
	}
	if (k === "version") items.push({
		key: "newVersion",
		label: "新建版本（同级）"
	});
	if (k === "cssDir") items.push({
		key: "newFile",
		label: "新建样式"
	});
	return items;
}
function isSaveAsKind(k) {
	return k === "brand" || k === "family" || k === "version" || k === "cssDir" || k === "cssFile";
}
// tools/edm-studio/src/renderer/composables/useContextMenu.ts
init_tool_api();
var { computed: computed$2, nextTick, ref: ref$2 } = window.SSHK;
var { ElMessage: ElMessage$2, ElMessageBox } = window.SSHK.ep;
var { clampFloatingPosition } = window.SSHK.shared;
var yaml$2 = await window.SSHK.loadJsYaml();
/** 版本目录名 → 版本号（vN / 纯数字；否则 1；与树域同实现） */
function parseVersion(dir) {
	const m = /v?(\d+)/.exec(dir);
	return m ? Number(m[1]) : 1;
}
function useContextMenu(deps) {
	const menu = ref$2(null);
	const clipboard = ref$2(null);
	/**
	* R24 右键菜单——统一顺序：复制 → 粘贴 → 删除 → 重命名 → 另存为 → 新建。
	* 规则抽到 context-menu-items.ts（纯函数）：只读系统节点保留复制/另存为，可把只读源另存到可写目标。
	*/
	const menuItems = computed$2(() => menu.value ? contextMenuItems(menu.value.node, nodeCanEdit(menu.value.node)) : []);
	/** R24：节点可编辑 ⟺ source==='custom'（恒可写）或系统门控通过 */
	function nodeCanEdit(node) {
		return node.data.source === "custom" || deps.canEditSystem.value;
	}
	/** 快速连续右键时，只有最后一次打开才允许定位（旧 nextTick 不覆盖新坐标） */
	let menuSeq = 0;
	function onContextMenu(event, node) {
		event.preventDefault();
		const x = event.clientX;
		const y = event.clientY;
		const seq = ++menuSeq;
		menu.value = {
			x,
			y,
			node
		};
		if (menuItems.value.length === 0) {
			menu.value = null;
			return;
		}
		nextTick(() => {
			if (seq !== menuSeq || !menu.value) return;
			const el = document.querySelector(".ctx-menu");
			if (!el) return;
			const pos = clampFloatingPosition(x, y, {
				width: el.offsetWidth,
				height: el.offsetHeight
			}, {
				width: window.innerWidth,
				height: window.innerHeight
			});
			menu.value = {
				x: pos.x,
				y: pos.y,
				node
			};
		});
	}
	function closeMenu() {
		menu.value = null;
	}
	function onDocMouseDown(e) {
		if (!menu.value) return;
		const el = document.querySelector(".ctx-menu");
		if (el && !el.contains(e.target)) closeMenu();
	}
	async function onMenu(key) {
		const node = menu.value?.node;
		closeMenu();
		if (!node) return;
		if (!nodeCanEdit(node) && key !== "copy" && key !== "saveAs" && key !== "genSampleShot") {
			ElMessage$2.error("系统内容只读：请开启开发者模式，或另存为到可写目标");
			return;
		}
		try {
			if (key === "genSampleShot") {
				const d = node.data;
				if (!d.brandCode || !d.cat || !d.familyCode) return;
				const loading = ElMessage$2({
					message: `正在生成示例截图：${node.label}…`,
					type: "info",
					duration: 0
				});
				try {
					const r = await api("content:genSampleShot", {
						source: d.source,
						selector: {
							brandCode: d.brandCode,
							kind: d.cat,
							familyCode: d.familyCode,
							versionDir: d.versionDir ?? ""
						}
					});
					loading.close();
					ElMessage$2.success(`示例截图已生成（${Math.max(1, Math.round(r.bytes / 1024))} KB${r.inUserData ? "，存 userData 镜像" : ""}）`);
				} catch (err) {
					loading.close();
					throw err;
				}
				return;
			}
			if (key === "copy") {
				clipboard.value = node.kind === "cssDir" ? {
					type: "cssDir",
					dirPath: node.data.path,
					files: node.data.cssFiles ?? [],
					source: node.data.source
				} : {
					type: "cssFile",
					file: node.data.path,
					source: node.data.source
				};
				ElMessage$2.success("已复制");
				return;
			}
			if (key === "paste") {
				if (!clipboard.value) {
					ElMessage$2.warning("剪贴板为空，请先复制 css 目录或文件");
					return;
				}
				const baseDir = node.kind === "cssDir" ? node.data.path : node.data.path ? `${node.data.path}/css` : "css";
				const dest = node.data.source;
				if (clipboard.value.type === "cssFile") await deps.pasteFileInto(baseDir, deps.basename(clipboard.value.file), clipboard.value.file, dest, clipboard.value.source);
				else for (const f of clipboard.value.files) await deps.pasteFileInto(baseDir, f, `${clipboard.value.dirPath}/${f}`, dest, clipboard.value.source);
				ElMessage$2.success("已粘贴");
				await deps.load(true);
				return;
			}
			if (key === "newFile") {
				let name = String((await ElMessageBox.prompt("css 文件名（可省略 .css 后缀）", "新建样式", { inputValue: "" })).value ?? "").trim();
				if (!name) return;
				if (!name.endsWith(".css")) name += ".css";
				let finalName = name;
				if (await deps.existsIn(`${node.data.path}/${name}`, node.data.source)) {
					const resolved = await deps.resolveConflict(node.data.path, name);
					if (!resolved) return;
					finalName = resolved;
				}
				await deps.write(`${node.data.path}/${finalName}`, "", node.data.source);
				ElMessage$2.success("已创建");
				await deps.load(true);
				return;
			}
			if (key === "rename") {
				if (node.kind === "category" || node.kind === "cssDir") {
					ElMessage$2.warning(node.kind === "category" ? "类型目录（template / fragment）是固定语义，不能重命名；显示名请改元数据 name" : "css 目录名固定为 css，不能重命名；可重命名其下的 css 文件");
					return;
				}
				const tip = node.kind === "cssFile" ? "" : "（目录 code 会自动同步为新名称；其余元数据不变）";
				const newName = String((await ElMessageBox.prompt(`新名称${tip}`, "重命名", { inputValue: deps.basename(node.data.path) })).value ?? "").trim();
				if (!newName || newName === deps.basename(node.data.path)) return;
				const oldPath = node.data.path;
				const slash = oldPath.lastIndexOf("/");
				const newPath = slash >= 0 ? `${oldPath.slice(0, slash)}/${newName}` : newName;
				await api("content:rename", {
					source: node.data.source,
					file: oldPath,
					newName
				});
				if ([
					"brand",
					"family",
					"version"
				].includes(node.kind) && !(node.kind === "version" && !node.data.versionDir)) {
					const metaPath = `${newPath}/meta.yaml`;
					const raw = await deps.read(metaPath, node.data.source);
					await deps.write(metaPath, replaceTopLevelField(raw, "code", newName), node.data.source);
				}
				deps.renameTabsUnder(oldPath, newPath);
				ElMessage$2.success("已重命名");
				await deps.load(true);
				return;
			}
			if (key === "remove") {
				await ElMessageBox.confirm(`确定删除「${node.label}」？此操作不可恢复。`, "危险操作", {
					type: "error",
					confirmButtonText: "删除",
					cancelButtonText: "取消",
					closeOnClickModal: false,
					closeOnPressEscape: false
				});
				await api("content:remove", {
					source: node.data.source,
					file: node.data.path
				});
				ElMessage$2.success("已删除");
				if (deps.selected.value?.data.path.startsWith(node.data.path)) deps.selected.value = null;
				deps.dropTabsUnder(node.data.path);
				await deps.load(true);
				return;
			}
			if (key === "newBrand") {
				const src = node.data.source;
				const got = await deps.promptCodeAndName("新建品牌", "品牌代码", "");
				if (!got) return;
				if (await deps.existsIn(`${got.code}/meta.yaml`, src)) {
					ElMessage$2.error(`品牌「${got.code}」已存在`);
					return;
				}
				await deps.write(`${got.code}/meta.yaml`, yaml$2.dump({
					code: got.code,
					name: got.name
				}, { lineWidth: -1 }), src);
				ElMessage$2.success("已创建品牌");
				await deps.load(true);
				return;
			}
			if (key === "newFragmentFamily" || key === "newTemplateFamily") {
				const src = node.data.source;
				const cat = key === "newFragmentFamily" ? "fragment" : "template";
				const brandCode = node.data.brandCode ?? "";
				if (!brandCode) {
					ElMessage$2.error("无法确定所属品牌");
					return;
				}
				const got = await deps.promptCodeAndName("新建族", "族代码", "");
				if (!got) return;
				const parent = `${brandCode}/${cat}`;
				if (await deps.existsIn(`${parent}/${got.code}/meta.yaml`, src)) {
					ElMessage$2.error(`族「${got.code}」已存在`);
					return;
				}
				const meta = {
					code: got.code,
					name: got.name
				};
				await deps.write(`${parent}/${got.code}/meta.yaml`, yaml$2.dump(meta, { lineWidth: -1 }), src);
				ElMessage$2.success("已创建族");
				await deps.load(true);
				return;
			}
			if (key === "newVersion") {
				const src = node.data.source;
				const { brandCode, cat, familyCode } = node.data;
				if (!brandCode || !cat || !familyCode) {
					ElMessage$2.error("无法确定所属族");
					return;
				}
				const famPath = `${brandCode}/${cat}/${familyCode}`;
				const finalDir = String((await ElMessageBox.prompt("版本目录名（如 v2，留空自动递增）", "新建版本", { inputValue: "" })).value ?? "").trim() || `v${deps.nextVersionOf(famPath, src)}`;
				if (!deps.validCode(finalDir)) {
					ElMessage$2.error("版本目录名仅限字母 / 数字 / 下划线 / 连字符");
					return;
				}
				if (await deps.existsIn(`${famPath}/${finalDir}/meta.yaml`, src)) {
					ElMessage$2.error(`版本「${finalDir}」已存在`);
					return;
				}
				await deps.write(`${famPath}/${finalDir}/meta.yaml`, yaml$2.dump({
					code: finalDir,
					name: finalDir,
					version: parseVersion(finalDir)
				}, { lineWidth: -1 }), src);
				await deps.write(`${famPath}/${finalDir}/source.njk`, "", src);
				await deps.write(`${famPath}/${finalDir}/sample.yaml`, "", src);
				ElMessage$2.success("已创建版本");
				await deps.load(true);
				return;
			}
			if (key === "saveAs") deps.openSaveAs(node);
		} catch (err) {
			if (err === "cancel" || err === "close") return;
			ElMessage$2.error(err.message);
		}
	}
	return {
		menu,
		menuItems,
		nodeCanEdit,
		onContextMenu,
		closeMenu,
		onDocMouseDown,
		onMenu
	};
}
// tools/edm-studio/src/renderer/composables/useSaveAs.ts
init_tool_api();
var { computed: computed$1, ref: ref$1, watch: watch$1 } = window.SSHK;
var { ElMessage: ElMessage$1 } = window.SSHK.ep;
var yaml$1 = await window.SSHK.loadJsYaml();
function useSaveAs(deps) {
	const saveAsState = ref$1({
		visible: false,
		node: null,
		name: "",
		code: "",
		target: "",
		origin: "system",
		raw: {}
	});
	const saveAsIsEntity = computed$1(() => [
		"brand",
		"family",
		"version"
	].includes(saveAsState.value.node?.kind ?? ""));
	const saveAsIsCssFile = computed$1(() => saveAsState.value.node?.kind === "cssFile");
	/** 另存为目标位置（按类型过滤：片段→片段类目/族，模板→模板类目/族；仅列目标根，避免跨根错位），#5 */
	const saveAsTargetOptions = computed$1(() => {
		const node = saveAsState.value.node;
		if (!node || node.kind !== "family" && node.kind !== "version") return [];
		const wantCat = node.data.cat;
		const wantSource = saveAsState.value.origin;
		const out = [];
		const walk = (nodes) => {
			for (const n of nodes) {
				if (node.kind === "family" && n.kind === "category" && n.data.cat === wantCat && n.data.source === wantSource) out.push({
					path: n.data.path,
					label: `${n.data.brandCode} / ${n.label}`
				});
				if (node.kind === "version" && n.kind === "family" && n.data.cat === wantCat && n.data.source === wantSource) out.push({
					path: n.data.path,
					label: `${n.data.brandCode} / ${n.label}`
				});
				if (n.children) walk(n.children);
			}
		};
		walk(deps.tree.value);
		return out;
	});
	async function openSaveAs(node) {
		let raw = {};
		if (node.data.metaPath) try {
			raw = yaml$1.load(await deps.read(node.data.metaPath, node.data.source)) ?? {};
		} catch {
			raw = {};
		}
		const isEntity = [
			"brand",
			"family",
			"version"
		].includes(node.kind);
		const origin = node.data.source === "system" && !deps.canEditSystem.value ? "custom" : node.data.source;
		saveAsState.value = {
			visible: true,
			node,
			name: defaultSaveAsName(node.kind, node.data.path),
			code: "",
			target: "",
			origin,
			raw
		};
		const opts = saveAsTargetOptions.value;
		saveAsState.value.target = isEntity ? opts[0]?.path ?? deps.splitPath(node.data.path).slice(0, node.kind === "version" ? 3 : 2).join("/") : deps.allCssDirs.value.find((d) => d.source === origin)?.path ?? "";
	}
	watch$1(() => [saveAsState.value.origin, saveAsState.value.node?.id ?? ""], ([origin]) => {
		const state = saveAsState.value;
		if (!state.node || !state.visible) return;
		const candidates = saveAsIsEntity.value ? saveAsTargetOptions.value.map((o) => o.path) : deps.allCssDirs.value.filter((d) => d.source === origin).map((d) => d.path);
		state.target = pickValidTarget(state.target, candidates);
	});
	async function confirmSaveAs() {
		const { node, name, code, raw, origin } = saveAsState.value;
		if (!node) return;
		const fromSource = node.data.source;
		const cleanName = name.trim();
		if (!cleanName) {
			ElMessage$1.warning("名称必填");
			return;
		}
		if (origin === "system" && !deps.canEditSystem.value) {
			ElMessage$1.error("系统内容只读：写入系统根需开启开发者模式（dev）");
			return;
		}
		try {
			if (shouldDerive(fromSource, origin, node.kind)) {
				const res = await api("system:derive", {
					kind: node.kind,
					name: cleanName,
					brandCode: node.data.brandCode ?? "",
					cat: node.data.cat ?? "",
					familyCode: node.data.familyCode ?? "",
					versionDir: node.data.versionDir ?? "",
					target: saveAsState.value.target
				});
				saveAsState.value.visible = false;
				const parts = [
					res.templates > 0 ? `模板族×${res.templates}` : "",
					res.templateVersions > 0 ? `模板版本×${res.templateVersions}` : "",
					res.fragments > 0 ? `片段族×${res.fragments}` : "",
					res.fragmentVersions > 0 ? `片段版本×${res.fragmentVersions}` : "",
					res.brands > 0 ? `品牌×${res.brands}` : ""
				].filter(Boolean);
				ElMessage$1.success(`已派生到自定义内容库${parts.length ? `：${parts.join("、")}` : ""}`);
				await deps.load(true);
				return;
			}
			let skipped = 0;
			let total = 0;
			if (node.kind === "brand") {
				const newCode = (code.trim() || cleanName).trim();
				if (await deps.existsIn(`${newCode}/meta.yaml`, origin)) {
					ElMessage$1.error(`品牌「${newCode}」已存在`);
					return;
				}
				await deps.write(`${newCode}/meta.yaml`, yaml$1.dump({
					...raw,
					code: newCode,
					name: cleanName
				}, { lineWidth: -1 }), origin);
			} else if (node.kind === "family") {
				const newCode = (code.trim() || cleanName).trim();
				const parent = saveAsState.value.target || deps.splitPath(node.data.path).slice(0, 2).join("/");
				if (await deps.existsIn(`${parent}/${newCode}/meta.yaml`, origin)) {
					ElMessage$1.error(`同层已存在「${newCode}」`);
					return;
				}
				await deps.write(`${parent}/${newCode}/meta.yaml`, yaml$1.dump({
					...raw,
					code: newCode,
					name: cleanName
				}, { lineWidth: -1 }), origin);
			} else if (node.kind === "version") {
				const dst = `${saveAsState.value.target || deps.splitPath(node.data.path).slice(0, 3).join("/")}/${cleanName}`;
				if (await deps.existsIn(`${dst}/meta.yaml`, origin)) {
					ElMessage$1.error(`版本目录「${cleanName}」已存在`);
					return;
				}
				const files = await api("content:listDir", {
					source: fromSource,
					dir: node.data.path
				}) ?? [];
				for (const rel of files) {
					const content = await deps.read(`${node.data.path}/${rel}`, fromSource);
					if (content === null) continue;
					await deps.write(`${dst}/${rel}`, content, origin);
				}
			} else {
				const cssTarget = pickValidTarget(saveAsState.value.target, deps.allCssDirs.value.filter((d) => d.source === origin).map((d) => d.path));
				if (!cssTarget) {
					ElMessage$1.warning("目标根暂无 css 目录，请先在该位置新建样式");
					return;
				}
				if (node.kind === "cssDir") for (const f of node.data.cssFiles ?? []) {
					total++;
					if (!await deps.pasteFileInto(cssTarget, f, `${node.data.path}/${f}`, origin, fromSource)) skipped++;
				}
				else {
					const fileName = cleanName.endsWith(".css") ? cleanName : `${cleanName}.css`;
					total++;
					if (!await deps.pasteFileInto(cssTarget, fileName, node.data.path, origin, fromSource)) skipped++;
				}
			}
			saveAsState.value.visible = false;
			if (skipped > 0) ElMessage$1.warning(skipped === total ? "已取消另存（同名冲突）" : `已另存 ${total - skipped} 个文件，${skipped} 个因同名冲突取消`);
			else ElMessage$1.success("另存为完成");
			await deps.load(true);
		} catch (err) {
			ElMessage$1.error(`另存为失败：${err.message}`);
		}
	}
	return {
		saveAsState,
		saveAsIsEntity,
		saveAsIsCssFile,
		saveAsTargetOptions,
		openSaveAs,
		confirmSaveAs
	};
}
// tools/edm-studio/src/renderer/composables/node-favicon.ts
/**
* favicon 继承链（2026-11-23 定版）：版本 → 族 → 类型 → 品牌。
* 只算「继承值」——自身 favicon 优先（由 meta-contract.resolveFavicon 处理），
* 这里给出当前节点在自身为空时应该回退的上一级有效值。
*/
function inheritedFavicon(kind, chain) {
	const brand = chain.brand ?? "";
	if (kind === "category") return brand;
	if (kind === "family") return resolveFavicon(chain.category, brand);
	if (kind === "version") return resolveFavicon(chain.family, resolveFavicon(chain.category, brand));
	return "";
}
// tools/edm-studio/src/core/fragment-signatures.ts
/**
* 按字段结构区分片段族——模型判定的硬依据。顺序按 slot 排（header→body→footer），
* 与选片输出顺序一致；每次版本演进（新增族/字段改名）同步更新本表。
*/
var FRAGMENT_SIGNATURES = [
	{
		family: "header",
		name: "页头（logo + 导航）",
		fields: [],
		anchors: [
			"品牌 logo",
			"顶部三栏导航",
			"EDM 头部"
		],
		excelLabel: "EDM\\s*头部|模版头部|页头",
		avoid: " logo 与导航之外的内容（banner 图/文案）不属于页头"
	},
	{
		family: "banner",
		name: "横幅大图（图片本身就是文案，片段字段只有图+链接）",
		fields: ["image", "link"],
		anchors: [
			"顶部通栏大图",
			"图上大字标题",
			"banner 加链接"
		],
		excelLabel: "banner\\s*(图|文案|图片|加链接)|大标题（大字）|Banner处加上链接",
		avoid: " Excel「banner 图（元素：…）banner 文案：…」整格是制作说明——「元素：…」是给设计的素材清单不是邮件正文；只有「banner 文案：」后的标题才算本区块文案，且它印在图片上、不填表单。不要把这段说明误判为 summary 区块"
	},
	{
		family: "summary",
		name: "摘要信息（单篇文献/文章的导语 + learn about 要点列表 + 单个 CTA 按钮）",
		fields: [
			"summaryLists",
			"buttonLink",
			"buttonText",
			"backgroundColor"
		],
		anchors: [
			"A study published in … reveals …",
			"In this research highlight, learn about:",
			"• 项目符号要点 2~5 条",
			"Read the Full Research Insights 按钮"
		],
		excelLabel: "A study published|In this research highlight|learn about|Read the Full Research Insights",
		avoid: " 没有封面图/期刊/IF/DOI/被引用产品列表——出现这些就是 literature，不是 summary"
	},
	{
		family: "literature",
		name: "文献推广（单篇高分文献完整卡片：封面图 + 期刊 + IF + DOI + 摘要 + 产品列表 + View More）",
		fields: [
			"coverImage",
			"literatureTitle",
			"journal",
			"impactFactor",
			"doi",
			"publicationDate",
			"literatureAbstract",
			"literatureProductLists",
			"detailImageLists",
			"abstractButtonText"
		],
		anchors: [
			"文献封面图",
			"Literature Sharing:【IF xx.x】",
			"Journal / Impact Factor / DOI / Publication Date",
			"Elabscience® Product Cited in This Literature",
			"View More Publications 按钮"
		],
		excelLabel: "Literature Sharing|Impact Factor|文献封面图|Product Cited in This Literature|View More Publications|主旨栏",
		avoid: " 只有一段导语 + 项目符号要点 + 一个 CTA（无封面图/IF/DOI/产品列表）的是 summary，不是 literature"
	},
	{
		family: "image-card",
		name: "图文卡（栏目标题 + 2~4 张卡片，每卡 图/标题/描述/按钮）",
		fields: [
			"title",
			"lists[image,title,description,link,buttonText]",
			"imageColumnWidth",
			"listGap"
		],
		anchors: [
			"Related Reading & Research Tools 等栏目标题",
			"多张并排卡片（左图右文）",
			"Download / Learn More / Read More 按钮"
		],
		excelLabel: "Related Reading|Research Tools|册子封面图|Download|Learn More|Read More|研究资料",
		avoid: " 单篇文献完整卡片（有 IF/DOI/摘要）是 literature；单段导语+要点是 summary"
	},
	{
		family: "indicator-showcase",
		name: "指标展示推广（彩色词云 + 优势/指标列表 + 多产品图册）",
		fields: ["lists", "title"],
		anchors: [
			"Empowering … Research 大标题",
			"彩色指标词云（Indicators）",
			"多条产品图册条目"
		],
		excelLabel: "上新|指标|Empowering.*Research|Indicators",
		avoid: " 文献解读文案（A study published / learn about）不是指标展示"
	},
	{
		family: "webinar",
		name: "网络研讨会（封面图 + 主讲人头像 + 时间/题目）",
		fields: [
			"speaker",
			"date",
			"title",
			"image"
		],
		anchors: [
			"直播预告封面图",
			"Speaker Dr. …",
			"第 N 期 Webinar"
		],
		excelLabel: "直播主讲人|Webinar|Speaker|第\\d期直播",
		avoid: " 没有主讲人头像/时间信息的不选"
	},
	{
		family: "footer",
		name: "页尾（社交图标 + 虚线 + 公司联系信息）",
		fields: [],
		anchors: [
			"社交图标",
			"虚线分隔",
			"公司联系信息",
			"EMD 尾部"
		],
		excelLabel: "EMD\\s*尾部|页尾|EMD尾部",
		avoid: " 页尾之外的正文内容不属于 footer"
	}
];
/**
* 给选片 prompt 的紧凑签名文本（按族序列化，token 可控）。
* 传入动态判据（aiHint + 真实字段骨架）时覆盖内置基线；不传=原样内置（向后兼容）。
*/
function fragmentSignatureText(signatures) {
	return (signatures ?? FRAGMENT_SIGNATURES).map((s) => {
		const fields = s.fields.length ? `字段=[${s.fields.join(",")}]` : "字段=无";
		const anchors = s.anchors.length ? s.anchors.join(" / ") : "（未提供，按效果图逐块核对）";
		const excel = s.excelLabel ? `；Excel标签(正则)=/${s.excelLabel}/i` : "";
		return `${s.family}（${s.name}）：${fields}；锚点=${anchors}${excel}；避免${s.avoid}`;
	}).join("\n");
}
/**
* 字段骨架驱动的拆分细则：告诉模型每个复合字段「按什么拆、拆成什么」，回填准确率的硬约束。
* 2026-12-04 全量核实 17 个片段版本后重写：品牌间同名字段结构不同（image-card 的 description
* 在 elabscience 是段落、procell 是嵌套 repeater[value]），细则通用化 + 以运行时字段清单为准。
* extra 为 aiHint 里各族的补充细则（追加，不删内置）。
*/
function fieldSplitRules(extra) {
	return [
		"通用行规则：所有 repeater/table 行数由效果图实际记录数决定（不是由 Excel 单元格数决定）；每行必须是对象且键严格等于字段清单里 itemFields/columns 的 key；缺值给空字符串，不许用「…」占位或编造。",
		"嵌套 repeater（字段清单里子字段标注为 xxx(repeater)[value] 形态）：其值必须输出对象数组，每段一个对象——如 description(repeater)[value] 输出 [{\"value\":\"第一段\"},{\"value\":\"第二段\"}]；summaryLists 的 children 也是 repeater，要点逐条 [{\"value\":\"…\"}]；绝不能把整段文本或纯字符串填进嵌套 repeater——渲染按子键取值，形状错了显示为空。",
		"单字段 value 列表（abstractInformation/introductionLists/reserveLists/advantageLists/indicatorLists 等 (repeater)[value] 形态）：每条要点/段落一个 {\"value\":\"…\"} 对象，逐条拆分，不合并成一段。",
		"产品列表类（literatureProductLists / citedProductLists[name,catNo,link] / recommendedProductLists 与 productLists[image,name,link,buttonText]）：每个产品一行对象，按 itemFields 的 key 逐项取 Excel 与效果图中该产品的值；产品数必须与效果图列出的产品数一致，不合并、不遗漏。",
		"图文卡 lists（image-card / recommended-events）：每张卡片一行对象，行内子键严格按字段清单为准——常见 image/title/description/link/buttonText；若行内还有 application 子键，填卡片小标题（teal 色小字，如 ANIMAL ORIGIN-FREE）；product 版行内是 name/catNo（产品名/货号）而非 title；description 若标注为 (repeater)[value] 按嵌套规则输出 [{\"value\":…}]；卡片数=效果图卡片数。",
		"detailImageLists（文献详情图）/ image-list（图片列表）：每个 URL/切图一项，顺序与效果图从上到下/从左到右一致。",
		"多段混合格（Excel 单元格内含多段文字，以换行/空行分隔）：逐段识别语义后分别回填，一段都不许丢——栏目标题填容器 title 字段；卡片大标题填行内 title；小标题词（teal 色，如 ANIMAL ORIGIN-FREE）有 application 子键时填 application、无则并入 title 前缀；标题之外的正文段落按行内 description 的实际类型回填（段落型整段保留换行；(repeater)[value] 分段型每段一个对象）；只有图/链接的说明文字（配图/加链接）不进 description。同格混排多张卡时按空行分界拆成多行，每行各自的标题/描述对号入座。",
		"同名字段在不同品牌/版本的结构可能不同（如 description 一处是段落、另一处是分段数组）：一律以本次字段清单标注的实际类型和结构为准，不要按惯性或记忆填。",
		...extra ?? []
	].join("\n");
}
/**
* CoDesign 规范原型（6 类模板）的区块结构——未来片段库的结构真相源（2026-12-04 逐页核对）。
* 只作结构参考：候选库没有对应片段族时不要硬选；Banner 文案印图不写表单；
* 同一张卡的图/标题/描述/链接必须作为 repeater 的一行对象。
*/
function prototypeSectionText() {
	return [
		"活动 EDM：Banner（标题+有效期+CTA，文案印图）→ 概述 → 产品分类卡（图+标题+描述+CTA）→ Featured Products（产品名/货号/价格）。",
		"文献 EDM：封面+标题/日期/期刊/IF/DOI → 被引用产品表格（产品名/货号）→ Keywords → 详情图。",
		"Webinars：栏目标签+标题+时间+CTA → 概述 → learn 要点 → Speaker → Register Now → P.S.。",
		"产品上新：Banner → Product Features 要点+CTA → New Products（产品卡或产品名/Size 表格）→ 演示图。",
		"产品组合推广：Banner（主题+副标）→ 概述 → 产品分类卡（图+标题+描述+Get More Details）→ Featured Products。",
		"册子推广：Banner（主题+副标+Download now）→ 概述 → 分类标题 → 图文卡（图+标题+描述+Download now）。",
		"规范仅作结构参考，候选库没有对应片段族时不要硬选；Banner 上的标题/有效期/按钮文案都印在图上，不写入表单；同一张卡的图/标题/描述/链接是 repeater 的一行，不可拆散到不同控件。"
	].join("\n");
}
/** 给回填 prompt 的 Excel 标签判据（哪些标签是制作说明、哪些是区块边界） */
function excelLabelRules() {
	return [
		"Excel 是「按成品区块自上而下排列的制作素材清单」，行顺序≈邮件区块顺序；「EDM 头部」「EMD 尾部」「banner 加链接：」「按钮加链接：」「左侧图片和…按钮加链接：」等是给制作者看的边界/链接说明，绝不当邮件正文回填。",
		"「banner 图（元素：睡眠，…）banner 文案：XXX」同一格里：「元素：…」是素材清单不填表单，「banner 文案：」后的 XXX 才是横幅标题（印在图上，banner 片段只有 image+link 字段，文案不写入表单）。",
		"summary 与 literature 的硬区分：导语 +「learn about:」+ 项目符号要点 + 单个 CTA = summary（summaryLists 数组的 value/children 层级要按要点拆分）；封面图 + 期刊/IF/DOI/发表日期 + 摘要 + 被引用产品列表 + View More Publications = literature。",
		"Excel 里的「加链接：」说明文字后紧跟 URL，或另格以 https:// 开头——链接必须填到对应片段/对应行的 url 类字段（含按钮 link），说明文字本身不填。"
	].join("\n");
}
// tools/edm-studio/src/core/ai-hint.ts
/**
* 片段族「AI 识别提示」（aiHint）——2026-12-04 用户拍板方案 C 的动态判据层。
*
* 背景：选片/回填 prompt 的判据此前硬编码在 fragment-signatures.ts（8 个内置族），
* 新增片段或改字段名必须改代码+发版；他人安装后自建片段更无法识别。
*
* 本模块让判据「随片段库走」：
* - 族 meta.yaml 可选写 aiHint（锚点/Excel 标签/易混排除/拆分细则）；
* - 字段骨架从版本 meta.fields 动态提取（改字段名自动跟随，零改码）；
* - 内置 8 族硬编码判据**永远作为基线保留**，aiHint 只做追加/增强，不替换不删减——
*   准确率只升不降（用户红线）；没写 aiHint 的族行为与改动前完全一致。
*
* 纯函数无 DOM，主/渲染层均可引用。
*/
/** 从 meta 原始值解析 aiHint：宽松防御，非对象/字段类型不对一律忽略，绝不让坏数据进 prompt */
function parseAiHint(raw) {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
	let r = raw;
	if (![
		"name",
		"anchors",
		"excelLabel",
		"avoid",
		"splitRules",
		"styleRules"
	].some((k) => k in r) && r["aiHint"] && typeof r["aiHint"] === "object" && !Array.isArray(r["aiHint"])) r = r["aiHint"];
	const out = {};
	if (typeof r["name"] === "string" && r["name"].trim()) out.name = r["name"].trim();
	const anchors = toStringArray(r["anchors"]);
	if (anchors.length) out.anchors = anchors;
	if (typeof r["excelLabel"] === "string" && r["excelLabel"].trim()) out.excelLabel = r["excelLabel"].trim();
	if (typeof r["avoid"] === "string" && r["avoid"].trim()) out.avoid = r["avoid"].trim();
	const splitRules = toStringArray(r["splitRules"]);
	if (splitRules.length) out.splitRules = splitRules;
	const styleRules = toStringArray(r["styleRules"]);
	if (styleRules.length) out.styleRules = styleRules;
	return Object.keys(out).length ? out : null;
}
function toStringArray(v) {
	if (!Array.isArray(v)) return [];
	const out = [];
	for (const x of v) if (typeof x === "string") {
		const s = x.trim();
		if (s) out.push(s);
	} else if (x && typeof x === "object" && !Array.isArray(x)) {
		const parts = Object.entries(x).filter(([, val]) => val != null && typeof val !== "object").map(([key, val]) => `${key}：${String(val).trim()}`);
		if (parts.length) out.push(parts.join("；"));
	}
	return out;
}
function keysOfSkeleton(skeleton) {
	const out = [];
	for (const s of skeleton ?? []) {
		const key = (String(s ?? "").split("(").shift() ?? "").trim();
		if (key && !out.includes(key)) out.push(key);
	}
	return out;
}
function dedupe(list) {
	return [...new Set(list.filter(Boolean))];
}
function joinAvoid(base, extra) {
	if (!base) return extra ?? "";
	if (!extra) return base;
	return base.includes(extra) ? base : `${base}；${extra}`;
}
function joinLabel(base, extra) {
	if (!base) return extra ?? "";
	if (!extra) return base;
	return base.includes(extra) ? base : `${base}|${extra}`;
}
/**
* 合并「内置基线 + aiHint + 动态字段骨架」为最终判据列表。
* 准确度红线：内置基线 anchors/avoid/excelLabel 一律保留，aiHint 只追加；
* 字段骨架以运行时真实 fields 为准（meta.fields 是真相源），无动态字段才回落内置基线。
* 候选里没出现的族不输出——选片候选面只给当前品牌实际存在的族。
*/
function resolveSignatures(candidates) {
	const out = [];
	for (const c of candidates) {
		if (!c.family) continue;
		const base = FRAGMENT_SIGNATURES.find((s) => s.family === c.family);
		const hint = c.aiHint;
		const dynamicKeys = keysOfSkeleton(c.skeleton);
		out.push({
			family: c.family,
			name: hint?.name || base?.name || c.name || c.family,
			fields: dynamicKeys.length ? dynamicKeys : base?.fields ?? [],
			anchors: dedupe([...base?.anchors ?? [], ...hint?.anchors ?? []]),
			excelLabel: joinLabel(base?.excelLabel, hint?.excelLabel),
			avoid: joinAvoid(base?.avoid, hint?.avoid)
		});
	}
	return out;
}
/** 收集 aiHint 的拆分细则（供 fieldSplitRules 追加；标族名便于模型对号入座） */
function extraSplitRules(candidates) {
	const out = [];
	for (const c of candidates) for (const rule of c.aiHint?.splitRules ?? []) if (rule) out.push(`${c.family}：${rule}`);
	return dedupe(out);
}
/** 收集 aiHint 的样式还原细则（供回填 prompt 追加；标族名便于模型对号入座） */
function extraStyleRules(candidates) {
	const out = [];
	for (const c of candidates) for (const rule of c.aiHint?.styleRules ?? []) if (rule) out.push(`${c.family}：${rule}`);
	return dedupe(out);
}
/**
* 给使用者的「生成 aiHint」提示词模板（界面一键复制 + 文档附录同源）。
* 使用者贴入：①片段族各版本效果图/示例截图 ②这些版本 meta.fields 字段清单 ③该族 Excel 素材片段，
* LLM 输出严格 YAML（只输出 aiHint 段），粘回族 meta.yaml 的 aiHint 即可生效。
*
* 输出契约必须与 parseAiHint() 实际解析能力一致（2026-12-04 复核修正）：
* - name 是短展示名（进 fragmentSignatureText 的「family（name）」），不是长说明；
* - anchors/splitRules/styleRules 必须是字符串数组——写成 YAML 对象项会被 toStringArray 丢弃；
* - 不包 aiHint: 外层键（解析器按顶层字段读，包了整段失效）；
* - splitRules 描述「怎么拆」是字符串，不是「回填行必须是对象」（后者是内置字段拆分细则的口径）。
*/
var AI_HINT_GEN_PROMPT = `你是 EDM 片段库的「AI 识别判据」编写助手。我会给你三份材料：①该片段族各版本的示例截图/效果图；②这些版本 meta.yaml 的 fields 字段清单；③历史 Excel 里属于这个区块的素材片段。请生成一段标准、高质量的 aiHint，让 AI 在「看效果图选片段」和「按 Excel 回填字段」时能准确认出这个片段族、并正确拆分它的字段。

输出格式（严格遵守，否则判据会被解析器静默丢弃）：
- 只输出一段 YAML（aiHint 的内容本身），第一行从 name: 开始逐项列出；不要包 aiHint: 外层键、不要包代码块围栏、不要加任何解释文字。
- 所有值必须是纯 YAML 标量或字符串数组：字符串项不要写成对象/映射，也不要用多行块标量（| 或 >）；解析器只接受字符串，对象项会被丢弃。

字段去向（生成后怎么用，避免写错侧重点）：name/anchors/excelLabel/avoid 进「看效果图选片段」与「按 Excel 回填」两步的认族判据；splitRules 进回填的复合字段拆分细则；styleRules 进回填的颜色/样式还原细则。版本选择不看 aiHint，只看示例截图。

字段写法：
name: <4~12 字的简短族名，如「摘要信息」「文献推广」；仅作判据列表里的一行展示，不写长说明、不写字段骨架>
anchors:
  - <效果图或成品 HTML 里能逐字核对的固定文案/视觉锚点，3~6 条>
excelLabel: <正则源码，命中 Excel 素材清单里指示本区块的制作标签/区块边界；多个用 | 连接；不写正文文案，不写 ^ $ 锚点>
avoid: <1 句：什么情况不要选本族、最容易混的那个族是什么结构；不要写成列表>
splitRules:
  - <一行字符串：开头用 fields 里的英文 key 点名复合字段，再说明按什么拆、拆成几行、行内子键怎么取、缺值怎么处理；每类复合字段一条>
styleRules:
  - <仅当本族有颜色字段或文本局部样式时写：一行字符串说明哪个字段取效果图哪部分字色/底色、哪些承载文本的字段里哪些词加粗/上标/改色；没有则整段省略>

严格要求：
1. 【字段骨架来自 fields，不要输出 fields 或任何字段名清单】字段名以我给的 fields 为准、运行时自动读取；splitRules/styleRules 里可引用具体字段名说明怎么拆、怎么取色，name 里不写字段骨架。
2. anchors 必须能在效果图上逐条指认，不要用「好看的横幅」这类空话；Excel 正文里的词句（会随文案变化）不要当锚点，只有栏目标题/按钮文字/固定结构词才算。
3. excelLabel 只匹配制作标签/区块边界（如「banner 加链接」「Related Reading」「主旨栏」「EMD 尾部」），不要照抄某个部门的专属叫法；正则要容忍空格与大小写、不含 ^ $。
4. avoid 写清与最容易混淆族的结构差异（有无封面图、IF、DOI、产品列表、多张并排卡片等），不要只说「注意区分」。
5. splitRules 每行是字符串不是对象：行数由效果图实际记录数决定（不是 Excel 单元格数）、缺值给空字符串、图片用切图 URL、链接填到 url 类字段；嵌套 repeater 要说明输出对象数组、按 fields 标注的子键取值。
6. styleRules 只写本族特有的颜色/样式对应关系（如「词云 wordCloudLists 每行 color 取该词字色」「数字与亮点词加粗标红、®/™ 用 <sup> 上标」）；不要限定控件类型——是否带 HTML 标签取决于模板渲染，input/textarea/richtext 都可能；通用 HTML/颜色规则已内置公用提示词，不要重复写；没有颜色/局部样式的族整段省略。
7. 多版本只生成一份族级 aiHint：把各版本共同的结构特征写进 anchors/splitRules，版本间差异交给示例截图与运行时字段骨架，不要为某个版本单独写规则——aiHint 只负责认族，不负责选版本。
8. 只写材料里能逐条核对的内容，拿不准的项整段省略——写错的判据会误导选片，少写比写错好；内置族已有基线判据，aiHint 只补新增/差异部分，不重复内置已有的锚点与排除项。
9. 全部内容用中文（字段名、按钮原文、锚点英文词句保留原文）。

材料：
【字段清单 fields】
<贴各版本 meta.yaml 的 fields 原样；多版本时逐版本贴出并注明版本目录名>
【效果图/示例截图】
<贴图，或逐块描述：区块顺序、卡片数量与排布、按钮文案、配色与分割线；多版本每版本一张>
【Excel 素材片段】
<贴属于这个区块的若干行/单元格，含说明文字与 URL>`;
// tools/edm-studio/src/renderer/pages/ContentManagePage.vue?vue&type=script&setup=true&lang.ts
init_tool_api();
var { withAsyncContext: _withAsyncContext$1, defineComponent: _defineComponent$6 } = window.SSHK;
/**
* 系统内容页（R12–R14 效果版）：
* - 树：EDM → 品牌 → 片段/模板（类目）→ 族 → 版本，各级可挂 css 目录（v5 六处）
* - 右键（v5 分层）：EDM 仅粘贴；品牌/族/版本=另存为+重命名+删除+粘贴；类目=重命名+删除+粘贴；
*   css 目录=另存为+复制+粘贴+新建文件+重命名+删除；css 文件=另存为+复制+重命名+删除
* - 编辑门控（R12，2026-11-24 收窄 #189）：main 裁决 canEdit=设计编辑权（dev 全权 / 打包版需 developerMode），
*   设计（元数据/字段定义/源码/样式/结构）只读时锁；预览 / 选片段（纯内存）与示例数据 sample.yaml
*   （写 userData 覆盖层）恒可用，「恢复默认」删覆盖还原
* - 右侧：品牌/族=元数据（表单↔数据切换 R17）；版本=元数据/示例/njk/预览；css 文件=多 tab（外置 css）
*
* P6-4 拆分（B37-F4）：本文件收缩为「树+详情」布局编排壳，按真实职责抽 composables——
* useContentTree（双顶层树构造+IO+冲突抉择）/ useNodeDetail（元数据/示例/源码/样式编辑+单渲预览）/
* useComposePreview（R19 组合预览+R22 布局弹框+Q12 placement 数据）/ useCssTabs（外置 css 多 tab）/
* useContextMenu（v5 分层右键菜单）/ useSaveAs（另存为）；组件 CssTabsEditor / SaveAsDialog。
* 行为零变化（edm 系统内容播种/编辑流为回归锚，edm-seed.test.ts）。
*/
var ContentManagePage_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$6({
	__name: "ContentManagePage",
	async setup(__props, { expose: __expose }) {
		__expose();
		let __temp, __restore;
		const { computed, onActivated, onMounted, onUnmounted, ref } = window.SSHK;
		const { ElMessage, ElMessageBox } = window.SSHK.ep;
		const { MagicStick } = window.SSHK.epIcons;
		const { EmptyState, FormHint, TimeText, useDevFeatures, useToolId } = window.SSHK.uiKit;
		const { IPC_CHANNELS, callHostApi } = window.SSHK.shared;
		const { expandFields, normalizeFields } = ([__temp, __restore] = _withAsyncContext$1(() => window.SSHK.loadFormSchema()), __temp = await __temp, __restore(), __temp);
		const { CodeEditor } = ([__temp, __restore] = _withAsyncContext$1(() => window.SSHK.loadCodeEditor()), __temp = await __temp, __restore(), __temp);
		const { FieldSchemaDesigner } = ([__temp, __restore] = _withAsyncContext$1(() => window.SSHK.loadFormSchemaUi()), __temp = await __temp, __restore(), __temp);
		const toolId = useToolId();
		let compose = null;
		/**
		* 保存后预览刷新（2026-11-26 修复）：已配片段布局时走组合渲染，避免单渲覆盖共享 previewHtml。
		* 现象：保存源码/CSS 后组合预览消失，重开布局弹框点确认即恢复（placements 内存态从未丢失）。
		*/
		async function refreshPreviewAfterChange(node) {
			if (node.kind === "version" && composePlacements.value.length > 0 && (node.data.cat !== "fragment" || Boolean(composeTemplate.value)) && compose) {
				await compose.renderComposePreview();
				return;
			}
			await detail.renderPreview(node);
		}
		const treeDomain = useContentTree({ onLoaded: () => {
			compose?.prefetchFamilyMetas();
		} });
		const detail = useNodeDetail({
			selected: treeDomain.selected,
			read: treeDomain.read,
			write: treeDomain.write,
			load: treeDomain.load,
			toolId,
			onAfterSave: () => compose?.prefetchFamilyMetas(),
			afterSavePreview: refreshPreviewAfterChange
		});
		const cssTabsDomain = useCssTabs({
			read: treeDomain.read,
			write: treeDomain.write,
			selected: treeDomain.selected,
			renderPreview: refreshPreviewAfterChange
		});
		compose = useComposePreview({
			selected: treeDomain.selected,
			tree: treeDomain.tree,
			metaRaw: detail.metaRaw,
			read: treeDomain.read,
			previewHtml: detail.previewHtml,
			previewing: detail.previewing
		});
		const saveAsDomain = useSaveAs({
			canEditSystem: treeDomain.canEditSystem,
			load: treeDomain.load,
			read: treeDomain.read,
			write: treeDomain.write,
			existsIn: treeDomain.existsIn,
			basename: treeDomain.basename,
			splitPath: treeDomain.splitPath,
			allCssDirs: treeDomain.allCssDirs,
			tree: treeDomain.tree,
			pasteFileInto: treeDomain.pasteFileInto
		});
		const ctxDomain = useContextMenu({
			selected: treeDomain.selected,
			canEditSystem: treeDomain.canEditSystem,
			load: treeDomain.load,
			existsIn: treeDomain.existsIn,
			read: treeDomain.read,
			write: treeDomain.write,
			basename: treeDomain.basename,
			validCode: treeDomain.validCode,
			promptCodeAndName: treeDomain.promptCodeAndName,
			nextVersionOf: treeDomain.nextVersionOf,
			parseVersion: treeDomain.parseVersion,
			resolveConflict: treeDomain.resolveConflict,
			pasteFileInto: treeDomain.pasteFileInto,
			dropTabsUnder: cssTabsDomain.dropTabsUnder,
			renameTabsUnder: cssTabsDomain.renameTabsUnder,
			openSaveAs: saveAsDomain.openSaveAs
		});
		const { canEditSystem, canEdit, loading, selected, defaultExpandedKeys, treeReady, stats, allCssDirs, setTreeRef, load, codeNameState, confirmCodeName, cancelCodeName } = treeDomain;
		const treeData = treeDomain.tree;
		const { metaMode, metaText, sourceText, sampleText, styleText, previewHtml, previewing, sampleMode, sampleSchema, sampleObj, form, showForm, faviconHint, aiHintError, switchSampleMode, switchMetaMode, saveMeta, formatSource, saveSource, formatStyle, saveStyle, saveSample, saveFields } = detail;
		const { composeTemplate, composePlacements, composeOpen, composeHostLabel, hostTemplateOptions, composeFragmentOptions, composeSlotDefs, onHostTemplateChange, renderComposePreview, closeComposeDialog, placementData, openPlacementData, savePlacementData } = compose;
		const { cssTabs, activeCss, openCssTab, onCssEdit, formatCssTab, saveCss, saveAllCss, closeCssTab } = cssTabsDomain;
		const { menu, menuItems, onContextMenu, onDocMouseDown, onMenu } = ctxDomain;
		const { saveAsState, saveAsTargetOptions, confirmSaveAs } = saveAsDomain;
		const detailTab = useDetailTab(selected);
		const controlsLoaded = ref([]);
		const controlMap = computed(() => new Map(controlsLoaded.value.map((c) => [c.key, c.root])));
		const controlOptions = computed(() => controlsLoaded.value.map((c) => ({
			key: c.key,
			label: c.label
		})));
		const designFields = computed({
			get: () => sampleSchema.value,
			set: (v) => {
				try {
					sampleSchema.value = expandFields(v, (key) => controlMap.value.get(key));
				} catch (err) {
					sampleSchema.value = v;
					ElMessage.error(err.message);
				}
			}
		});
		async function loadControls() {
			try {
				controlsLoaded.value = await callHostApi({
					group: "formControl",
					method: "list",
					channel: IPC_CHANNELS.formControlList,
					label: "复合控件"
				});
			} catch {}
		}
		const importOpen = ref(false);
		const importForms = ref([]);
		const importLoading = ref(false);
		const importSel = ref(null);
		async function openImportFromLibrary() {
			importSel.value = null;
			importLoading.value = true;
			importOpen.value = true;
			try {
				importForms.value = await callHostApi({
					group: "form",
					method: "list",
					channel: IPC_CHANNELS.formList,
					label: "表单库"
				});
			} catch (err) {
				importOpen.value = false;
				ElMessage.error(err.message);
			} finally {
				importLoading.value = false;
			}
		}
		async function onImportConfirm() {
			const picked = importSel.value;
			if (!picked) {
				ElMessage.warning("请先选择一个表单");
				return;
			}
			if (sampleSchema.value.length) try {
				await ElMessageBox.confirm(`将从「${picked.name}」导入字段定义并覆盖现有 ${sampleSchema.value.length} 个字段，覆盖后不可撤销。继续？`, "覆盖现有字段定义", {
					type: "warning",
					confirmButtonText: "覆盖导入",
					cancelButtonText: "取消",
					closeOnClickModal: false,
					closeOnPressEscape: false
				});
			} catch {
				return;
			}
			try {
				const controls = await callHostApi({
					group: "formControl",
					method: "list",
					channel: IPC_CHANNELS.formControlList,
					label: "复合控件"
				});
				controlsLoaded.value = controls;
				const controlMap = new Map(controls.map((c) => [c.key, c.root]));
				const materialized = expandFields(normalizeFields(picked.fields), (key) => controlMap.get(key));
				sampleSchema.value = materialized;
				importOpen.value = false;
				ElMessage.success(`已导入「${picked.name}」：${materialized.length} 个字段（复合控件已物化展开）；点「保存字段定义」写入 meta.yaml`);
			} catch (err) {
				ElMessage.error(err.message);
			}
		}
		/**
		* 黑白名单候选：仅当前片段所属品牌的模板族/版本 ID（硬规定：片段/模板不得跨品牌混用，#34）。
		* 下拉多选避免手输错误；双根同 code 属同一逻辑品牌（方案 B，统一 brd_<code>），故两根源都纳入，不按 source 隔离。
		*/
		const templatePolicyOptions = computed(() => {
			const curBrand = selected.value?.data.brandCode ?? "";
			if (!curBrand) return [];
			const out = [];
			for (const [source, model] of [["system", treeDomain.sysModel.value], ["custom", treeDomain.cusModel.value]]) for (const brand of model?.brands ?? []) {
				const bCode = String(brand.code ?? "");
				if (bCode !== curBrand) continue;
				for (const fam of brand.templates ?? []) {
					const fCode = String(fam.code ?? "");
					const fName = String(fam.meta?.name ?? fCode);
					const famId = source === "system" ? `tpl_sys_${bCode}_${fCode}` : `cus_tpl_${bCode}_${fCode}`;
					out.push({
						value: famId,
						label: `族 · ${bCode} / ${fName}`
					});
					for (const ver of fam.versions ?? []) {
						const dir = String(ver.dir ?? "default");
						const verId = source === "system" ? `tplv_sys_${bCode}_${fCode}_${dir}` : `cus_tplv_${bCode}_${fCode}_${dir}`;
						out.push({
							value: verId,
							label: `版本 · ${bCode} / ${fName} / ${ver.meta?.name || dir}`
						});
					}
				}
			}
			return out;
		});
		/** 版本字段直接回显真实目录名：default / standard / v1 各自独立，避免都显示 v1 的歧义（#1） */
		const versionDirLabel = computed(() => {
			const n = selected.value;
			return n?.kind === "version" ? n.data.versionDir || "default" : "";
		});
		/** favicon 继承预览：版本 → 族 → 类型 → 品牌；自身空时显示上级实际图标 */
		const faviconInherited = computed(() => {
			const n = selected.value;
			if (!n) return "";
			const brand = (n.data.source === "custom" ? treeDomain.cusModel.value : treeDomain.sysModel.value).brands.find((b) => b.code === n.data.brandCode);
			const catMeta = n.data.cat === "fragment" ? brand?.fragmentMeta : brand?.templateMeta;
			const fam = ((n.data.cat === "fragment" ? brand?.fragments : brand?.templates) ?? []).find((f) => f.code === n.data.familyCode);
			return inheritedFavicon(n.kind, {
				brand: String(brand?.meta?.favicon ?? ""),
				category: String(catMeta?.favicon ?? ""),
				family: String((fam?.meta)?.favicon ?? "")
			});
		});
		async function onNode(node) {
			selected.value = node;
			if (node.kind === "cssFile") {
				await openCssTab(node.data.path, node.data.source);
				return;
			}
			await detail.loadNode(node);
			refreshSampleOverride();
			compose.resetForNode(node);
			await detail.renderPreview(node);
		}
		const sampleOverridden = ref(false);
		async function refreshSampleOverride() {
			const n = selected.value;
			if (!n || n.kind !== "version" || !n.data.samplePath || n.data.source !== "system") {
				sampleOverridden.value = false;
				return;
			}
			try {
				sampleOverridden.value = (await api("content:sampleOverrideState", {
					source: n.data.source,
					file: n.data.samplePath
				})).overridden;
			} catch {
				sampleOverridden.value = false;
			}
		}
		/** 恢复系统默认示例数据 = 删除覆盖文件（危险操作，二次确认后重载详情与预览） */
		async function resetSampleOverride() {
			const n = selected.value;
			if (!n?.data.samplePath) return;
			try {
				await ElMessageBox.confirm("恢复系统默认示例数据？当前对示例数据的修改将被清除。", "恢复默认示例数据", {
					type: "warning",
					confirmButtonText: "恢复默认",
					cancelButtonText: "取消",
					closeOnClickModal: false,
					closeOnPressEscape: false
				});
			} catch {
				return;
			}
			try {
				await api("content:resetSampleOverride", {
					source: n.data.source,
					file: n.data.samplePath
				});
				ElMessage.success("已恢复系统默认示例数据");
				await detail.loadNode(n);
				compose.resetForNode(n);
				await detail.renderPreview(n);
			} catch (err) {
				ElMessage.error(`恢复失败：${err.message}`);
			}
			await refreshSampleOverride();
		}
		/** 示例数据保存（表单/数据模式恒可保存）成功后刷新覆盖层状态（「恢复默认」按钮显隐） */
		async function onSaveSample() {
			await saveSample();
			await refreshSampleOverride();
		}
		/** 复制「生成 aiHint」提示词（方案 C：使用者贴效果图+字段清单+Excel 给 LLM，粘回文本框即可） */
		async function copyAiHintPrompt() {
			try {
				await osApi().clipboardWrite(AI_HINT_GEN_PROMPT);
				ElMessage.success("已复制「生成 AI 识别提示」提示词——贴给 AI，附上效果图/字段清单/Excel，把返回的 YAML 粘回下方");
			} catch (err) {
				ElMessage.error(err.message);
			}
		}
		/** 统一组装弹框：template/fragment 场景复制/导出当前预览 HTML（#189 设计只读、预览放开） */
		async function onComposeCopy() {
			if (!previewHtml.value) {
				ElMessage.warning("当前无预览内容");
				return;
			}
			try {
				await osApi().clipboardWrite(previewHtml.value);
				ElMessage.success(`已复制当前预览代码（${previewHtml.value.length} 字符）`);
			} catch (err) {
				ElMessage.error(err.message);
			}
		}
		async function onComposeExport() {
			if (!previewHtml.value) {
				ElMessage.warning("当前无预览内容");
				return;
			}
			try {
				const save = await osApi().pickSave({
					fileName: "preview.html",
					extensions: ["html"]
				});
				if (!save) return;
				await osApi().writeText(save, previewHtml.value);
				ElMessage.success(`已导出当前预览：${save}`);
			} catch (err) {
				ElMessage.error(err.message);
			}
		}
		/**
		* 门控实时性（2026-11-24 #190）：canEditSystem 由 main 每次实时裁决（isDevFeaturesEnabled），
		* 但工具页在 KeepAlive 缓存下 onMounted 只跑一次——打包版开关「开发者模式」后回到本页若不重查，
		* 只读状态会一直滞留（用户实测：开启后全是禁用）。双保险：
		* ① onActivated（KeepAlive 重激活即触发，首挂载也触发一次）；② 订阅 app.developerMode 变更事件。
		*/
		async function refreshEditGate() {
			try {
				canEditSystem.value = (await api("system:canEdit")).canEdit;
			} catch {
				canEditSystem.value = false;
			}
		}
		/** 开发者模式订阅统一走 ui-kit useDevFeatures（D-新4）；变体语义：变更时重查主进程 system:canEdit */
		const { dispose: disposeDevFeatures } = useDevFeatures({
			readDeveloperMode: () => configApi().get("app.developerMode").then(Boolean),
			subscribeDeveloperMode: (onChange) => configOnChanged((payload) => {
				if (payload.namespace === "app" && payload.key === "developerMode") onChange();
			}),
			onRefresh: refreshEditGate,
			autoDispose: false
		});
		const genAllShots = ref(false);
		async function genAllSampleShots() {
			genAllShots.value = true;
			try {
				const r = await api("content:genAllSampleShots", {});
				if (r.failed.length) ElMessage.warning(`示例图生成完成：成功 ${r.ok}/${r.total}，失败 ${r.failed.length}（${r.failed[0]}${r.failed.length > 1 ? ` 等 ${r.failed.length} 个` : ""}，详见日志）`);
				else ElMessage.success(`全部片段示例图已生成（${r.ok}/${r.total}）`);
			} catch (err) {
				ElMessage.error(`批量生成示例图失败：${err.message}`);
			} finally {
				genAllShots.value = false;
			}
		}
		onMounted(async () => {
			document.addEventListener("mousedown", onDocMouseDown);
			loadControls();
			await refreshEditGate();
			await load();
		});
		onActivated(() => {
			refreshEditGate();
		});
		onUnmounted(() => {
			document.removeEventListener("mousedown", onDocMouseDown);
			disposeDevFeatures();
		});
		const __returned__ = {
			computed,
			onActivated,
			onMounted,
			onUnmounted,
			ref,
			ElMessage,
			ElMessageBox,
			MagicStick,
			EmptyState,
			FormHint,
			TimeText,
			useDevFeatures,
			useToolId,
			IPC_CHANNELS,
			callHostApi,
			expandFields,
			normalizeFields,
			CodeEditor,
			FieldSchemaDesigner,
			toolId,
			get compose() {
				return compose;
			},
			set compose(v) {
				compose = v;
			},
			refreshPreviewAfterChange,
			treeDomain,
			detail,
			cssTabsDomain,
			saveAsDomain,
			ctxDomain,
			canEditSystem,
			canEdit,
			loading,
			selected,
			defaultExpandedKeys,
			treeReady,
			stats,
			allCssDirs,
			setTreeRef,
			load,
			codeNameState,
			confirmCodeName,
			cancelCodeName,
			treeData,
			metaMode,
			metaText,
			sourceText,
			sampleText,
			styleText,
			previewHtml,
			previewing,
			sampleMode,
			sampleSchema,
			sampleObj,
			form,
			showForm,
			faviconHint,
			aiHintError,
			switchSampleMode,
			switchMetaMode,
			saveMeta,
			formatSource,
			saveSource,
			formatStyle,
			saveStyle,
			saveSample,
			saveFields,
			composeTemplate,
			composePlacements,
			composeOpen,
			composeHostLabel,
			hostTemplateOptions,
			composeFragmentOptions,
			composeSlotDefs,
			onHostTemplateChange,
			renderComposePreview,
			closeComposeDialog,
			placementData,
			openPlacementData,
			savePlacementData,
			cssTabs,
			activeCss,
			openCssTab,
			onCssEdit,
			formatCssTab,
			saveCss,
			saveAllCss,
			closeCssTab,
			menu,
			menuItems,
			onContextMenu,
			onDocMouseDown,
			onMenu,
			saveAsState,
			saveAsTargetOptions,
			confirmSaveAs,
			detailTab,
			controlsLoaded,
			controlMap,
			controlOptions,
			designFields,
			loadControls,
			importOpen,
			importForms,
			importLoading,
			importSel,
			openImportFromLibrary,
			onImportConfirm,
			templatePolicyOptions,
			versionDirLabel,
			faviconInherited,
			onNode,
			sampleOverridden,
			refreshSampleOverride,
			resetSampleOverride,
			onSaveSample,
			copyAiHintPrompt,
			onComposeCopy,
			onComposeExport,
			refreshEditGate,
			disposeDevFeatures,
			genAllShots,
			genAllSampleShots,
			SampleForm: SampleForm_default,
			ComposeDialog: ComposeDialog_default,
			PlacementDataDialog: PlacementDataDialog_default,
			CssTabsEditor: CssTabsEditor_default,
			SaveAsDialog: SaveAsDialog_default,
			FaviconField: FaviconField_default,
			CodeNameDialog: CodeNameDialog_default,
			get NODE_ICON() {
				return NODE_ICON;
			},
			get nodeIcon() {
				return nodeIcon;
			}
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// tools/edm-studio/src/renderer/pages/ContentManagePage.vue
var _hoisted_1$5 = { class: "system-page" };
var _hoisted_2$5 = { class: "head" };
var _hoisted_3$4 = { class: "title" };
var _hoisted_4$4 = {
	class: "title-icon",
	viewBox: "0 0 24 24",
	"aria-hidden": "true"
};
var _hoisted_5$4 = ["d"];
var _hoisted_6$4 = { class: "head-actions" };
var _hoisted_7$4 = { class: "body" };
var _hoisted_8$3 = { class: "tree-pane" };
var _hoisted_9$2 = ["d"];
var _hoisted_10$2 = { class: "node-label" };
var _hoisted_11$2 = { class: "detail-pane" };
var _hoisted_12$2 = { class: "overview" };
var _hoisted_13$1 = { class: "editor-toolbar" };
var _hoisted_14$1 = {
	key: 0,
	class: "meta-field-tip"
};
var _hoisted_15$1 = {
	key: 0,
	class: "meta-field-tip"
};
var _hoisted_16$1 = { class: "ai-hint-box" };
var _hoisted_17 = {
	key: 0,
	class: "ai-hint-error"
};
var _hoisted_18 = { class: "editor-toolbar" };
var _hoisted_19 = {
	key: 1,
	class: "sample-wrap"
};
var _hoisted_20 = { class: "editor-toolbar" };
var _hoisted_21 = ["srcdoc"];
var _hoisted_22 = { class: "editor-toolbar" };
var _hoisted_23 = { class: "editor-toolbar" };
var _hoisted_24 = ["onClick"];
var _hoisted_25 = { key: 0 };
var _hoisted_26 = {
	key: 1,
	style: { "opacity": ".5" }
};
var _hoisted_27 = {
	key: 0,
	class: "editor-toolbar",
	style: { "padding-bottom": "10px" }
};
var _hoisted_28 = {
	key: 1,
	class: "editor-toolbar",
	style: { "padding-bottom": "10px" }
};
function _sfc_render$6(_ctx, _cache, $props, $setup, $data, $options) {
	const _component_el_tag = resolveComponent("el-tag");
	const _component_el_button = resolveComponent("el-button");
	const _component_el_tree = resolveComponent("el-tree");
	const _component_el_empty = resolveComponent("el-empty");
	const _component_el_descriptions_item = resolveComponent("el-descriptions-item");
	const _component_el_descriptions = resolveComponent("el-descriptions");
	const _component_el_radio_button = resolveComponent("el-radio-button");
	const _component_el_radio_group = resolveComponent("el-radio-group");
	const _component_el_input = resolveComponent("el-input");
	const _component_el_form_item = resolveComponent("el-form-item");
	const _component_el_option = resolveComponent("el-option");
	const _component_el_select = resolveComponent("el-select");
	const _component_el_form = resolveComponent("el-form");
	const _component_el_tab_pane = resolveComponent("el-tab-pane");
	const _component_el_tabs = resolveComponent("el-tabs");
	const _component_el_table_column = resolveComponent("el-table-column");
	const _component_el_table = resolveComponent("el-table");
	const _component_el_dialog = resolveComponent("el-dialog");
	const _directive_loading = resolveDirective("loading");
	return openBlock(), createElementBlock("div", _hoisted_1$5, [
		createElementVNode("div", _hoisted_2$5, [createElementVNode("span", _hoisted_3$4, [(openBlock(), createElementBlock("svg", _hoisted_4$4, [createElementVNode("path", { d: $setup.NODE_ICON.root.path }, null, 8, _hoisted_5$4)])), _cache[30] || (_cache[30] = createTextVNode(" 内容管理 ", -1))]), createElementVNode("div", _hoisted_6$4, [
			createVNode(_component_el_tag, {
				type: $setup.canEdit ? "success" : "warning",
				size: "small"
			}, {
				default: withCtx(() => [createTextVNode(toDisplayString($setup.canEdit ? "可编辑" : "设计只读"), 1)]),
				_: 1
			}, 8, ["type"]),
			createVNode(_component_el_button, {
				size: "small",
				type: "success",
				plain: "",
				loading: $setup.genAllShots,
				onClick: $setup.genAllSampleShots
			}, {
				default: withCtx(() => [..._cache[31] || (_cache[31] = [createTextVNode("生成全部示例图", -1)])]),
				_: 1
			}, 8, ["loading"]),
			createVNode(_component_el_button, {
				size: "small",
				loading: $setup.loading,
				class: "!ml-0",
				onClick: _cache[0] || (_cache[0] = ($event) => $setup.load())
			}, {
				default: withCtx(() => [..._cache[32] || (_cache[32] = [createTextVNode("刷新", -1)])]),
				_: 1
			}, 8, ["loading"])
		])]),
		createElementVNode("div", _hoisted_7$4, [createElementVNode("div", _hoisted_8$3, [$setup.treeReady && $setup.treeData.length ? (openBlock(), createBlock(_component_el_tree, {
			key: 0,
			ref: $setup.setTreeRef,
			data: $setup.treeData,
			"node-key": "id",
			"default-expanded-keys": $setup.defaultExpandedKeys,
			"highlight-current": "",
			"expand-on-click-node": false,
			onNodeClick: _cache[1] || (_cache[1] = (data) => $setup.onNode(data)),
			onNodeContextmenu: _cache[2] || (_cache[2] = (e, data) => $setup.onContextMenu(e, data))
		}, {
			default: withCtx(({ data }) => [createElementVNode("span", { class: normalizeClass(["tree-node", `is-${String(data.kind)}`]) }, [(openBlock(), createElementBlock("svg", {
				class: "node-icon",
				viewBox: "0 0 24 24",
				"aria-hidden": "true",
				style: normalizeStyle({ color: $setup.nodeIcon(data.kind, data.data.cat).color })
			}, [createElementVNode("path", { d: $setup.nodeIcon(data.kind, data.data.cat).path }, null, 8, _hoisted_9$2)], 4)), createElementVNode("span", _hoisted_10$2, toDisplayString(data.label), 1)], 2)]),
			_: 1
		}, 8, ["data", "default-expanded-keys"])) : (openBlock(), createBlock($setup["EmptyState"], {
			key: 1,
			description: $setup.loading ? "正在加载内容…" : "暂无系统内容"
		}, null, 8, ["description"]))]), createElementVNode("div", _hoisted_11$2, [createCommentVNode(" css 文件多 tab 编辑（选中 css 文件时） "), $setup.selected?.kind === "cssFile" && $setup.cssTabs.length ? (openBlock(), createBlock($setup["CssTabsEditor"], {
			key: 0,
			active: $setup.activeCss,
			"onUpdate:active": _cache[3] || (_cache[3] = ($event) => $setup.activeCss = $event),
			tabs: $setup.cssTabs,
			"can-edit": $setup.canEdit,
			onEdit: $setup.onCssEdit,
			onFormat: $setup.formatCssTab,
			onSave: $setup.saveCss,
			onSaveAll: $setup.saveAllCss,
			onClose: $setup.closeCssTab
		}, null, 8, [
			"active",
			"tabs",
			"can-edit",
			"onEdit",
			"onFormat",
			"onSave",
			"onSaveAll",
			"onClose"
		])) : !$setup.selected ? (openBlock(), createBlock(_component_el_empty, {
			key: 1,
			description: "选择左侧节点查看 / 编辑",
			"image-size": 80,
			class: "detail-empty"
		})) : $setup.selected.kind === "root" ? (openBlock(), createElementBlock(Fragment, { key: 2 }, [createCommentVNode(" EDM 根概览 "), createElementVNode("div", _hoisted_12$2, [createVNode(_component_el_descriptions, {
			title: `${$setup.selected.data.label} 概览`,
			column: 3,
			border: ""
		}, {
			default: withCtx(() => [
				createVNode(_component_el_descriptions_item, { label: "品牌" }, {
					default: withCtx(() => [createTextVNode(toDisplayString($setup.stats.brands), 1)]),
					_: 1
				}),
				createVNode(_component_el_descriptions_item, { label: "片段族" }, {
					default: withCtx(() => [createTextVNode(toDisplayString($setup.stats.fragments), 1)]),
					_: 1
				}),
				createVNode(_component_el_descriptions_item, { label: "模板族" }, {
					default: withCtx(() => [createTextVNode(toDisplayString($setup.stats.templates), 1)]),
					_: 1
				})
			]),
			_: 1
		}, 8, ["title"]), createVNode($setup["EmptyState"], { description: $setup.canEdit ? "根节点右键可新建品牌 / 编辑内容" : "设计只读：预览 / 选片段 / 示例数据可编辑；右键「另存为」派生自定义副本" }, null, 8, ["description"])])], 2112)) : $setup.selected.kind === "cssDir" ? (openBlock(), createElementBlock(Fragment, { key: 3 }, [createCommentVNode(" css 目录：仅展开折叠入口 "), createVNode(_component_el_empty, {
			description: "点具体 css 文件进行编辑（多 tab 互相参照）；右键可复制 / 粘贴 / 新建文件 / 另存为",
			"image-size": 80
		})], 2112)) : (openBlock(), createElementBlock(Fragment, { key: 4 }, [createCommentVNode(" 品牌 / 类目 / 族 / 版本 "), createVNode(_component_el_tabs, {
			modelValue: $setup.detailTab,
			"onUpdate:modelValue": _cache[22] || (_cache[22] = ($event) => $setup.detailTab = $event),
			class: "detail-tabs"
		}, {
			default: withCtx(() => [
				createVNode(_component_el_tab_pane, {
					label: "元数据",
					name: "meta"
				}, {
					default: withCtx(() => [createElementVNode("div", _hoisted_13$1, [createVNode(_component_el_radio_group, {
						"model-value": $setup.metaMode,
						size: "small",
						onChange: _cache[4] || (_cache[4] = (m) => $setup.switchMetaMode(m))
					}, {
						default: withCtx(() => [createVNode(_component_el_radio_button, { value: "form" }, {
							default: withCtx(() => [..._cache[33] || (_cache[33] = [createTextVNode("表单", -1)])]),
							_: 1
						}), createVNode(_component_el_radio_button, { value: "data" }, {
							default: withCtx(() => [..._cache[34] || (_cache[34] = [createTextVNode("数据", -1)])]),
							_: 1
						})]),
						_: 1
					}, 8, ["model-value"]), createVNode(_component_el_button, {
						size: "small",
						type: "primary",
						disabled: !$setup.canEdit,
						class: "push-right",
						onClick: $setup.saveMeta
					}, {
						default: withCtx(() => [..._cache[35] || (_cache[35] = [createTextVNode("保存", -1)])]),
						_: 1
					}, 8, ["disabled", "onClick"])]), $setup.metaMode === "form" && $setup.showForm.base ? (openBlock(), createBlock(_component_el_form, {
						key: 0,
						"label-width": "auto",
						class: "meta-form"
					}, {
						default: withCtx(() => [
							createVNode(_component_el_form_item, {
								label: "code",
								required: ""
							}, {
								default: withCtx(() => [
									createVNode(_component_el_input, {
										modelValue: $setup.form.code,
										"onUpdate:modelValue": _cache[5] || (_cache[5] = ($event) => $setup.form.code = $event),
										disabled: !$setup.canEdit || $setup.showForm.codeReadonly
									}, null, 8, ["modelValue", "disabled"]),
									!$setup.form.code.trim() ? (openBlock(), createElementBlock("div", _hoisted_14$1, "code 必填")) : createCommentVNode("v-if", true),
									createVNode($setup["FormHint"], null, {
										default: withCtx(() => [..._cache[36] || (_cache[36] = [createTextVNode("目录名的只读镜像；重命名自动同步，后续可切换为独立业务编码", -1)])]),
										_: 1
									})
								]),
								_: 1
							}),
							createVNode(_component_el_form_item, {
								label: "名称",
								required: ""
							}, {
								default: withCtx(() => [createVNode(_component_el_input, {
									clearable: "",
									modelValue: $setup.form.name,
									"onUpdate:modelValue": _cache[6] || (_cache[6] = ($event) => $setup.form.name = $event),
									disabled: !$setup.canEdit
								}, null, 8, ["modelValue", "disabled"]), !$setup.form.name.trim() ? (openBlock(), createElementBlock("div", _hoisted_15$1, "名称必填")) : createCommentVNode("v-if", true)]),
								_: 1
							}),
							$setup.showForm.favicon ? (openBlock(), createBlock(_component_el_form_item, {
								key: 0,
								label: "图标"
							}, {
								default: withCtx(() => [createVNode($setup["FaviconField"], {
									modelValue: $setup.form.favicon,
									"onUpdate:modelValue": _cache[7] || (_cache[7] = ($event) => $setup.form.favicon = $event),
									readonly: !$setup.canEdit,
									"inherit-hint": $setup.faviconHint,
									"inherited-value": $setup.faviconInherited
								}, null, 8, [
									"modelValue",
									"readonly",
									"inherit-hint",
									"inherited-value"
								])]),
								_: 1
							})) : createCommentVNode("v-if", true),
							createVNode(_component_el_form_item, { label: "描述" }, {
								default: withCtx(() => [createVNode(_component_el_input, {
									modelValue: $setup.form.description,
									"onUpdate:modelValue": _cache[8] || (_cache[8] = ($event) => $setup.form.description = $event),
									type: "textarea",
									rows: 2,
									disabled: !$setup.canEdit
								}, null, 8, ["modelValue", "disabled"])]),
								_: 1
							}),
							$setup.showForm.tags ? (openBlock(), createBlock(_component_el_form_item, {
								key: 1,
								label: "标签"
							}, {
								default: withCtx(() => [createVNode(_component_el_select, {
									modelValue: $setup.form.tags,
									"onUpdate:modelValue": _cache[9] || (_cache[9] = ($event) => $setup.form.tags = $event),
									multiple: "",
									filterable: "",
									"allow-create": "",
									"default-first-option": "",
									clearable: "",
									disabled: !$setup.canEdit,
									placeholder: "输入后回车新增"
								}, {
									default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.form.tags, (t) => {
										return openBlock(), createBlock(_component_el_option, {
											key: t,
											value: t,
											label: t
										}, null, 8, ["value", "label"]);
									}), 128))]),
									_: 1
								}, 8, ["modelValue", "disabled"]), createVNode($setup["FormHint"], null, {
									default: withCtx(() => [..._cache[37] || (_cache[37] = [createTextVNode("自由标签，回车新建；写入 meta.yaml 的 tags", -1)])]),
									_: 1
								})]),
								_: 1
							})) : createCommentVNode("v-if", true),
							$setup.showForm.aiHint ? (openBlock(), createBlock(_component_el_form_item, {
								key: 2,
								label: "AI 识别提示"
							}, {
								default: withCtx(() => [
									createElementVNode("div", _hoisted_16$1, [createVNode(_component_el_button, {
										size: "small",
										icon: $setup.MagicStick,
										disabled: !$setup.canEdit,
										onClick: $setup.copyAiHintPrompt
									}, {
										default: withCtx(() => [..._cache[38] || (_cache[38] = [createTextVNode("复制生成提示词", -1)])]),
										_: 1
									}, 8, ["icon", "disabled"]), _cache[39] || (_cache[39] = createElementVNode("span", { class: "ai-hint-tip" }, "贴给 AI + 效果图/字段清单/Excel → 把返回的 YAML 粘到下方；留空则沿用内置判据", -1))]),
									createVNode(_component_el_input, {
										modelValue: $setup.form.aiHintText,
										"onUpdate:modelValue": _cache[10] || (_cache[10] = ($event) => $setup.form.aiHintText = $event),
										type: "textarea",
										rows: 9,
										disabled: !$setup.canEdit,
										placeholder: "name: 一句话说清这个片段\nanchors:\n  - 效果图上能逐字核对的锚点\nexcelLabel: '制作标签正则|另一个'\navoid: 什么情况不要选本族\nsplitRules:\n  - 复合字段怎么拆"
									}, null, 8, ["modelValue", "disabled"]),
									$setup.aiHintError ? (openBlock(), createElementBlock("div", _hoisted_17, toDisplayString($setup.aiHintError), 1)) : createCommentVNode("v-if", true),
									createVNode($setup["FormHint"], null, {
										default: withCtx(() => [..._cache[40] || (_cache[40] = [createTextVNode("族级配置，族下所有版本共用，新建版本无需重填；字段名以版本 fields 为准（运行时自动读取最新版本）。版本差异由示例图承担，不写版本级规则；差异大到分不清时请拆成两个族", -1)])]),
										_: 1
									})
								]),
								_: 1
							})) : createCommentVNode("v-if", true),
							$setup.showForm.policy ? (openBlock(), createElementBlock(Fragment, { key: 3 }, [createVNode(_component_el_form_item, { label: "黑名单" }, {
								default: withCtx(() => [createVNode(_component_el_select, {
									modelValue: $setup.form.policyB,
									"onUpdate:modelValue": _cache[11] || (_cache[11] = ($event) => $setup.form.policyB = $event),
									multiple: "",
									filterable: "",
									clearable: "",
									"collapse-tags": "",
									disabled: !$setup.canEdit,
									placeholder: "选择要排除的模板"
								}, {
									default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.templatePolicyOptions, (o) => {
										return openBlock(), createBlock(_component_el_option, {
											key: o.value,
											value: o.value,
											label: o.label
										}, null, 8, ["value", "label"]);
									}), 128))]),
									_: 1
								}, 8, ["modelValue", "disabled"]), createVNode($setup["FormHint"], null, {
									default: withCtx(() => [..._cache[41] || (_cache[41] = [createTextVNode("命中的模板不可用；黑名单优先", -1)])]),
									_: 1
								})]),
								_: 1
							}), createVNode(_component_el_form_item, { label: "白名单" }, {
								default: withCtx(() => [createVNode(_component_el_select, {
									modelValue: $setup.form.policyW,
									"onUpdate:modelValue": _cache[12] || (_cache[12] = ($event) => $setup.form.policyW = $event),
									multiple: "",
									filterable: "",
									clearable: "",
									"collapse-tags": "",
									disabled: !$setup.canEdit,
									placeholder: "为空 = 全部模板可用"
								}, {
									default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.templatePolicyOptions, (o) => {
										return openBlock(), createBlock(_component_el_option, {
											key: o.value,
											value: o.value,
											label: o.label
										}, null, 8, ["value", "label"]);
									}), 128))]),
									_: 1
								}, 8, ["modelValue", "disabled"]), createVNode($setup["FormHint"], null, {
									default: withCtx(() => [..._cache[42] || (_cache[42] = [createTextVNode("非空只允许名单内；版本可追加允许族排除项", -1)])]),
									_: 1
								})]),
								_: 1
							})], 64)) : createCommentVNode("v-if", true),
							$setup.showForm.version ? (openBlock(), createBlock(_component_el_form_item, {
								key: 4,
								label: "版本目录名"
							}, {
								default: withCtx(() => [createVNode(_component_el_input, {
									"model-value": $setup.versionDirLabel,
									disabled: ""
								}, null, 8, ["model-value"]), createVNode($setup["FormHint"], null, {
									default: withCtx(() => [..._cache[43] || (_cache[43] = [createTextVNode("直接回显真实目录名，default / v1 各自独立", -1)])]),
									_: 1
								})]),
								_: 1
							})) : createCommentVNode("v-if", true),
							$setup.showForm.version ? (openBlock(), createBlock(_component_el_form_item, {
								key: 5,
								label: "变更说明"
							}, {
								default: withCtx(() => [createVNode(_component_el_input, {
									modelValue: $setup.form.changelog,
									"onUpdate:modelValue": _cache[13] || (_cache[13] = ($event) => $setup.form.changelog = $event),
									type: "textarea",
									rows: 2,
									disabled: !$setup.canEdit
								}, null, 8, ["modelValue", "disabled"])]),
								_: 1
							})) : createCommentVNode("v-if", true)
						]),
						_: 1
					})) : (openBlock(), createBlock($setup["CodeEditor"], {
						key: 1,
						"model-value": $setup.metaText,
						path: `meta:${$setup.selected.data.path}`,
						language: "yaml",
						readonly: !$setup.canEdit,
						height: "calc(100% - 40px)",
						"onUpdate:modelValue": _cache[14] || (_cache[14] = (v) => $setup.metaText = v),
						onSave: $setup.saveMeta
					}, null, 8, [
						"model-value",
						"path",
						"readonly",
						"onSave"
					]))]),
					_: 1
				}),
				$setup.selected.kind === "version" ? (openBlock(), createBlock(_component_el_tab_pane, {
					key: 0,
					label: "示例数据",
					name: "sample"
				}, {
					default: withCtx(() => [createElementVNode("div", _hoisted_18, [
						createVNode(_component_el_radio_group, {
							"model-value": $setup.sampleMode,
							size: "small",
							class: "flex-nowrap",
							onChange: _cache[15] || (_cache[15] = (m) => $setup.switchSampleMode(m))
						}, {
							default: withCtx(() => [
								createVNode(_component_el_radio_button, { value: "design" }, {
									default: withCtx(() => [..._cache[44] || (_cache[44] = [createTextVNode("设计", -1)])]),
									_: 1
								}),
								createVNode(_component_el_radio_button, {
									value: "form",
									disabled: !$setup.sampleSchema.length
								}, {
									default: withCtx(() => [..._cache[45] || (_cache[45] = [createTextVNode("表单", -1)])]),
									_: 1
								}, 8, ["disabled"]),
								createVNode(_component_el_radio_button, { value: "data" }, {
									default: withCtx(() => [..._cache[46] || (_cache[46] = [createTextVNode("数据", -1)])]),
									_: 1
								})
							]),
							_: 1
						}, 8, ["model-value"]),
						$setup.sampleMode !== "design" && !$setup.sampleSchema.length ? (openBlock(), createBlock(_component_el_tag, {
							key: 0,
							size: "small",
							type: "info"
						}, {
							default: withCtx(() => [..._cache[47] || (_cache[47] = [createTextVNode("未声明 fields schema（meta.yaml fields:），仅数据模式", -1)])]),
							_: 1
						})) : $setup.sampleMode === "design" && !$setup.sampleSchema.length ? (openBlock(), createBlock(_component_el_tag, {
							key: 1,
							size: "small",
							type: "warning"
						}, {
							default: withCtx(() => [..._cache[48] || (_cache[48] = [createTextVNode("尚无字段，点「新增字段」开始设计", -1)])]),
							_: 1
						})) : createCommentVNode("v-if", true),
						$setup.sampleMode === "design" ? (openBlock(), createElementBlock(Fragment, { key: 2 }, [
							createVNode(_component_el_button, {
								size: "small",
								type: "warning",
								plain: "",
								disabled: !$setup.canEdit,
								onClick: $setup.openImportFromLibrary
							}, {
								default: withCtx(() => [..._cache[49] || (_cache[49] = [createTextVNode("从表单库导入", -1)])]),
								_: 1
							}, 8, ["disabled"]),
							createVNode($setup["FormHint"], { detail: "拖拽 ≡ 调整顺序；保存写入 meta.yaml 的 fields:" }),
							createVNode(_component_el_button, {
								size: "small",
								type: "primary",
								disabled: !$setup.canEdit,
								class: "push-right",
								onClick: $setup.saveFields
							}, {
								default: withCtx(() => [..._cache[50] || (_cache[50] = [createTextVNode("保存字段定义", -1)])]),
								_: 1
							}, 8, ["disabled", "onClick"])
						], 64)) : (openBlock(), createElementBlock(Fragment, { key: 3 }, [
							createCommentVNode(" 表单/数据模式恒可保存（2026-11-24 #189）：设计只读的系统内容写 userData 覆盖层，「恢复默认」删覆盖即还原 "),
							$setup.sampleOverridden ? (openBlock(), createBlock(_component_el_tag, {
								key: 0,
								size: "small",
								type: "warning"
							}, {
								default: withCtx(() => [..._cache[51] || (_cache[51] = [createTextVNode("已自定义", -1)])]),
								_: 1
							})) : createCommentVNode("v-if", true),
							$setup.sampleOverridden ? (openBlock(), createBlock(_component_el_button, {
								key: 1,
								size: "small",
								type: "warning",
								plain: "",
								onClick: $setup.resetSampleOverride
							}, {
								default: withCtx(() => [..._cache[52] || (_cache[52] = [createTextVNode("恢复默认", -1)])]),
								_: 1
							})) : createCommentVNode("v-if", true),
							$setup.sampleOverridden ? (openBlock(), createBlock($setup["FormHint"], {
								key: 2,
								detail: "示例数据改动存于覆盖层（userData），不影响系统自带文件；恢复默认=删除覆盖"
							}, {
								default: withCtx(() => [..._cache[53] || (_cache[53] = [createTextVNode("示例数据已覆盖系统默认", -1)])]),
								_: 1
							})) : createCommentVNode("v-if", true),
							createVNode(_component_el_button, {
								size: "small",
								type: "primary",
								class: "push-right",
								onClick: $setup.onSaveSample
							}, {
								default: withCtx(() => [..._cache[54] || (_cache[54] = [createTextVNode("保存", -1)])]),
								_: 1
							})
						], 64))
					]), $setup.sampleMode === "design" ? (openBlock(), createBlock($setup["FieldSchemaDesigner"], {
						key: 0,
						modelValue: $setup.designFields,
						"onUpdate:modelValue": _cache[16] || (_cache[16] = ($event) => $setup.designFields = $event),
						readonly: !$setup.canEdit,
						controls: $setup.controlOptions
					}, null, 8, [
						"modelValue",
						"readonly",
						"controls"
					])) : $setup.sampleMode === "form" && $setup.sampleSchema.length ? (openBlock(), createElementBlock("div", _hoisted_19, [createVNode($setup["SampleForm"], {
						modelValue: $setup.sampleObj,
						"onUpdate:modelValue": _cache[17] || (_cache[17] = ($event) => $setup.sampleObj = $event),
						fields: $setup.sampleSchema
					}, null, 8, ["modelValue", "fields"])])) : (openBlock(), createBlock($setup["CodeEditor"], {
						key: 2,
						"model-value": $setup.sampleText,
						path: `sample:${$setup.selected.data.path}`,
						language: "yaml",
						height: "calc(100% - 40px)",
						"onUpdate:modelValue": _cache[18] || (_cache[18] = (v) => $setup.sampleText = v),
						onSave: $setup.onSaveSample
					}, null, 8, ["model-value", "path"]))]),
					_: 1
				})) : createCommentVNode("v-if", true),
				$setup.selected.kind === "version" ? (openBlock(), createBlock(_component_el_tab_pane, {
					key: 1,
					label: "预览",
					name: "preview"
				}, {
					default: withCtx(() => [createElementVNode("div", _hoisted_20, [
						createCommentVNode(" 选片段/组合纯内存不落盘，设计只读也放开（2026-11-24 #189：不放开则打包版无法看组合效果） "),
						createVNode(_component_el_button, {
							size: "small",
							type: "primary",
							plain: "",
							onClick: _cache[19] || (_cache[19] = ($event) => $setup.composeOpen = true)
						}, {
							default: withCtx(() => [..._cache[55] || (_cache[55] = [createTextVNode("片段布局配置", -1)])]),
							_: 1
						}),
						createVNode($setup["FormHint"], { inline: "" }, {
							default: withCtx(() => [createTextVNode("布局 " + toDisplayString($setup.composePlacements.length) + " 项 · 宿主模板：" + toDisplayString($setup.composeHostLabel), 1)]),
							_: 1
						}),
						createVNode(_component_el_button, {
							size: "small",
							type: "success",
							plain: "",
							loading: $setup.previewing,
							class: "push-right",
							onClick: $setup.renderComposePreview
						}, {
							default: withCtx(() => [..._cache[56] || (_cache[56] = [createTextVNode("刷新预览", -1)])]),
							_: 1
						}, 8, ["loading", "onClick"])
					]), $setup.previewHtml ? (openBlock(), createElementBlock("iframe", {
						key: 0,
						class: "preview",
						srcdoc: $setup.previewHtml
					}, null, 8, _hoisted_21)) : (openBlock(), createBlock(_component_el_empty, {
						key: 1,
						description: "点「片段布局配置」选宿主模板与片段摆放；「刷新预览」为本版本单渲效果",
						"image-size": 60
					}))]),
					_: 1
				})) : createCommentVNode("v-if", true),
				$setup.selected.kind === "version" ? (openBlock(), createBlock(_component_el_tab_pane, {
					key: 2,
					label: "源码",
					name: "source"
				}, {
					default: withCtx(() => [createElementVNode("div", _hoisted_22, [
						createVNode($setup["FormHint"], { detail: "在 njk 源码写 <link rel=\"stylesheet\" href=\"@root/css/xxx.css\"> 引入 css：@root/=当前来源根（系统自带或自定义，一般用这个）；@system/=系统根；@custom/=自定义根；./=当前版本目录。禁止 ..，外链会被跳过。内联 css 也可直接写在 <style> 内。" }, {
							default: withCtx(() => [..._cache[57] || (_cache[57] = [createTextVNode("内联 css 也可写在 njk 的 <style> 内", -1)])]),
							_: 1
						}),
						createVNode(_component_el_button, {
							size: "small",
							type: "warning",
							plain: "",
							icon: $setup.MagicStick,
							disabled: !$setup.canEdit,
							class: "push-right",
							onClick: $setup.formatSource
						}, {
							default: withCtx(() => [..._cache[58] || (_cache[58] = [createTextVNode("格式化", -1)])]),
							_: 1
						}, 8, [
							"icon",
							"disabled",
							"onClick"
						]),
						createVNode(_component_el_button, {
							size: "small",
							type: "primary",
							disabled: !$setup.canEdit,
							class: "!ml-0",
							onClick: $setup.saveSource
						}, {
							default: withCtx(() => [..._cache[59] || (_cache[59] = [createTextVNode("保存", -1)])]),
							_: 1
						}, 8, ["disabled", "onClick"])
					]), createVNode($setup["CodeEditor"], {
						"model-value": $setup.sourceText,
						path: `source:${$setup.selected.data.path}`,
						language: "njk",
						readonly: !$setup.canEdit,
						height: "calc(100% - 40px)",
						"onUpdate:modelValue": _cache[20] || (_cache[20] = (v) => $setup.sourceText = v),
						onSave: $setup.saveSource
					}, null, 8, [
						"model-value",
						"path",
						"readonly",
						"onSave"
					])]),
					_: 1
				})) : createCommentVNode("v-if", true),
				$setup.selected.kind === "version" ? (openBlock(), createBlock(_component_el_tab_pane, {
					key: 3,
					label: "样式",
					name: "style"
				}, {
					default: withCtx(() => [createElementVNode("div", _hoisted_23, [
						createVNode($setup["FormHint"], null, {
							default: withCtx(() => [..._cache[60] || (_cache[60] = [createTextVNode("内联样式：保存至版本目录 style.css，渲染时最后注入（优先级最高）；外置 css 走左树 css 目录", -1)])]),
							_: 1
						}),
						createVNode(_component_el_button, {
							size: "small",
							type: "warning",
							plain: "",
							icon: $setup.MagicStick,
							disabled: !$setup.canEdit,
							class: "push-right",
							onClick: $setup.formatStyle
						}, {
							default: withCtx(() => [..._cache[61] || (_cache[61] = [createTextVNode("格式化", -1)])]),
							_: 1
						}, 8, [
							"icon",
							"disabled",
							"onClick"
						]),
						createVNode(_component_el_button, {
							size: "small",
							type: "primary",
							disabled: !$setup.canEdit,
							class: "!ml-0",
							onClick: $setup.saveStyle
						}, {
							default: withCtx(() => [..._cache[62] || (_cache[62] = [createTextVNode("保存", -1)])]),
							_: 1
						}, 8, ["disabled", "onClick"])
					]), createVNode($setup["CodeEditor"], {
						"model-value": $setup.styleText,
						path: `style:${$setup.selected.data.path}`,
						language: "css",
						readonly: !$setup.canEdit,
						height: "calc(100% - 40px)",
						"onUpdate:modelValue": _cache[21] || (_cache[21] = (v) => $setup.styleText = v),
						onSave: $setup.saveStyle
					}, null, 8, [
						"model-value",
						"path",
						"readonly",
						"onSave"
					])]),
					_: 1
				})) : createCommentVNode("v-if", true)
			]),
			_: 1
		}, 8, ["modelValue"])], 2112))])]),
		createCommentVNode(" 右键菜单 "),
		(openBlock(), createBlock(Teleport, { to: "body" }, [$setup.menu ? (openBlock(), createElementBlock("div", {
			key: 0,
			class: "ctx-menu",
			style: normalizeStyle({
				left: `${$setup.menu.x}px`,
				top: `${$setup.menu.y}px`
			})
		}, [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.menuItems, (item) => {
			return openBlock(), createElementBlock("div", {
				key: item.key,
				class: normalizeClass(["ctx-item", { danger: item.danger }]),
				onClick: withModifiers(($event) => $setup.onMenu(item.key), ["stop"])
			}, toDisplayString(item.label), 11, _hoisted_24);
		}), 128))], 4)) : createCommentVNode("v-if", true)])),
		createCommentVNode(" 另存为弹框（R24；状态与确认逻辑在 useSaveAs 域） "),
		createVNode($setup["SaveAsDialog"], {
			state: $setup.saveAsState,
			"target-options": $setup.saveAsTargetOptions,
			"css-dirs": $setup.allCssDirs,
			onConfirm: $setup.confirmSaveAs
		}, null, 8, [
			"state",
			"target-options",
			"css-dirs",
			"onConfirm"
		]),
		createVNode($setup["CodeNameDialog"], {
			state: $setup.codeNameState,
			onConfirm: $setup.confirmCodeName,
			onCancel: $setup.cancelCodeName
		}, null, 8, [
			"state",
			"onConfirm",
			"onCancel"
		]),
		createCommentVNode(" 从表单库导入弹框（plans/13 阶段 D）：列出表单库定义，选中后物化展开写入设计器 "),
		createVNode(_component_el_dialog, {
			modelValue: $setup.importOpen,
			"onUpdate:modelValue": _cache[25] || (_cache[25] = ($event) => $setup.importOpen = $event),
			title: "从表单库导入",
			width: "640px",
			"close-on-click-modal": false,
			"close-on-press-escape": false
		}, {
			footer: withCtx(() => [createVNode(_component_el_button, { onClick: _cache[24] || (_cache[24] = ($event) => $setup.importOpen = false) }, {
				default: withCtx(() => [..._cache[64] || (_cache[64] = [createTextVNode("取消", -1)])]),
				_: 1
			}), createVNode(_component_el_button, {
				type: "primary",
				onClick: $setup.onImportConfirm
			}, {
				default: withCtx(() => [..._cache[65] || (_cache[65] = [createTextVNode("导入", -1)])]),
				_: 1
			})]),
			default: withCtx(() => [withDirectives((openBlock(), createBlock(_component_el_table, {
				data: $setup.importForms,
				size: "small",
				height: "320px",
				"highlight-current-row": "",
				onCurrentChange: _cache[23] || (_cache[23] = (row) => $setup.importSel = row)
			}, {
				default: withCtx(() => [
					createVNode(_component_el_table_column, {
						prop: "name",
						label: "表单名称",
						"min-width": "160",
						"show-overflow-tooltip": ""
					}),
					createVNode(_component_el_table_column, {
						prop: "description",
						label: "描述",
						"min-width": "160",
						"show-overflow-tooltip": ""
					}, {
						default: withCtx(({ row }) => [row.description ? (openBlock(), createElementBlock("span", _hoisted_25, toDisplayString(row.description), 1)) : (openBlock(), createElementBlock("span", _hoisted_26, "—"))]),
						_: 1
					}),
					createVNode(_component_el_table_column, {
						label: "字段数",
						width: "80",
						align: "center"
					}, {
						default: withCtx(({ row }) => [createTextVNode(toDisplayString((row.fields ?? []).length), 1)]),
						_: 1
					}),
					createVNode(_component_el_table_column, {
						label: "引用控件",
						width: "90",
						align: "center"
					}, {
						default: withCtx(({ row }) => [createTextVNode(toDisplayString((row.controlsUsed ?? []).length), 1)]),
						_: 1
					}),
					createVNode(_component_el_table_column, {
						label: "更新时间",
						width: "150"
					}, {
						default: withCtx(({ row }) => [createVNode($setup["TimeText"], { value: row.updatedAt }, null, 8, ["value"])]),
						_: 1
					})
				]),
				_: 1
			}, 8, ["data"])), [[_directive_loading, $setup.importLoading]]), createVNode($setup["FormHint"], { inline: "" }, {
				default: withCtx(() => [..._cache[63] || (_cache[63] = [createTextVNode("导入会把复合控件引用物化展开为普通字段（meta.yaml 不携带引用）；已有字段将被覆盖前会二次确认", -1)])]),
				_: 1
			})]),
			_: 1
		}, 8, ["modelValue"]),
		createCommentVNode(" placement 独立数据编辑（Q12；#200 双 tab：表单/JSON 统一组件） "),
		createVNode($setup["PlacementDataDialog"], {
			open: $setup.placementData.open,
			fields: $setup.placementData.fields,
			data: $setup.placementData.data,
			"onUpdate:open": _cache[26] || (_cache[26] = (v) => $setup.placementData.open = v),
			onSave: $setup.savePlacementData
		}, null, 8, [
			"open",
			"fields",
			"data",
			"onSave"
		]),
		createCommentVNode(" 统一组装弹框（2026-11-25 三场景整合：template/fragment 外部受控，复用 ComposeDialog） "),
		createVNode($setup["ComposeDialog"], {
			visible: $setup.composeOpen,
			scene: $setup.selected?.data.cat === "fragment" ? "fragment" : "template",
			title: "片段布局配置",
			slots: $setup.composeSlotDefs,
			"fragment-options": $setup.composeFragmentOptions,
			placements: $setup.composePlacements,
			"preview-html": $setup.previewHtml,
			"onUpdate:visible": _cache[28] || (_cache[28] = (v) => {
				$setup.composeOpen = v;
				if (!v) $setup.closeComposeDialog();
			}),
			"onUpdate:placements": _cache[29] || (_cache[29] = (v) => $setup.composePlacements = v),
			onEditData: $setup.openPlacementData,
			onConfirm: $setup.closeComposeDialog,
			onExport: $setup.onComposeExport,
			onCopy: $setup.onComposeCopy
		}, {
			"selector-extra": withCtx(() => [$setup.selected?.data.cat === "fragment" ? (openBlock(), createElementBlock("div", _hoisted_27, [createVNode($setup["FormHint"], { inline: "" }, {
				default: withCtx(() => [..._cache[66] || (_cache[66] = [createTextVNode("宿主模板", -1)])]),
				_: 1
			}), createVNode(_component_el_select, {
				size: "small",
				filterable: "",
				style: { "width": "300px" },
				"model-value": $setup.composeTemplate,
				placeholder: "选择宿主模板（组合预览）",
				"onUpdate:modelValue": _cache[27] || (_cache[27] = (v) => {
					$setup.composeTemplate = v;
					$setup.onHostTemplateChange(v);
				})
			}, {
				default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.hostTemplateOptions, (t) => {
					return openBlock(), createBlock(_component_el_option, {
						key: t.id,
						value: t.id,
						label: t.label
					}, null, 8, ["value", "label"]);
				}), 128))]),
				_: 1
			}, 8, ["model-value"])])) : (openBlock(), createElementBlock("div", _hoisted_28, [createVNode($setup["FormHint"], { inline: "" }, {
				default: withCtx(() => [..._cache[67] || (_cache[67] = [createTextVNode("拖入片段布局（拖拽 ≡ 区块内排序），模板 css + 片段 css 就近合并看真实效果；片段始终使用示例数据", -1)])]),
				_: 1
			})]))]),
			_: 1
		}, 8, [
			"visible",
			"scene",
			"slots",
			"fragment-options",
			"placements",
			"preview-html",
			"onEditData",
			"onConfirm"
		])
	]);
}
var ContentManagePage_default = /*#__PURE__*/ _plugin_vue_export_helper_default(ContentManagePage_vue_vue_type_script_setup_true_lang_default, [
	["render", _sfc_render$6],
	["__scopeId", "data-v-7dd27a17"],
	["__file", "D:/workspace/code/sshk-tools/tools/edm-studio/src/renderer/pages/ContentManagePage.vue"]
]);
// tools/edm-studio/src/renderer/pages/MailsPage.vue?vue&type=script&setup=true&lang.ts
init_tool_api();
var { withAsyncContext: _withAsyncContext, defineComponent: _defineComponent$5 } = window.SSHK;
/**
* 邮件管理页（2026-11-25 重构）：
* 表格 9 列（邮件名/操作固定列），行操作 6 项（内联 分享/编辑/组装，更多 导出/另存为/删除）。
* 新增/编辑只填邮件名（去分步），确认后新邮件自动进组装弹框（Q3）；组装/预览/导出/复制统一走 ComposeDialog。
* 分享：顶层=所有列表项（root=outputs），行级=每封独立 root（Q5）；分享状态区分顶层/行级并可复制链接。
* 导出四形态+截图：template（模板源码）/assembled/inlined/final/screenshot.webp，单封与批量均以邮件名为目录打 zip（修订 14）。
*/
var MailsPage_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$5({
	__name: "MailsPage",
	async setup(__props, { expose: __expose }) {
		__expose();
		let __temp, __restore;
		const { computed, onMounted, reactive, ref, watch } = window.SSHK;
		const { ElMessage, ElMessageBox } = window.SSHK.ep;
		const { EmptyState, ListPageShell, ListPagination, TableOpsColumn, TimeText, useTablePage, useToolId } = window.SSHK.uiKit;
		const { ShareDialog, readShareTicket } = ([__temp, __restore] = _withAsyncContext(() => window.SSHK.loadShareCoreUi()), __temp = await __temp, __restore(), __temp);
		const { EDM_OUTPUT_FILES, IPC_CHANNELS, inMsRange, isExpiresAlive, toFileName, callHostApi } = window.SSHK.shared;
		const toolId = useToolId();
		const editorOpen = ref(false);
		const editorMail = ref(null);
		const table = useTablePage({
			fetch: async () => mails.value,
			rowKey: (r) => r._id,
			filters: () => ({
				kw: "",
				origin: "all",
				brand: "all",
				dateRange: null
			}),
			clientFilter: (list, f) => {
				const k = f.kw.trim().toLowerCase();
				return list.filter((row) => {
					if (k && !row.name.toLowerCase().includes(k)) return false;
					if (f.origin !== "all" && (row.origin ?? "custom") !== f.origin) return false;
					if (f.brand !== "all" && row.brandId !== f.brand) return false;
					if (f.dateRange) {
						if (!row.lastGeneratedAt) return false;
						if (!inMsRange(row.lastGeneratedAt, f.dateRange[0], f.dateRange[1])) return false;
					}
					return true;
				});
			},
			selection: true
		});
		const rowKey = table.rowKey;
		const selection = table.selection;
		watch(mails, () => {
			table.refresh().then(() => selection.prune(new Set(mails.value.map(rowKey))));
		});
		function syncSelection(tableRows) {
			selection.clear();
			selection.selectMany(tableRows.map(rowKey));
		}
		function brandLabel(brandId) {
			const b = brands.value.find((x) => x._id === brandId);
			return b ? b.name : brandId.slice(0, 10) + "…";
		}
		function tplVersionLabel(tvId) {
			const v = tplVersionsAll.value.find((t) => t._id === tvId);
			return v ? v.label ?? `v${v.version}` : tvId.slice(0, 12) + "…";
		}
		function tplName(tvId) {
			const v = tplVersionsAll.value.find((t) => t._id === tvId);
			return v ? templates.value.find((t) => t._id === v.templateId)?.name ?? "—" : "—";
		}
		const brandOptions = computed(() => {
			const map = /* @__PURE__ */ new Map();
			for (const b of brands.value) map.set(b._id, b.name);
			return [...map].map(([value, label]) => ({
				value,
				label
			}));
		});
		const nameDialog = reactive({
			open: false,
			editing: null,
			name: "",
			saving: false
		});
		function openEditor(row) {
			if (row) Object.assign(nameDialog, {
				open: true,
				editing: row,
				name: row.name
			});
			else Object.assign(nameDialog, {
				open: true,
				editing: null,
				name: ""
			});
		}
		async function onNameConfirm() {
			const name = nameDialog.name.trim();
			if (!name) {
				ElMessage.warning("邮件名称必填");
				return;
			}
			nameDialog.saving = true;
			try {
				if (nameDialog.editing) {
					await api("mail:rename", {
						_id: nameDialog.editing._id,
						name
					});
					await loadMails();
					nameDialog.open = false;
					ElMessage.success("邮件名称已更新");
				} else {
					const created = await api("mail:save", {
						name,
						origin: "custom",
						brandId: "",
						templateVersionId: "",
						bindings: [],
						data: {}
					});
					await loadMails();
					nameDialog.open = false;
					editorMail.value = created;
					editorOpen.value = true;
				}
			} catch (err) {
				ElMessage.error(err.message);
			} finally {
				nameDialog.saving = false;
			}
		}
		/** 组装弹框 saved 回调：刷新列表（新建邮件在弹框内选品牌/模板后落库） */
		async function onEditorSaved() {
			await loadMails();
		}
		/** 刷新内容索引：assets/edm 新增/改动版本后，重新播种 DB 并重读 store，组装下拉即时可见（免重启） */
		const reseeding = ref(false);
		async function onReseed() {
			if (reseeding.value) return;
			reseeding.value = true;
			try {
				await refreshAll();
				ElMessage.success("内容索引已刷新");
			} catch (err) {
				ElMessage.error(`刷新失败：${err.message}`);
			} finally {
				reseeding.value = false;
			}
		}
		/** 另存为（§4.6）：以某邮件为基础新建，确认后打开组装弹框快速修改 */
		const saveAsDialog = reactive({
			open: false,
			source: null,
			name: "",
			saving: false
		});
		function openSaveAs(row) {
			Object.assign(saveAsDialog, {
				open: true,
				source: row,
				name: `${row.name} 副本`,
				saving: false
			});
		}
		async function onSaveAsConfirm() {
			const name = saveAsDialog.name.trim();
			if (!name) {
				ElMessage.warning("名称必填");
				return;
			}
			const src = saveAsDialog.source;
			if (!src) return;
			saveAsDialog.saving = true;
			try {
				const created = await api("mail:save", {
					name,
					origin: src.origin ?? "custom",
					brandId: src.brandId,
					templateVersionId: src.templateVersionId,
					bindings: src.bindings ?? [],
					data: src.data ?? {}
				});
				await loadMails();
				saveAsDialog.open = false;
				editorMail.value = created;
				editorOpen.value = true;
				ElMessage.success("已另存为新邮件，可快速修改");
			} catch (err) {
				ElMessage.error(err.message);
			} finally {
				saveAsDialog.saving = false;
			}
		}
		async function exportMail(row) {
			try {
				if (!row.outputs?.final) {
					ElMessage.warning("该邮件尚未生成产物");
					return;
				}
				const save = await osApi().pickSave({
					fileName: `${row.name || "mail"}.zip`,
					extensions: ["zip"]
				});
				if (!save) return;
				const res = await api("mail:export", {
					ids: [row._id],
					outPath: save
				});
				ElMessage.success(`已导出 ${res.count} 封（含四形态+截图）：${res.outPath}`);
			} catch (err) {
				ElMessage.error(err.message);
			}
		}
		function selectedRows() {
			return mails.value.filter((m) => selection.has(m._id));
		}
		async function batchExport() {
			try {
				const rows = selectedRows().filter((row) => row.outputs?.final);
				if (rows.length === 0) {
					ElMessage.warning("请先勾选已生成产物的邮件");
					return;
				}
				const save = await osApi().pickSave({
					fileName: `sshk-mails-${toFileName()}.zip`,
					extensions: ["zip"]
				});
				if (!save) return;
				const res = await api("mail:export", {
					ids: rows.map((r) => r._id),
					outPath: save
				});
				ElMessage.success(`已批量导出 ${res.count} 封（zip 含四形态+截图）：${res.outPath}`);
			} catch (err) {
				ElMessage.error(err.message);
			}
		}
		async function batchRemove() {
			const rows = selectedRows();
			if (rows.length === 0) {
				ElMessage.warning("请先勾选要删除的邮件");
				return;
			}
			try {
				await ElMessageBox.confirm(`确定删除选中的 ${rows.length} 封邮件？记录将归档。`, "批量删除", {
					type: "warning",
					confirmButtonText: "删除",
					cancelButtonText: "取消",
					closeOnClickModal: false,
					closeOnPressEscape: false
				});
			} catch {
				return;
			}
			for (const row of rows) await api("mail:remove", { _id: row._id });
			await loadMails();
			ElMessage.success(`已删除 ${rows.length} 封邮件`);
		}
		const SHARE_LIST_SPEC = {
			group: "shareHub",
			method: "list",
			channel: IPC_CHANNELS.shareHubList,
			label: "分享路由列表"
		};
		/** 分享路由快照：localStorage 票非响应式 + topRoot 是普通变量，必须靠此 ref 建立响应式依赖，
		*  否则 ShareDialog 创建/撤销/重新生成后 shareState 不会重算（badge-studio 2026-11-18 同坑实测） */
		const shareRoutes = ref([]);
		async function refreshShareRoutes() {
			try {
				shareRoutes.value = await callHostApi(SHARE_LIST_SPEC, toolId.value);
			} catch {
				shareRoutes.value = [];
			}
		}
		function onShareChanged() {
			refreshShareRoutes();
		}
		function routeAlive(id) {
			return shareRoutes.value.some((r) => r.id === id && isExpiresAlive(r.expiresAt));
		}
		const shareDialog = reactive({
			open: false,
			root: "",
			entry: "",
			label: "邮件产物",
			loading: false,
			mailId: ""
		});
		let topRoot = "";
		async function resolveTopRoot() {
			if (topRoot) return topRoot;
			try {
				topRoot = (await api("share:resolve")).root;
			} catch {
				topRoot = "";
			}
			return topRoot;
		}
		async function openShare(row) {
			shareDialog.loading = true;
			try {
				const resolved = await api("share:resolve", row ? { mailId: row._id } : {});
				Object.assign(shareDialog, {
					open: true,
					root: resolved.root,
					entry: resolved.entry,
					label: resolved.label,
					mailId: row?._id ?? ""
				});
				if (!row) topRoot = resolved.root;
			} catch (err) {
				ElMessage.error(err.message);
			} finally {
				shareDialog.loading = false;
			}
		}
		/** 行产物相对路径（与主进程 share:resolve 同一口径）：<mailId>/final.html */
		function rowEntry(row) {
			return [row._id, EDM_OUTPUT_FILES.final].join("/");
		}
		/** 校验票对应路由仍存活（撤销/过期不复制死链）；list 不可用时退化为信任本地未过期票 */
		async function findAliveRoute(ticket) {
			if (!ticket || !isExpiresAlive(ticket.expiresAt)) return null;
			try {
				return (await callHostApi(SHARE_LIST_SPEC, toolId.value)).find((r) => r.id === ticket.id && isExpiresAlive(r.expiresAt)) ?? null;
			} catch {
				return {
					id: ticket.id,
					token: ticket.token,
					urls: [],
					expiresAt: ticket.expiresAt,
					password: ""
				};
			}
		}
		/** 拼「前缀 + 相对路径」直达链接：路径逐段编码（中文/空格），带口令补 ?ak= 放末尾（内核每请求必校） */
		function buildShareUrl(prefix, relPath, route) {
			return prefix.replace(/\/+$/, "") + "/" + relPath.split("/").map(encodeURIComponent).join("/") + (route && typeof route.password === "string" && route.password ? `?ak=${encodeURIComponent(route.password)}` : "");
		}
		/** 分享状态：未分享 / 已分享(顶层) / 已分享(行级)；按四元组键读票（顶层 label=邮件产物 entry=''，行级=单封邮件产物 entry=<id>/final.html） */
		function shareState(row) {
			shareRoutes.value;
			const root = topRoot;
			if (!root) return "none";
			const top = readShareTicket(toolId.value, "邮件产物", root, "");
			const own = readShareTicket(toolId.value, "单封邮件产物", root, rowEntry(row));
			if (own && routeAlive(own.id)) return "row";
			if (top && routeAlive(top.id)) return "top";
			return "none";
		}
		/** 行级「复制链接」（用户口径）：自己的票 entry 已指向产物 → 直接复制；否则顶层公用前缀 + 本行文件名 → 直达链接。绝不复制裸前缀（目录页 404） */
		async function copyShareLink(row) {
			const root = topRoot;
			if (!root) {
				ElMessage.warning("请先生成邮件产物");
				return;
			}
			const own = readShareTicket(toolId.value, "单封邮件产物", root, rowEntry(row));
			const ownRoute = await findAliveRoute(own);
			if (own?.urls[0] && ownRoute) {
				await osApi().clipboardWrite(buildShareUrl(own.urls[0], "", ownRoute));
				ElMessage.success("已复制本邮件的专属分享链接");
				return;
			}
			const top = readShareTicket(toolId.value, "邮件产物", root, "");
			const topRoute = await findAliveRoute(top);
			if (top?.urls[0] && topRoute) {
				await osApi().clipboardWrite(buildShareUrl(top.urls[0], rowEntry(row), topRoute));
				ElMessage.success("已复制分享链接（公用前缀 + 本邮件）");
				return;
			}
			ElMessage.warning("还没有可用分享：点「分享产物」生成公用链接，或点本行「分享」单独分享");
		}
		onMounted(() => {
			resolveTopRoot();
			refreshShareRoutes();
			loadMails();
		});
		watch(mails, () => {
			resolveTopRoot();
			refreshShareRoutes();
		});
		const ops = computed(() => [
			{
				key: "share",
				label: "分享",
				type: "success"
			},
			{
				key: "edit",
				label: "编辑",
				type: "primary"
			},
			{
				key: "compose",
				label: "组装",
				type: "primary"
			}
		]);
		const moreOps = [
			{
				key: "export",
				label: "导出",
				type: "warning"
			},
			{
				key: "saveAs",
				label: "另存为",
				type: "warning"
			},
			{
				key: "delete",
				label: "删除",
				type: "danger"
			}
		];
		function onAction(key, row) {
			if (key === "share") openShare(row);
			else if (key === "edit") openEditor(row);
			else if (key === "compose") {
				editorMail.value = row;
				editorOpen.value = true;
			} else if (key === "export") exportMail(row);
			else if (key === "saveAs") openSaveAs(row);
			else if (key === "delete") confirmRemove("删除邮件", row.name, async () => {
				await api("mail:remove", { _id: row._id });
				await loadMails();
			});
		}
		const __returned__ = {
			computed,
			onMounted,
			reactive,
			ref,
			watch,
			ElMessage,
			ElMessageBox,
			EmptyState,
			ListPageShell,
			ListPagination,
			TableOpsColumn,
			TimeText,
			useTablePage,
			useToolId,
			ShareDialog,
			readShareTicket,
			EDM_OUTPUT_FILES,
			IPC_CHANNELS,
			inMsRange,
			isExpiresAlive,
			toFileName,
			callHostApi,
			toolId,
			editorOpen,
			editorMail,
			table,
			rowKey,
			selection,
			syncSelection,
			brandLabel,
			tplVersionLabel,
			tplName,
			brandOptions,
			nameDialog,
			openEditor,
			onNameConfirm,
			onEditorSaved,
			reseeding,
			onReseed,
			saveAsDialog,
			openSaveAs,
			onSaveAsConfirm,
			exportMail,
			selectedRows,
			batchExport,
			batchRemove,
			SHARE_LIST_SPEC,
			shareRoutes,
			refreshShareRoutes,
			onShareChanged,
			routeAlive,
			shareDialog,
			get topRoot() {
				return topRoot;
			},
			set topRoot(v) {
				topRoot = v;
			},
			resolveTopRoot,
			openShare,
			rowEntry,
			findAliveRoute,
			buildShareUrl,
			shareState,
			copyShareLink,
			ops,
			moreOps,
			onAction,
			get mails() {
				return mails;
			},
			ComposeDialog: ComposeDialog_default
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// tools/edm-studio/src/renderer/pages/MailsPage.vue
var _hoisted_1$4 = { class: "f-item" };
var _hoisted_2$4 = { class: "f-item" };
var _hoisted_3$3 = { class: "f-item" };
var _hoisted_4$3 = { class: "f-item" };
var _hoisted_5$3 = { class: "muted" };
var _hoisted_6$3 = { class: "muted" };
var _hoisted_7$3 = { class: "muted" };
var _hoisted_8$2 = { class: "muted" };
function _sfc_render$5(_ctx, _cache, $props, $setup, $data, $options) {
	const _component_el_input = resolveComponent("el-input");
	const _component_el_option = resolveComponent("el-option");
	const _component_el_select = resolveComponent("el-select");
	const _component_el_date_picker = resolveComponent("el-date-picker");
	const _component_el_button = resolveComponent("el-button");
	const _component_el_divider = resolveComponent("el-divider");
	const _component_el_tooltip = resolveComponent("el-tooltip");
	const _component_el_table_column = resolveComponent("el-table-column");
	const _component_el_tag = resolveComponent("el-tag");
	const _component_el_table = resolveComponent("el-table");
	const _component_el_form_item = resolveComponent("el-form-item");
	const _component_el_form = resolveComponent("el-form");
	const _component_el_dialog = resolveComponent("el-dialog");
	return openBlock(), createBlock($setup["ListPageShell"], {
		flush: "",
		loading: $setup.table.loading.value
	}, {
		filter: withCtx(() => [
			createElementVNode("div", _hoisted_1$4, [_cache[17] || (_cache[17] = createElementVNode("span", { class: "f-label" }, "搜索", -1)), createVNode(_component_el_input, {
				modelValue: $setup.table.draft.value.kw,
				"onUpdate:modelValue": _cache[0] || (_cache[0] = ($event) => $setup.table.draft.value.kw = $event),
				size: "small",
				clearable: "",
				placeholder: "名称",
				style: { "width": "180px" },
				onKeyup: withKeys($setup.table.search, ["enter"])
			}, null, 8, ["modelValue", "onKeyup"])]),
			createElementVNode("div", _hoisted_2$4, [_cache[18] || (_cache[18] = createElementVNode("span", { class: "f-label" }, "来源", -1)), createVNode(_component_el_select, {
				modelValue: $setup.table.draft.value.origin,
				"onUpdate:modelValue": _cache[1] || (_cache[1] = ($event) => $setup.table.draft.value.origin = $event),
				size: "small",
				style: { "width": "180px" }
			}, {
				default: withCtx(() => [
					createVNode(_component_el_option, {
						label: "全部",
						value: "all"
					}),
					createVNode(_component_el_option, {
						label: "系统",
						value: "system"
					}),
					createVNode(_component_el_option, {
						label: "自定义",
						value: "custom"
					})
				]),
				_: 1
			}, 8, ["modelValue"])]),
			createElementVNode("div", _hoisted_3$3, [_cache[19] || (_cache[19] = createElementVNode("span", { class: "f-label" }, "品牌", -1)), createVNode(_component_el_select, {
				modelValue: $setup.table.draft.value.brand,
				"onUpdate:modelValue": _cache[2] || (_cache[2] = ($event) => $setup.table.draft.value.brand = $event),
				size: "small",
				filterable: "",
				style: { "width": "180px" }
			}, {
				default: withCtx(() => [createVNode(_component_el_option, {
					label: "全部",
					value: "all"
				}), (openBlock(true), createElementBlock(Fragment, null, renderList($setup.brandOptions, (b) => {
					return openBlock(), createBlock(_component_el_option, {
						key: b.value,
						label: b.label,
						value: b.value
					}, null, 8, ["label", "value"]);
				}), 128))]),
				_: 1
			}, 8, ["modelValue"])]),
			createElementVNode("div", _hoisted_4$3, [_cache[20] || (_cache[20] = createElementVNode("span", { class: "f-label" }, "生成时间", -1)), createVNode(_component_el_date_picker, {
				modelValue: $setup.table.draft.value.dateRange,
				"onUpdate:modelValue": _cache[3] || (_cache[3] = ($event) => $setup.table.draft.value.dateRange = $event),
				size: "small",
				type: "datetimerange",
				"range-separator": "至",
				"start-placeholder": "开始时间",
				"end-placeholder": "结束时间",
				"value-format": "YYYY-MM-DD HH:mm:ss",
				"default-time": [new Date(2e3, 0, 1, 0, 0, 0), new Date(2e3, 0, 1, 23, 59, 59)],
				style: { "width": "360px" }
			}, null, 8, ["modelValue", "default-time"])]),
			createVNode(_component_el_button, {
				size: "small",
				type: "primary",
				onClick: $setup.table.search
			}, {
				default: withCtx(() => [..._cache[21] || (_cache[21] = [createTextVNode("查询", -1)])]),
				_: 1
			}, 8, ["onClick"]),
			createVNode(_component_el_button, {
				size: "small",
				onClick: $setup.table.reset
			}, {
				default: withCtx(() => [..._cache[22] || (_cache[22] = [createTextVNode("重置", -1)])]),
				_: 1
			}, 8, ["onClick"])
		]),
		ops: withCtx(() => [
			createVNode(_component_el_button, {
				size: "small",
				type: "warning",
				plain: "",
				disabled: $setup.selection.count.value === 0,
				onClick: $setup.batchExport
			}, {
				default: withCtx(() => [createTextVNode("批量导出（" + toDisplayString($setup.selection.count.value) + "）", 1)]),
				_: 1
			}, 8, ["disabled"]),
			createVNode(_component_el_button, {
				size: "small",
				type: "danger",
				plain: "",
				disabled: $setup.selection.count.value === 0,
				onClick: $setup.batchRemove
			}, {
				default: withCtx(() => [createTextVNode("批量删除（" + toDisplayString($setup.selection.count.value) + "）", 1)]),
				_: 1
			}, 8, ["disabled"]),
			createVNode(_component_el_divider, { direction: "vertical" }),
			createVNode(_component_el_button, {
				size: "small",
				type: "primary",
				plain: "",
				onClick: _cache[4] || (_cache[4] = ($event) => $setup.openEditor())
			}, {
				default: withCtx(() => [..._cache[23] || (_cache[23] = [createTextVNode("新增邮件", -1)])]),
				_: 1
			}),
			createVNode(_component_el_button, {
				size: "small",
				type: "success",
				plain: "",
				loading: $setup.shareDialog.loading,
				onClick: _cache[5] || (_cache[5] = ($event) => $setup.openShare())
			}, {
				default: withCtx(() => [..._cache[24] || (_cache[24] = [createTextVNode("分享产物", -1)])]),
				_: 1
			}, 8, ["loading"]),
			createVNode(_component_el_tooltip, {
				content: "assets/edm 新增或改动版本后，重新播种数据库，让组装下拉看到最新版本（免重启）",
				placement: "top"
			}, {
				default: withCtx(() => [createVNode(_component_el_button, {
					size: "small",
					type: "warning",
					plain: "",
					loading: $setup.reseeding,
					onClick: $setup.onReseed
				}, {
					default: withCtx(() => [..._cache[25] || (_cache[25] = [createTextVNode("刷新索引", -1)])]),
					_: 1
				}, 8, ["loading"])]),
				_: 1
			})
		]),
		footer: withCtx(() => [_cache[28] || (_cache[28] = createElementVNode("span", { class: "muted foot-hint" }, "产物覆盖式 · ShareHub 安全分享（TTL/可撤销）· 导出 zip 含四形态+截图", -1)), createVNode($setup["ListPagination"], {
			page: $setup.table.page.value,
			"onUpdate:page": _cache[7] || (_cache[7] = ($event) => $setup.table.page.value = $event),
			pageSize: $setup.table.pageSize.value,
			"onUpdate:pageSize": _cache[8] || (_cache[8] = ($event) => $setup.table.pageSize.value = $event),
			total: $setup.table.total.value
		}, null, 8, [
			"page",
			"pageSize",
			"total"
		])]),
		default: withCtx(() => [
			$setup.table.data.value.length > 0 ? (openBlock(), createBlock(_component_el_table, {
				key: 0,
				data: $setup.table.data.value,
				size: "small",
				height: "100%",
				"row-key": $setup.rowKey,
				onSelectionChange: $setup.syncSelection
			}, {
				default: withCtx(() => [
					createVNode(_component_el_table_column, {
						type: "index",
						label: "#",
						width: "46",
						align: "center",
						fixed: "left",
						index: (i) => ($setup.table.page.value - 1) * $setup.table.pageSize.value + i + 1
					}, null, 8, ["index"]),
					createVNode(_component_el_table_column, {
						type: "selection",
						width: "40",
						"reserve-selection": "",
						fixed: "left"
					}),
					createVNode(_component_el_table_column, {
						prop: "name",
						label: "邮件名",
						"min-width": "128",
						fixed: "left",
						"show-overflow-tooltip": ""
					}),
					createVNode(_component_el_table_column, {
						label: "来源",
						width: "80",
						align: "center"
					}, {
						default: withCtx(({ row }) => [createVNode(_component_el_tag, {
							size: "small",
							type: row.origin === "system" ? "warning" : "info"
						}, {
							default: withCtx(() => [createTextVNode(toDisplayString(row.origin === "system" ? "系统" : "自定义"), 1)]),
							_: 2
						}, 1032, ["type"])]),
						_: 1
					}),
					createVNode(_component_el_table_column, {
						label: "品牌",
						width: "120",
						"show-overflow-tooltip": ""
					}, {
						default: withCtx(({ row }) => [createElementVNode("span", _hoisted_5$3, toDisplayString($setup.brandLabel(row.brandId)), 1)]),
						_: 1
					}),
					createVNode(_component_el_table_column, {
						label: "模板",
						width: "120",
						"show-overflow-tooltip": ""
					}, {
						default: withCtx(({ row }) => [createElementVNode("span", _hoisted_6$3, toDisplayString($setup.tplName(row.templateVersionId)), 1)]),
						_: 1
					}),
					createVNode(_component_el_table_column, {
						label: "版本",
						width: "80"
					}, {
						default: withCtx(({ row }) => [createElementVNode("span", _hoisted_7$3, toDisplayString($setup.tplVersionLabel(row.templateVersionId)), 1)]),
						_: 1
					}),
					createVNode(_component_el_table_column, {
						label: "生成时间",
						width: "128"
					}, {
						default: withCtx(({ row }) => [createVNode($setup["TimeText"], {
							value: row.lastGeneratedAt,
							placeholder: "未生成"
						}, null, 8, ["value"])]),
						_: 1
					}),
					createVNode(_component_el_table_column, {
						label: "更新时间",
						width: "128"
					}, {
						default: withCtx(({ row }) => [createVNode($setup["TimeText"], {
							value: row.updatedAt,
							placeholder: "—"
						}, null, 8, ["value"])]),
						_: 1
					}),
					createVNode(_component_el_table_column, {
						label: "分享状态",
						width: "100",
						align: "center"
					}, {
						default: withCtx(({ row }) => [createCommentVNode(" 未分享=tag；已分享=直接给「复制链接」，颜色+tip 区分公用(顶层·蓝)/私有(行级·橙) "), $setup.shareState(row) === "none" ? (openBlock(), createBlock(_component_el_tag, {
							key: 0,
							size: "small",
							type: "info",
							effect: "plain"
						}, {
							default: withCtx(() => [..._cache[26] || (_cache[26] = [createTextVNode("未分享", -1)])]),
							_: 1
						})) : (openBlock(), createBlock(_component_el_tooltip, {
							key: 1,
							content: $setup.shareState(row) === "top" ? "公用分享：全部邮件共用一个链接" : "私有分享：仅本封邮件的独立链接",
							placement: "top"
						}, {
							default: withCtx(() => [createVNode(_component_el_button, {
								size: "small",
								text: "",
								type: $setup.shareState(row) === "top" ? "primary" : "warning",
								onClick: ($event) => $setup.copyShareLink(row)
							}, {
								default: withCtx(() => [..._cache[27] || (_cache[27] = [createTextVNode("复制链接", -1)])]),
								_: 1
							}, 8, ["type", "onClick"])]),
							_: 2
						}, 1032, ["content"]))]),
						_: 1
					}),
					createVNode($setup["TableOpsColumn"], {
						actions: $setup.ops,
						more: $setup.moreOps,
						width: "180",
						fixed: "right",
						onAction: _cache[6] || (_cache[6] = (key, row) => $setup.onAction(key, row))
					}, null, 8, ["actions"])
				]),
				_: 1
			}, 8, ["data", "row-key"])) : (openBlock(), createBlock($setup["EmptyState"], {
				key: 1,
				description: $setup.mails.length === 0 ? "还没有邮件；点「新增邮件」填名称后进入组装" : "没有符合条件的邮件，试试调整筛选条件"
			}, null, 8, ["description"])),
			createVNode($setup["ComposeDialog"], {
				visible: $setup.editorOpen,
				"onUpdate:visible": _cache[9] || (_cache[9] = ($event) => $setup.editorOpen = $event),
				scene: "mail",
				mail: $setup.editorMail,
				onSaved: $setup.onEditorSaved
			}, null, 8, ["visible", "mail"]),
			createVNode(_component_el_dialog, {
				modelValue: $setup.nameDialog.open,
				"onUpdate:modelValue": _cache[12] || (_cache[12] = ($event) => $setup.nameDialog.open = $event),
				title: $setup.nameDialog.editing ? "编辑邮件名" : "新增邮件",
				width: "420px",
				"close-on-click-modal": false,
				"close-on-press-escape": false
			}, {
				footer: withCtx(() => [createVNode(_component_el_button, { onClick: _cache[11] || (_cache[11] = ($event) => $setup.nameDialog.open = false) }, {
					default: withCtx(() => [..._cache[29] || (_cache[29] = [createTextVNode("取消", -1)])]),
					_: 1
				}), createVNode(_component_el_button, {
					type: "primary",
					loading: $setup.nameDialog.saving,
					onClick: $setup.onNameConfirm
				}, {
					default: withCtx(() => [..._cache[30] || (_cache[30] = [createTextVNode("确认", -1)])]),
					_: 1
				}, 8, ["loading"])]),
				default: withCtx(() => [createVNode(_component_el_form, { "label-width": "auto" }, {
					default: withCtx(() => [createVNode(_component_el_form_item, {
						label: "邮件名",
						required: ""
					}, {
						default: withCtx(() => [createVNode(_component_el_input, {
							modelValue: $setup.nameDialog.name,
							"onUpdate:modelValue": _cache[10] || (_cache[10] = ($event) => $setup.nameDialog.name = $event),
							clearable: "",
							placeholder: "邮件名称",
							onKeyup: withKeys($setup.onNameConfirm, ["enter"])
						}, null, 8, ["modelValue"])]),
						_: 1
					})]),
					_: 1
				})]),
				_: 1
			}, 8, ["modelValue", "title"]),
			createVNode(_component_el_dialog, {
				modelValue: $setup.saveAsDialog.open,
				"onUpdate:modelValue": _cache[15] || (_cache[15] = ($event) => $setup.saveAsDialog.open = $event),
				title: "另存为新邮件",
				width: "420px",
				"close-on-click-modal": false,
				"close-on-press-escape": false
			}, {
				footer: withCtx(() => [createVNode(_component_el_button, { onClick: _cache[14] || (_cache[14] = ($event) => $setup.saveAsDialog.open = false) }, {
					default: withCtx(() => [..._cache[31] || (_cache[31] = [createTextVNode("取消", -1)])]),
					_: 1
				}), createVNode(_component_el_button, {
					type: "primary",
					loading: $setup.saveAsDialog.saving,
					onClick: $setup.onSaveAsConfirm
				}, {
					default: withCtx(() => [..._cache[32] || (_cache[32] = [createTextVNode("确认", -1)])]),
					_: 1
				}, 8, ["loading"])]),
				default: withCtx(() => [createVNode(_component_el_form, { "label-width": "auto" }, {
					default: withCtx(() => [createVNode(_component_el_form_item, {
						label: "新邮件名",
						required: ""
					}, {
						default: withCtx(() => [createVNode(_component_el_input, {
							modelValue: $setup.saveAsDialog.name,
							"onUpdate:modelValue": _cache[13] || (_cache[13] = ($event) => $setup.saveAsDialog.name = $event),
							clearable: "",
							placeholder: "新邮件名称"
						}, null, 8, ["modelValue"])]),
						_: 1
					})]),
					_: 1
				}), createElementVNode("p", _hoisted_8$2, "将以「" + toDisplayString($setup.saveAsDialog.source?.name ?? "") + "」的模板/片段/数据为基础复制，确认后进入组装快速修改。", 1)]),
				_: 1
			}, 8, ["modelValue"]),
			createVNode($setup["ShareDialog"], {
				open: $setup.shareDialog.open,
				"onUpdate:open": _cache[16] || (_cache[16] = ($event) => $setup.shareDialog.open = $event),
				"tool-id": $setup.toolId,
				label: $setup.shareDialog.label,
				"default-root": $setup.shareDialog.root,
				"default-entry": $setup.shareDialog.entry,
				onChanged: $setup.onShareChanged
			}, null, 8, [
				"open",
				"tool-id",
				"label",
				"default-root",
				"default-entry"
			])
		]),
		_: 1
	}, 8, ["loading"]);
}
var MailsPage_default = /*#__PURE__*/ _plugin_vue_export_helper_default(MailsPage_vue_vue_type_script_setup_true_lang_default, [
	["render", _sfc_render$5],
	["__scopeId", "data-v-7829020b"],
	["__file", "D:/workspace/code/sshk-tools/tools/edm-studio/src/renderer/pages/MailsPage.vue"]
]);
// tools/edm-studio/src/core/import-cut.ts
/**
* 切图相对路径 → 一级子目录名（仅一级）：`a.png`→''，`sub/a.png`→'sub'，`sub/x/a.png`→'sub'。
* 用于把一级子目录内的切图上传到「选定目标下的同名子目录」（2026-12-04 用户要求）。
*/
function cutFirstSubDir(rel) {
	const seg = String(rel ?? "").split("/").filter(Boolean);
	return seg.length > 1 ? seg[0] : "";
}
/**
* 在上传目录下追加子目录（跨平台纯函数）：
* - local：文件系统路径，保留原分隔符风格（Windows `\` / POSIX `/`），空根直接返回子目录名；
* - cloud/remote：统一 `/a/b/c` 口径（恒带前导 `/`，根 `/`）。
*/
function joinUploadDir(baseDir, subDir, type) {
	const sub = String(subDir ?? "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
	if (!sub) return String(baseDir ?? "");
	if (type === "local") {
		const root = String(baseDir ?? "").trim().replace(/[\\/]+$/, "");
		if (!root) return sub;
		return `${root}${root.includes("\\") && !root.includes("/") ? "\\" : "/"}${sub}`;
	}
	return `/${[...String(baseDir ?? "").replace(/\\/g, "/").split("/").filter(Boolean), sub].join("/")}`;
}
/**
* 按切图的一级子目录派生上传目标：子目录图片落到「选定目标 / 同名子目录」，本级图片走原目标。
* 保留 bucket 等其它字段（桶不变，只改目录）。
*/
function deriveCutTarget(base, subDir, type) {
	if (!subDir) return { ...base };
	if (type === "local") return {
		...base,
		localDir: joinUploadDir(base.localDir ?? "", subDir, "local")
	};
	if (type === "remote") return {
		...base,
		remotePath: joinUploadDir(base.remotePath ?? "", subDir, "remote")
	};
	return {
		...base,
		prefix: joinUploadDir(base.prefix ?? "", subDir, "cloud")
	};
}
// tools/edm-studio/src/core/import-llm-spec.ts
var MAX_SPEC_DEPTH = 3;
/** 字段声明 → LLM 规格（section 分隔条剔除；容器字段递归展开子结构） */
function fieldSpecOf(fields, depth = 1) {
	return fields.filter((f) => f.type !== "section").map((f) => ({
		key: f.key,
		label: f.label,
		type: f.type,
		required: f.required || void 0,
		placeholder: f.placeholder || void 0,
		itemFields: depth < MAX_SPEC_DEPTH && f.itemFields?.length ? fieldSpecOf(f.itemFields, depth + 1) : void 0,
		columns: depth < MAX_SPEC_DEPTH && f.columns?.length ? fieldSpecOf(f.columns.map((c) => ({
			key: c.key,
			label: c.label,
			type: c.cellType ?? "input"
		})), depth + 1) : void 0,
		minRows: f.minRows,
		maxRows: f.maxRows
	}));
}
/**
* 字段骨架文本（aiHint 动态判据用）：FieldDef[] → ["key(type)[sub,…]", …]，嵌套容器递归展开。
* 真相源是版本 meta.fields，改字段名后选片/回填 prompt 自动跟随，无需改提示词代码或发版。
*/
function fieldSkeletonText(fields, depth = 1) {
	return fields.filter((f) => f.key && f.type !== "section").map((f) => {
		const subDefs = f.itemFields?.length ? f.itemFields : f.columns?.length ? f.columns.map((c) => ({
			key: c.key,
			label: c.label,
			type: c.cellType ?? "input"
		})) : [];
		if (depth < MAX_SPEC_DEPTH && subDefs.length) return `${f.key}(${f.type})[${fieldSkeletonText(subDefs, depth + 1).join(",")}]`;
		return `${f.key}(${f.type})`;
	});
}
/** 骨架条目 `key(type)[sub…]` → key 与 type（用于跨版本比对同名字段结构） */
function keyTypeOf(entry) {
	const m = /^([^()[\]]+)\(([^)]+)\)/.exec(String(entry ?? ""));
	return m ? {
		key: m[1].trim(),
		type: m[2].trim()
	} : null;
}
/**
* 同族多版本字段骨架差异文本（2026-12-04 用户补充要求：族/版本命名可能不规范，
* 判据要通用——靠示例图 + 字段结构，不靠名字；尤其注意「同族多版本」与「同名字段不同结构」）。
*
* - 单版本族：一行骨架；
* - 多版本族：逐版本列出骨架，并显式标注「同名字段跨版本类型不同」（如 description 一处 input 字符串、
*   一处 repeater 复合数组），提醒按本次 target 字段清单的实际类型回填，不可混用。
* 供选片/回填两处 prompt 共用，纯函数无 DOM。
*/
function versionSkeletonText(inputs) {
	const lines = [];
	for (const fam of inputs) {
		const versions = fam.versions.filter((v) => v.skeleton.length);
		if (!versions.length) continue;
		if (versions.length === 1) {
			lines.push(`族 ${fam.family}：字段骨架=[${versions[0].skeleton.join(", ")}]`);
			continue;
		}
		lines.push(`族 ${fam.family} 共 ${versions.length} 个版本（版本名/族名可能不规范，务必按各自实际字段清单判断）：`);
		for (const v of versions) lines.push(`  · 版本 ${v.dir}：骨架=[${v.skeleton.join(", ")}]`);
		const byKey = /* @__PURE__ */ new Map();
		for (const v of versions) for (const entry of v.skeleton) {
			const kt = keyTypeOf(entry);
			if (!kt) continue;
			const arr = byKey.get(kt.key) ?? [];
			arr.push({
				dir: v.dir,
				type: kt.type
			});
			byKey.set(kt.key, arr);
		}
		for (const [key, list] of byKey) {
			if (new Set(list.map((x) => x.type)).size < 2) continue;
			lines.push(`  ⚠️ 同名字段「${key}」跨版本结构不同：${list.map((x) => `${x.dir}=${x.type}`).join("、")}——按本次字段清单的实际类型回填（字符串/复合数组不可混用）`);
		}
	}
	return lines.join("\n");
}
/** 单元格按行分组（0 基 row → 1 基），截断 maxCells 个单元格防 token 失控 */
function groupExcelRows(cells, maxCells = 500) {
	const map = /* @__PURE__ */ new Map();
	let used = 0;
	for (const c of cells) {
		if (used >= maxCells) break;
		let r = map.get(c.row);
		if (!r) {
			r = {
				row: c.row + 1,
				cells: []
			};
			map.set(c.row, r);
		}
		const cell = {
			ref: c.ref,
			value: c.value
		};
		if (c.link) cell.link = c.link;
		if (c.styles) cell.styles = c.styles;
		r.cells.push(cell);
		used++;
	}
	return [...map.values()].sort((a, b) => a.row - b.row);
}
var MERGE_COL_A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** 0 基列号 → A1 列字母（0→A, 25→Z, 26→AA）；与 import-excel 内部换算同口径 */
function mergeColLetter(col) {
	let s = "";
	for (let n = col; n >= 0; n = Math.floor(n / 26) - 1) s = MERGE_COL_A[n % 26] + s;
	return s;
}
/**
* 合并单元格事实文本（2026-12-07「看 Excel」优化）：合并范围=视觉分组的骨架，
* 区块标签横跨几列是「标签管着哪些内容」的关键归属证据（如 B3:E3 合并=「主旨栏」管整行）。
* 输出形如 "B3:E3(跨2行3列，内容='主旨栏')" 的列表；内容取左上角格原文。
* 上限 maxFacts 条防 token 失控；无合并返回空字符串。
*/
function excelMergeFacts(merges, cells, maxFacts = 30) {
	if (!merges?.length) return "";
	const valueByRef = new Map(cells.map((c) => [c.ref, c.value]));
	const lines = [];
	for (const m of merges.slice(0, maxFacts)) {
		const endRef = `${mergeColLetter(m.col + m.colSpan - 1)}${m.row + m.rowSpan}`;
		const span = m.rowSpan > 1 && m.colSpan > 1 ? `跨${m.rowSpan}行${m.colSpan}列` : m.rowSpan > 1 ? `跨${m.rowSpan}行` : `跨${m.colSpan}列`;
		const v = valueByRef.get(m.ref);
		lines.push(`${m.ref}:${endRef}(${span}${v ? `，内容='${v.slice(0, 40).replace(/[\n\r]+/g, " ")}'` : ""})`);
	}
	return lines.join("\n");
}
/** 数组类控件（值 = 数组）：与 form-schema ARRAY_TYPES 同口径 */
var ARRAY_FIELD_TYPES = /* @__PURE__ */ new Set([
	"repeater",
	"table",
	"image-list",
	"select-multi",
	"checkbox"
]);
/** JSON 字符串还原数组；单值包一层数组（仅限元素为字符串合法的控件） */
function toArray(v) {
	if (Array.isArray(v)) return v;
	if (typeof v === "string" && v.trim()) try {
		const p = JSON.parse(v);
		if (Array.isArray(p)) return p;
	} catch {}
	return v == null || v === "" ? [] : [v];
}
/**
* repeater/table 行对象规整：非对象元素尽量包装成行对象而非丢弃（2026-12-04 描述总是缺失实锤）：
* - 嵌套 repeater（如 procell image-card 的 description[value]）被模型填成字符串 → toArray 得字符串数组，
*   旧逻辑「行必须为对象」直接过滤成 [] → 描述全丢（结构性必丢，非随机）；
* - 包装规则：子字段里存在唯一文本子键（优先 key='value'，否则唯一的 input/textarea 子键）时，
*   字符串元素包装成 { <子键>: str }；无唯一文本子键的多字段 repeater 仍丢弃（无法可靠归属，宁缺毋滥）。
*/
function wrapScalarRows(arr, subDefs) {
	const textKeys = subDefs.filter((s) => s.key && [
		"input",
		"textarea",
		"richtext",
		"url",
		"number",
		"date",
		"color"
	].includes(s.type)).map((s) => s.key);
	const wrapKey = textKeys.includes("value") ? "value" : textKeys.length === 1 ? textKeys[0] : "";
	if (!wrapKey) return [];
	return arr.filter((x) => x != null && typeof x === "string" && x.trim()).map((s) => ({ [wrapKey]: s }));
}
/**
* LLM 回填值按字段类型清洗（2026-12-04 实锤修复）：
* - 数组类：repeater/table 的行必须是对象（itemFields/columns 的 key 组行），非对象行（如裸 URL 字符串）
*   一律丢弃——字符串行进渲染器会取到 String.prototype 同名函数显示成 `function link() { [native code] }`；
*   例外：子字段存在唯一文本子键时字符串行包装成对象（见 wrapScalarRows，嵌套描述 repeater 的救回通道）；
*   全部行非法 → 返回 []（调用方按空值跳过写入，宁缺毋滥）；image-list/checkbox/select-multi 元素是字符串，合法保留；
* - 标量：拒收对象/数组（防 [object Object]），返回 undefined 表示不可用。
*/
function coerceFieldValueFor(f, v) {
	if (ARRAY_FIELD_TYPES.has(f.type)) {
		const arr = toArray(v);
		if (f.type === "repeater" || f.type === "table") {
			const subDefs = f.type === "table" ? (f.columns ?? []).map((c) => ({
				key: c.key,
				label: c.label,
				type: c.cellType ?? "input"
			})) : f.itemFields ?? [];
			if (!subDefs.length) return arr.filter((x) => x != null && typeof x === "object" && !Array.isArray(x));
			const objectRows = arr.filter((x) => x != null && typeof x === "object" && !Array.isArray(x));
			return (objectRows.length ? objectRows : wrapScalarRows(arr, subDefs)).map((raw) => {
				const row = { ...raw };
				for (const sub of subDefs) {
					if (!sub.key || !sub.label || sub.label === sub.key || row[sub.key] !== void 0) continue;
					if (row[sub.label] === void 0) continue;
					row[sub.key] = row[sub.label];
					delete row[sub.label];
				}
				const out = { ...row };
				for (const sub of subDefs) {
					if (!sub.key || sub.type === "section" || out[sub.key] === void 0) continue;
					const cleaned = coerceFieldValueFor(sub, out[sub.key]);
					if (cleaned === void 0) delete out[sub.key];
					else out[sub.key] = cleaned;
				}
				return out;
			}).filter((row) => Object.keys(row).length > 0);
		}
		return arr;
	}
	if (v == null || typeof v === "object") return void 0;
	if (f.type === "color") return normalizeFillColor(v);
	if (f.type === "input" || f.type === "textarea" || f.type === "richtext") return sanitizeRichTextHtml(v);
	return String(v);
}
function stripUnknownImageUrls(f, v, allowed) {
	if (!allowed.size) return {
		value: v,
		stripped: 0
	};
	if (f.type === "image") {
		const s = typeof v === "string" ? v.trim() : "";
		if (s && !allowed.has(s)) return {
			value: "",
			stripped: 1
		};
		return {
			value: v,
			stripped: 0
		};
	}
	if (f.type === "image-list") {
		const arr = Array.isArray(v) ? v : typeof v === "string" && v.trim() ? [v] : [];
		let stripped = 0;
		return {
			value: arr.filter((x) => {
				const ok = typeof x === "string" && allowed.has(x.trim());
				if (!ok) stripped++;
				return ok;
			}),
			stripped
		};
	}
	if (f.type === "repeater" || f.type === "table") {
		if (!Array.isArray(v)) return {
			value: v,
			stripped: 0
		};
		const subDefs = f.type === "table" ? (f.columns ?? []).map((c) => ({
			key: c.key,
			label: c.label,
			type: c.cellType ?? "input"
		})) : f.itemFields ?? [];
		if (!subDefs.length) return {
			value: v,
			stripped: 0
		};
		let stripped = 0;
		return {
			value: v.map((row) => {
				if (!row || typeof row !== "object" || Array.isArray(row)) return row;
				const out = { ...row };
				for (const sub of subDefs) {
					if (!sub.key || out[sub.key] === void 0) continue;
					const r = stripUnknownImageUrls(sub, out[sub.key], allowed);
					stripped += r.stripped;
					out[sub.key] = r.value;
				}
				return out;
			}),
			stripped
		};
	}
	return {
		value: v,
		stripped: 0
	};
}
/**
* 文本字段 HTML 样式回填清洗（2026-12-04 用户补充：效果图局部加粗/颜色/上下标要走 HTML 标签）。
*
* 背景：效果图里局部 `300+` 红色加粗、`®`/`™` 上标等样式，回填时用
* `<strong>/<sup>/<sub>/<i>/<span style="color:…">` 包裹才能还原视觉。
* 【用户口径 21:47】能否带 HTML 标签取决于该字段在模板里是否 `| safe` 渲染（承载富文本语义），
* 与编辑器控件类型无关——input/textarea 里带 <strong>/<sup> 同样合法（如 summaryLists[].value
* 是 textarea，但模板 {{ item.value | safe }}）。故所有文本类字段统一走此清洗，不按 type 区分：
* 无标签的纯文本原样通过；有标签的按白名单保留安全样式、剥危险内容。
* LLM 可能吐出 `<script>`、`onerror=`、`javascript:` 等危险内容或多余结构标签，
* 直接落库渲染会带到邮件产物里。此处做白名单清洗：
* - 允许的标签：strong/b/em/i/sup/sub/span/p/br/div（div/p 仅保留内联样式与文本）；
* - 属性只保留 style，且 style 仅放行 color/background-color/font-size/font-weight/font-style/
*   text-decoration/vertical-align，其余（position/url/expression 等）剥离；
* - 兜底：整段没有允许的 HTML 时原样返回纯文本（不做无谓转义，避免把 &reg; 之类实体弄坏）。
* 纯字符串函数无 DOM，主/渲染层均可引用。
*/
var RICH_ALLOWED_TAGS = /* @__PURE__ */ new Set([
	"strong",
	"b",
	"em",
	"i",
	"sup",
	"sub",
	"span",
	"p",
	"br",
	"div",
	"u",
	"s",
	"small",
	"font"
]);
var RICH_STYLE_PROPS = [
	"color",
	"background-color",
	"font-size",
	"font-weight",
	"font-style",
	"text-decoration",
	"vertical-align"
];
var RICH_DANGEROUS = /<\s*\/?\s*(script|style|iframe|object|embed|link|meta|form|input|img|svg|math|template)\b[^>]*>/gi;
var RICH_TAG = /<\s*(\/?)\s*([a-z][a-z0-9]*)\b([^>]*)>/gi;
/** 清洗 style 属性：只留白名单 CSS 属性，拒 absolute/url()/expression 等危险值 */
function cleanInlineStyle(style) {
	const out = [];
	for (const decl of style.split(";")) {
		const i = decl.indexOf(":");
		if (i < 0) continue;
		const prop = decl.slice(0, i).trim().toLowerCase();
		const val = decl.slice(i + 1).trim();
		if (!RICH_STYLE_PROPS.includes(prop) || !val) continue;
		if (/url\s*\(|expression\s*\(|javascript:|@import|[<>]/.test(val)) continue;
		out.push(`${prop}: ${val}`);
	}
	return out.join("; ");
}
/** 清洗 HTML 标签：白名单标签 + style 白名单属性，危险标签整段丢弃（保留其内部文本） */
function sanitizeRichTextHtml(input) {
	const s = typeof input === "string" ? input : "";
	if (!s) return "";
	let out = s.replace(/<\s*(script|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "");
	out = out.replace(RICH_DANGEROUS, "");
	out = out.replace(RICH_TAG, (_m, slash, tag, attrs) => {
		const name = tag.toLowerCase();
		if (!RICH_ALLOWED_TAGS.has(name)) return "";
		if (name === "br") return "<br>";
		if (slash) return `</${name}>`;
		const sm = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
		const cleaned = sm ? cleanInlineStyle(sm[1] ?? sm[2] ?? sm[3] ?? "") : "";
		return cleaned ? `<${name} style="${cleaned}">` : `<${name}>`;
	});
	return out;
}
/**
* 颜色字段回填规范化（2026-12-04 用户补充：词云颜色靠效果图识别）：
* LLM 识别效果图颜色常输出「red / 红色 / rgb(207,19,34) / #CF131F」等多种形态，
* 而字段校验只认 HEX/RGB(A)/HSL(A)/transparent（见 form-schema isValidCssColor）。
* 此处把常见英文色名与「红色」等中文色名映射为 HEX，其余原样返回交给字段校验兜底，
* 非法值不会污染表单（validateGroups 会拦）。纯函数无 DOM。
*/
var NAMED_COLORS = {
	red: "#FF0000",
	green: "#008000",
	blue: "#0000FF",
	black: "#000000",
	white: "#FFFFFF",
	yellow: "#FFFF00",
	orange: "#FFA500",
	purple: "#800080",
	pink: "#FFC0CB",
	gray: "#808080",
	grey: "#808080",
	teal: "#008080",
	cyan: "#00FFFF",
	magenta: "#FF00FF",
	gold: "#FFD700",
	silver: "#C0C0C0",
	maroon: "#800000",
	"红色": "#FF0000",
	"绿色": "#008000",
	"蓝色": "#0000FF",
	"黑色": "#000000",
	"白色": "#FFFFFF",
	"黄色": "#FFFF00",
	"橙色": "#FFA500",
	"紫色": "#800080",
	"灰色": "#808080",
	"青色": "#00FFFF"
};
/** 颜色值规范化：trim + 常见色名转 HEX；已是 CSS 颜色（HEX/rgb/hsl/transparent）原样返回 */
function normalizeFillColor(input) {
	const s = typeof input === "string" ? input.trim() : "";
	if (!s) return "";
	const mapped = NAMED_COLORS[s.toLowerCase()] ?? NAMED_COLORS[s];
	if (mapped) return mapped;
	return s;
}
/**
* strict 渲染兜底（2026-12-04 生成失败实锤）：按字段声明补齐 data 中缺失/为 null 的 key。
* 表单交互天然为每个字段写入值（哪怕空串）；导入向导数据经 LLM 只写有内容的字段，
* 未填字段没有 key —— strict 模板输出 `{{ subject }}`（模板第 21 行标题）即抛
* "attempted to output null or undefined value"。数组类补 []，标量补 ''。
* fields 宽松结构（主进程 repo 的 unknown[] 与 form-schema FieldDef 均可传入）。
*/
function fillDeclaredFields(fields, data) {
	const out = { ...data };
	for (const raw of fields ?? []) {
		if (!raw || typeof raw !== "object") continue;
		const f = raw;
		if (typeof f.key !== "string" || !f.key || f.type === "section") continue;
		const v = out[f.key];
		if (v !== void 0 && v !== null) continue;
		out[f.key] = ARRAY_FIELD_TYPES.has(String(f.type ?? "")) ? [] : "";
	}
	return out;
}
// tools/edm-studio/src/core/import-recommend.ts
function strArray(v) {
	return Array.isArray(v) ? v.map((x) => String(x).toLowerCase()) : [];
}
/**
* 线索→候选语义计分（tag 子串反向命中，2026-12-03 定版口径不变）：
* 向导喂的线索是整段 Excel 文本/完整文件名（自由文本），与受控词表逐字相等概率≈0，
* 唯一可行口径是反向：候选标签是否作为子串出现在线索池中。
* 标签 trim 后 <2 字符不参与，防单字误命中。
*/
function scoreSemantic(hints, tags) {
	const pool = hints.join("\n").toLowerCase();
	const hit = tags.filter((t) => {
		const tag = t.toLowerCase().trim();
		return tag.length >= 2 && pool.includes(tag);
	});
	return {
		score: hit.length,
		reason: hit.length ? `语义命中：${hit.join("、")}` : ""
	};
}
/** 版本排序权重（顶层 order，缺省 100；小值在前：header → body → footer） */
function orderOf(meta) {
	const o = meta["order"];
	return typeof o === "number" ? o : 100;
}
/** 品牌推荐：直接命中（code/name/tags/description）+ 该品牌名下族 code/tags 语义命中聚合。 */
function recommendBrands(brands, input) {
	const hints = [...input.keywords ?? [], ...input.blocks ?? []];
	return brands.map((b) => {
		const tags = [
			b.code,
			b.name,
			...strArray(b.meta["tags"]),
			...strArray(b.meta["description"] ? [b.meta["description"]] : [])
		];
		const direct = scoreSemantic(hints, tags);
		let famScore = 0;
		const famReasons = [];
		for (const fam of [...b.templates, ...b.fragments]) {
			const vTags = [fam.code, ...strArray(fam.meta["tags"])].filter(Boolean);
			const r = scoreSemantic(hints, vTags);
			if (r.score > 0) {
				famScore += r.score;
				if (r.reason) famReasons.push(r.reason);
			}
		}
		const chosen = input.brandCode === b.code;
		return {
			item: b,
			score: direct.score + famScore + (chosen ? 100 : 0),
			reason: chosen ? "用户已选品牌" : [...new Set(famReasons)].join("；") || direct.reason
		};
	}).sort((a, b) => b.score - a.score).slice(0, 5);
}
function recommendFamilies(brands, input, kind, brandCode) {
	const hints = [...input.blocks ?? [], ...input.keywords ?? []];
	const hits = [];
	for (const brand of brands) {
		if (brandCode && brand.code !== brandCode) continue;
		const families = kind === "template" ? brand.templates : brand.fragments;
		for (const fam of families) for (const ver of fam.versions) {
			const { score, reason } = scoreSemantic(hints, [
				fam.code,
				...strArray(fam.meta["tags"]),
				...strArray(ver.meta["tags"])
			].filter(Boolean));
			if (score === 0) continue;
			hits.push({
				item: {
					brand,
					family: fam,
					version: ver
				},
				score: score * 10 - orderOf(ver.meta) / 100,
				reason
			});
		}
	}
	if (brandCode) {
		const brand = brands.find((b) => b.code === brandCode);
		const families = brand ? kind === "template" ? brand.templates : brand.fragments : [];
		for (const fam of families) for (const ver of fam.versions) {
			if (hits.some((h) => h.item.version.path === ver.path)) continue;
			hits.push({
				item: {
					brand,
					family: fam,
					version: ver
				},
				score: 0,
				reason: "低置信：语义未命中，品牌内候选（可手动补选）"
			});
		}
	}
	return hits.sort((a, b) => b.score - a.score).slice(0, kind === "fragment" ? 12 : 6);
}
/** 所选品牌下是否有任何模板/片段版本（空自定义品牌只有 meta.yaml，没有任何族） */
function brandHasAssets(brand) {
	return brand.templates.some((f) => f.versions.length) || brand.fragments.some((f) => f.versions.length);
}
/**
* 三层推荐入口（v7：仅排序参考）。只消费 catalog 候选，不生成任何新族/版本；
* 缺失项判定由 import-skeleton 负责（本函数返回空候选即代表需要新建建议）。
* 所选品牌下无资产时跨品牌回退（用户实锤：默认选中只有 meta.yaml 的 demo 品牌 → 第二步恒空）。
*/
function recommendFromCatalog(catalog, input) {
	const chosen = catalog.brands.find((b) => b.code === input.brandCode);
	const effectiveBrand = chosen && brandHasAssets(chosen) ? input.brandCode : void 0;
	const fellBack = effectiveBrand !== input.brandCode && !!input.brandCode;
	return {
		brands: recommendBrands(catalog.brands, input),
		templates: recommendFamilies(catalog.brands, input, "template", effectiveBrand),
		fragments: recommendFamilies(catalog.brands, input, "fragment", effectiveBrand),
		...fellBack ? { fellBackToAllBrands: chosen?.name ?? input.brandCode } : {}
	};
}
// tools/edm-studio/src/renderer/composables/sample-sheet.ts
/** 网格列数（纯函数，便于回归）：≤4 列，单张也占 1 列 */
function sheetColumns(count) {
	return Math.max(1, Math.min(4, count));
}
var CELL_WIDTH = 320;
var LABEL_H = 28;
function loadImage(dataUrl) {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => reject(/* @__PURE__ */ new Error("示例图加载失败"));
		img.src = dataUrl;
	});
}
/**
* 拼图：白底网格、等比缩到格宽、每格左上角红字序号（1-based）。
* 行高 = 该行缩略图最大高度，避免不同长宽比的片段互相挤压。
*/
async function buildContactSheet(items) {
	if (!items.length) throw new Error("没有可用的示例图");
	const imgs = await Promise.all(items.map((i) => loadImage(i.dataUrl)));
	const cols = sheetColumns(imgs.length);
	const scaled = imgs.map((img) => ({
		img,
		w: CELL_WIDTH,
		h: Math.round(img.naturalHeight / img.naturalWidth * CELL_WIDTH) || 1
	}));
	const rows = [];
	for (let i = 0; i < scaled.length; i += cols) rows.push(scaled.slice(i, i + cols));
	const width = cols * CELL_WIDTH;
	const height = rows.reduce((sum, row) => sum + LABEL_H + Math.max(...row.map((c) => c.h)), 0);
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("canvas 不可用");
	ctx.fillStyle = "#ffffff";
	ctx.fillRect(0, 0, width, height);
	let y = 0;
	let index = 0;
	for (const row of rows) {
		const rowH = Math.max(...row.map((c) => c.h));
		for (let c = 0; c < row.length; c++) {
			const cell = row[c];
			const x = c * CELL_WIDTH;
			ctx.font = "bold 22px sans-serif";
			ctx.lineWidth = 4;
			ctx.strokeStyle = "#ffffff";
			ctx.strokeText(String(index + 1), x + 6, y + 22);
			ctx.fillStyle = "#e11d48";
			ctx.fillText(String(index + 1), x + 6, y + 22);
			ctx.drawImage(cell.img, x, y + LABEL_H, cell.w, cell.h);
			index++;
		}
		y += LABEL_H + rowH;
	}
	return {
		dataUrl: canvas.toDataURL("image/jpeg", .85),
		ids: items.map((i) => i.id)
	};
}
// tools/edm-studio/src/core/excel-sheet-html.ts
/**
* Excel 版面 HTML 渲染（2026-12-07「看 Excel」优化）：把已解析的 sheet 渲染成表格版式 HTML，
* 经主进程离屏截图（captureHtmlToWebp）变成「Excel 版面图」——无整体效果图时作为选片视觉佐证：
* 合并单元格直接呈现区块分组（合并范围=标签管辖范围）、区块顺序与内容排布一览可见。
*
* 定位（用户口径）：版面图是素材清单的视觉形态，不是邮件效果图——文案取值仍以 Excel 原文为准，
* prompt 侧明令禁止把它与片段示例拼图做邮件布局比对。
*
* 纯函数无 DOM（主/渲染层均可引用）；数据来自 parseExcelBook 产物，不重读 xlsx。
*/
function escapeHtml(s) {
	return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
/**
* sheet → 表格版式 HTML（完整 <html>，样式内联；空 sheet 返回空字符串）。
* - 合并单元格：左上角格 rowspan/colspan，被覆盖格不输出（与 Excel 视觉一致）；
* - 单元格文本 HTML 转义、换行转 <br>；空行/空列照常占位保持位置事实。
*/
function sheetToHtml(sheet, title = "") {
	const rows = Math.max(1, sheet.rows);
	const cols = Math.max(1, sheet.cols);
	if (!sheet.cells.length) return "";
	const valueByPos = new Map(sheet.cells.map((c) => [`${c.row}:${c.col}`, c.value]));
	const mark = Array.from({ length: rows }, () => Array.from({ length: cols }, () => 0));
	for (const m of sheet.merges ?? []) for (let r = m.row; r < Math.min(m.row + m.rowSpan, rows); r++) for (let c = m.col; c < Math.min(m.col + m.colSpan, cols); c++) mark[r][c] = r === m.row && c === m.col ? 1 : 2;
	const trs = [];
	for (let r = 0; r < rows; r++) {
		const tds = [];
		for (let c = 0; c < cols; c++) {
			const mk = mark[r][c];
			if (mk === 2) continue;
			const attrs = [];
			if (mk === 1) {
				const m = (sheet.merges ?? []).find((x) => x.row === r && x.col === c);
				const spanR = Math.min(m.rowSpan, rows - r);
				const spanC = Math.min(m.colSpan, cols - c);
				if (spanR > 1) attrs.push(`rowspan="${spanR}"`);
				if (spanC > 1) attrs.push(`colspan="${spanC}"`);
			}
			const v = valueByPos.get(`${r}:${c}`) ?? "";
			tds.push(`<td ${attrs.join(" ")}>${escapeHtml(v).replace(/\n/g, "<br>")}</td>`);
		}
		trs.push(`<tr>${tds.join("")}</tr>`);
	}
	return [
		"<!DOCTYPE html><html><head><meta charset=\"utf-8\"><style>",
		"body{margin:0;padding:12px;background:#fff;font-family:\"Segoe UI\",sans-serif;color:#222}",
		"table{border-collapse:collapse;table-layout:auto}",
		"td{border:1px solid #bbb;padding:6px 10px;vertical-align:top;font-size:13px;line-height:1.5;",
		"word-break:break-word;max-width:320px;min-width:40px;text-align:left}",
		"caption{font-size:14px;font-weight:600;padding:4px 0;text-align:left}",
		"</style></head><body><table>",
		title ? `<caption>${escapeHtml(title)}</caption>` : "",
		trs.join(""),
		"</table></body></html>"
	].join("");
}
// tools/edm-studio/src/renderer/composables/wizard-mapping-prompt.ts
/**
* EDM 导入向导 · 字段映射 LLM 提示词（2026-12-05 第四轮 CodeReview · 大文件拆分）：
* 从 useImportWizard.ts 抽出的纯提示词构建逻辑（约 50 行长模板）。prompt 需频繁迭代，
* 独立成文件便于维护；useImportWizard 只负责取数 + 调 LLM + 后处理。
*
* 所有判读规则（①~⑧）与拆图/去编造约束原样搬迁，语义零变更。
*/
/** 构建字段映射的 system prompt（纯函数，无副作用） */
function buildMappingPrompt(input) {
	const { headers, cutItems, hintCandidates, hasEffect } = input;
	const styleRuleHint = input.styleRules.length ? `本库片段的样式还原细则（aiHint，最贴合本库，优先采纳）：\n${input.styleRules.join("\n")}` : "";
	const opening = hasEffect ? "你是 EDM 邮件内容填充助手。附图是目标邮件的效果图（成品完整视觉稿），主要用来确认布局与区块归属；文案内容一律以 Excel 为准。" : "你是 EDM 邮件内容填充助手。本次没有整体效果图：区块归属以 Excel 素材清单的区块标签/制作说明与各片段的字段结构为准；文案内容一律以 Excel 为准。";
	const priorityRule = hasEffect ? "② 取数优先级（2026-12-04 用户定版）：Excel 为主，效果图 OCR 为辅。文案、链接、数值一律优先取 Excel 单元格原文；只有 Excel 里确实没有、而效果图上清晰可读的内容，才用效果图 OCR 识别补齐。效果图仅作结构对应与缺漏兜底，不得用它覆盖 Excel 里已有的值。族名/版本名/字段名可能不规范，不要按名字猜结构，一律以本次「字段清单」的实际类型与层级为准。" : "② 取数优先级（无效果图场景）：Excel 是唯一文案来源，文案、链接、数值一律取 Excel 单元格原文；Excel 里没有的字段留空字符串，不得凭空编造。族名/版本名/字段名可能不规范，不要按名字猜结构，一律以本次「字段清单」的实际类型与层级为准。";
	const cutRule = hasEffect ? "⑤ 切图对号入座：切图清单（name=切图文件名，url=上传后地址）来自效果图切分。把每张切图与效果图对比，填到对应片段的 image/image-list 字段或 repeater 行内图片子字段，值必须用清单里的 url 原文；image-list 按效果图顺序组数组。清单里没有的切图（未上传或上传失败），对应图片字段一律留空字符串——绝不能按文件名、效果图猜测或仿造其它 URL 的模式编造图片地址（编造的地址在服务器上不存在，无法预览）。" : "⑤ 切图对号入座（无效果图场景）：切图清单（url=上传后地址）按 Excel 里图片说明行的顺序与内容描述对号（如「封面原图见sheet2」「产品图片原图见sheet2，前两个产品图长一样，注意鉴别图片标签中货号信息」——说明文字指明了每张图的归属与顺序，说明文字本身不填进任何字段；文件名随机无规律，不作判据）。把切图填到对应片段的 image/image-list 字段或 repeater 行内图片子字段，值必须用清单里的 url 原文；说明行与切图对应不上的图片字段一律留空字符串——绝不能按文件名猜测或仿造其它 URL 的模式编造图片地址（编造的地址在服务器上不存在，无法预览）。";
	return [
		opening,
		"任务：为「模板 + 每个正文片段」的表单字段填值。严格执行以下方法：",
		hasEffect ? "① 对号入座：先在效果图里认出每个片段对应的区块，再判断区块内每个控件对应哪部分内容（标题/段落/列表项/图片/链接按钮）；归属以字段清单的实际结构与 label/placeholder 为准。每个字段只填进 target 与它匹配的那一组；归属判断不清的字段一律留空字符串，宁缺毋滥，绝不把别区块的内容塞进来。" : "① 对号入座：按 Excel 素材清单的区块边界（制作标签/说明行，如「主旨栏」「Cited Product」「Recommended for you」及「加链接」「原图见sheetN」等）划出区块顺序，再判断每个区块内哪部分内容对应片段的哪个控件（标题/段落/列表项/图片/链接按钮）；归属以字段清单的实际结构与 label/placeholder 为准。每个字段只填进 target 与它匹配的那一组；归属判断不清的字段一律留空字符串，宁缺毋滥，绝不把别区块的内容塞进来。",
		priorityRule,
		`Excel 的真实形态（重要，务必按此理解）：${headers.length ? `首行是表头：${JSON.stringify(headers)}。` : "它没有表头，是一份「按效果图区块组织的制作素材清单」——每行是某个区块的素材说明：可能是图片描述、可能是文案、可能是链接说明；这类独立短语（如「EDM 头部」「EMD 尾部」「banner 图」等区块名/制作说明/格式标注）是给制作者看的边界标签和说明，不是邮件内容，绝不能填进任何字段。"}`,
		`Excel 素材清单的通用判读规则（结构性规律，非具体命名硬判据——各部门命名不规范，只用于理解制作说明与区块边界，不按标签名硬套片段）：\n${excelLabelRules()}`,
		`片段族结构签名（内置基线 + 片段库自定义 aiHint + 真实字段骨架，供识别区块归属参考；族名不规范时以字段结构与示例图为准，不按名字硬套）：\n${fragmentSignatureText(resolveSignatures(hintCandidates))}`,
		`同族多版本字段骨架差异（同名字段在不同版本可能是字符串或复合数组，务必按本次 target 字段清单的实际结构回填，不可混用）：\n${input.versionSkeletons}`,
		`字段骨架驱动的拆分细则（回填准确性约束；字段命名不规范时以本次字段清单实际类型为准，拿不准参考该族 aiHint 的拆分/样式细则——aiHint 用于认族与拆分，不参与版本选择）：\n${fieldSplitRules(extraSplitRules(hintCandidates))}`,
		`CoDesign 规范原型的区块结构（仅作结构参考，用于识别每块内容属于哪个片段/哪些字段属于同一张卡；候选库没有对应片段时不要硬套）：\n${prototypeSectionText()}`,
		"③ 列表类字段（type=repeater/table）必须逐项拆分新增：效果图里有几条记录（几篇文章/几个产品/几行数据），value 就输出几行对象；每行必须是对象且严格按 itemFields/columns 的 key 组键（缺的子键给空字符串），绝不能把整段文本、单个单元格或裸 URL 当作一行。",
		"⚠️ 行对象的键必须是字段清单里列出的 key（通常是英文，如 image/title/description/link/buttonText），绝对不能用中文 label（图片/标题/描述/链接）当键——用了中文键的值全部不会被表单识别，列表会显示为空行。例：itemFields 的 key 为 [image,title,description,link,buttonText] 时，一行 = {\"image\":\"\",\"title\":\"Free Energy Metabolism Guide\",\"description\":\"Complete workflows…\",\"link\":\"https://…\",\"buttonText\":\"Download\"}。若字段清单里某子键标注了 (repeater)（如 description(repeater)[value]），该子键的值是对象数组 [{\"value\":\"段落\"}] 而不是字符串；行内子键是否还有更深层结构，一律以字段清单的嵌套标注为准。",
		"④ 链接对号入座（三种形态都要识别）：单元格 link=该格超链接地址；value 里 http(s) 开头的纯 URL 文本；以及「说明文字+URL」混合格（如 \"banner 加链接：https://…\"、\"左侧图片和 Download 按钮加链接：https://…\"）——说明文字指明了链接的归属（哪个片段的哪个控件/按钮），要填的值只是其中的 URL，说明文字本身不要填进任何控件。把拆出的 URL 对应到 url 类字段或 repeater 行内的链接子字段（如「查看原文/报名/Download/Learn More」按钮的跳转地址）；同一 URL 被多个控件共用（如\"左侧图片和 Download 按钮加链接\"）时逐个字段都填上；不要把链接当普通文案填，也不要张冠李戴到别的行。",
		cutRule,
		hasEffect ? "⑥ 值与来源标注：值取 Excel 原文（source 填 Excel 坐标如 \"Excel B3\"，超链接格填 \"Excel C4链接\"）；Excel 缺失的字段才从效果图 OCR 识别文字内容（source 填 \"效果图识别\"）；切图回填的 source 填 \"切图 文件名\"；两者都没有则留空字符串。效果图中看不清或不带精确数值的字段（如百分比、像素、间距类），一律留空字符串——不许猜测编造数值。" : "⑥ 值与来源标注：值取 Excel 原文（source 填 Excel 坐标如 \"Excel B3\"，超链接格填 \"Excel C4链接\"）；本次没有效果图，Excel 缺失的字段一律留空字符串——不许猜测编造；切图回填的 source 填 \"切图 文件名\"。",
		hasEffect ? "⑦ 颜色字段（type=color，含 repeater 行内 color 子键）：文字色/底色/词云颜色以「效果图对应位置的实际字色/色块」为准——Excel 单元格若带 styles 线索（如 粗体+色#FF0000「300+」）则与效果图互为佐证，两者一致时直接采用；效果图清晰可辨但 Excel 无颜色信息时，从效果图识别填 HEX（如 #CF131F）或 rgb()；效果图与 Excel 都看不出颜色才留空。词云类字段每个词的颜色必须与效果图里该词的实际字色一一对应，绝不能整列填同一个颜色或按词名猜测。颜色值只用 HEX/rgb()/hsl()，不要写「红色」这类中文色名。" : "⑦ 颜色字段（type=color，含 repeater 行内 color 子键）：本次没有效果图，颜色只取 Excel 单元格 styles 线索（如 粗体+色#FF0000:「300+」中的 #FF0000）；无 styles 线索的颜色字段一律留空字符串——不许按词名或主题猜测颜色。颜色值只用 HEX/rgb()/hsl()，不要写「红色」这类中文色名。",
		"⑧ 局部文字样式还原（不限控件类型：input/textarea/richtext 里都可能带 HTML 标签，取决于该字段在模板里是否渲染 HTML）：硬性规则（最高优先级，与效果图无关）——凡文案里出现 ®/™/© 商标符号（Excel 里写字面符号或 &reg;/&trade;/&copy; 实体都算），该符号一律写成对应 HTML 实体并包上标、紧贴前面的词（如 Bio<sup>&reg;</sup>、cells<sup>&trade;</sup>），绝不允许输出裸符号/裸实体（不包 sup 的 ®、&reg;、™ 均算违规）；多次出现逐个处理，repeater 每行的文本同样遵守。其余局部样式按效果图/Excel styles 线索还原——加粗用 <strong>文字</strong>（或 <b>）、斜体用 <em>/<i>、序数等上标用 <sup>文字</sup>（如 1<sup>st</sup>）、下标用 <sub>文字</sub>、局部改色用 <span style=\"color: #CF131F\">文字</span>；Excel 单元格 styles 线索里标了粗体/颜色的片段同样要还原。一段话里多处样式各自包裹，未加样式的正文保持纯文本；本条只管「样式怎么还原」，文案内容仍以 Excel 原文为主。只允许 strong/b/em/i/sup/sub/span/p/br/u/s 等标签与 color/font-size/font-weight 等内联样式，禁止 <script>/<img>/<a> 及事件属性。",
		styleRuleHint,
		`字段清单（target=template 是模板字段，其余为对应片段的字段；repeater/table 按 itemFields/columns 组对象）：${input.fieldSpec}`,
		headers.length ? `Excel 首行表头：${JSON.stringify(headers)}` : "Excel 无表头（素材清单形态，见上文说明）",
		`Excel 单元格（按行组织，row 为 1 基行号，link=超链接地址，styles=该格富文本里的局部样式线索如「粗体+色#FF0000:'300+'」用于⑦⑧还原样式）：${input.excelCells}`,
		...input.mergeFacts ? [`合并单元格（合并范围=标签的管辖范围，如 B3:E3(跨3列，内容='主旨栏') 表示「主旨栏」这个标签管着 B 到 E 列；据此判断区块边界与内容归属）：${input.mergeFacts}`] : [],
		cutItems.length ? `切图清单（name=文件名，url=图片地址）：${JSON.stringify(cutItems)}` : "（本次没有已上传切图，图片字段留空）",
		"复合字段（type=repeater/table/image-list/checkbox/select-multi）的 value 必须输出 JSON 数组，其余字段输出字符串。",
		"只输出 JSON 数组，元素形如 {\"target\":\"template 或 片段path\",\"key\":\"...\",\"value\":\"...\",\"source\":\"...\"}，必须覆盖上面列出的全部 target×key（无内容的字段 value 给空字符串）。"
	].join("\n");
}
// tools/edm-studio/src/renderer/composables/wizard-refine-prompt.ts
function buildRefinePrompt(input) {
	const { hasEffect, fixedBrand, brandName, brandCode, sheetNo, candMeta, signatureText, versionSkeletons, excelHint } = input;
	const embedded = input.embeddedImages;
	const sheetLine = `拼图序号与候选片段的对应关系：${JSON.stringify(sheetNo)}；候选的结构信息（slot=插槽归属，order=同插槽排序）：${JSON.stringify(candMeta)}`;
	const outLine = fixedBrand ? "只输出 JSON：{\"fragments\":[\"片段id\", ...按组装顺序],\"missing\":[\"...\"]}；不要输出 brand 字段（品牌已固定）" : "只输出 JSON：{\"brand\":\"品牌code\",\"fragments\":[\"片段id\", ...按组装顺序],\"missing\":[\"...\"],\"brandMismatch\":\"品牌不符时的观察，符合则空字符串\"}";
	if (hasEffect) return [
		"你是 EDM 邮件组装助手。前 1~N 张附图是目标邮件的效果图（成品完整视觉稿），最后一张附图是「候选片段示例拼图」（每格左上角红字为序号）。",
		sheetLine,
		fixedBrand ? "任务：品牌与模板已由用户选定，不要改品牌；只从拼图中找出效果图里出现的每个区块对应的片段，按组装顺序（页头→正文→页尾）输出。" : `任务：看效果图认出品牌（logo/文案），并从拼图中找出效果图里出现的每个区块对应的片段，按组装顺序（页头→正文→页尾）输出。注意：拼图只来自候选品牌「${brandName}」（code=${brandCode}）——若效果图上的 logo/品牌文案明显不是这个品牌，把观察到的品牌特征写进 brandMismatch 字段提醒人工换品牌；仍能认区块就照常输出 fragments。`,
		"判据优先级（务必遵守，主辅不可颠倒）：① 主判据=效果图与候选示例图的视觉比对（谁长得像就选谁）；② 强佐证=字段结构骨架是否吻合（区块内有哪些控件、几行几列、同名字段是字符串还是复合数组），视觉与骨架要综合判断，不能只看轮廓；③ 辅助=Excel 结构线索（区块顺序/卡片数/列表结构/固定文案），不可仅凭 Excel 文案相似就选某个片段；④ 仅参考=族名/版本名与规范原型——命名往往不规范，绝不可望文生义，对不上但视觉与骨架吻合照样选。族级 aiHint（若有）是片段作者对本库的补充判据，在认族环节优先采纳，但不参与版本选择。",
		"比对方法（逐个候选仔细核对，不要只看整体轮廓）：对每个候选片段，与效果图中的区块逐项核对——",
		"① 内部结构：标题/正文的层级与排版、卡片数量与排布方式（几列几行）、列表行结构、图文方位（左图右文/上图下文）；",
		"② 视觉特征：按钮形状与文案、标签/徽章、边框圆角、配色、分割线；",
		"③ 文字内容特征：区块内出现的具体词句（如栏目标题、按钮文字）是否与效果图一致；",
		"④ 字段结构：对照下方「同族多版本字段骨架」与「片段族结构签名」，核对区块的字段构成——尤其同族有多个版本时，以示例图对应版本的骨架为准；同名字段在不同版本可能是字符串或复合数组，选错版本会导致后续回填错位。",
		`片段族结构签名（内置基线 + 片段库自定义 aiHint + 真实字段骨架，供参考的结构判据；族名不规范时以视觉与骨架为准）：\n${signatureText}`,
		`同族多版本字段骨架差异（选片要选到与示例图一致的具体版本，注意同名字段跨版本结构不同）：\n${versionSkeletons}`,
		"规范原型口径（CoDesign 6 类模板，仅作区块类型参考，候选库没有对应片段时不要硬选）：Banner 的标题/有效期/CTA 都印在图上；图文卡=图+标题+描述+CTA 同属一张卡；文献=封面+IF/DOI+被引用产品表格。命名或原型不完全一致时以示例图为准。",
		"判定标准：视觉与字段结构综合吻合才算匹配；轮廓或文案主题相似但结构明显对不上的不选；某族拿不准时对照该族 aiHint 的专属说明（若有）——aiHint 用于认族、且只参与认族；选哪个版本一律看拼图示例图与字段骨架。",
		"认不出的区块宁缺毋滥放进 missing（输出区块描述），绝不猜一个相近片段凑数；只能从候选 id 中选择，不得编造。",
		`Excel 结构分析（辅助佐证，非主判据）：\n${excelHint}`,
		outLine
	].join("\n");
	return [
		"你是 EDM 邮件组装助手。本次没有整体效果图；最后一张附图是「候选片段示例拼图」（每格左上角红字为序号），只作片段结构形态参考，不做视觉比对。",
		input.layoutShot ? "第一张附图是「Excel 版面图」——素材清单按表格版式渲染（合并单元格已呈现）：合并范围=区块标签的管辖范围（如 B3:E3 合并的「主旨栏」管着 B 到 E 列），据此看清区块分组、区块顺序与内容排布。它是制作素材清单的版面，不是邮件效果图——禁止把它与拼图做邮件布局比对；表格里的文字仍以下方 Excel 结构数据原文为准（版面图只看结构，不读文案）。" : "",
		embedded.length ? `另附 ${embedded.length} 张 Excel 内嵌图片（按工作表+行列位置排序）：页首附近的横幅/logo 图是品牌识别的主要证据；封面图/文献结果图/产品图等内容素材原图不是邮件区块效果图——禁止把它们与拼图做布局比对，只能作内容类型佐证。` : "",
		sheetLine,
		fixedBrand ? "任务：品牌与模板已由用户选定，不要改品牌；按 Excel 结构与字段骨架判断每个区块对应的片段，按组装顺序（页头→正文→页尾）输出。" : embedded.length ? `任务：先从 Excel 内嵌图片（logo 横幅）与 Excel 全量文本线索认出品牌，再从拼图中找出 Excel 素材清单里每个区块对应的片段，按组装顺序（页头→正文→页尾）输出。注意：拼图只来自候选品牌「${brandName}」（code=${brandCode}）——若品牌证据明显不是这个品牌，把观察到的品牌特征写进 brandMismatch 字段提醒人工换品牌；仍能认区块就照常输出 fragments。` : `任务：从 Excel 全量文本线索（公司名/产品名/栏目文案）认出品牌，再从拼图中找出 Excel 素材清单里每个区块对应的片段，按组装顺序（页头→正文→页尾）输出。注意：拼图只来自候选品牌「${brandName}」（code=${brandCode}）——若品牌证据明显不是这个品牌，把观察到的品牌特征写进 brandMismatch 字段提醒人工换品牌；仍能认区块就照常输出 fragments。`,
		"判据优先级（务必遵守）：① 主判据=Excel 结构分析与字段骨架、aiHint 锚点的综合匹配——素材清单的区块标签（制作说明/栏目标题）、区块顺序、列表行数、固定文案，与各候选的字段构成逐项核对；② 参考=候选示例拼图的结构形态（认族用，本次没有效果图）；③ 仅参考=族名/版本名与规范原型——命名往往不规范，绝不可望文生义。族级 aiHint（若有）是片段作者对本库的补充判据，认族环节优先采纳，但不参与版本选择。",
		"判定方法（逐个候选核对 Excel 结构与候选字段骨架）：",
		"① 区块边界：Excel 素材清单里的制作标签/说明行（如「主旨栏」「内容预览栏」「Cited Product」「Recommended for you」及「加链接」「原图见 sheetN」等制作说明）划出区块顺序，逐段对应候选片段；",
		"② 字段结构：列表类区块按 Excel 的行数与列数核对 repeater/table 行结构与子字段（几条记录/几个子键），同名字段跨版本类型不同时以候选骨架差异说明为准；",
		"③ 内容类型吻合：固定字段（如 Journal/DOI/Impact Factor/Keywords）指向文献类片段，产品名+货号（Cat. No.）指向产品类片段，按证据类型对号，不按主题相似凑数；",
		input.hasExcel ? "判定标准：Excel 证据充分（区块标签/结构/文案与某候选的字段构成吻合）即选；Excel 覆盖不到、结构拿不准的区块宁缺毋滥放进 missing（输出区块描述），绝不猜一个相近片段凑数；只能从候选 id 中选择，不得编造。" : "判定标准：本次没有可解析的 Excel 内容，证据不足时宁缺毋滥放进 missing（输出区块描述），绝不猜一个相近片段凑数；只能从候选 id 中选择，不得编造。",
		`片段族结构签名（内置基线 + 片段库自定义 aiHint + 真实字段骨架，认族与选版本的核心判据）：\n${signatureText}`,
		`同族多版本字段骨架差异（选片要选到具体版本，注意同名字段跨版本结构不同）：\n${versionSkeletons}`,
		`Excel 结构分析（无效果图时的主判据，全量内容）：\n${excelHint}`,
		outLine
	].filter(Boolean).join("\n");
}
// tools/edm-studio/src/renderer/composables/useImportWizard.ts
init_tool_api();
/**
* plans/15 §二~§六：EDM 文件导入向导状态机（五项输入 → 推荐 → 字段映射 → 生成）。
* 纯 UI 状态与编排，所有读盘/解析走 main action，所有上传走 B 类统一 library。
*/
var { computed, ref, watch } = window.SSHK;
var { ElMessage } = window.SSHK.ep;
var { applyDefaults, normalizeFields, validateModel } = await window.SSHK.loadFormSchema();
/**
* 切图绝对路径拼接（平台中立）：cutDir 来自主进程 pickUpload 的本地路径（Windows 反斜杠 /
* POSIX 正斜杠都可能），rel 为 scanCutDir 返回的 POSIX 相对路径。用原路径分隔符拼接，
* 不强行归一化成 Windows，兼容 Linux / macOS / 鸿蒙。
*/
function joinCutPath(dir, rel) {
	const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
	return `${dir.replace(/[\\/]+$/, "")}${sep}${rel.split("/").join(sep)}`;
}
function useImportWizard() {
	const excelPath = ref("");
	const excelBook = ref(null);
	const effectImages = ref([]);
	const cutDir = ref("");
	const cutFiles = ref([]);
	const uploadTarget = ref(null);
	const providerId = ref("");
	const model = ref("");
	const providers = ref([]);
	const catalog = ref(null);
	const selectedBrand = ref("");
	const recommend = ref(null);
	const selectedTemplate = ref(null);
	const selectedFragments = ref([]);
	const mappingGroups = ref([]);
	const skeletons = ref([]);
	const excelLoading = ref(false);
	const effectsLoading = ref(false);
	const cutScanLoading = ref(false);
	const mappingLoading = ref(false);
	/** AI 推导失败原因（2026-12-04 用户要求区分：配置缺失/模型调用失败(额度/网络/密钥)/返回非 JSON）：
	*  'warned'=分支内已 warning 不再重复弹；'llm|<原因>'=模型调用失败（透出上游 message，额度用完可辨）；
	*  'parse'=模型返回非 JSON；''=未失败。原始错误/响应落控制台供排查。 */
	const refineFailReason = ref("");
	const cutUpload = ref(null);
	const uploadingCuts = ref(false);
	const sheetNames = computed(() => excelBook.value?.sheets.map((s) => s.name) ?? []);
	const activeSheet = ref("");
	const cells = computed(() => excelBook.value?.sheets.find((s) => s.name === activeSheet.value)?.cells ?? []);
	/**
	* ProviderModelSelect 注入的厂商/模型 loader（2026-12-03 统一封装）：
	* 组件负责联动/刷新/手输兜底；这里只负责拉数据 + 厂商默认选中 + 默认模型 extraModels。
	*/
	async function loadProviders() {
		try {
			providers.value = (await llmApi().providers()).filter((p) => p.enabled !== false);
			if (!providerId.value) providerId.value = providers.value[0]?._id ?? "";
		} catch {
			providers.value = [];
		}
		return providers.value;
	}
	/** 当前厂商的默认模型（Provider 配置的 model），作为常驻选项合并进模型下拉 */
	const extraModels = computed(() => {
		const p = providers.value.find((x) => x._id === providerId.value);
		return p?.model ? [p.model] : [];
	});
	async function loadModelsFor(id) {
		const p = providers.value.find((x) => x._id === id);
		const fallback = p?.model ? [p.model] : [];
		try {
			const list = (await llmApi().providerModels(id)).filter((m) => typeof m === "string" && m.trim());
			return list.length ? list : fallback;
		} catch {
			return fallback;
		}
	}
	async function pickExcel() {
		const file = (await host.os.pickFile({
			filters: [{
				name: "Excel",
				extensions: ["xlsx", "xls"]
			}],
			multi: false
		})).find((p) => !/\.~?\$/.test(p) && /\.(xlsx|xls)$/i.test(p));
		if (!file || excelLoading.value) return;
		excelLoading.value = true;
		try {
			excelPath.value = file;
			excelBook.value = await api("import:readExcel", { file });
			activeSheet.value = excelBook.value.sheets[0]?.name ?? "";
		} finally {
			excelLoading.value = false;
		}
	}
	async function pickEffects() {
		if (effectsLoading.value) return;
		const paths = await host.os.pickFile({
			filters: [{
				name: "图片",
				extensions: [
					"png",
					"jpg",
					"jpeg",
					"webp",
					"gif",
					"bmp"
				]
			}],
			multi: true
		});
		if (!paths.length) return;
		effectsLoading.value = true;
		try {
			const items = [];
			for (const p of paths) {
				let url = "";
				try {
					url = await host.os.readDataUri(p);
				} catch {}
				items.push({
					path: p,
					name: p.split(/[\\/]/).pop() ?? p,
					url
				});
			}
			effectImages.value = items;
		} finally {
			effectsLoading.value = false;
		}
	}
	async function pickCutDir() {
		if (cutScanLoading.value) return;
		const paths = await host.fs.pickUpload({ type: "dir" });
		if (!paths[0]) return;
		cutScanLoading.value = true;
		try {
			cutDir.value = paths[0];
			const res = await api("import:scanCutDir", { dir: paths[0] });
			cutFiles.value = res.files;
			if (res.truncated) ElMessage.warning("切图数量超过 2000，已截断；请缩小目录范围");
		} finally {
			cutScanLoading.value = false;
		}
	}
	async function loadCatalog() {
		try {
			catalog.value = await api("edm:catalog");
		} catch (err) {
			ElMessage.error(`资产目录加载失败：${err.message}（品牌/模板/片段推荐不可用）`);
			return;
		}
		refreshRecommend();
	}
	/** 用户是否手动选过品牌：手动选择后推导不再覆盖（plans/15 三层推荐第一层，推导只是默认值） */
	const brandTouched = ref(false);
	function runRecommend(brandCode) {
		const sheet = excelBook.value?.sheets.find((s) => s.name === activeSheet.value);
		return recommendFromCatalog(catalog.value, {
			brandCode,
			blocks: [],
			keywords: [...sheet?.headers ?? [], ...cells.value.map((c) => c.value)]
		});
	}
	/**
	* 版本顶层结构字段（plans/15 v7 §9.2：meta.ai 段已删，slot/order 平移为顶层）。
	* slot = 片段插槽归属（header/body/footer，缺省 body）；order = 同插槽排序权重（缺省 100）。
	*/
	function slotOf(v) {
		const s = v.meta["slot"];
		return typeof s === "string" && s ? s : "body";
	}
	function orderOf(v) {
		const o = v.meta["order"];
		return typeof o === "number" ? o : 100;
	}
	/** 片段排序：页头最前、页尾最后，中间按顶层 order（生成 bindings 的顺序也用它） */
	function sortFragmentsBySlot() {
		const weight = (f) => {
			const s = slotOf(f.version);
			if (s === "header") return -1e3 + orderOf(f.version);
			if (s === "footer") return 1e3 + orderOf(f.version);
			return orderOf(f.version);
		};
		selectedFragments.value.sort((a, b) => weight(a) - weight(b));
	}
	/**
	* 推导结果自动选中（plans/15 v7 §9.1 宁缺毋滥定稿）：
	* 本地只自动选模板（推荐 Top1，选不出则品牌内第一个）；片段**不自动选中**——
	* 选片真相源是 sample.webp 视觉比对（P2），本地语义推荐只作候选排序参考。
	* 只在 fresh 推导（rederiveLocal 已清空片段）时进入；用户换模板不清已选片段（定稿：换模板不触发片段重推）。
	*/
	function autoSelect(res) {
		const cur = selectedTemplate.value;
		if (!(cur && res.templates.some((h) => h.item.version.path === cur.version.path))) {
			const fallback = res.templates[0]?.item ?? allBrandTemplateItems.value[0];
			if (fallback) setTemplateSilent(fallback);
		}
	}
	/** 所选品牌（选中模板优先）的全部片段版本：「全部片段」手动增删的数据源（推荐漏了的也能勾进来） */
	const allBrandFragmentItems = computed(() => {
		const b = selectedTemplate.value?.brand ?? catalog.value?.brands.find((x) => x.code === selectedBrand.value);
		if (!b) return [];
		return b.fragments.flatMap((fam) => fam.versions.map((v) => ({
			brand: b,
			family: fam,
			version: v
		})));
	});
	/** 所选品牌的全部模板版本（推荐为空时兜底选第一个） */
	const allBrandTemplateItems = computed(() => {
		const b = selectedTemplate.value?.brand ?? catalog.value?.brands.find((x) => x.code === selectedBrand.value);
		if (!b) return [];
		return b.templates.flatMap((fam) => fam.versions.map((v) => ({
			brand: b,
			family: fam,
			version: v
		})));
	});
	/** 手动增删片段（2026-12-03 用户要求：推荐漏了也要有新增入口）：
	* 保留已选顺序、新勾选追加、取消勾选移除，最后按页头→正文→页尾整理。 */
	function setFragmentSelection(paths) {
		const pool = new Map(allBrandFragmentItems.value.map((it) => [it.version.path, it]));
		const keep = selectedFragments.value.filter((f) => paths.includes(f.version.path));
		const added = paths.filter((p) => !keep.some((f) => f.version.path === p)).map((p) => pool.get(p)).filter((x) => Boolean(x));
		selectedFragments.value = [...keep, ...added];
		sortFragmentsBySlot();
	}
	/** 模板 njk slot_*（core/slots 唯一真相源，经 content:templateSlots 带出）；空 = 回退 header/body/footer 三块 */
	const templateSlots = ref([]);
	const slotDefs = computed(() => templateSlots.value.length ? templateSlots.value.map((k) => ({ key: k })) : [
		{ key: "header" },
		{ key: "body" },
		{ key: "footer" }
	]);
	/** 装配态（uid = 片段版本 path，与 mappingGroups key 对齐）；slot/order 在此编辑，bindings 生成直接消费 */
	const placements = ref([]);
	/** slot 内顺序归一化：order 重排为该插槽内的 0..n 序号 */
	function normalizeOrder(list) {
		const counters = /* @__PURE__ */ new Map();
		return list.map((p) => {
			const n = counters.get(p.slot) ?? 0;
			counters.set(p.slot, n + 1);
			return {
				...p,
				order: n
			};
		});
	}
	/** 由 selectedFragments 构建/重建装配态（buildMapping 时进入第三步调用） */
	function buildPlacements() {
		placements.value = normalizeOrder(selectedFragments.value.map((f) => ({
			uid: f.version.path,
			fragmentId: f.version.entityId,
			label: `${f.family.code}/${f.version.dir || "default"}`,
			slot: slotOf(f.version),
			order: 0
		})));
	}
	/** 装配板编辑回写：移除→取消选中；新增（区块头下拉就地添加）→加入选中并补字段组；slot/order 保留在 placements */
	function onPlacementsChange(list) {
		placements.value = normalizeOrder(list);
		const paths = new Set(placements.value.map((p) => p.uid));
		selectedFragments.value = selectedFragments.value.filter((f) => paths.has(f.version.path));
		for (const p of placements.value) {
			if (selectedFragments.value.some((f) => f.version.path === p.uid)) continue;
			const item = allBrandFragmentItems.value.find((x) => x.version.path === p.uid);
			if (item) selectedFragments.value.push(item);
		}
		syncMappingGroups();
	}
	/** 字段组增量同步：保留已编辑值，仅补新增片段/移除消失片段的组（区别于 buildMapping 的全量重建+LLM） */
	function syncMappingGroups() {
		const targets = collectTargets();
		mappingGroups.value = targets.map((t) => {
			const exist = mappingGroups.value.find((g) => g.key === t.key);
			if (exist) return exist;
			return {
				key: t.key,
				label: t.label,
				fields: t.fields,
				...groupDataFor(t)
			};
		});
	}
	/** 装配板片段下拉（区块头就地添加用）：品牌内全部片段版本 */
	const fragmentBoardOptions = computed(() => allBrandFragmentItems.value.map((x) => ({
		id: x.version.path,
		label: `${x.family.code}/${x.version.dir || "default"}（${slotOf(x.version)}）`
	})));
	function refreshRecommend(auto = false) {
		if (!catalog.value) return;
		let res = runRecommend(selectedBrand.value);
		if (!brandTouched.value) {
			const hasAssets = (b) => b.templates.some((f) => f.versions.length) || b.fragments.some((f) => f.versions.length);
			const hit = res.brands.find((h) => h.score > 0 && h.score < 100 && hasAssets(h.item));
			if (hit && hit.item.code !== selectedBrand.value) {
				selectedBrand.value = hit.item.code;
				res = runRecommend(selectedBrand.value);
			} else if (!selectedBrand.value) {
				const fb = catalog.value.brands.find(hasAssets) ?? catalog.value.brands[0];
				if (fb) {
					selectedBrand.value = fb.code;
					res = runRecommend(selectedBrand.value);
				}
			}
		}
		recommend.value = res;
		if (auto) autoSelect(res);
	}
	let programmaticTplPath = null;
	function setTemplateSilent(v) {
		programmaticTplPath = v.version.path;
		selectedTemplate.value = v;
	}
	watch(selectedTemplate, (t) => {
		const programmed = t && programmaticTplPath === t.version.path;
		programmaticTplPath = null;
		if (programmed || !t) return;
		refreshRecommend(true);
	});
	/** 模板切换后拉取 njk slot_*（#213 唯一真相源）；失败保持回退三插槽，不阻断 */
	watch(selectedTemplate, async (t) => {
		templateSlots.value = [];
		if (!t) return;
		try {
			templateSlots.value = await api("content:templateSlots", {
				source: t.version.sourceRoot,
				file: `${t.brand.code}/template/${t.family.code}/${t.version.dir ? `${t.version.dir}/` : ""}${t.version.source}`
			});
		} catch {}
	});
	function rederiveLocal() {
		brandTouched.value = false;
		selectedTemplate.value = null;
		selectedFragments.value = [];
		refreshRecommend(true);
	}
	const refining = ref(false);
	/** 重新推导范围（2026-12-04 用户定版）：false=全量（品牌/模板/片段，同首次进第二步）；
	* true=按已选品牌/模板只推片段。只作用于「重新推导」按钮，首次进第二步固定全量 derive()。 */
	const rederiveFragmentsOnly = ref(false);
	/** 把 LLM 选择应用回向导（只接受 catalog 里真实存在的 id，防编造）；失败返回 false 保留本地结果。
	* v7 口径：AI 只出品牌 + 片段；模板保持当前选择（同品牌）或回落品牌内第一个模板。
	* keepBrandTemplate=true（局部推导）：品牌/模板由用户选定，AI 只落地片段，不碰品牌/模板。 */
	function applyAiChoice(choice, keepBrandTemplate = false) {
		const cat = catalog.value;
		if (!cat) return false;
		const brand = keepBrandTemplate ? selectedTemplate.value?.brand ?? cat.brands.find((b) => b.code === selectedBrand.value) : cat.brands.find((b) => b.code === choice.brand);
		if (!brand) return false;
		const find = (kind, id) => {
			const [fc, vd] = id.split("/");
			const fam = brand[kind].find((f) => f.code === fc);
			const ver = fam?.versions.find((v) => v.dir === vd);
			return fam && ver ? {
				brand,
				family: fam,
				version: ver
			} : null;
		};
		if (!keepBrandTemplate) {
			brandTouched.value = true;
			selectedBrand.value = brand.code;
		}
		recommend.value = runRecommend(brand.code);
		if (!keepBrandTemplate) {
			const tpl = selectedTemplate.value?.brand === brand ? selectedTemplate.value : brand.templates.flatMap((f) => f.versions.map((v) => ({
				brand,
				family: f,
				version: v
			})))[0];
			if (tpl) setTemplateSilent(tpl);
		}
		selectedFragments.value = (choice.fragments ?? []).map((id) => find("fragments", id)).filter((x) => Boolean(x));
		return true;
	}
	/**
	* 动态判据收集（方案 C，2026-12-04）：从品牌 catalog 提取各族 aiHint + 真实字段骨架，
	* 经 resolveSignatures 合并内置基线（只增不减）→ prompt 判据随片段库走，新增/改片段零改码。
	* 字段骨架取该族最新版本 meta.fields；族 meta.fields 兜底（单版本折叠）。
	*/
	function collectHintCandidates(brand) {
		return brand.fragments.map((fam) => {
			const version = [...fam.versions].sort((a, b) => b.dir.localeCompare(a.dir))[0];
			const skeleton = fieldSkeletonText(normalizeFields(version ? version.meta["fields"] : fam.meta["fields"]));
			return {
				family: fam.code,
				name: String(fam.meta["name"] ?? fam.code),
				skeleton,
				aiHint: parseAiHint(fam.meta["aiHint"])
			};
		});
	}
	/**
	* 同族多版本字段骨架差异（2026-12-04 用户补充：族/版本命名可能不规范，判据靠示例图 + 字段结构，
	* 尤其注意「同族多版本」与「同名字段不同结构」）。collectHintCandidates 只看最新版本，选片时
	* 候选却是族内全部版本——这里逐版本收集骨架，highlight 同名字跨版本类型变化，供 prompt 通用判据。
	*/
	function collectVersionSkeletons(brand) {
		return versionSkeletonText(brand.fragments.map((fam) => ({
			family: fam.code,
			versions: fam.versions.map((v) => ({
				dir: v.dir,
				skeleton: fieldSkeletonText(normalizeFields(v.meta["fields"]))
			}))
		})));
	}
	/** Excel 结构分析（2026-12-07 输入组合感知：无效果图时升级为选片主判据）：
	* 输出 sheet 名、规模、表头、全量单元格——区块标签/顺序/列表结构/固定文案必须完整可见，
	* 此前 12 格×6 行采样会漏掉后段品牌词与区块标签（2026-12-07 Procell 文献解读实锤）。
	* 纯本地已解析数据，不再读盘。 */
	function excelStructureHint() {
		const book = excelBook.value;
		if (!book) return "（未提供 Excel）";
		const sheet = book.sheets.find((s) => s.name === activeSheet.value) ?? book.sheets[0];
		if (!sheet) return "（Excel 无工作表）";
		return JSON.stringify({
			sheet: sheet.name,
			range: sheet.ref || `${sheet.rows} 行 × ${sheet.cols} 列`,
			headers: sheet.headers,
			cells: groupExcelRows(cells.value),
			mergedCells: excelMergeFacts(sheet.merges, cells.value),
			embeddedImages: (book.images ?? []).map((i) => ({
				sheet: i.sheet,
				row: i.row,
				col: i.col
			}))
		});
	}
	/** AI 视觉选片（plans/15 §9.4 + 2026-12-07 输入组合感知改造：prompt 与附图随素材组合动态生成，
	* 见 wizard-refine-prompt.ts；sample.webp 仍是片段视觉真相源）：
	* ① 拉所选品牌全部片段版本的 sample.webp（content:sampleShots 双查，无图版本剔除——宁缺毋滥不猜）；
	* ② canvas 拼成带红字序号的 contact sheet（拍板 D3）；
	* ③ 一次 LLM 调用：效果图（若有）+ Excel 内嵌图（无效果图时）+ 拼图 → 品牌 + 按组装顺序的片段序号；
	* ④ applyAiChoice 落地（只接受候选内 id，防编造）；失败静默保留本地结果。
	* fixedBrand（2026-12-04 局部推导）：品牌由用户选定并锁定，模型只出片段、不输出/不应用品牌。 */
	async function aiRefine(opts = {}) {
		refineFailReason.value = "";
		if (!providerId.value || !model.value || !catalog.value) return false;
		refining.value = true;
		try {
			const brand = opts.fixedBrand ? catalog.value.brands.find((b) => b.code === opts.fixedBrand) : selectedTemplate.value?.brand ?? catalog.value.brands.find((b) => b.code === selectedBrand.value);
			if (!brand) return false;
			const fragItems = brand.fragments.flatMap((fam) => fam.versions.map((v) => ({
				id: `${fam.code}/${v.dir}`,
				source: v.origin === "custom" ? "custom" : "system",
				selector: {
					brandCode: brand.code,
					kind: "fragment",
					familyCode: fam.code,
					versionDir: v.dir
				}
			})));
			if (!fragItems.length) {
				ElMessage.warning(`品牌「${brand.name}」下没有任何片段，无法视觉选片；请先在内容管理创建片段`);
				refineFailReason.value = "warned";
				return false;
			}
			const shots = (await api("content:sampleShots", { selectors: fragItems.map((f) => ({
				id: f.id,
				source: f.source,
				selector: f.selector
			})) })).filter((s) => Boolean(s.dataUrl));
			if (!shots.length) {
				ElMessage.warning("品牌内还没有任何片段示例截图——请先到内容管理右键版本「生成示例截图」，再重新推导");
				refineFailReason.value = "warned";
				return false;
			}
			const sheet = await buildContactSheet(shots);
			const candMeta = fragItems.map((f) => {
				const hit = brand.fragments.flatMap((fam) => fam.versions.map((v) => ({
					code: fam.code,
					v
				}))).find((x) => `${x.code}/${x.v.dir}` === f.id);
				return {
					id: f.id,
					slot: hit && typeof hit.v.meta["slot"] === "string" ? hit.v.meta["slot"] : "body",
					order: hit && typeof hit.v.meta["order"] === "number" ? hit.v.meta["order"] : 100
				};
			});
			const sheetNo = shots.map((s, i) => ({
				n: i + 1,
				id: s.id
			}));
			const effect = effectImages.value.filter((i) => i.url).slice(0, 3);
			const embeddedAll = excelBook.value?.images ?? [];
			const embedded = effect.length ? [] : embeddedAll.slice(0, 4);
			let layoutShot = "";
			if (!effect.length) {
				const sheetData = excelBook.value?.sheets.find((s) => s.name === activeSheet.value);
				const html = sheetData ? sheetToHtml(sheetData, sheetData.name) : "";
				if (html) try {
					layoutShot = (await api("import:captureHtml", {
						html,
						width: 1100
					})).dataUrl;
				} catch {
					console.warn("[edm-import] Excel 版面图生成失败，降级为无版面图选片");
				}
			}
			const text = buildRefinePrompt({
				hasEffect: effect.length > 0,
				layoutShot: Boolean(layoutShot),
				embeddedImages: embedded.map((i) => ({
					sheet: i.sheet,
					row: i.row,
					col: i.col
				})),
				hasExcel: cells.value.length > 0,
				fixedBrand: Boolean(opts.fixedBrand),
				brandName: brand.name,
				brandCode: brand.code,
				sheetNo,
				candMeta,
				signatureText: fragmentSignatureText(resolveSignatures(collectHintCandidates(brand))),
				versionSkeletons: collectVersionSkeletons(brand),
				excelHint: excelStructureHint()
			});
			const userContent = effect.length || embedded.length || layoutShot ? [
				{
					type: "text",
					text
				},
				...effect.map((i) => ({
					type: "image_url",
					image_url: { url: i.url }
				})),
				...layoutShot ? [{
					type: "image_url",
					image_url: { url: layoutShot }
				}] : [],
				...embedded.map((i) => ({
					type: "image_url",
					image_url: { url: i.dataUrl }
				})),
				{
					type: "image_url",
					image_url: { url: sheet.dataUrl }
				}
			] : text;
			const raw = (await llmApi().chat(providers.value.find((p) => p._id === providerId.value), [{
				role: "user",
				content: userContent
			}], { model: model.value })).content.replace(/^```(?:json)?|```$/g, "").trim();
			let choice;
			try {
				choice = JSON.parse(raw);
			} catch {
				console.warn("[edm-import] AI 选片返回非 JSON，原始响应：", raw.slice(0, 2e3));
				refineFailReason.value = "parse";
				return false;
			}
			const ok = applyAiChoice(choice, Boolean(opts.fixedBrand));
			if (ok) {
				ensureHeaderFooter();
				sortFragmentsBySlot();
				const missing = Array.isArray(choice.missing) ? choice.missing.filter(Boolean) : [];
				if (missing.length) ElMessage.warning(`有 ${missing.length} 个区块未匹配到片段（宁缺毋滥未猜）：${missing.join("、")}；请手动勾选`);
				if (choice.brandMismatch && typeof choice.brandMismatch === "string" && choice.brandMismatch.trim()) ElMessage.warning(`效果图品牌特征与预选品牌「${brand.name}」不符（${choice.brandMismatch.trim()}）；请核对第二步品牌选择`);
			}
			return ok;
		} catch (err) {
			console.warn("[edm-import] AI 选片调用失败：", err);
			refineFailReason.value = `llm|${err.message || "未知错误"}`;
			return false;
		} finally {
			refining.value = false;
		}
	}
	/** 所选片段缺页头/页尾时从所选品牌补齐（AI 可能漏；按版本顶层 slot 字段匹配） */
	function ensureHeaderFooter() {
		const brand = selectedTemplate.value?.brand;
		if (!brand) return;
		for (const slot of ["header", "footer"]) {
			if (selectedFragments.value.some((f) => slotOf(f.version) === slot)) continue;
			const cand = brand.fragments.flatMap((fam) => fam.versions.map((v) => ({
				brand,
				family: fam,
				version: v
			}))).filter((it) => slotOf(it.version) === slot && !selectedFragments.value.some((s) => s.version.path === it.version.path)).sort((x, y) => orderOf(x.version) - orderOf(y.version));
			if (cand[0]) selectedFragments.value.push(cand[0]);
		}
	}
	/** 推导结果统一提示（全量/局部只差文案范围，错误原因分类口径不变） */
	function reportRefineResult(ok, partial) {
		const reason = refineFailReason.value;
		const scope = partial ? "片段（品牌/模板保持不变）" : "品牌与片段";
		const keep = partial ? "已保留当前品牌/模板" : "已带出模板";
		if (ok) ElMessage.success(`AI 已按效果图推导${scope}（认不出的块留空待人工勾选），请在下方核对与修正`);
		else if (reason === "warned") {} else if (reason.startsWith("llm|")) ElMessage.error(`AI 模型调用失败：${reason.slice(4)}；${keep}，片段请在卡片或「全部片段」中手动勾选`);
		else if (reason === "parse") ElMessage.error(`AI 返回内容无法解析为 JSON（模型输出异常，原始响应已落控制台）；${keep}，片段请手动勾选`);
		else ElMessage.info(`${keep}；片段请在卡片或「全部片段」中手动勾选`);
	}
	/** 推导总入口（首次进第二步）：本地只带出模板；已配模型时 AI 看效果图推导品牌与片段 */
	async function derive() {
		rederiveLocal();
		if (!catalog.value) return;
		if (!(providerId.value && model.value)) {
			ElMessage.info("未选择模型厂商/模型，已跳过 AI 推导；模板已带出，片段请在卡片或「全部片段」中手动勾选");
			return;
		}
		reportRefineResult(await aiRefine(), false);
	}
	/** 局部推导（2026-12-04 用户定版）：按用户已选品牌/模板只重推片段——品牌/模板不动，
	* AI 候选面锁在该品牌、prompt 明确「只输出片段」。与全量 derive() 分开，
	* 避免 AI 反复误判品牌/模板时无法继续（用户手选后局部重试即可）。 */
	async function deriveFragments() {
		if (refining.value) return;
		if (!(providerId.value && model.value)) {
			ElMessage.info("未选择模型厂商/模型，无法推导片段；请在第一步先选模型");
			return;
		}
		const brandCode = selectedBrand.value;
		const tpl = selectedTemplate.value;
		if (!brandCode || !tpl || tpl.brand.code !== brandCode) {
			ElMessage.warning("请先手动选择品牌和模板，再按已选品牌/模板推导片段");
			return;
		}
		reportRefineResult(await aiRefine({ fixedBrand: brandCode }), true);
	}
	/** 「重新推导」按钮分派：复选框未勾=全量（同首次）；勾选=按已选品牌/模板只推片段 */
	function rederive() {
		if (rederiveFragmentsOnly.value) deriveFragments();
		else derive();
	}
	/**
	* 批量上传切图到目标源（plans/15 §2.3）：只上传切图，Excel/效果图留本地。
	* 单张失败 catch 后继续；重复跳过由 B 类 host-library 目标位置实查（upload:exists 探测，
	* 命中抛 UploadSkippedError code='duplicate'）计 skipped，已有 url 仍计入清单。
	* 汇总成功/跳过/失败，不中断整体导入。
	*/
	async function uploadCuts(uploader) {
		if (!uploadTarget.value) throw new Error("请先选择切图上传目标");
		const summary = {
			ok: 0,
			skipped: 0,
			failed: 0,
			urls: [],
			items: []
		};
		uploadingCuts.value = true;
		try {
			for (const rel of cutFiles.value) {
				const abs = joinCutPath(cutDir.value, rel);
				const name = rel.split(/[\\/]/).pop() ?? rel;
				const subDir = cutFirstSubDir(rel);
				try {
					const url = await uploader(abs, name, subDir);
					summary.urls.push(url);
					summary.items.push({
						name,
						url
					});
					summary.ok++;
				} catch (err) {
					const hitUrl = err?.url;
					if (err?.code === "duplicate" && hitUrl) {
						summary.skipped++;
						summary.urls.push(hitUrl);
						summary.items.push({
							name,
							url: hitUrl
						});
					} else {
						summary.failed++;
						console.warn("[edm-import] 切图上传失败", abs, err);
					}
				}
			}
			cutUpload.value = summary;
			return summary;
		} finally {
			uploadingCuts.value = false;
		}
	}
	/** 目标字段清单（2026-12-03 用户定版：模板一组 + 每个选中片段各一组，第三步逐组确认）。
	* 2026-12-04：meta fields 经 normalizeFields 归一化为 FieldDef[]，第三步按表单设计原样渲染。 */
	function collectTargets() {
		const tpl = selectedTemplate.value;
		if (!tpl) return [];
		return [{
			key: "template",
			label: "模板字段",
			fields: normalizeFields(tpl.version.meta["fields"])
		}, ...selectedFragments.value.map((f) => ({
			key: f.version.path,
			label: `片段 ${f.family.code}/${f.version.dir}`,
			fields: normalizeFields(f.version.meta["fields"])
		}))].filter((t) => t.fields.some((f) => f.key && f.type !== "section"));
	}
	/** 非空字段标来源（溯源行展示用） */
	function markSources(fields, data, label) {
		const out = {};
		for (const f of fields) {
			const v = data[f.key];
			if (f.type !== "section" && v != null && v !== "" && !(Array.isArray(v) && v.length === 0)) out[f.key] = label;
		}
		return out;
	}
	/** 分组建数据初值（统一口径）：模板/正文片段走 Excel 同名匹配；页头/页尾片段 sample.yaml 直填；默认值经 applyDefaults 回显。
	* 值一律原生类型（复合字段直接数组），不再走 JSON 串。 */
	function groupDataFor(t) {
		if (t.key !== "template") {
			const frag = selectedFragments.value.find((f) => f.version.path === t.key);
			if (frag && slotOf(frag.version) !== "body") {
				const data = applyDefaults(t.fields, { ...frag.version.sample ?? {} });
				return {
					data,
					sources: markSources(t.fields, data, "示例数据")
				};
			}
		}
		const excelData = {};
		const sources = {};
		for (const f of t.fields) {
			if (f.type === "section") continue;
			const hit = cells.value.find((c) => c.row === 0 && (c.value === f.label || c.value === f.key));
			if (hit) {
				excelData[f.key] = hit.value;
				sources[f.key] = `Excel ${hit.ref}`;
			}
		}
		const data = applyDefaults(t.fields, excelData);
		for (const f of t.fields) {
			if (sources[f.key] || f.type === "section") continue;
			const v = data[f.key];
			if (v != null && v !== "" && !(Array.isArray(v) && v.length === 0)) sources[f.key] = "字段默认值";
		}
		return {
			data,
			sources
		};
	}
	/**
	* 生成字段映射（plans/15 v7 §9.6 权威口径）：
	* 效果图管结构对应（LLM 决定字段与数据的对应关系）；Excel 管文案内容（值取 Excel 原文）；
	* 页头/页尾片段 sample.yaml 直填（固定内容，不走 Excel、不被 AI 覆盖）；Excel 缺失才 OCR 效果图补齐。
	*/
	async function buildMapping() {
		if (mappingLoading.value) return;
		const targets = collectTargets();
		if (!targets.length) {
			ElMessage.warning("请先选择模板版本");
			return;
		}
		const tplBrand = selectedTemplate.value?.brand;
		if (!tplBrand) return;
		mappingLoading.value = true;
		try {
			await buildMappingInner(targets, tplBrand);
		} finally {
			mappingLoading.value = false;
		}
	}
	async function buildMappingInner(targets, tplBrand) {
		buildPlacements();
		const headers = excelBook.value?.sheets.find((s) => s.name === activeSheet.value)?.headers ?? [];
		const cellList = cells.value;
		const groups = targets.map((t) => ({
			key: t.key,
			label: t.label,
			fields: t.fields,
			...groupDataFor(t)
		}));
		mappingGroups.value = groups;
		const llmGroups = groups.filter((g) => {
			if (g.key === "template") return true;
			const frag = selectedFragments.value.find((f) => f.version.path === g.key);
			return !frag || slotOf(frag.version) === "body";
		});
		if (!providerId.value || !model.value) return;
		try {
			const fieldSpec = JSON.stringify(llmGroups.map((g) => ({
				target: g.key,
				label: g.label,
				fields: fieldSpecOf(g.fields)
			})));
			const cutItems = cutUpload.value?.items ?? [];
			const hintCandidates = collectHintCandidates(tplBrand);
			const styleRules = extraStyleRules(hintCandidates);
			const prompt = buildMappingPrompt({
				fieldSpec,
				headers,
				excelCells: JSON.stringify(groupExcelRows(cellList, 1500)),
				versionSkeletons: collectVersionSkeletons(tplBrand),
				styleRules,
				hintCandidates,
				cutItems,
				hasEffect: effectImages.value.some((i) => i.url),
				mergeFacts: excelMergeFacts(excelBook.value?.sheets.find((s) => s.name === activeSheet.value)?.merges, cellList)
			});
			const images = effectImages.value.filter((i) => i.url).slice(0, 3);
			const userContent = images.length ? [{
				type: "text",
				text: prompt
			}, ...images.map((i) => ({
				type: "image_url",
				image_url: { url: i.url }
			}))] : prompt;
			const raw = (await llmApi().chat(providers.value.find((p) => p._id === providerId.value), [{
				role: "user",
				content: userContent
			}], { model: model.value })).content.replace(/^```(?:json)?|```$/g, "").trim();
			console.warn("[edm-import] 字段映射 LLM 原始响应：", raw.slice(0, 2e3));
			const arr = JSON.parse(raw);
			if (Array.isArray(arr) && arr.length) {
				let filled = 0;
				const allowedUrls = new Set(cutUpload.value?.urls ?? []);
				const aiFilledKeys = /* @__PURE__ */ new Map();
				for (const g of mappingGroups.value) {
					const allowed = new Set(g.fields.filter((f) => f.type !== "section").map((f) => f.key));
					for (const m of arr) {
						if (m.target !== g.key || !m.key || !allowed.has(m.key)) continue;
						const v = coerceFieldValueFor(g.fields.find((x) => x.key === m.key), m.value);
						if (!(v == null || v === "" || Array.isArray(v) && v.length === 0) && (!g.sources[m.key] || m.source?.startsWith("Excel"))) {
							g.data[m.key] = v;
							g.sources[m.key] = String(m.source ?? "AI");
							filled++;
							const ks = aiFilledKeys.get(g.key) ?? [];
							ks.push(m.key);
							aiFilledKeys.set(g.key, ks);
						}
					}
				}
				let strippedUrls = 0;
				for (const g of mappingGroups.value) {
					const keys = aiFilledKeys.get(g.key);
					if (!keys?.length || !allowedUrls.size) continue;
					for (const k of keys) {
						const f = g.fields.find((x) => x.key === k);
						if (!f) continue;
						const r = stripUnknownImageUrls(f, g.data[k], allowedUrls);
						if (r.stripped) {
							g.data[k] = r.value;
							strippedUrls += r.stripped;
						}
					}
				}
				if (strippedUrls) ElMessage.warning(`已清除 ${strippedUrls} 个不在已上传切图清单中的图片地址（对应切图可能未上传成功），请重新上传切图后解析回填或手工补图`);
				ElMessage.success(`AI 已填充 ${filled} 个字段（Excel 为主、效果图识别为辅），请逐组确认`);
			}
		} catch (err) {
			console.warn("[edm-import] AI 字段映射失败：", err);
			ElMessage.warning(`AI 映射失败（${err.message || "未知错误"}），已保留 Excel 同名匹配结果，请人工校对`);
		}
	}
	/** 生成前前端校验（校验双层铁律）：逐组 validateModel，失败不发 IPC；返回「组名：错误」清单 */
	function validateGroups() {
		const out = [];
		for (const g of mappingGroups.value) for (const msg of Object.values(validateModel(g.fields, g.data))) out.push(`${g.label}：${msg}`);
		return out;
	}
	return {
		excelPath,
		excelBook,
		effectImages,
		cutDir,
		cutFiles,
		uploadTarget,
		providerId,
		model,
		providers,
		extraModels,
		sheetNames,
		activeSheet,
		cells,
		catalog,
		selectedBrand,
		recommend,
		brandTouched,
		selectedTemplate,
		selectedFragments,
		mappingGroups,
		skeletons,
		setFragmentSelection,
		slotDefs,
		placements,
		onPlacementsChange,
		fragmentBoardOptions,
		cutUpload,
		uploadingCuts,
		uploadCuts,
		refining,
		derive,
		rederive,
		deriveFragments,
		rederiveFragmentsOnly,
		loadProviders,
		loadModelsFor,
		pickExcel,
		pickEffects,
		pickCutDir,
		loadCatalog,
		refreshRecommend,
		buildMapping,
		validateGroups,
		excelLoading,
		effectsLoading,
		cutScanLoading,
		mappingLoading
	};
}
// tools/edm-studio/src/renderer/components/ImportGroupForm.vue?vue&type=script&setup=true&lang.ts
var { defineComponent: _defineComponent$4 } = window.SSHK;
var ImportGroupForm_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$4({
	__name: "ImportGroupForm",
	props: { group: {
		type: null,
		required: true
	} },
	setup(__props, { expose: __expose }) {
		__expose();
		/**
		* plans/15 第三步字段确认表单（2026-12-04 用户定版）：按模板/片段 meta fields 原样渲染
		* 表单设计同款控件（SampleForm → FormFieldRenderer 全家桶），数据原生类型直存 group.data，
		* 渲染与落库（mail.data / bindings[].data）同构。替代旧 ImportGroupTable（映射表 + JSON 串中转，已删）。
		* 复用既有组件约定：直接编辑宿主持有的响应式 group 对象，不做本地拷贝。
		*/
		const props = __props;
		/** 溯源摘要：FormFieldRenderer 不支持字段级标注，折中为一行 muted 文本（仅列有来源的字段） */
		function sourceText(g) {
			return g.fields.filter((f) => f.type !== "section" && g.sources[f.key]).map((f) => `${f.label}←${g.sources[f.key]}`).join("；");
		}
		/** 写回宿主 group（形参接组对象，避免 vue/no-mutating-props；与 ImportGroupTable 同一模式） */
		function setData(g, v) {
			g.data = v;
		}
		const __returned__ = {
			props,
			sourceText,
			setData,
			SampleForm: SampleForm_default
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// tools/edm-studio/src/renderer/components/ImportGroupForm.vue
var _hoisted_1$3 = { class: "igf" };
var _hoisted_2$3 = {
	key: 0,
	class: "igf-src"
};
function _sfc_render$4(_ctx, _cache, $props, $setup, $data, $options) {
	return openBlock(), createElementBlock("div", _hoisted_1$3, [createVNode($setup["SampleForm"], {
		fields: $setup.props.group.fields,
		"model-value": $setup.props.group.data,
		"show-ai-fill": false,
		"onUpdate:modelValue": _cache[0] || (_cache[0] = ($event) => $setup.setData($setup.props.group, $event))
	}, null, 8, ["fields", "model-value"]), $setup.sourceText($setup.props.group) ? (openBlock(), createElementBlock("div", _hoisted_2$3, "值来源：" + toDisplayString($setup.sourceText($setup.props.group)), 1)) : createCommentVNode("v-if", true)]);
}
var ImportGroupForm_default = /*#__PURE__*/ _plugin_vue_export_helper_default(ImportGroupForm_vue_vue_type_script_setup_true_lang_default, [
	["render", _sfc_render$4],
	["__scopeId", "data-v-38cae719"],
	["__file", "D:/workspace/code/sshk-tools/tools/edm-studio/src/renderer/components/ImportGroupForm.vue"]
]);
// tools/edm-studio/src/renderer/components/ImportPickCard.vue?vue&type=script&setup=true&lang.ts
var { defineComponent: _defineComponent$3 } = window.SSHK;
var ImportPickCard_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$3({
	__name: "ImportPickCard",
	props: {
		item: {
			type: Object,
			required: true
		},
		reason: {
			type: String,
			required: false
		},
		selected: {
			type: Boolean,
			required: false
		},
		shotUrl: {
			type: String,
			required: false
		}
	},
	emits: ["select", "preview"],
	setup(__props, { expose: __expose, emit: __emit }) {
		__expose();
		/**
		* 文件导入第二步「推荐模板 / 片段候选」统一卡片（2026-12-06 布局优化）。
		* 两类候选共用一套紧凑版式：来源徽标 + 族/版本 + 版本 name/description + 示例图（点击查看大图）。
		*/
		const { computed } = window.SSHK;
		const { Check, Picture } = window.SSHK.epIcons;
		const props = __props;
		const emit = __emit;
		function str(v) {
			return typeof v === "string" ? v.trim() : "";
		}
		const versionMeta = computed(() => props.item.version.meta);
		const familyMeta = computed(() => props.item.family.meta);
		const __returned__ = {
			computed,
			Check,
			Picture,
			props,
			emit,
			str,
			versionMeta,
			familyMeta,
			versionName: computed(() => str(versionMeta.value["name"]) || str(familyMeta.value["name"]) || props.item.family.code),
			familyName: computed(() => str(familyMeta.value["name"]) || props.item.family.code),
			description: computed(() => str(versionMeta.value["description"]) || str(familyMeta.value["description"]) || "暂无描述"),
			originText: computed(() => props.item.version.origin === "custom" ? "自定义" : "系统"),
			pathText: computed(() => `${props.item.brand.name} · ${props.item.family.code} / ${props.item.version.dir || "default"}`)
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// tools/edm-studio/src/renderer/components/ImportPickCard.vue
var _hoisted_1$2 = { class: "pick-top" };
var _hoisted_2$2 = ["title"];
var _hoisted_3$2 = {
	key: 0,
	class: "pick-check"
};
var _hoisted_4$2 = { class: "pick-body" };
var _hoisted_5$2 = ["title"];
var _hoisted_6$2 = ["src"];
var _hoisted_7$2 = {
	key: 1,
	class: "pick-shot-empty"
};
var _hoisted_8$1 = { class: "pick-info" };
var _hoisted_9$1 = ["title"];
var _hoisted_10$1 = ["title"];
var _hoisted_11$1 = ["title"];
var _hoisted_12$1 = ["title"];
function _sfc_render$3(_ctx, _cache, $props, $setup, $data, $options) {
	const _component_el_icon = resolveComponent("el-icon");
	return openBlock(), createElementBlock("div", {
		class: normalizeClass(["pick-card", { picked: $props.selected }]),
		onClick: _cache[1] || (_cache[1] = ($event) => $setup.emit("select"))
	}, [
		createElementVNode("div", _hoisted_1$2, [
			createElementVNode("span", {
				class: "pick-path",
				title: $setup.pathText
			}, toDisplayString($setup.pathText), 9, _hoisted_2$2),
			createElementVNode("span", { class: normalizeClass(["pick-origin", $props.item.version.origin]) }, toDisplayString($setup.originText), 3),
			$props.selected ? (openBlock(), createElementBlock("span", _hoisted_3$2, [createVNode(_component_el_icon, { size: 13 }, {
				default: withCtx(() => [createVNode($setup["Check"])]),
				_: 1
			})])) : createCommentVNode("v-if", true)
		]),
		createElementVNode("div", _hoisted_4$2, [createElementVNode("button", {
			class: "pick-shot",
			type: "button",
			title: $props.shotUrl ? "点击查看示例大图" : "暂无示例图",
			onClick: _cache[0] || (_cache[0] = withModifiers(($event) => $props.shotUrl && $setup.emit("preview", $props.shotUrl), ["stop"]))
		}, [$props.shotUrl ? (openBlock(), createElementBlock("img", {
			key: 0,
			src: $props.shotUrl,
			alt: "示例图",
			loading: "lazy"
		}, null, 8, _hoisted_6$2)) : (openBlock(), createElementBlock("span", _hoisted_7$2, [createVNode(_component_el_icon, { size: 18 }, {
			default: withCtx(() => [createVNode($setup["Picture"])]),
			_: 1
		}), _cache[2] || (_cache[2] = createElementVNode("small", null, "无示例图", -1))]))], 8, _hoisted_5$2), createElementVNode("div", _hoisted_8$1, [
			createElementVNode("div", {
				class: "pick-name",
				title: $setup.versionName
			}, toDisplayString($setup.versionName), 9, _hoisted_9$1),
			createElementVNode("div", {
				class: "pick-family",
				title: $setup.familyName
			}, "族：" + toDisplayString($setup.familyName), 9, _hoisted_10$1),
			createElementVNode("div", {
				class: "pick-desc",
				title: $setup.description
			}, toDisplayString($setup.description), 9, _hoisted_11$1)
		])]),
		$props.reason ? (openBlock(), createElementBlock("div", {
			key: 0,
			class: "pick-reason",
			title: $props.reason
		}, toDisplayString($props.reason), 9, _hoisted_12$1)) : createCommentVNode("v-if", true)
	], 2);
}
var ImportPickCard_default = /*#__PURE__*/ _plugin_vue_export_helper_default(ImportPickCard_vue_vue_type_script_setup_true_lang_default, [
	["render", _sfc_render$3],
	["__scopeId", "data-v-1b63f000"],
	["__file", "D:/workspace/code/sshk-tools/tools/edm-studio/src/renderer/components/ImportPickCard.vue"]
]);
// tools/edm-studio/src/core/import-skeleton.ts
/**
* plans/15 §四：缺失品牌 / 模板 / 片段的创建建议（含完整骨架）。
* 纯函数：输出目录树 + 每个文件的默认内容，供向导展示「建议」与一键调用 content:writeFile 落盘。
* 命名规范：品牌 code=小写英文域名主体；族 code=kebab-case 2~3 词；
* 版本目录=default 基线 / 语义变体 / vN 迭代；meta.name=中文人读名含区分点。
*/
var yaml = await window.SSHK.loadJsYaml();
function dump(o) {
	return `${yaml.dump(o, {
		noRefs: true,
		lineWidth: 120
	}).trimEnd()}\n`;
}
/** 品牌族骨架：<brand>/meta.yaml */
function brandSkeleton(code, name) {
	return {
		kind: "brand",
		reason: `输入与所有候选品牌都不匹配，建议新建品牌族 ${code}`,
		files: [{
			path: `${code}/meta.yaml`,
			content: dump({
				code,
				name,
				description: `${name}邮件模板体系`,
				defaultTemplateFamily: "standard",
				tags: []
			})
		}]
	};
}
/** 模板族骨架：<brand>/template/<family>/ + default 版本 */
function templateFamilySkeleton(brand, family, name) {
	const base = `${brand}/template/${family}`;
	return {
		kind: "template-family",
		reason: `现有模板 slots 与效果图区块序列不兼容，建议新建模板族 ${family}`,
		files: [
			{
				path: `${base}/meta.yaml`,
				content: dump({
					code: family,
					name,
					description: `${name}骨架`,
					tags: []
				})
			},
			{
				path: `${base}/default/meta.yaml`,
				content: dump({
					version: 1,
					code: "default",
					name: `${name}·默认版`,
					fields: [{
						type: "input",
						key: "subject",
						label: "邮件主题",
						required: false
					}]
				})
			},
			{
				path: `${base}/default/template.njk`,
				content: "<div class=\"edm\"><header>{% block header %}{% endblock %}</header><main>{% block body %}{{ subject }}{% endblock %}</main><footer>{% block footer %}{% endblock %}</footer></div>\n"
			},
			{
				path: `${base}/default/sample.yaml`,
				content: dump({ subject: "邮件主题" })
			}
		]
	};
}
/** 片段族骨架：<brand>/fragment/<family>/ + default 版本 */
function fragmentFamilySkeleton(brand, family, name) {
	const base = `${brand}/fragment/${family}`;
	return {
		kind: "fragment-family",
		reason: `效果图出现候选库没有的区块类型，建议新建片段族 ${family}`,
		files: [
			{
				path: `${base}/meta.yaml`,
				content: dump({
					code: family,
					name,
					description: `${name}片段`,
					tags: [],
					policy: {
						blacklist: [],
						whitelist: []
					},
					slot: "body",
					order: 50
				})
			},
			{
				path: `${base}/default/meta.yaml`,
				content: dump({
					version: 1,
					code: "default",
					name: `${name}·默认版`,
					fields: [{
						type: "input",
						key: "title",
						label: "标题",
						required: false
					}],
					slot: "body",
					order: 50
				})
			},
			{
				path: `${base}/default/fragment.njk`,
				content: "<section class=\"edm-fragment\"><h2>{{ title }}</h2></section>\n"
			},
			{
				path: `${base}/default/sample.yaml`,
				content: dump({ title: name })
			}
		]
	};
}
// tools/edm-studio/src/renderer/pages/ImportPage.vue?vue&type=script&setup=true&lang.ts
init_tool_api();
var { defineComponent: _defineComponent$2 } = window.SSHK;
var ImportPage_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$2({
	__name: "ImportPage",
	setup(__props, { expose: __expose }) {
		__expose();
		/**
		* plans/15：EDM 文件导入向导——Excel / 效果图 / 切图目录 / 上传目标 / 模型厂商+模型
		* → 品牌/模板/片段推荐 → 字段确认 → 生成邮件。渲染引擎零改动。
		*/
		const { computed, onMounted, ref, watch } = window.SSHK;
		const { ElMessage, ElMessageBox } = window.SSHK.ep;
		const { ImagePickField, LabelHint, openImageViewer, PickField, ProviderModelSelect, useToolNav } = window.SSHK.uiKit;
		const { UploadTargetDialog, createHostImageLibrary } = window.SSHK.filePicker;
		const { useToolId } = window.SSHK.uiKit;
		const w = useImportWizard();
		const toolId = useToolId();
		const nav = useToolNav();
		const targetLibrary = createHostImageLibrary(toolId.value, host.upload);
		const step = ref(1);
		const generating = ref(false);
		const targetOpen = ref(false);
		/** 效果图预览项（ImagePickField）：dataURL 缩略图，点击放大 */
		const effectItems = computed(() => w.effectImages.value.map((i) => ({
			name: i.name,
			src: i.url
		})));
		/** 上传目标摘要（用户 2026-12-03：要显示源、桶、目录，勿用「已选择」糊弄） */
		const targetText = computed(() => {
			const t = w.uploadTarget.value;
			if (!t?.source) return "";
			const parts = [t.source.label ?? t.source.type ?? ""];
			const g = t.target ?? {};
			if (t.source.type === "cloud") parts.push(`桶 ${g.bucket || "默认"}`, `目录 ${g.prefix || "/"}`);
			else if (t.source.type === "remote") parts.push(`目录 ${g.remotePath || "/"}`);
			else if (t.source.type === "local") parts.push(`本地 ${g.localDir || ""}`);
			return parts.filter(Boolean).join(" · ");
		});
		/**
		* 切图上传器（plans/15 §2.3）：本地绝对路径 → os.readDataUri → File → B 类统一 library.upload。
		* 上传目标来自 UploadTargetDialog 的 {source,target}；改名/判重/失败由 host-library 统一兜底。
		*/
		const uploadCut = async (absPath, name, subDir) => {
			const dataUrl = await host.os.readDataUri(absPath);
			if (!dataUrl) throw new Error("读取切图失败");
			const file = dataUrlToFile(dataUrl, name, dataUrl.slice(dataUrl.indexOf(":") + 1, dataUrl.indexOf(";")) || "application/octet-stream");
			const tgt = w.uploadTarget.value;
			const source = tgt.source;
			const derived = deriveCutTarget(tgt.target, subDir, source.type ?? "cloud");
			return targetLibrary.upload(file, source, derived);
		};
		/**
		* 当前扫描结果的指纹（目录 + 文件数 + 首末文件名）：用于判断「本次进下一步前是否已为当前扫描结果上传过」。
		* 重新选目录/重新扫描后指纹变化 → 必须重新上传（防止旧上传结果被误用，导致切图清单缺图、AI 编造 URL）。
		*/
		const cutScanSignature = computed(() => {
			const files = w.cutFiles.value;
			return `${w.cutDir.value}|${files.length}|${files[0] ?? ""}|${files[files.length - 1] ?? ""}`;
		});
		/** 已完成上传对应的扫描指纹；空 = 尚未为当前扫描结果上传 */
		const cutUploadedSignature = ref("");
		/** 上传切图（手动按钮 / 进下一步自动触发共用）；返回是否真正执行了上传（异常返回 false 阻断跳步） */
		async function doUploadCuts() {
			if (w.uploadingCuts.value) return false;
			if (!w.uploadTarget.value) {
				ElMessage.warning("请先选择切图上传目标");
				return false;
			}
			if (!w.cutFiles.value.length) {
				ElMessage.warning("切图目录未扫描到图片，无需上传");
				return false;
			}
			try {
				const r = await w.uploadCuts(uploadCut);
				cutUploadedSignature.value = cutScanSignature.value;
				const parts = [`成功 ${r.ok} 张`];
				if (r.skipped) parts.push(`跳过重复 ${r.skipped} 张`);
				if (r.failed) parts.push(`失败 ${r.failed} 张（见日志）`);
				ElMessage.success(`切图上传完成：${parts.join("、")}`);
				return true;
			} catch (err) {
				ElMessage.error(`切图上传失败：${err.message}`);
				return false;
			}
		}
		const canNext = computed(() => {
			if (step.value === 1) return Boolean(w.excelBook.value && w.cutDir.value && w.providerId.value);
			if (step.value === 2) return Boolean(w.selectedTemplate.value);
			if (step.value === 3) return w.mappingGroups.value.length > 0;
			return true;
		});
		onMounted(() => {
			w.loadCatalog();
		});
		function onTargetConfirm(payload) {
			const prev = w.uploadTarget.value;
			w.uploadTarget.value = payload;
			if (JSON.stringify(prev) !== JSON.stringify(payload)) cutUploadedSignature.value = "";
			targetOpen.value = false;
		}
		async function nextStep() {
			if (!canNext.value || w.refining.value || w.uploadingCuts.value) return;
			if (step.value === 1) {
				if (w.cutFiles.value.length > 0) {
					if (!w.uploadTarget.value) {
						ElMessage.warning("已扫描到切图，请先选择切图上传目标并上传完成，再进入下一步");
						return;
					}
					if (cutUploadedSignature.value !== cutScanSignature.value) {
						if (!await doUploadCuts()) return;
					}
				} else if (w.cutDir.value) ElMessage.info("切图目录未扫描到图片，已跳过上传");
				w.derive();
			}
			step.value = Math.min(4, step.value + 1);
		}
		watch(step, (n) => {
			if (n === 3 && w.mappingGroups.value.length === 0) w.buildMapping();
		});
		const pickCandidates = computed(() => {
			const r = w.recommend.value;
			if (!r) return [];
			return [...r.templates.map((h) => ({
				id: h.item.version.path,
				kind: "template",
				item: h.item
			})), ...r.fragments.map((h) => ({
				id: h.item.version.path,
				kind: "fragment",
				item: h.item
			}))];
		});
		const pickShots = ref({});
		let shotReqSeq = 0;
		/** 批量拉示例图（复用视觉选片同一 IPC；打包版 system 走 userData 镜像回退，无图版本显示占位） */
		async function loadPickShots() {
			const list = pickCandidates.value;
			if (!list.length) return;
			const seq = ++shotReqSeq;
			try {
				const shots = await api("content:sampleShots", { selectors: list.map((c) => ({
					id: c.id,
					source: c.item.version.origin,
					selector: {
						brandCode: c.item.brand.code,
						kind: c.kind,
						familyCode: c.item.family.code,
						versionDir: c.item.version.dir || ""
					}
				})) });
				if (seq !== shotReqSeq) return;
				const next = {};
				for (const s of shots) if (s.dataUrl) next[s.id] = s.dataUrl;
				pickShots.value = next;
			} catch {}
		}
		watch([step, pickCandidates], ([s]) => {
			if (s === 2 && pickCandidates.value.length) loadPickShots();
		}, { immediate: true });
		function previewShot(url, item) {
			const shotTitle = `${item.brand.name} · ${item.family.code}/${item.version.dir || "default"} 示例图`;
			openImageViewer({
				sources: [url],
				title: () => shotTitle
			});
		}
		function toggleFragment(item) {
			const list = w.selectedFragments.value;
			const i = list.findIndex((f) => f.version.path === item.version.path);
			if (i >= 0) list.splice(i, 1);
			else list.push(item);
		}
		const fragFamilies = computed(() => w.selectedTemplate.value?.brand.fragments ?? w.catalog.value?.brands.find((b) => b.code === w.selectedBrand.value)?.fragments ?? []);
		function fragmentOptionLabel(fam, v) {
			const slot = typeof v.meta["slot"] === "string" ? v.meta["slot"] : "body";
			return `${fam.code}/${v.dir}（${slot}）`;
		}
		/** 平铺全部片段选项（2026-12-10 用户要求：下拉不分组；族 code 已含在 label 中，不丢识别信息） */
		const fragOptions = computed(() => fragFamilies.value.flatMap((fam) => fam.versions.map((v) => ({
			value: v.path,
			label: fragmentOptionLabel(fam, v)
		}))));
		const fragPathModel = computed({
			get: () => w.selectedFragments.value.map((f) => f.version.path),
			set: (paths) => w.setFragmentSelection(paths)
		});
		const templateGroup = computed(() => w.mappingGroups.value.find((g) => g.key === "template") ?? null);
		/** 装配行 → 字段组（uid = 片段版本 path） */
		function groupOf(uid) {
			return w.mappingGroups.value.find((g) => g.key === uid) ?? null;
		}
		/** 品牌下拉文案：带资产数与来源，空的壳品牌一眼可见（demo 实锤教训） */
		function brandOptionLabel(b) {
			const nT = b.templates.reduce((n, f) => n + f.versions.length, 0);
			const nF = b.fragments.reduce((n, f) => n + f.versions.length, 0);
			const src = b.origins.includes("custom") ? "自定义" : "系统";
			if (!nT && !nF) return `${b.name}（${src}·无模板/片段）`;
			return `${b.name}（${src}·模板${nT}/片段${nF}）`;
		}
		/** 品牌推导理由（plans/15 三层推荐第一层）：显示当前选中品牌的推荐依据 */
		const brandReason = computed(() => {
			const code = w.selectedBrand.value;
			if (!code) return "";
			const hit = w.recommend.value?.brands.find((h) => h.item.code === code);
			if (!hit) return "";
			return hit.reason ? `品牌依据：${hit.reason}` : "";
		});
		/** 手动切换品牌：标记 touched 后推导不再覆盖；并按新品牌重推（v7：只带出模板，片段人工/视觉比对决定） */
		function onBrandChange() {
			w.brandTouched.value = true;
			w.refreshRecommend(true);
		}
		async function applySkeleton(s) {
			try {
				await ElMessageBox.confirm(`将在自定义内容根写入 ${s.files.length} 个骨架文件（${s.reason}）。写入后请到内容管理调整样式，再重新导入。`, "创建建议骨架", {
					type: "warning",
					confirmButtonText: "创建",
					cancelButtonText: "取消",
					closeOnClickModal: false,
					closeOnPressEscape: false
				});
			} catch {
				return;
			}
			await api("import:writeSkeleton", { files: s.files });
			await w.loadCatalog();
			ElMessage.success("骨架已创建，请到内容管理调整样式后重新导入");
			w.skeletons.value = w.skeletons.value.filter((x) => x !== s);
		}
		function suggestMissing() {
			const out = [];
			if (!w.catalog.value?.brands.length) out.push(brandSkeleton("newbrand", "新品牌"));
			else if (!w.recommend.value?.templates.length) {
				const b = w.selectedBrand.value || w.catalog.value.brands[0].code;
				out.push(templateFamilySkeleton(b, "standard", "标准版式"));
			} else if (!w.recommend.value?.fragments.length) {
				const b = w.selectedBrand.value || w.catalog.value.brands[0].code;
				out.push(fragmentFamilySkeleton(b, "data-gallery", "数据图册"));
			}
			w.skeletons.value = out;
			if (!out.length) ElMessage.info("现有候选已覆盖需求，无需新建骨架");
		}
		/** 第三步数据装配：生成与预览共用同一份口径（模板组→data，片段组→bindings，切图兜底空 image 字段） */
		function buildDraft() {
			const tpl = w.selectedTemplate.value;
			if (!tpl) throw new Error("请先选择模板版本");
			const urls = w.cutUpload.value?.urls ?? [];
			let urlCursor = 0;
			const assignImages = (fields, data) => {
				for (const f of fields) {
					if (f.type !== "image" || data[f.key]) continue;
					if (urlCursor >= urls.length) return;
					data[f.key] = urls[urlCursor++];
				}
			};
			const tplGroup = w.mappingGroups.value.find((g) => g.key === "template");
			const data = fillDeclaredFields(tplGroup?.fields, { ...tplGroup?.data ?? {} });
			assignImages(tplGroup?.fields ?? [], data);
			const bindings = w.placements.value.map((p) => {
				const g = w.mappingGroups.value.find((x) => x.key === p.uid);
				const fData = fillDeclaredFields(g?.fields, { ...g?.data ?? {} });
				assignImages(g?.fields ?? [], fData);
				return {
					slot: p.slot,
					fragmentVersionId: p.fragmentId,
					order: p.order,
					data: fData
				};
			});
			return {
				templateVersionId: tpl.version.entityId,
				data,
				bindings
			};
		}
		/** 第三步「效果预览」tab：复用 mail:preview 草稿组合渲染（不落库），随数据修改手动刷新 */
		const step3Tab = ref("data");
		const previewHtml = ref("");
		const previewing = ref(false);
		async function refreshPreview() {
			if (!w.selectedTemplate.value) {
				ElMessage.warning("请先选择模板版本");
				return;
			}
			previewing.value = true;
			try {
				const draft = buildDraft();
				const res = await api("mail:preview", {
					templateVersionId: draft.templateVersionId,
					placements: draft.bindings,
					mailData: draft.data
				});
				previewHtml.value = res.html;
			} catch (err) {
				previewHtml.value = "";
				ElMessage.error(`预览失败：${err.message}`);
			} finally {
				previewing.value = false;
			}
		}
		/** 切到预览 tab 总是重新渲染（2026-12-04 用户实锤：只判空会在手改数据后展示旧 HTML）；
		*  数据 tab 不清空缓存（来回切换不闪白）。 */
		function onStep3TabChange(name) {
			if (name === "preview" && !previewing.value) refreshPreview();
		}
		async function generate() {
			const tpl = w.selectedTemplate.value;
			if (!tpl) {
				ElMessage.warning("请先选择模板版本");
				return;
			}
			if ((w.uploadTarget.value?.source)?.type === "local") {
				ElMessage.error("本地源仅用于预览，生成邮件前请改选远程/云上传目标并重新上传切图");
				return;
			}
			const errs = w.validateGroups();
			if (errs.length) {
				ElMessage.error(`字段校验未通过，请修正后再生成：${errs.slice(0, 3).join("；")}${errs.length > 3 ? `（等共 ${errs.length} 项）` : ""}`);
				return;
			}
			generating.value = true;
			try {
				const { templateVersionId, data, bindings } = buildDraft();
				const mail = await api("mail:save", {
					name: `${w.excelBook.value?.name ?? "导入邮件"}-${Date.now()}`,
					origin: tpl.version.origin,
					brandId: tpl.brand.id,
					templateVersionId,
					bindings,
					data
				});
				await api("mail:generate", { _id: mail._id });
				try {
					await ElMessageBox.confirm("邮件已生成完成。是否前往邮件管理列表查看？", "生成成功", {
						type: "success",
						confirmButtonText: "前往邮件管理",
						cancelButtonText: "留在导入页",
						closeOnClickModal: false,
						closeOnPressEscape: false
					});
					nav("mails");
				} catch {}
			} catch (err) {
				ElMessage.error(`生成失败：${err.message}`);
			} finally {
				generating.value = false;
			}
		}
		const __returned__ = {
			computed,
			onMounted,
			ref,
			watch,
			ElMessage,
			ElMessageBox,
			ImagePickField,
			LabelHint,
			openImageViewer,
			PickField,
			ProviderModelSelect,
			useToolNav,
			UploadTargetDialog,
			createHostImageLibrary,
			useToolId,
			w,
			toolId,
			nav,
			targetLibrary,
			step,
			generating,
			targetOpen,
			effectItems,
			targetText,
			uploadCut,
			cutScanSignature,
			cutUploadedSignature,
			doUploadCuts,
			canNext,
			onTargetConfirm,
			nextStep,
			pickCandidates,
			pickShots,
			get shotReqSeq() {
				return shotReqSeq;
			},
			set shotReqSeq(v) {
				shotReqSeq = v;
			},
			loadPickShots,
			previewShot,
			toggleFragment,
			fragFamilies,
			fragmentOptionLabel,
			fragOptions,
			fragPathModel,
			templateGroup,
			groupOf,
			brandOptionLabel,
			brandReason,
			onBrandChange,
			applySkeleton,
			suggestMissing,
			buildDraft,
			step3Tab,
			previewHtml,
			previewing,
			refreshPreview,
			onStep3TabChange,
			generate,
			ComposeEditor: ComposeEditor_default,
			ImportGroupForm: ImportGroupForm_default,
			ImportPickCard: ImportPickCard_default
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// tools/edm-studio/src/renderer/pages/ImportPage.vue
var _hoisted_1$1 = { class: "import-page" };
var _hoisted_2$1 = { class: "page-head" };
var _hoisted_3$1 = { class: "page-body" };
var _hoisted_4$1 = { class: "wizard-section" };
var _hoisted_5$1 = {
	key: 0,
	class: "sheet-preview"
};
var _hoisted_6$1 = {
	class: "wizard-section",
	"element-loading-text": "AI 推导中，请稍候…"
};
var _hoisted_7$1 = { class: "brand-row" };
var _hoisted_8 = {
	key: 0,
	class: "muted brand-reason"
};
var _hoisted_9 = { class: "card-grid" };
var _hoisted_10 = { class: "card-grid" };
var _hoisted_11 = { class: "muted" };
var _hoisted_12 = ["element-loading-text"];
var _hoisted_13 = { class: "step3-preview-bar" };
var _hoisted_14 = ["srcdoc"];
var _hoisted_15 = {
	class: "wizard-section",
	"element-loading-text": "生成邮件中，请稍候…"
};
var _hoisted_16 = { class: "page-foot" };
function _sfc_render$2(_ctx, _cache, $props, $setup, $data, $options) {
	const _component_el_step = resolveComponent("el-step");
	const _component_el_steps = resolveComponent("el-steps");
	const _component_el_form_item = resolveComponent("el-form-item");
	const _component_el_button = resolveComponent("el-button");
	const _component_el_form = resolveComponent("el-form");
	const _component_el_table_column = resolveComponent("el-table-column");
	const _component_el_table = resolveComponent("el-table");
	const _component_el_tab_pane = resolveComponent("el-tab-pane");
	const _component_el_tabs = resolveComponent("el-tabs");
	const _component_el_option = resolveComponent("el-option");
	const _component_el_select = resolveComponent("el-select");
	const _component_el_checkbox = resolveComponent("el-checkbox");
	const _component_el_alert = resolveComponent("el-alert");
	const _component_el_empty = resolveComponent("el-empty");
	const _component_el_descriptions_item = resolveComponent("el-descriptions-item");
	const _component_el_descriptions = resolveComponent("el-descriptions");
	const _directive_loading = resolveDirective("loading");
	return openBlock(), createElementBlock(Fragment, null, [createCommentVNode(" 三段式布局（项目约定）：顶部步骤条固定 / 中部内容滚动 / 底部按钮固定 "), createElementVNode("div", _hoisted_1$1, [
		createElementVNode("div", _hoisted_2$1, [createVNode(_component_el_steps, {
			active: $setup.step,
			"finish-status": "success",
			simple: "",
			class: "wizard-steps"
		}, {
			default: withCtx(() => [
				createVNode(_component_el_step, { title: "输入素材" }),
				createVNode(_component_el_step, { title: "品牌模板" }),
				createVNode(_component_el_step, { title: "字段确认" }),
				createVNode(_component_el_step, { title: "生成" })
			]),
			_: 1
		}, 8, ["active"])]),
		createElementVNode("div", _hoisted_3$1, [
			createCommentVNode(" 第一步：五项独立输入 "),
			withDirectives(createElementVNode("section", _hoisted_4$1, [createVNode(_component_el_form, { "label-width": "auto" }, {
				default: withCtx(() => [
					createVNode(_component_el_form_item, null, {
						label: withCtx(() => [_cache[12] || (_cache[12] = createTextVNode("Excel 文件", -1)), createVNode($setup["LabelHint"], { detail: "本地读取不上传；支持 .xlsx/.xls，自动排除 ~$ 临时文件" })]),
						default: withCtx(() => [createVNode($setup["PickField"], {
							"model-value": $setup.w.excelPath.value,
							readonly: "",
							placeholder: "未选择",
							"button-text": "选择 Excel",
							loading: $setup.w.excelLoading.value,
							onPick: $setup.w.pickExcel
						}, null, 8, [
							"model-value",
							"loading",
							"onPick"
						])]),
						_: 1
					}),
					createVNode(_component_el_form_item, null, {
						label: withCtx(() => [_cache[13] || (_cache[13] = createTextVNode("效果图", -1)), createVNode($setup["LabelHint"], { detail: "仅本地预览留档（点击缩略图放大），不参与上传与生成" })]),
						default: withCtx(() => [createVNode($setup["ImagePickField"], {
							items: $setup.effectItems,
							placeholder: "未选择",
							"button-text": "选择效果图",
							loading: $setup.w.effectsLoading.value,
							onPick: $setup.w.pickEffects
						}, null, 8, [
							"items",
							"loading",
							"onPick"
						])]),
						_: 1
					}),
					createVNode(_component_el_form_item, null, {
						label: withCtx(() => [_cache[14] || (_cache[14] = createTextVNode("切图目录", -1)), createVNode($setup["LabelHint"], { detail: "扫描本目录及第一级子目录内的图片（≤2000 张，更深层级不扫）；上传时一级子目录图片在目标下建同名子目录；有切图时进下一步前必须选定目标并上传完成" })]),
						default: withCtx(() => [createVNode($setup["PickField"], {
							"model-value": $setup.w.cutDir.value,
							readonly: "",
							placeholder: "未选择",
							"button-text": "选择目录",
							loading: $setup.w.cutScanLoading.value,
							onPick: $setup.w.pickCutDir
						}, null, 8, [
							"model-value",
							"loading",
							"onPick"
						])]),
						_: 1
					}),
					createVNode(_component_el_form_item, null, {
						label: withCtx(() => [_cache[15] || (_cache[15] = createTextVNode("切图上传目标", -1)), createVNode($setup["LabelHint"], { detail: "有切图时进下一步前必选；重复文件跳过、失败提示均不中断；本地源仅可预览，不能生成邮件" })]),
						default: withCtx(() => [createVNode($setup["PickField"], {
							"model-value": $setup.targetText,
							readonly: "",
							placeholder: "未选择（仅预览，不能生成邮件）",
							"button-text": "选择目标",
							"button-type": "success",
							onPick: _cache[0] || (_cache[0] = ($event) => $setup.targetOpen = true)
						}, {
							extra: withCtx(() => [createVNode(_component_el_button, {
								type: "warning",
								plain: "",
								loading: $setup.w.uploadingCuts.value,
								disabled: !$setup.w.uploadTarget.value || !$setup.w.cutFiles.value.length,
								size: "small",
								class: "!ml-0",
								onClick: $setup.doUploadCuts
							}, {
								default: withCtx(() => [..._cache[16] || (_cache[16] = [createTextVNode("上传切图", -1)])]),
								_: 1
							}, 8, ["loading", "disabled"])]),
							_: 1
						}, 8, ["model-value"])]),
						_: 1
					}),
					createCommentVNode(" 厂商+模型两列并排（layout=inline；两行口径用默认 stacked，2026-12-03 用户定版） "),
					createVNode($setup["ProviderModelSelect"], {
						"provider-id": $setup.w.providerId.value,
						"onUpdate:providerId": _cache[1] || (_cache[1] = ($event) => $setup.w.providerId.value = $event),
						model: $setup.w.model.value,
						"onUpdate:model": _cache[2] || (_cache[2] = ($event) => $setup.w.model.value = $event),
						layout: "inline",
						"load-providers": $setup.w.loadProviders,
						"load-models": $setup.w.loadModelsFor,
						"extra-models": $setup.w.extraModels.value
					}, {
						hint: withCtx(() => [..._cache[17] || (_cache[17] = [createTextVNode("端点与密钥来自「模型管理」同一份 Provider；AI 用于视觉选片与字段映射，可手输模型名兜底", -1)])]),
						_: 1
					}, 8, [
						"provider-id",
						"model",
						"load-providers",
						"load-models",
						"extra-models"
					])
				]),
				_: 1
			}), $setup.w.excelBook.value ? (openBlock(), createElementBlock("div", _hoisted_5$1, [_cache[18] || (_cache[18] = createElementVNode("div", { class: "section-title" }, "Excel 解析预览", -1)), createVNode(_component_el_tabs, {
				modelValue: $setup.w.activeSheet.value,
				"onUpdate:modelValue": _cache[3] || (_cache[3] = ($event) => $setup.w.activeSheet.value = $event)
			}, {
				default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.w.sheetNames.value, (s) => {
					return openBlock(), createBlock(_component_el_tab_pane, {
						key: s,
						label: s,
						name: s
					}, {
						default: withCtx(() => [createVNode(_component_el_table, {
							data: $setup.w.cells.value.slice(0, 50),
							size: "small",
							"max-height": "260"
						}, {
							default: withCtx(() => [createVNode(_component_el_table_column, {
								prop: "ref",
								label: "坐标",
								width: "80"
							}), createVNode(_component_el_table_column, {
								prop: "value",
								label: "内容",
								"min-width": "200",
								"show-overflow-tooltip": ""
							})]),
							_: 1
						}, 8, ["data"])]),
						_: 1
					}, 8, ["label", "name"]);
				}), 128))]),
				_: 1
			}, 8, ["modelValue"])])) : createCommentVNode("v-if", true)], 512), [[vShow, $setup.step === 1]]),
			createCommentVNode(" 第二步：推荐 "),
			createCommentVNode(" 第二步：AI 推导等待期间遮罩盖住整个区域（回填属于第三步，此处不盖；loading 分场合规范） "),
			withDirectives((openBlock(), createElementBlock("section", _hoisted_6$1, [
				createVNode(_component_el_form, { "label-width": "auto" }, {
					default: withCtx(() => [createVNode(_component_el_form_item, null, {
						label: withCtx(() => [_cache[19] || (_cache[19] = createTextVNode("品牌", -1)), createVNode($setup["LabelHint"], { detail: "模板/片段推荐只在所选品牌（含跨品牌回退）的资产内进行" })]),
						default: withCtx(() => [createElementVNode("div", _hoisted_7$1, [
							createVNode(_component_el_select, {
								modelValue: $setup.w.selectedBrand.value,
								"onUpdate:modelValue": _cache[4] || (_cache[4] = ($event) => $setup.w.selectedBrand.value = $event),
								onChange: $setup.onBrandChange
							}, {
								default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.w.catalog.value?.brands ?? [], (b) => {
									return openBlock(), createBlock(_component_el_option, {
										key: b.code,
										label: $setup.brandOptionLabel(b),
										value: b.code
									}, null, 8, ["label", "value"]);
								}), 128))]),
								_: 1
							}, 8, ["modelValue"]),
							createVNode(_component_el_button, {
								plain: "",
								type: "primary",
								onClick: _cache[5] || (_cache[5] = ($event) => $setup.w.rederive())
							}, {
								default: withCtx(() => [..._cache[20] || (_cache[20] = [createTextVNode("重新推导", -1)])]),
								_: 1
							}),
							createVNode(_component_el_checkbox, {
								modelValue: $setup.w.rederiveFragmentsOnly.value,
								"onUpdate:modelValue": _cache[6] || (_cache[6] = ($event) => $setup.w.rederiveFragmentsOnly.value = $event)
							}, {
								default: withCtx(() => [..._cache[21] || (_cache[21] = [createTextVNode("仅重推片段", -1)])]),
								_: 1
							}, 8, ["modelValue"]),
							createVNode($setup["LabelHint"], { detail: "勾选：保持当前品牌/模板，只用效果图重新推导片段；不勾选：品牌/模板/片段全部重新推导（首次进入第二步固定全量）" })
						]), $setup.brandReason ? (openBlock(), createElementBlock("div", _hoisted_8, toDisplayString($setup.brandReason), 1)) : createCommentVNode("v-if", true)]),
						_: 1
					})]),
					_: 1
				}),
				$setup.w.recommend.value?.fellBackToAllBrands ? (openBlock(), createBlock(_component_el_alert, {
					key: 0,
					type: "warning",
					"show-icon": "",
					closable: false,
					class: "scope-alert",
					title: `品牌「${$setup.w.recommend.value.fellBackToAllBrands}」下没有模板/片段资产（只有品牌壳）——以下推荐来自全部品牌，卡片头已标品牌；或直接切品牌`
				}, null, 8, ["title"])) : createCommentVNode("v-if", true),
				_cache[25] || (_cache[25] = createElementVNode("div", { class: "section-title" }, "推荐模板", -1)),
				createElementVNode("div", _hoisted_9, [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.w.recommend.value?.templates ?? [], (hit) => {
					return openBlock(), createBlock($setup["ImportPickCard"], {
						key: hit.item.version.path,
						item: hit.item,
						reason: hit.reason,
						selected: $setup.w.selectedTemplate.value?.version.path === hit.item.version.path,
						"shot-url": $setup.pickShots[hit.item.version.path],
						onSelect: ($event) => $setup.w.selectedTemplate.value = hit.item,
						onPreview: ($event) => $setup.previewShot($event, hit.item)
					}, null, 8, [
						"item",
						"reason",
						"selected",
						"shot-url",
						"onSelect",
						"onPreview"
					]);
				}), 128)), !$setup.w.recommend.value?.templates.length ? (openBlock(), createBlock(_component_el_empty, {
					key: 0,
					description: "无匹配模板（可点下方创建建议）"
				})) : createCommentVNode("v-if", true)]),
				_cache[26] || (_cache[26] = createElementVNode("div", { class: "section-title" }, "片段候选（已按推荐排序 · 推荐漏了的用下方「全部片段」手动勾选）", -1)),
				createElementVNode("div", _hoisted_10, [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.w.recommend.value?.fragments ?? [], (hit) => {
					return openBlock(), createBlock($setup["ImportPickCard"], {
						key: hit.item.version.path,
						item: hit.item,
						reason: hit.reason,
						selected: $setup.w.selectedFragments.value.some((f) => f.version.path === hit.item.version.path),
						"shot-url": $setup.pickShots[hit.item.version.path],
						onSelect: ($event) => $setup.toggleFragment(hit.item),
						onPreview: ($event) => $setup.previewShot($event, hit.item)
					}, null, 8, [
						"item",
						"reason",
						"selected",
						"shot-url",
						"onSelect",
						"onPreview"
					]);
				}), 128)), !$setup.w.recommend.value?.fragments.length ? (openBlock(), createBlock(_component_el_empty, {
					key: 0,
					description: "无匹配片段（可点下方创建建议）"
				})) : createCommentVNode("v-if", true)]),
				createVNode(_component_el_form_item, { class: "frag-manage" }, {
					label: withCtx(() => [_cache[22] || (_cache[22] = createTextVNode("全部片段", -1)), createVNode($setup["LabelHint"], { detail: "所选品牌下全部片段（含推荐漏掉的页头/页尾）；勾选加入映射、取消移除，顺序自动按页头→正文→页尾整理" })]),
					default: withCtx(() => [createVNode(_component_el_select, {
						modelValue: $setup.fragPathModel,
						"onUpdate:modelValue": _cache[7] || (_cache[7] = ($event) => $setup.fragPathModel = $event),
						multiple: "",
						filterable: "",
						placeholder: "勾选要进入第三步映射的片段"
					}, {
						default: withCtx(() => [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.fragOptions, (opt) => {
							return openBlock(), createBlock(_component_el_option, {
								key: opt.value,
								label: opt.label,
								value: opt.value
							}, null, 8, ["label", "value"]);
						}), 128))]),
						_: 1
					}, 8, ["modelValue"])]),
					_: 1
				}),
				createVNode(_component_el_button, {
					text: "",
					type: "warning",
					onClick: $setup.suggestMissing
				}, {
					default: withCtx(() => [..._cache[23] || (_cache[23] = [createTextVNode("没有合适的？查看创建建议", -1)])]),
					_: 1
				}),
				(openBlock(true), createElementBlock(Fragment, null, renderList($setup.w.skeletons.value, (s) => {
					return openBlock(), createElementBlock("div", {
						key: s.reason,
						class: "skeleton-card"
					}, [
						createElementVNode("div", null, toDisplayString(s.reason), 1),
						createElementVNode("div", _hoisted_11, toDisplayString(s.files.map((f) => f.path).join("、")), 1),
						createVNode(_component_el_button, {
							type: "primary",
							size: "small",
							onClick: ($event) => $setup.applySkeleton(s)
						}, {
							default: withCtx(() => [..._cache[24] || (_cache[24] = [createTextVNode("创建骨架", -1)])]),
							_: 1
						}, 8, ["onClick"])
					]);
				}), 128))
			])), [[vShow, $setup.step === 2], [_directive_loading, $setup.w.refining.value]]),
			createCommentVNode(" 第三步：字段确认（plans/15 v7 P3 插槽块化）；重新映射（LLM 回填）/预览渲染期间遮罩盖住区域（loading 分场合规范） "),
			withDirectives((openBlock(), createElementBlock("section", {
				class: "wizard-section",
				"element-loading-text": $setup.previewing ? "渲染预览中…" : "AI 回填解析中，请稍候…"
			}, [createVNode(_component_el_tabs, {
				modelValue: $setup.step3Tab,
				"onUpdate:modelValue": _cache[9] || (_cache[9] = ($event) => $setup.step3Tab = $event),
				onTabChange: $setup.onStep3TabChange
			}, {
				default: withCtx(() => [createVNode(_component_el_tab_pane, {
					label: "数据与顺序",
					name: "data"
				}, {
					default: withCtx(() => [
						createVNode(_component_el_alert, {
							type: "info",
							"show-icon": "",
							closable: false,
							title: "取值口径：Excel 为主（文案/链接/数值取原文），效果图 OCR 为辅（仅 Excel 缺失时补齐）；效果图同时用于结构对应，页头/页尾直接使用示例数据。点「片段数据」展开编辑，拖拽 ≡ 区块内排序。"
						}),
						_cache[28] || (_cache[28] = createElementVNode("div", { class: "section-title" }, "模板数据", -1)),
						$setup.templateGroup ? (openBlock(), createBlock($setup["ImportGroupForm"], {
							key: 0,
							group: $setup.templateGroup
						}, null, 8, ["group"])) : (openBlock(), createBlock(_component_el_empty, {
							key: 1,
							description: "所选模板没有可填字段",
							"image-size": 60
						})),
						_cache[29] || (_cache[29] = createElementVNode("div", { class: "section-title" }, "片段装配（页头/正文/页尾按插槽分区；可拖拽排序、跨插槽移动，区块头下拉可就地添加片段）", -1)),
						createVNode($setup["ComposeEditor"], {
							"model-value": $setup.w.placements.value,
							slots: $setup.w.slotDefs.value,
							"fragment-options": $setup.w.fragmentBoardOptions.value,
							"inline-data": "",
							"onUpdate:modelValue": $setup.w.onPlacementsChange
						}, {
							data: withCtx(({ item }) => [$setup.groupOf(item.uid) ? (openBlock(), createBlock($setup["ImportGroupForm"], {
								key: 0,
								group: $setup.groupOf(item.uid)
							}, null, 8, ["group"])) : createCommentVNode("v-if", true)]),
							_: 1
						}, 8, [
							"model-value",
							"slots",
							"fragment-options",
							"onUpdate:modelValue"
						]),
						!$setup.w.placements.value.length ? (openBlock(), createBlock(_component_el_empty, {
							key: 2,
							description: "还没有片段——第二步勾选，或点区块头下拉就地添加",
							"image-size": 60
						})) : createCommentVNode("v-if", true),
						createVNode(_component_el_button, {
							type: "primary",
							plain: "",
							onClick: _cache[8] || (_cache[8] = ($event) => $setup.w.buildMapping())
						}, {
							default: withCtx(() => [..._cache[27] || (_cache[27] = [createTextVNode("重新解析回填", -1)])]),
							_: 1
						})
					]),
					_: 1
				}), createVNode(_component_el_tab_pane, {
					label: "效果预览",
					name: "preview"
				}, {
					default: withCtx(() => [createElementVNode("div", _hoisted_13, [createVNode(_component_el_alert, {
						type: "info",
						"show-icon": "",
						closable: false,
						title: "按当前表单数据与片段顺序渲染（不落库）。修改数据或顺序后点刷新，确认无误再生成。"
					}), createVNode(_component_el_button, {
						type: "primary",
						plain: "",
						onClick: $setup.refreshPreview
					}, {
						default: withCtx(() => [..._cache[30] || (_cache[30] = [createTextVNode("刷新预览", -1)])]),
						_: 1
					})]), $setup.previewHtml ? (openBlock(), createElementBlock("iframe", {
						key: 0,
						class: "step3-preview",
						srcdoc: $setup.previewHtml
					}, null, 8, _hoisted_14)) : (openBlock(), createBlock(_component_el_empty, {
						key: 1,
						description: "点「刷新预览」查看当前组装效果",
						"image-size": 60
					}))]),
					_: 1
				})]),
				_: 1
			}, 8, ["modelValue"])], 8, _hoisted_12)), [[vShow, $setup.step === 3], [_directive_loading, $setup.w.mappingLoading.value || $setup.previewing]]),
			createCommentVNode(" 第四步：生成中遮罩盖住区域（loading 分场合规范） "),
			withDirectives((openBlock(), createElementBlock("section", _hoisted_15, [createVNode(_component_el_descriptions, {
				column: 1,
				border: ""
			}, {
				default: withCtx(() => [
					createVNode(_component_el_descriptions_item, { label: "Excel" }, {
						default: withCtx(() => [createTextVNode(toDisplayString($setup.w.excelBook.value?.name), 1)]),
						_: 1
					}),
					createVNode(_component_el_descriptions_item, { label: "效果图" }, {
						default: withCtx(() => [createTextVNode(toDisplayString($setup.w.effectImages.value.length) + " 张", 1)]),
						_: 1
					}),
					createVNode(_component_el_descriptions_item, { label: "切图" }, {
						default: withCtx(() => [createTextVNode(toDisplayString($setup.w.cutFiles.value.length) + " 张", 1)]),
						_: 1
					}),
					createVNode(_component_el_descriptions_item, { label: "模板" }, {
						default: withCtx(() => [createTextVNode(toDisplayString($setup.w.selectedTemplate.value?.family.code) + " / " + toDisplayString($setup.w.selectedTemplate.value?.version.dir), 1)]),
						_: 1
					}),
					createVNode(_component_el_descriptions_item, { label: "片段" }, {
						default: withCtx(() => [createTextVNode(toDisplayString($setup.w.selectedFragments.value.length) + " 个", 1)]),
						_: 1
					}),
					createVNode(_component_el_descriptions_item, { label: "模型" }, {
						default: withCtx(() => [createTextVNode(toDisplayString($setup.w.providerId.value) + " / " + toDisplayString($setup.w.model.value), 1)]),
						_: 1
					})
				]),
				_: 1
			})])), [[vShow, $setup.step === 4], [_directive_loading, $setup.generating]]),
			createVNode($setup["UploadTargetDialog"], {
				open: $setup.targetOpen,
				"onUpdate:open": _cache[10] || (_cache[10] = ($event) => $setup.targetOpen = $event),
				library: $setup.targetLibrary,
				"state-key": "edm::import-cuts",
				title: "选择切图上传目标",
				onConfirm: $setup.onTargetConfirm
			}, null, 8, ["open", "library"])
		]),
		createElementVNode("div", _hoisted_16, [
			$setup.step > 1 ? (openBlock(), createBlock(_component_el_button, {
				key: 0,
				disabled: $setup.generating || $setup.w.mappingLoading.value || $setup.w.refining.value,
				onClick: _cache[11] || (_cache[11] = ($event) => $setup.step--)
			}, {
				default: withCtx(() => [..._cache[31] || (_cache[31] = [createTextVNode("上一步", -1)])]),
				_: 1
			}, 8, ["disabled"])) : createCommentVNode("v-if", true),
			createCommentVNode(" 等待表达由 step 区域遮罩承担；页脚在遮罩外，等待期间一律 disabled（loading 分场合规范） "),
			$setup.step < 4 ? (openBlock(), createBlock(_component_el_button, {
				key: 1,
				type: "primary",
				loading: $setup.step === 1 && $setup.w.uploadingCuts.value,
				disabled: !$setup.canNext || $setup.w.mappingLoading.value || $setup.w.refining.value || $setup.w.uploadingCuts.value,
				onClick: $setup.nextStep
			}, {
				default: withCtx(() => [..._cache[32] || (_cache[32] = [createTextVNode("下一步", -1)])]),
				_: 1
			}, 8, ["loading", "disabled"])) : createCommentVNode("v-if", true),
			$setup.step === 4 ? (openBlock(), createBlock(_component_el_button, {
				key: 2,
				type: "success",
				disabled: $setup.generating,
				onClick: $setup.generate
			}, {
				default: withCtx(() => [..._cache[33] || (_cache[33] = [createTextVNode("生成邮件", -1)])]),
				_: 1
			}, 8, ["disabled"])) : createCommentVNode("v-if", true)
		])
	])], 2112);
}
var ImportPage_default = /*#__PURE__*/ _plugin_vue_export_helper_default(ImportPage_vue_vue_type_script_setup_true_lang_default, [
	["render", _sfc_render$2],
	["__scopeId", "data-v-d0fdf4b9"],
	["__file", "D:/workspace/code/sshk-tools/tools/edm-studio/src/renderer/pages/ImportPage.vue"]
]);
// tools/edm-studio/src/renderer/components/UploadProgressToast.vue?vue&type=script&setup=true&lang.ts
var { defineComponent: _defineComponent$1 } = window.SSHK;
var UploadProgressToast_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$1({
	__name: "UploadProgressToast",
	setup(__props, { expose: __expose }) {
		__expose();
		/** E-T2：上传进度浮动条（右下角常驻，仅 uploadSession.active 时显示）。 */
		const { computed } = window.SSHK;
		const __returned__ = {
			computed,
			currentName: computed(() => {
				return [...uploadSession.items].reverse().find((i) => i.status === "uploading")?.name ?? (uploadSession.failed > 0 ? "部分失败" : "完成");
			}),
			get uploadSession() {
				return uploadSession;
			}
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// tools/edm-studio/src/renderer/components/UploadProgressToast.vue
var _hoisted_1 = {
	key: 0,
	class: "upload-toast"
};
var _hoisted_2 = { class: "toast-head" };
var _hoisted_3 = { class: "toast-title" };
var _hoisted_4 = {
	key: 0,
	class: "toast-fail"
};
var _hoisted_5 = { class: "toast-file" };
var _hoisted_6 = {
	key: 0,
	class: "toast-errors"
};
var _hoisted_7 = { key: 0 };
function _sfc_render$1(_ctx, _cache, $props, $setup, $data, $options) {
	const _component_el_progress = resolveComponent("el-progress");
	return openBlock(), createBlock(Transition, { name: "fade" }, {
		default: withCtx(() => [$setup.uploadSession.active ? (openBlock(), createElementBlock("div", _hoisted_1, [
			createElementVNode("div", _hoisted_2, [
				createElementVNode("span", _hoisted_3, "上传进度 " + toDisplayString($setup.uploadSession.succeeded + $setup.uploadSession.failed) + "/" + toDisplayString($setup.uploadSession.total), 1),
				$setup.uploadSession.failed > 0 ? (openBlock(), createElementBlock("span", _hoisted_4, "失败 " + toDisplayString($setup.uploadSession.failed), 1)) : createCommentVNode("v-if", true),
				createElementVNode("span", _hoisted_5, toDisplayString($setup.currentName), 1)
			]),
			createVNode(_component_el_progress, {
				percentage: $setup.uploadSession.percent,
				status: $setup.uploadSession.failed > 0 ? "exception" : $setup.uploadSession.percent >= 100 ? "success" : void 0,
				"stroke-width": 8
			}, null, 8, ["percentage", "status"]),
			$setup.uploadSession.errors.length ? (openBlock(), createElementBlock("div", _hoisted_6, [(openBlock(true), createElementBlock(Fragment, null, renderList($setup.uploadSession.errors.slice(0, 3), (e, i) => {
				return openBlock(), createElementBlock("div", { key: i }, toDisplayString(e), 1);
			}), 128)), $setup.uploadSession.errors.length > 3 ? (openBlock(), createElementBlock("div", _hoisted_7, "…共 " + toDisplayString($setup.uploadSession.errors.length) + " 条", 1)) : createCommentVNode("v-if", true)])) : createCommentVNode("v-if", true)
		])) : createCommentVNode("v-if", true)]),
		_: 1
	});
}
var UploadProgressToast_default = /*#__PURE__*/ _plugin_vue_export_helper_default(UploadProgressToast_vue_vue_type_script_setup_true_lang_default, [
	["render", _sfc_render$1],
	["__scopeId", "data-v-59bcdbd8"],
	["__file", "D:/workspace/code/sshk-tools/tools/edm-studio/src/renderer/components/UploadProgressToast.vue"]
]);
// tools/edm-studio/src/renderer/EdmStudioPage.vue?vue&type=script&setup=true&lang.ts
var { defineComponent: _defineComponent } = window.SSHK;
/**
* EDM Studio 渲染层——页面壳：
* 只负责接收宿主 menu 并分发到 pages/ 下各页面，业务全部在子页面与 state/shared。
* 目录约定：renderer/<Id>Page.vue 壳（宿主只发现这一个文件）、pages/ 每菜单一页、
* state.ts 共享集合、shared.ts 类型与底层调用。
* R24：原「系统内容」「自定义内容」两菜单合并为「内容管理」单页（双顶层树：自定义在上 / 系统自带在下），
* 逻辑 100% 一致，仅 source（读写根与编辑门控）不同（详见 docs/.../EDM系统内容页改造与内容管理统一规划_v6.md §十一）。
*/
var EdmStudioPage_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent({
	__name: "EdmStudioPage",
	props: {
		menu: {
			type: String,
			required: false
		},
		toolId: {
			type: String,
			required: false
		}
	},
	setup(__props, { expose: __expose }) {
		__expose();
		const { computed, onMounted } = window.SSHK;
		const { ToolPageLayout, provideToolId } = window.SSHK.uiKit;
		const props = __props;
		provideToolId(() => props.toolId ?? "");
		const tab = computed(() => props.menu ?? "mails");
		const pages = {
			content: ContentManagePage_default,
			mails: MailsPage_default,
			import: ImportPage_default
		};
		const active = computed(() => pages[tab.value] ?? MailsPage_default);
		onMounted(() => {
			ensureLoaded();
			subscribeUploadProgress();
		});
		const __returned__ = {
			computed,
			onMounted,
			ToolPageLayout,
			provideToolId,
			props,
			tab,
			pages,
			active,
			UploadProgressToast: UploadProgressToast_default
		};
		Object.defineProperty(__returned__, "__isScriptSetup", {
			enumerable: false,
			value: true
		});
		return __returned__;
	}
});
// tools/edm-studio/src/renderer/EdmStudioPage.vue
function _sfc_render(_ctx, _cache, $props, $setup, $data, $options) {
	return openBlock(), createBlock($setup["ToolPageLayout"], {
		title: "EDM Studio",
		description: "品牌 → 模板/片段（版本不可变）→ 邮件三阶段产物 → 导出与分享"
	}, {
		default: withCtx(() => [(openBlock(), createBlock(resolveDynamicComponent($setup.active), { menu: $props.menu }, null, 8, ["menu"])), createVNode($setup["UploadProgressToast"])]),
		_: 1
	});
}
var EdmStudioPage_default = /*#__PURE__*/ _plugin_vue_export_helper_default(EdmStudioPage_vue_vue_type_script_setup_true_lang_default, [
	["render", _sfc_render],
	["__scopeId", "data-v-22661a64"],
	["__file", "D:/workspace/code/sshk-tools/tools/edm-studio/src/renderer/EdmStudioPage.vue"]
]);
export { EdmStudioPage_default as default };
