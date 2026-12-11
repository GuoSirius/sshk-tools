// tools/template-tool/src/renderer/store.ts
var { computed, reactive, ref } = window.SSHK;
var { ElMessage } = window.SSHK.ep;
var { format } = window.SSHK.shared;
/**
* 模板工具共享状态（模块级单例）：各页面共享调用通道与日志。
* toolId 由宿主注入（单一来源 = manifest.id → 宿主目录裁决 → :tool-id prop），
* 源码不硬编码任何工具 id；shell 在 setup 阶段同步注入，页面生命周期晚于注入。
*/
var toolId = ref("");
function assertId() {
	if (!toolId.value) throw new Error("toolId 未由宿主注入（shell 必须先注入 toolId 再渲染页面）");
	return toolId.value;
}
var PREFIX = computed(assertId);
function invoke(name, ...args) {
	return window.api.ipc.invoke(`${PREFIX.value}:${name}`, ...args);
}
var logs = reactive([]);
function note(ok, name, detail) {
	logs.unshift({
		t: format(void 0, "HH:mm:ss"),
		ok,
		name,
		detail: detail.slice(0, 240)
	});
	if (logs.length > 60) logs.pop();
}
async function call(name, ...args) {
	try {
		const r = await invoke(name, ...args);
		note(true, name, JSON.stringify(r));
		return r;
	} catch (e) {
		const msg = e.message;
		note(false, name, msg);
		ElMessage.error(`「${name}」调用失败：${msg}`);
		return;
	}
}
// tools/template-tool/src/renderer/pages/HomePage.vue?vue&type=script&setup=true&lang.ts
var { defineComponent: _defineComponent$3 } = window.SSHK;
var { createElementVNode: _createElementVNode$2, createTextVNode: _createTextVNode$2, resolveComponent: _resolveComponent$2, withCtx: _withCtx$3, createVNode: _createVNode$2, createCommentVNode: _createCommentVNode, renderList: _renderList, Fragment: _Fragment, openBlock: _openBlock$3, createElementBlock: _createElementBlock$2, unref: _unref$3, toDisplayString: _toDisplayString$1, normalizeClass: _normalizeClass, createBlock: _createBlock$1, isRef: _isRef$1 } = window.SSHK;
var _hoisted_1$2 = { class: "cap-page" };
var _hoisted_2$1 = { class: "cap-layout" };
var _hoisted_3 = { class: "cap-nav" };
var _hoisted_4 = ["onClick"];
var _hoisted_5 = { class: "cap-name" };
var _hoisted_6 = { class: "cap-api" };
var _hoisted_7 = { class: "cap-detail" };
var _hoisted_8 = { class: "result" };
var _hoisted_9 = { class: "result" };
var _hoisted_10 = { style: { "margin-top": "10px" } };
var _hoisted_11 = {
	key: 0,
	class: "muted"
};
var _hoisted_12 = { class: "result" };
var _hoisted_13 = { class: "muted" };
var _hoisted_14 = { class: "log-detail" };
/** 能力演示页（2026-11-16 用户反馈改版）：左侧能力导航 + 右侧详情面板 */
var HomePage_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$3({
	__name: "HomePage",
	setup(__props) {
		const { computed, onMounted, ref } = window.SSHK;
		const { ElMessage } = window.SSHK.ep;
		const providers = ref([]);
		const providerId = ref("");
		async function loadProviders() {
			const list = await call("listProviders");
			if (list) {
				providers.value = list;
				if (!providerId.value) providerId.value = list[0]?._id ?? "";
			}
		}
		const chatInput = ref("用一句话介绍 SSHK 工具包。");
		const chatOutput = ref("");
		async function runChatByProvider() {
			if (!providerId.value) {
				ElMessage.warning("请先选择 Provider");
				return;
			}
			const r = await call("chatByProvider", {
				providerId: providerId.value,
				messages: [{
					role: "user",
					content: chatInput.value
				}]
			});
			if (r !== void 0) chatOutput.value = r;
		}
		const chatOutputDirect = ref("");
		async function runChatDirect() {
			const p = providers.value.find((x) => x._id === providerId.value);
			if (!p) {
				ElMessage.warning("请先选择 Provider");
				return;
			}
			const baseURL = p.baseURL || (p.kind === "local" ? "http://localhost:11434/v1" : "");
			if (!baseURL) {
				ElMessage.warning(`Provider「${p.name}」未配置端点地址（baseURL），无法直连；请在 模型配置 中补齐或改用「按 Provider 对话」`);
				return;
			}
			const r = await call("chat", {
				baseURL,
				model: p.model,
				messages: [{
					role: "user",
					content: chatInput.value
				}]
			});
			if (r !== void 0) chatOutputDirect.value = r;
		}
		const models = ref([]);
		async function loadModels() {
			if (!providerId.value) {
				ElMessage.warning("请先选择 Provider");
				return;
			}
			const r = await call("listModelsByProvider", providerId.value);
			if (r) models.value = r;
		}
		const secretName = ref("demo-key");
		const secretValue = ref("s3cr3t-123");
		const secretReadback = ref("");
		async function setSecret() {
			if (await call("setSecret", secretName.value, secretValue.value)) ElMessage.success(`已写入密钥「${secretName.value}」（safeStorage）`);
		}
		async function getSecret() {
			const r = await call("getSecret", secretName.value);
			if (r !== void 0) secretReadback.value = r;
		}
		onMounted(() => {
			loadProviders();
		});
		const providerOptions = computed(() => providers.value.map((p) => ({
			value: p._id,
			label: `${p.name}（${p.model}）${p.hasApiKey ? " ✓key" : ""}`
		})));
		const CAPS = [
			{
				id: "providers",
				label: "列出 Provider",
				api: "listProviders"
			},
			{
				id: "chat-direct",
				label: "直连对话",
				api: "chat"
			},
			{
				id: "chat-provider",
				label: "按 Provider 对话",
				api: "chatByProvider"
			},
			{
				id: "models",
				label: "查询模型",
				api: "listModelsByProvider"
			},
			{
				id: "secret",
				label: "工具专属密钥",
				api: "set/getToolSecret"
			},
			{
				id: "logs",
				label: "调用日志",
				api: "—"
			}
		];
		const activeCap = ref("providers");
		return (_ctx, _cache) => {
			const _component_el_alert = _resolveComponent$2("el-alert");
			const _component_el_button = _resolveComponent$2("el-button");
			const _component_el_option = _resolveComponent$2("el-option");
			const _component_el_select = _resolveComponent$2("el-select");
			const _component_el_table_column = _resolveComponent$2("el-table-column");
			const _component_el_tag = _resolveComponent$2("el-tag");
			const _component_el_table = _resolveComponent$2("el-table");
			const _component_el_input = _resolveComponent$2("el-input");
			const _component_el_empty = _resolveComponent$2("el-empty");
			return _openBlock$3(), _createElementBlock$2("div", _hoisted_1$2, [
				_createVNode$2(_component_el_alert, {
					type: "info",
					closable: false,
					"show-icon": "",
					class: "cap-alert"
				}, {
					default: _withCtx$3(() => [..._cache[4] || (_cache[4] = [
						_createTextVNode$2(" 工具包可声明的全部 6 项宿主能力演示（本机 OCR 已移除）；调用经 ", -1),
						_createElementVNode$2("code", null, "window.api.ipc.invoke('<toolId>:<capability>')", -1),
						_createTextVNode$2(" 转发主进程，密钥不落地渲染层。 ", -1)
					])]),
					_: 1
				}),
				_createElementVNode$2("div", _hoisted_2$1, [
					_createCommentVNode(" 左侧能力导航 "),
					_createElementVNode$2("div", _hoisted_3, [(_openBlock$3(), _createElementBlock$2(_Fragment, null, _renderList(CAPS, (cap) => {
						return _createElementVNode$2("button", {
							key: cap.id,
							type: "button",
							class: _normalizeClass(["cap-nav-item", { "is-active": _unref$3(activeCap) === cap.id }]),
							onClick: ($event) => activeCap.value = cap.id
						}, [_createElementVNode$2("span", _hoisted_5, _toDisplayString$1(cap.label), 1), _createElementVNode$2("code", _hoisted_6, _toDisplayString$1(cap.api), 1)], 10, _hoisted_4);
					}), 64))]),
					_createCommentVNode(" 右侧详情面板 "),
					_createElementVNode$2("div", _hoisted_7, [_createCommentVNode(" ① Providers "), _unref$3(activeCap) === "providers" ? (_openBlock$3(), _createElementBlock$2(_Fragment, { key: 0 }, [
						_cache[6] || (_cache[6] = _createElementVNode$2("div", { class: "panel-head" }, "列出 Provider（listProviders）", -1)),
						_createVNode$2(_component_el_button, {
							type: "primary",
							onClick: loadProviders
						}, {
							default: _withCtx$3(() => [..._cache[5] || (_cache[5] = [_createTextVNode$2("刷新 Provider", -1)])]),
							_: 1
						}),
						_createVNode$2(_component_el_select, {
							modelValue: _unref$3(providerId),
							"onUpdate:modelValue": _cache[0] || (_cache[0] = ($event) => _isRef$1(providerId) ? providerId.value = $event : null),
							placeholder: "选择 Provider",
							style: {
								"width": "100%",
								"margin-top": "10px"
							},
							disabled: !_unref$3(providers).length
						}, {
							default: _withCtx$3(() => [(_openBlock$3(true), _createElementBlock$2(_Fragment, null, _renderList(_unref$3(providerOptions), (o) => {
								return _openBlock$3(), _createBlock$1(_component_el_option, {
									key: o.value,
									value: o.value,
									label: o.label
								}, null, 8, ["value", "label"]);
							}), 128))]),
							_: 1
						}, 8, ["modelValue", "disabled"]),
						_createVNode$2(_component_el_table, {
							data: _unref$3(providers),
							size: "small",
							"max-height": "240",
							style: { "margin-top": "10px" }
						}, {
							default: _withCtx$3(() => [
								_createVNode$2(_component_el_table_column, {
									prop: "name",
									label: "名称"
								}),
								_createVNode$2(_component_el_table_column, {
									prop: "model",
									label: "模型"
								}),
								_createVNode$2(_component_el_table_column, { label: "密钥" }, {
									default: _withCtx$3(({ row }) => [_createVNode$2(_component_el_tag, {
										type: row.hasApiKey ? "success" : "info",
										size: "small"
									}, {
										default: _withCtx$3(() => [_createTextVNode$2(_toDisplayString$1(row.hasApiKey ? "已配置" : "无"), 1)]),
										_: 2
									}, 1032, ["type"])]),
									_: 1
								})
							]),
							_: 1
						}, 8, ["data"])
					], 64)) : _unref$3(activeCap) === "chat-direct" ? (_openBlock$3(), _createElementBlock$2(_Fragment, { key: 1 }, [
						_createCommentVNode(" ② Chat direct "),
						_cache[8] || (_cache[8] = _createElementVNode$2("div", { class: "panel-head" }, "直连对话（chat，需自备密钥）", -1)),
						_createVNode$2(_component_el_button, {
							type: "warning",
							onClick: runChatDirect
						}, {
							default: _withCtx$3(() => [..._cache[7] || (_cache[7] = [_createTextVNode$2("直连 host.chat", -1)])]),
							_: 1
						}),
						_createElementVNode$2("pre", _hoisted_8, _toDisplayString$1(_unref$3(chatOutputDirect) || "（无密钥时可能失败，用于演示通道）"), 1)
					], 64)) : _unref$3(activeCap) === "chat-provider" ? (_openBlock$3(), _createElementBlock$2(_Fragment, { key: 2 }, [
						_createCommentVNode(" ③ ChatByProvider "),
						_cache[10] || (_cache[10] = _createElementVNode$2("div", { class: "panel-head" }, "按 Provider 对话（chatByProvider）", -1)),
						_createVNode$2(_component_el_input, {
							modelValue: _unref$3(chatInput),
							"onUpdate:modelValue": _cache[1] || (_cache[1] = ($event) => _isRef$1(chatInput) ? chatInput.value = $event : null),
							type: "textarea",
							rows: 3,
							placeholder: "输入消息"
						}, null, 8, ["modelValue"]),
						_createVNode$2(_component_el_button, {
							type: "primary",
							style: { "margin-top": "8px" },
							onClick: runChatByProvider
						}, {
							default: _withCtx$3(() => [..._cache[9] || (_cache[9] = [_createTextVNode$2("发送（密钥由主进程注入）", -1)])]),
							_: 1
						}),
						_createElementVNode$2("pre", _hoisted_9, _toDisplayString$1(_unref$3(chatOutput) || "（返回将显示在此）"), 1)
					], 64)) : _unref$3(activeCap) === "models" ? (_openBlock$3(), _createElementBlock$2(_Fragment, { key: 3 }, [
						_createCommentVNode(" ④ Models "),
						_cache[12] || (_cache[12] = _createElementVNode$2("div", { class: "panel-head" }, "查询模型（listModelsByProvider）", -1)),
						_createVNode$2(_component_el_button, {
							type: "primary",
							onClick: loadModels
						}, {
							default: _withCtx$3(() => [..._cache[11] || (_cache[11] = [_createTextVNode$2("查询所选 Provider 的 /models", -1)])]),
							_: 1
						}),
						_createElementVNode$2("div", _hoisted_10, [(_openBlock$3(true), _createElementBlock$2(_Fragment, null, _renderList(_unref$3(models), (m) => {
							return _openBlock$3(), _createBlock$1(_component_el_tag, {
								key: m,
								class: "m-1",
								type: "warning",
								size: "small"
							}, {
								default: _withCtx$3(() => [_createTextVNode$2(_toDisplayString$1(m), 1)]),
								_: 2
							}, 1024);
						}), 128)), !_unref$3(models).length ? (_openBlock$3(), _createElementBlock$2("span", _hoisted_11, "尚未查询")) : _createCommentVNode("v-if", true)])
					], 64)) : _unref$3(activeCap) === "secret" ? (_openBlock$3(), _createElementBlock$2(_Fragment, { key: 4 }, [
						_createCommentVNode(" ⑤⑥ Secret "),
						_cache[15] || (_cache[15] = _createElementVNode$2("div", { class: "panel-head" }, "工具专属密钥（set/getToolSecret）", -1)),
						_createVNode$2(_component_el_input, {
							clearable: "",
							modelValue: _unref$3(secretName),
							"onUpdate:modelValue": _cache[2] || (_cache[2] = ($event) => _isRef$1(secretName) ? secretName.value = $event : null),
							placeholder: "密钥名",
							style: { "margin-bottom": "6px" }
						}, null, 8, ["modelValue"]),
						_createVNode$2(_component_el_input, {
							clearable: "",
							modelValue: _unref$3(secretValue),
							"onUpdate:modelValue": _cache[3] || (_cache[3] = ($event) => _isRef$1(secretValue) ? secretValue.value = $event : null),
							placeholder: "密钥值",
							style: { "margin-bottom": "6px" }
						}, null, 8, ["modelValue"]),
						_createVNode$2(_component_el_button, {
							type: "success",
							onClick: setSecret
						}, {
							default: _withCtx$3(() => [..._cache[13] || (_cache[13] = [_createTextVNode$2("写入 safeStorage", -1)])]),
							_: 1
						}),
						_createVNode$2(_component_el_button, {
							type: "info",
							onClick: getSecret
						}, {
							default: _withCtx$3(() => [..._cache[14] || (_cache[14] = [_createTextVNode$2("读取回显", -1)])]),
							_: 1
						}),
						_createElementVNode$2("pre", _hoisted_12, _toDisplayString$1(_unref$3(secretReadback) || "（回显将显示在此）"), 1)
					], 64)) : (_openBlock$3(), _createElementBlock$2(_Fragment, { key: 5 }, [
						_createCommentVNode(" 调用日志 "),
						_cache[16] || (_cache[16] = _createElementVNode$2("div", { class: "panel-head" }, "调用日志", -1)),
						!_unref$3(logs).length ? (_openBlock$3(), _createBlock$1(_component_el_empty, {
							key: 0,
							description: "暂无调用",
							"image-size": 40
						})) : _createCommentVNode("v-if", true),
						(_openBlock$3(true), _createElementBlock$2(_Fragment, null, _renderList(_unref$3(logs), (l) => {
							return _openBlock$3(), _createElementBlock$2("div", {
								key: l.t + l.name,
								class: "log-row"
							}, [
								_createVNode$2(_component_el_tag, {
									type: l.ok ? "success" : "danger",
									size: "small"
								}, {
									default: _withCtx$3(() => [_createTextVNode$2(_toDisplayString$1(l.ok ? "OK" : "ERR"), 1)]),
									_: 2
								}, 1032, ["type"]),
								_createElementVNode$2("span", _hoisted_13, _toDisplayString$1(l.t), 1),
								_createElementVNode$2("b", null, _toDisplayString$1(l.name), 1),
								_createElementVNode$2("span", _hoisted_14, _toDisplayString$1(l.detail), 1)
							]);
						}), 128))
					], 64))])
				]),
				_createCommentVNode(" /cap-layout ")
			]);
		};
	}
});
// \0plugin-vue:export-helper
var _plugin_vue_export_helper_default = (sfc, props) => {
	const target = sfc.__vccOpts || sfc;
	for (const [key, val] of props) target[key] = val;
	return target;
};
// tools/template-tool/src/renderer/pages/HomePage.vue
var HomePage_default = /*#__PURE__*/ _plugin_vue_export_helper_default(HomePage_vue_vue_type_script_setup_true_lang_default, [["__scopeId", "data-v-af053891"]]);
// tools/template-tool/src/renderer/host.ts
var { IPC_CHANNELS: C, createSafeHost } = window.SSHK.shared;
/**
* H2 零裸调：template-tool 渲染层宿主代理（骨架示范）。
* 工具自有通道走 window.api.ipc.invoke（HomePage 有示例，属工具直连宿主转发，不在本代理内）。
*/
var host = createSafeHost({ upload: {
	single: C.uploadSingle,
	profiles: C.uploadProfiles,
	listImages: C.uploadListImages,
	listDirectories: C.uploadListDirectories,
	exists: C.uploadExists
} });
// tools/template-tool/src/renderer/pages/ConfigPage.vue?vue&type=script&setup=true&lang.ts
var { defineComponent: _defineComponent$2 } = window.SSHK;
var { createElementVNode: _createElementVNode$1, createTextVNode: _createTextVNode$1, resolveComponent: _resolveComponent$1, withCtx: _withCtx$2, createVNode: _createVNode$1, unref: _unref$2, toDisplayString: _toDisplayString, openBlock: _openBlock$2, createElementBlock: _createElementBlock$1 } = window.SSHK;
var _hoisted_1$1 = { class: "result" };
// tools/template-tool/src/renderer/pages/ConfigPage.vue
var ConfigPage_default = /*#__PURE__*/ _plugin_vue_export_helper_default(/* @__PURE__ */ _defineComponent$2({
	__name: "ConfigPage",
	setup(__props) {
		const { onMounted, ref } = window.SSHK;
		const config = ref(null);
		async function loadConfig() {
			config.value = await host.config.get(`tools.${toolId.value}`);
		}
		onMounted(() => {
			loadConfig();
		});
		return (_ctx, _cache) => {
			const _component_el_alert = _resolveComponent$1("el-alert");
			const _component_el_button = _resolveComponent$1("el-button");
			return _openBlock$2(), _createElementBlock$1("div", null, [
				_createVNode$1(_component_el_alert, {
					type: "success",
					closable: false,
					"show-icon": "",
					style: { "margin-bottom": "12px" }
				}, {
					default: _withCtx$2(() => [..._cache[0] || (_cache[0] = [
						_createTextVNode$1(" 以下配置由本工具 manifest 的 ", -1),
						_createElementVNode$1("code", null, "configGroups", -1),
						_createTextVNode$1(" 声明，宿主自动生成表单，开发者无需手填 JSON。 本工具是", -1),
						_createElementVNode$1("b", null, "形态 2 示例", -1),
						_createTextVNode$1("：", -1),
						_createElementVNode$1("code", null, "configLayout: menu", -1),
						_createTextVNode$1(" + ", -1),
						_createElementVNode$1("code", null, "configPages", -1),
						_createTextVNode$1(" 把 4 个分组拆成 「模型与调用」「路径与输出」两个二级页，每页含多个分组，页内仍用左右布局；其它工具用形态 1（单菜单 + 左右布局）。 ", -1)
					])]),
					_: 1
				}),
				_createVNode$1(_component_el_button, {
					type: "success",
					onClick: loadConfig
				}, {
					default: _withCtx$2(() => [..._cache[1] || (_cache[1] = [_createTextVNode$1("读取本工具配置", -1)])]),
					_: 1
				}),
				_createElementVNode$1("pre", _hoisted_1$1, _toDisplayString(_unref$2(config) ? JSON.stringify(_unref$2(config), null, 2) : "读取中…"), 1)
			]);
		};
	}
}), [["__scopeId", "data-v-ff5f3e8e"]]);
// tools/template-tool/src/renderer/composables/image-library.ts
var { createHostImageLibrary } = window.SSHK.filePicker;
/**
* 模板工具的图片库桥接：收敛到 @sshk/file-picker 单一实现（plans/11 §七 S2）。
* 默认过滤 local 型 profile（仅保留本地默认项 + 远程/云），与既有行为一致。
*/
function createTemplateImageLibrary(toolId) {
	return createHostImageLibrary(toolId, host.upload);
}
// tools/template-tool/src/renderer/pages/RichTextPage.vue?vue&type=script&setup=true&lang.ts
var { defineComponent: _defineComponent$1 } = window.SSHK;
var { unref: _unref$1, createTextVNode: _createTextVNode, resolveComponent: _resolveComponent, isRef: _isRef, withCtx: _withCtx$1, createVNode: _createVNode, createElementVNode: _createElementVNode, openBlock: _openBlock$1, createElementBlock: _createElementBlock } = window.SSHK;
var _hoisted_1 = { class: "rt-page" };
var _hoisted_2 = { class: "rt-bar" };
// tools/template-tool/src/renderer/pages/RichTextPage.vue
var RichTextPage_default = /*#__PURE__*/ _plugin_vue_export_helper_default(/* @__PURE__ */ _defineComponent$1({
	__name: "RichTextPage",
	setup(__props) {
		const { computed, ref } = window.SSHK;
		const { RichTextEditor } = window.SSHK.richText;
		const { FormHint } = window.SSHK.uiKit;
		const htmlA = ref("<h2>实例 A</h2><p>这里是第一个编辑器。点击工具栏最右侧「全屏」，确认铺满且另一实例不受影响。</p><pre><code>const greeting = \"hello A\";\nconsole.log(greeting);</code></pre><p>全屏中<b>加粗</b>、<i>斜体</i>、<a href=\"https://example.com\">链接</a>与图片都应正常。</p>");
		const htmlB = ref("<h2>实例 B</h2><p>第二个编辑器：A 处于全屏时本实例应保持原位、内容不丢。</p><ul><li>待办一</li><li>待办二</li></ul><blockquote>退出全屏后，A 回到表单原位置，本块无残留样式。</blockquote>");
		const readonly = ref(false);
		/** 图片库桥接按 toolId 生成（宿主注入后才有值；未配置远程/云 profile 时只有本地来源） */
		const library = computed(() => createTemplateImageLibrary(toolId.value));
		function reset() {
			htmlA.value = "<h2>实例 A</h2><p>内容已重置。</p>";
			htmlB.value = "<h2>实例 B</h2><p>内容已重置。</p>";
		}
		return (_ctx, _cache) => {
			const _component_el_checkbox = _resolveComponent("el-checkbox");
			const _component_el_button = _resolveComponent("el-button");
			return _openBlock$1(), _createElementBlock("div", _hoisted_1, [
				_createElementVNode("div", _hoisted_2, [
					_createVNode(_component_el_checkbox, {
						modelValue: _unref$1(readonly),
						"onUpdate:modelValue": _cache[0] || (_cache[0] = ($event) => _isRef(readonly) ? readonly.value = $event : null)
					}, {
						default: _withCtx$1(() => [..._cache[3] || (_cache[3] = [_createTextVNode("两实例只读", -1)])]),
						_: 1
					}, 8, ["modelValue"]),
					_createVNode(_component_el_button, {
						size: "small",
						onClick: reset
					}, {
						default: _withCtx$1(() => [..._cache[4] || (_cache[4] = [_createTextVNode("重置内容", -1)])]),
						_: 1
					}),
					_createVNode(_unref$1(FormHint), { inline: "" }, {
						default: _withCtx$1(() => [..._cache[5] || (_cache[5] = [_createTextVNode(" 验证 B7：只全屏实例 A → 实例 B 不受影响；退出后各归各位。 工具栏「图片库」可上传/从图床选图插入（来源在「上传配置」里维护）； 「查看源码」可查看/编辑 HTML；底部为字数统计。 ", -1)])]),
						_: 1
					})
				]),
				_cache[6] || (_cache[6] = _createElementVNode("div", { class: "rt-label" }, "实例 A", -1)),
				_createVNode(_unref$1(RichTextEditor), {
					modelValue: _unref$1(htmlA),
					"onUpdate:modelValue": _cache[1] || (_cache[1] = ($event) => _isRef(htmlA) ? htmlA.value = $event : null),
					readonly: _unref$1(readonly),
					"image-library": _unref$1(library),
					"state-key": "template:a"
				}, null, 8, [
					"modelValue",
					"readonly",
					"image-library"
				]),
				_cache[7] || (_cache[7] = _createElementVNode("div", { class: "rt-label" }, "实例 B", -1)),
				_createVNode(_unref$1(RichTextEditor), {
					modelValue: _unref$1(htmlB),
					"onUpdate:modelValue": _cache[2] || (_cache[2] = ($event) => _isRef(htmlB) ? htmlB.value = $event : null),
					readonly: _unref$1(readonly),
					"image-library": _unref$1(library),
					"state-key": "template:b"
				}, null, 8, [
					"modelValue",
					"readonly",
					"image-library"
				])
			]);
		};
	}
}), [["__scopeId", "data-v-138d3a2c"]]);
// tools/template-tool/src/renderer/TemplateToolPage.vue?vue&type=script&setup=true&lang.ts
var { defineComponent: _defineComponent } = window.SSHK;
var { unref: _unref, resolveDynamicComponent: _resolveDynamicComponent, openBlock: _openBlock, createBlock: _createBlock, withCtx: _withCtx } = window.SSHK;
// tools/template-tool/src/renderer/TemplateToolPage.vue
var TemplateToolPage_default = /* @__PURE__ */ _defineComponent({
	__name: "TemplateToolPage",
	props: {
		menu: {},
		toolId: {}
	},
	setup(__props) {
		const { computed } = window.SSHK;
		const { ToolPageLayout } = window.SSHK.uiKit;
		const props = __props;
		toolId.value = props.toolId ?? "";
		const tab = computed(() => props.menu ?? "home");
		const pages = {
			home: HomePage_default,
			config: ConfigPage_default,
			richtext: RichTextPage_default
		};
		const active = computed(() => pages[tab.value] ?? HomePage_default);
		return (_ctx, _cache) => {
			return _openBlock(), _createBlock(_unref(ToolPageLayout), { title: _unref(tab) === "config" ? "工具配置" : _unref(tab) === "richtext" ? "富文本双实例（B7）" : "能力演示" }, {
				default: _withCtx(() => [(_openBlock(), _createBlock(_resolveDynamicComponent(_unref(active)), {
					menu: __props.menu,
					"tool-id": _unref(toolId)
				}, null, 8, ["menu", "tool-id"]))]),
				_: 1
			}, 8, ["title"]);
		};
	}
});
export { TemplateToolPage_default as default };
