// tools/badge-studio/src/renderer/composables/useMonacoSearch.ts
/**
* Monaco HTML 搜索定位（GeneratePage 抽取 · D-新3 大文件拆分）。
*
* 职责单一：在 Monaco 编辑器里查找字符串 → 全量装饰高亮 → 逐处推进选中并居中。
* 与页面业务（海报配置/统计表/最近使用）零耦合，仅依赖编辑器实例引用与 ElMessage 提示。
* 从 GeneratePage.vue 原样迁移，行为不变（搜索词切换重置游标、循环推进、装饰清理）。
*/
var { ref: ref$4 } = window.SSHK;
var { ElMessage: ElMessage$3 } = window.SSHK.ep;
/** 搜索命中装饰类名（全局非 scoped 样式配套，见 GeneratePage.vue <style> 段） */
var MONACO_HIT_CLASS = "badge-search-hit";
var MAX_MATCHES = 5e3;
function useMonacoSearch() {
	const editorRef = ref$4(null);
	const search = ref$4("");
	const searchPos = ref$4(null);
	let lastTerm = "";
	let cursor = -1;
	let decorations = null;
	function locate(term) {
		const query = term || search.value.trim();
		if (!query) {
			ElMessage$3.warning("请输入搜索内容（url 片段 / 文字 / 属性名）");
			return;
		}
		if (query !== lastTerm) {
			lastTerm = query;
			cursor = -1;
		}
		const editor = editorRef.value?.getEditor();
		const model = editor?.getModel();
		if (!editor || !model) return;
		const matches = model.findMatches(query, false, false, true, null, false, MAX_MATCHES);
		if (matches.length === 0) {
			ElMessage$3.warning("未在 HTML 中找到：" + query);
			return;
		}
		cursor = (cursor + 1) % matches.length;
		const range = matches[cursor]?.range;
		decorations?.clear();
		decorations = editor.createDecorationsCollection(matches.map((m) => ({
			range: m.range,
			options: {
				className: MONACO_HIT_CLASS,
				isWholeLine: false
			}
		})));
		editor.setSelection(range);
		editor.revealRangeInCenter(range);
		editor.focus();
		searchPos.value = {
			index: cursor + 1,
			total: matches.length
		};
	}
	return {
		editorRef,
		search,
		searchPos,
		locate
	};
}
// tools/badge-studio/src/renderer/host.ts
var { IPC_CHANNELS: C, createSafeHost } = window.SSHK.shared;
/**
* H2 零裸调：badge-studio 渲染层宿主代理。
* 通道映射=方法名→IPC_CHANNELS；事件订阅类（upload.onProgress）不登记、直通具名方法。
*/
var host = createSafeHost({
	os: {
		pickFile: C.osPickFile,
		pickSave: C.osPickSave,
		readDataUri: C.osReadDataUri,
		clipboardWrite: C.osClipboardWrite
	},
	llm: {
		providers: C.llmProviders,
		providerModels: C.llmProviderModels
	},
	/** N5：从 EDM 邮件选择源 HTML（mail:list 单通道） */
	edm: { api: C.edmApi },
	upload: { batch: C.uploadBatch },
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
		templateDownload: C.badgeTemplateDownload
	}
});
// tools/badge-studio/src/renderer/store/base.ts
var { ref: ref$3 } = window.SSHK;
var { toolConfigKey } = window.SSHK.shared;
/**
* Badge Studio 工具基座（P6-5 自 state.ts 三分拆出）：
* toolId 单例 + config key 装配。域 store（workspace/posters/vision）共同依赖，无相互引用（单向 base←域）。
*/
var toolId = ref$3("");
/** CR-25③（P0-7）：格式统一走 shared toolConfigKey，本包装只注入本工具 toolId */
function configKey(key) {
	return toolConfigKey(toolId.value, key);
}
/** 读字符串配置，空值回落 fallback */
async function textConfig(key, fallback) {
	const value = await host.config.get(configKey(key));
	return typeof value === "string" && value.trim() ? value : fallback;
}
// tools/badge-studio/src/renderer/store/vision.ts
var { computed: computed$2, ref: ref$2 } = window.SSHK;
var { ElMessage: ElMessage$2 } = window.SSHK.ep;
/**
* 图片识别域 store（P6-5 自 state.ts 三分拆出，模块级单例语义不变）：
* 模型复用应用级 Provider，工具不再配置 baseURL / apiKey；
* 识别执行编排（recognizeImages，写工作区统计表）在 workspace 域——依赖方向恒为 域 → base，无环。
* 注意：vision / imageThumbs 用 ref 而非 reactive——volar 对「导入的 reactive 对象」
* 在模板里会错误地做 ref 解包（成员访问被改写成 .value），ref 则一切正常。
* CF-5（2026-11-21 终审）：PaddleOCR 彻底移除——provider 只剩 cloud/manual；
* 已存的 paddleocr 配置数据作历史残留（不再读取；D45 已推翻）。
*/
var vision = ref$2({ provider: "cloud" });
var providers = ref$2([]);
var visionProviderId = ref$2("");
var visionModel = ref$2("");
var imageFiles = ref$2([]);
var imageThumbs = ref$2({});
var previewList = computed$2(() => imageFiles.value.map((file) => imageThumbs.value[file] ?? ""));
async function loadThumb(file) {
	if (imageThumbs.value[file]) return;
	try {
		imageThumbs.value[file] = await host.os.readDataUri(file);
	} catch (err) {
		ElMessage$2.warning("图片预览加载失败：" + err.message);
	}
}
var recognizing = ref$2(false);
var visionRaw = ref$2("");
var activeProvider = computed$2(() => providers.value.find((p) => p._id === visionProviderId.value) ?? null);
async function loadProviders() {
	providers.value = await host.llm.providers().catch(() => []);
	if (!visionProviderId.value) {
		const active = await host.config.get("app.llm.activeProviderId");
		visionProviderId.value = typeof active === "string" && active || await textConfig("vision.providerId", "") || providers.value.find((p) => p.enabled)?._id || "";
	}
	visionModel.value = await textConfig("vision.modelOverride", "") || activeProvider.value?.model || "";
}
/**
* ProviderModelSelect 注入 loader（2026-12-03 统一封装）：
* 厂商清单复用 loadProviders 的默认选中/模型回填逻辑；模型走真实 /models 查询，
* 联动/刷新/手输兜底/自动取首项全部由组件负责（与 EDM 导入页同一套交互）。
*/
async function loadProvidersForSelect() {
	await loadProviders();
	return providers.value;
}
async function loadModelsForSelect(providerId) {
	try {
		return (await host.llm.providerModels(providerId)).filter(Boolean);
	} catch (err) {
		ElMessage$2.warning(`模型列表拉取失败：${err.message}；可手动输入模型名`);
		return [];
	}
}
/** 多张图片逐张识别，结果合并进同一张可编辑表格，人工核对后才可生成 */
async function pickImages() {
	const files = await host.os.pickFile({
		filters: [{
			name: "点击统计图片",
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
	if (files.length) {
		imageFiles.value = files;
		for (const file of files) loadThumb(file);
	}
}
/** 图片识别配置就地保存：不再跳工具配置页，识别方式 / Provider / 模型一处改完 */
async function saveVisionConfig() {
	try {
		await host.config.set(configKey("vision"), {
			provider: vision.value.provider,
			providerId: visionProviderId.value,
			modelOverride: visionModel.value
		});
		ElMessage$2.success("图片识别配置已保存为默认");
	} catch (err) {
		ElMessage$2.error(`保存失败：${err.message}`);
	}
}
// tools/badge-studio/src/renderer/store/posters.ts
var { computed: computed$1, reactive: reactive$1, ref: ref$1 } = window.SSHK;
var { ElMessage: ElMessage$1 } = window.SSHK.ep;
var { IPC_CHANNELS, isExpiresAlive, toFileName: toFileName$1, callHostApi } = window.SSHK.shared;
var { readShareTicket } = await window.SSHK.loadShareCoreUi();
/**
* 海报列表域 store（P6-5 自 state.ts 三分拆出，模块级单例语义不变）：
* 海报集合 + N5 源更新检测 + 列表级导出/删除 + 分享链接组（列表分享/行级复制链接/链接状态）。
* 当前海报 id（currentPosterId）与门控（currentGenerated）随本域——workspace 生成/编辑回填与
* openShare 门控都读它，依赖方向恒为 workspace → posters，无环。
*/
var posters = ref$1([]);
var listLoading = ref$1(false);
async function loadPosters() {
	listLoading.value = true;
	try {
		posters.value = (await host.badge.listPosters()).filter((p) => !p.archived);
		try {
			const res = await host.badge.sourceState({});
			const map = {};
			for (const row of res.rows) map[row.posterId] = {
				stale: row.stale,
				sourceRel: row.sourceRel
			};
			sourceStates.value = map;
		} catch {
			sourceStates.value = {};
		}
	} finally {
		listLoading.value = false;
	}
}
/** N5 行级源状态（stale=源邮件已重新生成）与一键重新打标 */
var sourceStates = ref$1({});
var staleCount = computed$1(() => Object.values(sourceStates.value).filter((s) => s.stale).length);
var currentPosterId = ref$1("");
/** 用户 2026-11-19 流程门控：当前工作区海报是否「已生成」（存在 badge 副本产物）。
*  只填海报名点保存创建的草稿记录没有 outputs.badged → 截图/下载/分享保持禁用；
*  生成成功（或编辑已生成海报回显）后置真。 */
var currentGenerated = computed$1(() => {
	const row = posters.value.find((p) => p._id === currentPosterId.value);
	return Boolean(row?.outputs?.badged);
});
async function exportPosterHtml(row) {
	if (!row.outputs.badged) return;
	const posterDir = await host.config.get(configKey("posterDir"));
	const save = await host.os.pickSave({
		fileName: (row.name || "poster") + ".zip",
		extensions: ["zip"],
		defaultPath: posterDir || void 0
	});
	if (!save) return;
	const { outPath, posters: count } = await host.badge.exportFiles({
		posterIds: [row._id],
		outPath: save
	});
	ElMessage$1.success("已导出 " + count + " 个海报（HTML + 长图）：" + outPath);
}
async function batchExportHtml(selected) {
	const rows = selected.filter((row) => row.outputs.badged);
	if (rows.length === 0) {
		ElMessage$1.warning("请先勾选要导出的海报");
		return;
	}
	const date = toFileName$1();
	const posterDir = await host.config.get(configKey("posterDir"));
	const save = await host.os.pickSave({
		fileName: "sshk-posters-" + date + ".zip",
		extensions: ["zip"],
		defaultPath: posterDir || void 0
	});
	if (!save) return;
	const { outPath, posters: count } = await host.badge.exportFiles({
		posterIds: rows.map((row) => row._id),
		outPath: save
	});
	ElMessage$1.success("已批量导出 " + count + " 个海报（HTML + 长图，按名称分目录）：" + outPath);
}
async function batchDeletePosters(rows) {
	if (rows.length === 0) {
		ElMessage$1.warning("请先勾选要删除的海报");
		return;
	}
	for (const row of rows) await host.badge.deletePoster(row._id);
	ElMessage$1.success("已删除 " + rows.length + " 个");
	await loadPosters();
}
async function copyCode(row) {
	if (!row.outputs.badged) return;
	const { html } = await host.badge.readHtml(row.outputs.badged);
	await host.os.clipboardWrite(html);
	ElMessage$1.success("badged.html 代码已复制");
}
var deleteOpen = ref$1(false);
var deleteTarget = ref$1(null);
async function confirmDelete() {
	if (deleteTarget.value) {
		await host.badge.deletePoster(deleteTarget.value._id);
		await loadPosters();
		ElMessage$1.success("已删除（产物文件保留）");
	}
	deleteOpen.value = false;
}
/** 表格行下载：导出已截图的 poster.png（条件显示 = outputs.poster 存在） */
async function downloadPosterPng(row) {
	if (!row.outputs.poster) {
		ElMessage$1.warning("该海报尚未截图保存 PNG");
		return;
	}
	const save = await host.os.pickSave({
		fileName: (row.name || "poster") + ".png",
		extensions: ["png"]
	});
	if (!save) return;
	const { outPath } = await host.badge.downloadPng({
		posterId: row._id,
		outPath: save
	});
	ElMessage$1.success("已下载：" + outPath);
}
/** ShareDialog 参数状态：open 控制显隐，其余为当前海报解析出的绝对路径/标签。 */
var shareDialog = reactive$1({
	open: false,
	root: "",
	entry: "",
	label: "",
	loading: false
});
/** 打开分享对话框：先经 badge main 把 posterId 解析为产物绝对路径（工具最清楚 outputRoot 布局）。
*  门控（用户 2026-11-19）：生成后才可分享。 */
async function openShare(poster) {
	if (!currentGenerated.value) {
		ElMessage$1.warning("请先生成海报（分享的是 badge 副本产物）");
		return;
	}
	shareDialog.loading = true;
	try {
		const resolved = await host.badge.shareResolve({ posterId: poster._id });
		Object.assign(shareDialog, {
			open: true,
			root: resolved.root,
			entry: resolved.entry,
			label: resolved.label || `海报：${poster.name}`
		});
	} catch (err) {
		ElMessage$1.error(err.message);
	} finally {
		shareDialog.loading = false;
	}
}
/** shareHub.list 通道 spec：复制前校验路由仍在（撤销/过期不复制死链） */
var SHARE_LIST_SPEC = {
	group: "shareHub",
	method: "list",
	channel: IPC_CHANNELS.shareHubList,
	label: "分享路由列表"
};
var LIST_SHARE_LABEL = "海报列表";
/** 打开列表分享对话框（右上角「分享列表」）：root=产物根（一份公用票），其 URL 即「短链前缀」；
*  前缀本身单独打开是目录列表页，但行级「复制链接」永远复制 前缀+本行路径 的直达链接，不是目录。TTL 弹框内自调（0=永久） */
async function openListShare() {
	shareDialog.loading = true;
	try {
		const resolved = await host.badge.shareResolve({ posterId: "" });
		Object.assign(shareDialog, {
			open: true,
			root: resolved.root,
			entry: resolved.entry,
			label: resolved.label
		});
	} catch (err) {
		ElMessage$1.error(err.message);
	} finally {
		shareDialog.loading = false;
	}
}
/** 校验路由存活并返回路由信息（撤销/过期判死；list 失败时信任本地未过期记录，password 未知按无口令拼） */
async function findAliveRoute(toolIdValue, ticket) {
	if (!isExpiresAlive(ticket.expiresAt)) return null;
	try {
		const hit = (await callHostApi(SHARE_LIST_SPEC, toolIdValue)).find((r) => r.id === ticket.id);
		if (!hit) return null;
		if (!isExpiresAlive(hit.expiresAt)) return null;
		return hit;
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
/** 拼「前缀+相对路径」直达链接：路径逐段编码（中文/空格），带口令的路由补 ?ak=（否则 403）。
*  2026-11-19 修正：内核访问密钥查询参数已由 ?key= 改名 ?ak=（plans/09），此处同步——旧 ?key= 会被内核忽略导致 403。 */
function buildShareUrl(prefix, relPath, route) {
	return prefix.replace(/\/+$/, "") + "/" + relPath.split("/").map(encodeURIComponent).join("/") + (route && typeof route.password === "string" && route.password ? `?ak=${encodeURIComponent(route.password)}` : "");
}
/** 行级「复制链接」（用户 2026-11-18 定版）：
*  ① 本行自己的分享页面（更多→分享页面创建，TTL 自定）存活 → 复制它；
*  ② 否则用顶部「分享列表」生成的公用前缀 + 本行产物相对路径 → 直达本行的短链；
*  ③ 都没有 → 引导去生成。绝不复制裸前缀（目录页）链接。 */
async function copyPosterLink(row) {
	const resolved = await host.badge.shareResolve({ posterId: row._id });
	const own = readShareTicket(toolId.value, resolved.label, resolved.root, resolved.entry);
	const ownRoute = own && await findAliveRoute(toolId.value, own);
	if (own && ownRoute && own.urls[0]) {
		await host.os.clipboardWrite(buildShareUrl(own.urls[0], "", ownRoute));
		ElMessage$1.success("已复制本海报的专属分享链接");
		return;
	}
	const list = readShareTicket(toolId.value, LIST_SHARE_LABEL, resolved.root, "");
	const listRoute = list && await findAliveRoute(toolId.value, list);
	if (list && listRoute && list.urls[0] && resolved.entry) {
		await host.os.clipboardWrite(buildShareUrl(list.urls[0], resolved.entry, listRoute));
		ElMessage$1.success("已复制分享链接（列表前缀 + 本海报）");
		return;
	}
	ElMessage$1.warning("还没有可用分享：点右上角「分享列表」生成链接前缀，或在「更多 → 分享页面」为本海报单独分享");
}
var shareRoot = ref$1("");
var shareRouteRows = ref$1([]);
/** 刷新分享路由快照（进页面 / 分享弹框关闭后调用） */
async function refreshShareLinks() {
	try {
		shareRoot.value = (await host.badge.shareResolve({ posterId: "" })).root;
		shareRouteRows.value = await callHostApi(SHARE_LIST_SPEC, toolId.value);
	} catch {
		shareRoot.value = "";
		shareRouteRows.value = [];
	}
}
function routeAlive(id) {
	return shareRouteRows.value.some((r) => r.id === id && isExpiresAlive(r.expiresAt));
}
/** 行链接状态：类型（自身/顶部/未分享）+ 可访问性（可访问/已失效）。语义与 copyPosterLink 的取链优先级一致 */
function posterLinkState(row) {
	shareRouteRows.value;
	if (!shareRoot.value) return {
		type: null,
		alive: false
	};
	const entry = (row.outputs.badged ?? "").replaceAll("\\", "/").replace(/^\/+/, "");
	if (!entry) return {
		type: null,
		alive: false
	};
	const own = readShareTicket(toolId.value, `海报：${row.name}`, shareRoot.value, entry);
	const list = readShareTicket(toolId.value, LIST_SHARE_LABEL, shareRoot.value, "");
	const ownAlive = Boolean(own && routeAlive(own.id));
	const listAlive = Boolean(list && routeAlive(list.id));
	if (ownAlive) return {
		type: "自身",
		alive: true
	};
	if (listAlive) return {
		type: "顶部",
		alive: true
	};
	if (own) return {
		type: "自身",
		alive: false
	};
	if (list) return {
		type: "顶部",
		alive: false
	};
	return {
		type: null,
		alive: false
	};
}
// tools/badge-studio/src/core/datasource.ts
/** URL / 链接列的候选名（宽松匹配） */
var URL_KEYS = [
	"url",
	"链接",
	"链接地址",
	"link",
	"href",
	"地址"
];
var CLICKS_KEYS = [
	"clicks",
	"点击次数",
	"点击",
	"click_count"
];
var TOTAL_KEYS = [
	"totalclicks",
	"总点击",
	"总点击次数",
	"total_clicks"
];
var RESERVED = new Set([
	...URL_KEYS,
	...CLICKS_KEYS,
	...TOTAL_KEYS
].map((k) => k.toLowerCase()));
/** 数字 token 清洗：千分位、全角逗号、常见 OCR 尾随符号 */
function parseNumberToken(raw, thousandsSeparator = true) {
	const text = String(raw ?? "").trim();
	if (!text) return NaN;
	const cleaned = thousandsSeparator ? text.replace(/[,，]/g, "") : text.replace(/[，]/g, "");
	return Number(cleaned);
}
/** 自定义数值列名净化：列名会进统计快照落库，Mongo 字段键不允许「.」（2026-11-18 事故），
*  解析入口统一把半角点替换为间隔点「·」，全链（表格/CSV/快照）保持一致 */
function sanitizeMetricKey(name) {
	return name.trim().replaceAll(".", "·");
}
function pick(row, keys) {
	for (const key of keys) {
		const hit = Object.keys(row).find((k) => k.trim().toLowerCase() === key);
		if (hit !== void 0) return row[hit];
	}
}
/** 收集「非保留列」中的数值列；不认识 / 非数值的列直接忽略，不猜 */
function collectMetrics(raw) {
	const metrics = {};
	for (const [key, value] of Object.entries(raw)) {
		const name = sanitizeMetricKey(key);
		if (!name || RESERVED.has(name.toLowerCase()) || String(value ?? "").trim() === "") continue;
		const num = parseNumberToken(value);
		if (Number.isFinite(num)) metrics[name] = Math.round(num);
	}
	return Object.keys(metrics).length > 0 ? metrics : void 0;
}
/** 记录数组 → 标准 StatRow；图片识别 / JSON / xlsx 共用同一套清洗规则 */
function toStatRows(list, warnings) {
	const rows = [];
	for (const raw of list) {
		const url = String(pick(raw, URL_KEYS) ?? "").trim();
		if (url === "") continue;
		const clicks = parseNumberToken(pick(raw, CLICKS_KEYS) ?? 0);
		const totalRaw = pick(raw, TOTAL_KEYS);
		const totalClicks = totalRaw === void 0 ? clicks : parseNumberToken(totalRaw);
		if (!Number.isFinite(clicks) || clicks < 0) {
			warnings.push(`跳过无效行（点击数非数值）: ${url}`);
			continue;
		}
		const metrics = collectMetrics(raw);
		rows.push({
			url,
			clicks: Math.round(clicks),
			totalClicks: Math.round(Number.isFinite(totalClicks) ? totalClicks : clicks),
			...metrics ? { metrics } : {}
		});
	}
	return rows;
}
/** csv / 粘贴文本（含图片 OCR 校对后的文本）：表头行 + 数据行，支持任意自定义数值列 */
function parseCsvText(text, warnings = [], options = {}) {
	const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== "");
	if (lines.length === 0) return [];
	const delim = lines[0].includes("	") ? "	" : ",";
	const headers = lines[0].split(delim).map((h) => h.trim().replace(/^"|"$/g, ""));
	const lower = headers.map((h) => h.toLowerCase());
	const urlIdx = lower.findIndex((h) => URL_KEYS.includes(h));
	const clicksIdx = lower.findIndex((h) => CLICKS_KEYS.includes(h));
	const totalIdx = lower.findIndex((h) => TOTAL_KEYS.includes(h));
	if (urlIdx < 0 || clicksIdx < 0) throw new Error(`缺少 URL / ${CLICKS_KEYS.join("/")} 表头列；第一行需含 url 与 clicks 列`);
	const customCols = headers.map((name, index) => ({
		name,
		index
	})).filter(({ index }) => index !== urlIdx && index !== clicksIdx && index !== totalIdx);
	const rows = [];
	for (const line of lines.slice(1)) {
		const cells = line.split(delim).map((c) => c.trim().replace(/^"|"$/g, ""));
		const url = cells[urlIdx] ?? "";
		const clicks = parseNumberToken(cells[clicksIdx] ?? 0, options.thousandsSeparator ?? true);
		if (url === "" || !Number.isFinite(clicks)) {
			warnings.push(`跳过无效行: ${line.slice(0, 60)}`);
			continue;
		}
		const total = totalIdx >= 0 ? parseNumberToken(cells[totalIdx] ?? clicks, options.thousandsSeparator ?? true) : clicks;
		const metrics = {};
		for (const { name, index } of customCols) {
			const num = parseNumberToken(cells[index], options.thousandsSeparator ?? true);
			if (Number.isFinite(num)) metrics[sanitizeMetricKey(name)] = Math.round(num);
		}
		rows.push({
			url,
			clicks: Math.round(clicks),
			totalClicks: Math.round(Number.isFinite(total) ? total : clicks),
			...Object.keys(metrics).length > 0 ? { metrics } : {}
		});
	}
	return rows;
}
/** 表格 → 可校对 CSV：动态带上所有自定义数值列，编辑表格后回填文本框 */
function rowsToCsv(rows) {
	const keys = Array.from(new Set(rows.flatMap((row) => Object.keys(row.metrics ?? {}))));
	const header = [
		"url",
		"clicks",
		"totalClicks",
		...keys
	];
	const body = rows.map((row) => [
		row.url,
		row.clicks,
		row.totalClicks,
		...keys.map((key) => row.metrics?.[key] ?? "")
	].join(","));
	return [header.join(","), ...body].join("\n");
}
[
	"你是邮件点击统计表格的识别助手。",
	"从图片中逐行读取「链接 / URL」与「点击次数」，输出严格的 JSON 数组，",
	"每一项形如 {\"url\":\"https://...\",\"clicks\":12,\"totalClicks\":40}（totalClicks 可选）。",
	"要求：只输出 JSON 数组本身，不要 Markdown 代码块、不要解释文字；",
	"链接必须是完整 http(s) 地址；看不清的行直接跳过，禁止猜测或编造数值。"
].join("");
await window.SSHK.loadCheerio();
// tools/badge-studio/src/renderer/store/workspace.ts
var { computed, reactive, ref } = window.SSHK;
var { ElMessage, ElMessageBox } = window.SSHK.ep;
var { snapdom } = await window.SSHK.loadSnapdom();
var { DEFAULT_BADGE_ATTR, DEFAULT_CLICKS_FIELD, DEFAULT_POSTER_WIDTH, format, toFileName } = window.SSHK.shared;
/**
* 工作区域 store（P6-5 自 state.ts 三分拆出，模块级单例语义不变）：
* 海报工作区（HTML / 统计表 / 识别配置 / 角标样式）+ 生成/保存/截图/下载 + 未保存检测基线
* + 识别执行编排（读 vision 域配置、写本域统计表）+ 列表行动作分发（调 posters 域动作）。
* 依赖方向恒为 workspace → {base, vision, posters}，无环；「编辑」从海报列表跳回生成页并
* 回填工作区，状态必须活在单例里而非页面组件内。
*/
var badgeAttr = ref(DEFAULT_BADGE_ATTR);
var badgeStyle = reactive({
	background: "#e60012",
	color: "#fff",
	size: 18,
	offsetY: 0,
	offsetX: 0
});
/** 角标样式覆盖（工具配置 → 角标样式覆盖）：common 公共 + 九位置单独，留空 = 内置默认 */
var badgeStyleCss = reactive({
	common: "",
	positions: {}
});
var posterName = ref("");
var badgePositionText = ref("top-right");
var badgePositionImage = ref("center");
var badgePositionOptions = [
	{
		label: "左上",
		value: "top-left"
	},
	{
		label: "上中",
		value: "top-center"
	},
	{
		label: "右上",
		value: "top-right"
	},
	{
		label: "左中",
		value: "left-center"
	},
	{
		label: "居中",
		value: "center"
	},
	{
		label: "右中",
		value: "right-center"
	},
	{
		label: "左下",
		value: "bottom-left"
	},
	{
		label: "下中",
		value: "bottom-center"
	},
	{
		label: "右下",
		value: "bottom-right"
	}
];
var urlNorm = reactive({
	stripUtm: true,
	stripHash: true,
	stripTrailingSlash: true,
	sortQuery: true,
	lowercaseHost: true
});
var posterWidth = ref(DEFAULT_POSTER_WIDTH);
var captureScale = ref(2);
/** 角标取值列：可填 clicks / totalClicks / 任意自定义数值列名 */
var clicksField = ref(DEFAULT_CLICKS_FIELD);
var htmlPath = ref("");
var pastedHtml = ref("");
var recentHtmls = ref([]);
var statsFile = ref("");
var pastedStats = ref("");
var statRows = ref([]);
var statsWarnings = ref([]);
var definedMetrics = ref([]);
var newMetricKey = ref("");
var generating = ref(false);
var previewHtml = ref("");
var capturing = ref(false);
var hasHtml = computed(() => htmlPath.value !== "" || pastedHtml.value.trim() !== "");
var hasStats = computed(() => statRows.value.length > 0);
/** 列定义 + 实际数据里的自定义列并集，保证空表格也能先建列 */
var customMetricKeys = computed(() => Array.from(/* @__PURE__ */ new Set([...definedMetrics.value, ...statRows.value.flatMap((row) => Object.keys(row.metrics ?? {}))])));
var fieldOptions = computed(() => Array.from(/* @__PURE__ */ new Set([
	"clicks",
	"totalClicks",
	...customMetricKeys.value
])));
async function loadConfigAndRecent() {
	badgeAttr.value = await textConfig("badgeAttr", DEFAULT_BADGE_ATTR);
	clicksField.value = await textConfig("clicksField", DEFAULT_CLICKS_FIELD);
	const savedStyle = await host.config.get(configKey("badgeStyle"));
	if (savedStyle && typeof savedStyle === "object") Object.assign(badgeStyle, savedStyle);
	const savedCss = await host.config.get(configKey("badgeStyleCss"));
	if (savedCss && typeof savedCss === "object") {
		badgeStyleCss.common = typeof savedCss.common === "string" ? savedCss.common : "";
		badgeStyleCss.positions = { ...savedCss.positions ?? {} };
	}
	badgePositionText.value = await textConfig("badgePositionText", "top-right");
	badgePositionImage.value = await textConfig("badgePositionImage", "center");
	const savedNorm = await host.config.get(configKey("urlNorm"));
	if (savedNorm && typeof savedNorm === "object") Object.assign(urlNorm, savedNorm);
	posterWidth.value = Number(await host.config.get(configKey("posterWidth"))) || DEFAULT_POSTER_WIDTH;
	captureScale.value = Number(await host.config.get(configKey("scale"))) || 2;
	const recent = await host.config.get(configKey("recentHtmls"));
	recentHtmls.value = Array.isArray(recent) ? recent : [];
	const provider = await textConfig("vision.provider", "cloud");
	vision.value.provider = provider === "manual" ? "manual" : "cloud";
	await loadProviders();
	snapshotWorkspaceBaseline();
}
async function rememberRecent(path) {
	const next = [{
		path,
		name: path.split(/[\\/]/).pop() ?? path,
		usedAt: format()
	}, ...recentHtmls.value.filter((r) => r.path !== path)].slice(0, 10);
	recentHtmls.value = next;
	await host.config.set(configKey("recentHtmls"), next);
}
async function pickHtml() {
	const [file] = await host.os.pickFile({ filters: [{
		name: "邮件 HTML",
		extensions: ["html", "htm"]
	}] });
	if (!file) return;
	const { html } = await host.badge.readHtml(file);
	pastedHtml.value = html;
	htmlPath.value = file;
	sourceMailId.value = null;
	await rememberRecent(file);
}
async function useRecent(item) {
	try {
		const { html } = await host.badge.readHtml(item.path);
		htmlPath.value = item.path;
		pastedHtml.value = html;
		sourceMailId.value = null;
	} catch {
		ElMessage.warning("该文件已不存在或被移动，已从最近使用中移除");
		await removeRecent(item);
	}
}
var edmMails = ref([]);
var edmMailsLoading = ref(false);
/** 已选源邮件 id：非空时生成的海报与该邮件建立衍生关系（源重生成后提示重新打标） */
var sourceMailId = ref(null);
async function loadEdmMails() {
	edmMailsLoading.value = true;
	try {
		edmMails.value = await host.edm.api("mail:list") ?? [];
	} catch {
		edmMails.value = [];
	} finally {
		edmMailsLoading.value = false;
	}
}
async function pickEdmMail(mail) {
	if (!mail.outputs?.final) {
		ElMessage.warning("该邮件尚未生成产物，请先在 EDM 内容管理里「生成」");
		return;
	}
	try {
		const { html } = await host.badge.readHtml(mail.outputs.final);
		pastedHtml.value = html;
		htmlPath.value = `edm:${mail.outputs.final}`;
		sourceMailId.value = mail._id;
		if (!posterName.value.trim()) posterName.value = mail.name;
		ElMessage.success(`已载入源邮件「${mail.name}」（源邮件重新生成后会提示重新打标）`);
	} catch (err) {
		ElMessage.error(`源邮件产物读取失败：${err.message}`);
	}
}
/** 清除衍生关系（选择器清空 / 改用外部文件） */
function clearSourceMail() {
	sourceMailId.value = null;
}
/** 清空 HTML 选择：清除路径与编辑区内容（用户 2026-11-18：清空选择框 = 清除已选且清空 HTML 内容） */
function clearHtmlSelection() {
	htmlPath.value = "";
	pastedHtml.value = "";
	previewHtml.value = "";
	clearSourceMail();
}
async function removeRecent(item) {
	recentHtmls.value = recentHtmls.value.filter((r) => r.path !== item.path);
	await host.config.set(configKey("recentHtmls"), recentHtmls.value);
}
async function clearRecent() {
	recentHtmls.value = [];
	await host.config.set(configKey("recentHtmls"), []);
	ElMessage.success("最近使用已清空（只清历史记录，不影响已粘贴的内容）");
}
function syncCsvFromRows() {
	pastedStats.value = rowsToCsv(statRows.value);
}
function applyRows(rows, warnings, source = "") {
	statRows.value = rows;
	statsWarnings.value = warnings;
	statsFile.value = source;
	definedMetrics.value = Array.from(new Set(rows.flatMap((row) => Object.keys(row.metrics ?? {}))));
	syncCsvFromRows();
}
async function pickStats() {
	const [file] = await host.os.pickFile({ filters: [{
		name: "点击统计",
		extensions: [
			"xlsx",
			"xls",
			"csv",
			"tsv",
			"json"
		]
	}] });
	if (!file) return;
	try {
		const parsed = await host.badge.parseDatasource(file);
		applyRows(parsed.rows, parsed.warnings, file);
		if (parsed.rows.length > 0) ElMessage.success(`解析出 ${parsed.rows.length} 行，请在表格中核对`);
	} catch (err) {
		ElMessage.error(err.message);
	}
}
function parsePastedStats() {
	try {
		const warnings = [];
		const rows = parseCsvText(pastedStats.value, warnings);
		applyRows(rows, warnings);
		if (rows.length > 0) ElMessage.success(`解析出 ${rows.length} 行，请在表格中核对`);
	} catch (err) {
		ElMessage.error(err.message);
	}
}
function addRow() {
	const metrics = {};
	for (const key of customMetricKeys.value) metrics[key] = 0;
	statRows.value.push({
		url: "",
		clicks: 0,
		totalClicks: 0,
		...customMetricKeys.value.length ? { metrics } : {}
	});
	syncCsvFromRows();
}
function removeRow(index) {
	statRows.value.splice(index, 1);
	syncCsvFromRows();
}
function clearRows() {
	statRows.value = [];
	statsWarnings.value = [];
	statsFile.value = "";
	pastedStats.value = "";
}
function addMetric() {
	const key = sanitizeMetricKey(newMetricKey.value);
	if (!key) return;
	if ([
		"url",
		"clicks",
		"totalClicks"
	].includes(key) || customMetricKeys.value.includes(key)) {
		ElMessage.warning("列名重复或为保留列（url / clicks / totalClicks）");
		return;
	}
	definedMetrics.value = [...definedMetrics.value, key];
	for (const row of statRows.value) row.metrics = {
		...row.metrics ?? {},
		[key]: 0
	};
	newMetricKey.value = "";
	syncCsvFromRows();
}
function removeMetric(key) {
	definedMetrics.value = definedMetrics.value.filter((k) => k !== key);
	for (const row of statRows.value) {
		if (!row.metrics) continue;
		const { [key]: _, ...rest } = row.metrics;
		row.metrics = Object.keys(rest).length ? rest : void 0;
	}
	if (clicksField.value === key) clicksField.value = DEFAULT_CLICKS_FIELD;
	syncCsvFromRows();
}
function metricOf(row, key) {
	return row.metrics?.[key] ?? 0;
}
function setMetric(row, key, raw) {
	const num = Number(raw);
	row.metrics = {
		...row.metrics ?? {},
		[key]: Number.isFinite(num) ? Math.round(num) : 0
	};
	syncCsvFromRows();
}
/** 多张图片逐张识别，结果合并进同一张可编辑表格，人工核对后才可生成。
*  （识别执行编排放工作区：读 vision 域配置、写本域统计表——保持 域→base 单向依赖无环） */
async function recognizeImages() {
	if (imageFiles.value.length === 0) {
		ElMessage.warning("请先选择至少一张点击统计截图 / 表格图片");
		return;
	}
	if (vision.value.provider === "manual") {
		ElMessage.info("当前为「仅人工校对」模式，请在上方文本框粘贴 CSV");
		return;
	}
	if (!visionProviderId.value) {
		ElMessage.warning("请先在「模型管理」配置 Provider，再在这里选择");
		return;
	}
	recognizing.value = true;
	const collected = [];
	const warnings = [];
	const raws = [];
	try {
		for (const file of imageFiles.value) {
			const result = await host.badge.parseImage({
				file,
				provider: vision.value.provider,
				providerId: visionProviderId.value,
				model: visionModel.value
			});
			collected.push(...result.rows);
			warnings.push(...result.warnings);
			raws.push(`### ${file.split(/[\\/]/).pop()}\n${result.raw}`);
		}
		statRows.value = [...statRows.value, ...collected];
		statsWarnings.value = warnings;
		statsFile.value = "";
		definedMetrics.value = Array.from(/* @__PURE__ */ new Set([...definedMetrics.value, ...collected.flatMap((row) => Object.keys(row.metrics ?? {}))]));
		syncCsvFromRows();
		visionRaw.value = raws.join("\n\n");
		ElMessage.success(`识别 ${imageFiles.value.length} 张图片，追加 ${collected.length} 行；请在表格核对 5/S、0/O 等误识别`);
	} catch (err) {
		ElMessage.error(err.message);
	} finally {
		recognizing.value = false;
	}
}
/** 批量补属性：给未带 badgeAttr 的链接补空属性（只在生成的副本里生效，原文件不动）。
*  用户 2026-11-18：只要有 HTML 内容就能补，不必等统计数据；无数据时补全部 http(s) 链接。 */
async function markBeforeGenerate() {
	if (!hasHtml.value) {
		ElMessage.warning("请先选择或粘贴邮件 HTML");
		return;
	}
	pastedHtml.value = await host.badge.markBadges({
		html: pastedHtml.value,
		stats: statRows.value,
		badgeAttr: badgeAttr.value
	});
	ElMessage.success(hasStats.value ? "已在工作区副本中补齐命中链接的 badge 属性，可直接生成" : "已给工作区副本中全部链接补上 badge 属性（暂无统计数据，后续补数据即可注入）");
}
async function generate() {
	if (!hasHtml.value) {
		ElMessage.warning("请先选择或粘贴邮件 HTML（数据可空，但 HTML 是生成的前提）");
		return;
	}
	if (!hasStats.value) try {
		await ElMessageBox.confirm("尚未提供点击统计数据，生成的副本将不注入任何 badge 数据（角标不会出现）。确定继续生成吗？", "无数据生成确认", {
			type: "warning",
			confirmButtonText: "继续生成",
			cancelButtonText: "先去补数据",
			closeOnClickModal: false,
			closeOnPressEscape: false
		});
	} catch {
		return;
	}
	generating.value = true;
	try {
		const name = posterName.value.trim() || htmlPath.value.split(/[\\/]/).pop()?.replace(/\.html?$/i, "") || `海报 ${toFileName()}`;
		const res = await host.badge.generate({
			name,
			sourceHtml: pastedHtml.value,
			stats: statRows.value,
			statsFileRel: statsFile.value,
			posterId: currentPosterId.value || void 0,
			mailId: sourceMailId.value ?? void 0,
			config: {
				badgeAttr: badgeAttr.value,
				clicksField: clicksField.value,
				urlNorm: { ...urlNorm },
				badgeStyle: { ...badgeStyle },
				defaultPositions: {
					text: badgePositionText.value,
					image: badgePositionImage.value
				},
				customCss: {
					common: badgeStyleCss.common,
					positions: { ...badgeStyleCss.positions }
				}
			}
		});
		currentPosterId.value = res.posterId;
		previewHtml.value = res.html;
		let unmatched = 0;
		for (const row of statRows.value) {
			const count = res.matchCounts[row.url];
			row.matched = typeof count === "number" ? count : 0;
			if (!row.matched) unmatched += 1;
		}
		ElMessage.success(unmatched > 0 ? `已生成 badge 副本（${res.badgedRel}）；${unmatched} 个 URL 未被标记，见表格红色行` : `已生成 badge 副本（${res.badgedRel}），全部 URL 均已标记`);
		snapshotWorkspaceBaseline();
		await loadPosters();
	} catch (err) {
		ElMessage.error(err.message);
	} finally {
		generating.value = false;
	}
}
/** 只保存名称与角标配置（不触发重新生成）；流程定版（用户 2026-11-18）：
*  海报名必填（为空 → 发「聚焦提示」自动展开配置并高亮，不保存）；HTML/数据可空不影响保存；
*  新海报（无 id）直接创建草稿记录（main upsert），生成后续按返回 id 覆盖 */
var nameAttention = ref(0);
async function savePosterMeta() {
	if (!posterName.value.trim()) {
		nameAttention.value += 1;
		ElMessage.warning("海报名必填，请填写后再保存");
		return;
	}
	try {
		const res = await host.badge.savePosterMeta({
			posterId: currentPosterId.value || void 0,
			name: posterName.value.trim(),
			configSnapshot: {
				badgeAttr: badgeAttr.value,
				clicksField: clicksField.value,
				badgePositionText: badgePositionText.value,
				badgePositionImage: badgePositionImage.value
			}
		});
		if (res?.posterId) currentPosterId.value = res.posterId;
		snapshotWorkspaceBaseline();
		ElMessage.success("已保存（名称与角标配置），无需重新生成");
		await loadPosters();
	} catch (err) {
		ElMessage.error("保存失败：" + err.message);
	}
}
/** 行内「更多」命令分发（posters 域动作 + 本域重新打标/删除弹框状态） */
function onPosterCommand(cmd, row) {
	if (cmd === "copy") copyCode(row);
	else if (cmd === "download-png") downloadPosterPng(row);
	else if (cmd === "share") openShare(row);
	else if (cmd === "export") exportPosterHtml(row);
	else if (cmd === "regenerate") regeneratePoster(row);
	else if (cmd === "delete") {
		deleteTarget.value = row;
		deleteOpen.value = true;
	}
}
/** N5 一键重新打标（用新源覆盖重生成；统计与角标配置沿用该海报已存的快照） */
async function regeneratePoster(row) {
	const state = sourceStates.value[row._id];
	if (!state?.sourceRel) {
		ElMessage.warning("该海报未关联源邮件，无法自动重新打标（请在生成页重新载入源后生成）");
		return;
	}
	try {
		const { html } = await host.badge.readHtml(state.sourceRel);
		const snap = row.configSnapshot;
		await host.badge.generate({
			name: row.name,
			sourceHtml: html,
			stats: toStatRows(row.statsSnapshot ?? [], []),
			statsFileRel: row.datasources[0]?.file,
			posterId: row._id,
			mailId: row.source.mailId,
			config: {
				badgeAttr: snap.badgeAttr,
				clicksField: snap.clicksField,
				urlNorm: { ...urlNorm },
				badgeStyle: { ...badgeStyle },
				defaultPositions: {
					text: snap.badgePositionText,
					image: snap.badgePositionImage
				},
				customCss: {
					common: badgeStyleCss.common,
					positions: { ...badgeStyleCss.positions }
				}
			}
		});
		ElMessage.success(`已用新源重新打标「${row.name}」`);
		await loadPosters();
	} catch (err) {
		ElMessage.error(`重新打标失败：${err.message}`);
	}
}
/** 预览 iframe：生成页通过同名 ref 绑定写入；截图按钮在壳 actions 槽，故 ref 必须活在单例 */
var previewFrame = ref(null);
/**
* 截图前等待：iframe 内所有 <img> 完成（load/error 都算就绪）+ 字体就绪 + 一帧渲染。
* 否则外链图片未加载完就 snapdom，导出 PNG 全是灰占位（2026-11-16 用户实测反馈）。
* 整体 15s 超时兜底：个别图片挂了不阻断截图（该图位置灰块，用户可感知重试）。
*/
async function waitForAssets(doc, timeoutMs = 15e3) {
	const imgs = Array.from(doc.images ?? []);
	const settle = Promise.all(imgs.map((img) => {
		if (img.complete) return Promise.resolve();
		return new Promise((res) => {
			img.addEventListener("load", () => res(), { once: true });
			img.addEventListener("error", () => res(), { once: true });
		});
	}));
	const fonts = doc.fonts?.ready ?? Promise.resolve();
	await Promise.race([Promise.all([settle, fonts]), new Promise((res) => setTimeout(res, timeoutMs))]);
	await new Promise((res) => requestAnimationFrame(() => res()));
}
async function captureDataUrl() {
	const frame = previewFrame.value;
	if (!frame) throw new Error("预览未就绪");
	const doc = frame.contentDocument;
	const target = doc?.body;
	if (!target || target.children.length === 0) throw new Error("预览内容为空");
	await waitForAssets(doc);
	const isTransparent = (el) => {
		const bg = getComputedStyle(el).backgroundColor;
		return bg === "transparent" || bg === "rgba(0, 0, 0, 0)";
	};
	if (isTransparent(doc.documentElement)) doc.documentElement.style.backgroundColor = "#ffffff";
	if (isTransparent(target) && isTransparent(doc.documentElement)) target.style.backgroundColor = "#ffffff";
	const out = await (await snapdom(target, {
		scale: captureScale.value,
		backgroundColor: "#ffffff"
	})).toPng?.();
	const dataUrl = typeof out === "string" ? out : out?.src ?? "";
	if (dataUrl === "") throw new Error("截图失败：未获得图像数据");
	return dataUrl;
}
/** 截图并覆盖写 poster.png（产物目录；海报列表「图片」列读取）。
*  门控（用户 2026-11-19）：生成后才可截图——草稿（只保存过名称）没有 badge 副本不可截。 */
async function capturePoster() {
	if (!currentGenerated.value) {
		ElMessage.warning("请先生成海报（有 badge 副本后才能截图）");
		return;
	}
	capturing.value = true;
	try {
		const base64 = (await captureDataUrl()).split(",")[1] ?? "";
		const rel = await host.badge.savePosterPng({
			posterId: currentPosterId.value,
			base64
		});
		ElMessage.success(`海报已保存：${rel}`);
		await loadPosters();
	} catch (err) {
		ElMessage.error(`截图失败：${err.message}`);
	} finally {
		capturing.value = false;
	}
}
/** 项4：数据源模板下载——默认 xlsx，下拉可选 csv/json；表头+示例行+填写说明由主进程生成 */
async function downloadTemplate(fmt = "xlsx") {
	try {
		const { base64, fileName } = await host.badge.templateDownload(fmt);
		const ext = fmt;
		const save = await host.os.pickSave({
			fileName,
			extensions: [ext === "json" ? "json" : ext]
		});
		if (!save) return;
		await host.os.writeBinary(save, base64);
		ElMessage.success(`模板已下载：${save}`);
	} catch (err) {
		ElMessage.error(`模板下载失败：${err.message}`);
	}
}
/** 下载 = 截图 + 下载；落盘位置由用户保存对话框决定。
*  门控（用户 2026-11-19）：生成后才可下载——不再自动触发生成。 */
var downloading = ref(false);
async function downloadPoster() {
	if (!currentGenerated.value) {
		ElMessage.warning("请先生成海报（下载 = 截图 + 下载，需先有 badge 副本）");
		return;
	}
	downloading.value = true;
	try {
		const base64 = (await captureDataUrl()).split(",")[1] ?? "";
		const poster = posters.value.find((row) => row._id === currentPosterId.value);
		const save = await host.os.pickSave({
			fileName: (poster?.name || "poster") + ".png",
			extensions: ["png"]
		});
		if (!save) return;
		await host.os.writeBinary(save, base64);
		ElMessage.success("已下载：" + save);
		await loadPosters();
	} catch (err) {
		ElMessage.error(`下载失败：${err.message}`);
	} finally {
		downloading.value = false;
	}
}
/** 预览与编辑共用：完整载入该海报的全部已知信息到工作区（回路完整） */
async function loadPosterIntoWorkspace(row) {
	if (row.source.htmlPath) {
		try {
			const { html } = await host.badge.readHtml(row.source.htmlPath);
			pastedHtml.value = html;
			statRows.value = toStatRows(row.statsSnapshot ?? [], []);
			const marks = Object.fromEntries((row.markCounts ?? []).map((m) => [m.url, m.count]));
			for (const r of statRows.value) r.matched = marks[r.url] ?? 0;
		} catch (err) {
			ElMessage.error("载入海报失败：" + err.message);
			return;
		}
		syncCsvFromRows();
	}
	posterName.value = row.name;
	badgeAttr.value = row.configSnapshot.badgeAttr || badgeAttr.value;
	clicksField.value = row.configSnapshot.clicksField || clicksField.value;
	posterWidth.value = row.configSnapshot.posterWidth || posterWidth.value;
	captureScale.value = row.configSnapshot.scale || captureScale.value;
	badgePositionText.value = String(row.configSnapshot.badgePositionText ?? "") || badgePositionText.value;
	badgePositionImage.value = String(row.configSnapshot.badgePositionImage ?? "") || badgePositionImage.value;
	currentPosterId.value = row._id;
	htmlPath.value = "";
	sourceMailId.value = row.source.type === "mail" ? row.source.mailId ?? null : null;
	if (row.outputs.badged) try {
		const { html: badged } = await host.badge.readHtml(row.outputs.badged);
		previewHtml.value = badged;
	} catch {}
	snapshotWorkspaceBaseline();
}
var metaBaseline = null;
var contentBaseline = null;
function takeBaseline() {
	return {
		name: posterName.value,
		badgeAttr: badgeAttr.value,
		posText: badgePositionText.value,
		posImage: badgePositionImage.value,
		clicksField: clicksField.value,
		html: pastedHtml.value,
		stats: pastedStats.value,
		rows: statRows.value.length
	};
}
function snapshotAll() {
	metaBaseline = takeBaseline();
	contentBaseline = takeBaseline();
}
/** 进入生成页（应用启动/新建/载入海报）时记录基线；生成成功也重置（生成即保存了内容与配置） */
function snapshotWorkspaceBaseline() {
	snapshotAll();
}
/** 工作区是否有未保存/未生成的修改 */
function workspaceDirty() {
	const cur = takeBaseline();
	const metaDirty = !metaBaseline || cur.name !== metaBaseline.name || cur.badgeAttr !== metaBaseline.badgeAttr || cur.posText !== metaBaseline.posText || cur.posImage !== metaBaseline.posImage || cur.clicksField !== metaBaseline.clicksField;
	const contentDirty = !contentBaseline || cur.html !== contentBaseline.html || cur.stats !== contentBaseline.stats || cur.rows !== contentBaseline.rows;
	return metaDirty || contentDirty;
}
/** 返回列表：dirty 时二次确认（保存并返回 / 不保存直接返回 / 留页），路由跳转由调用方（壳组件）执行 */
async function backToListConfirm() {
	if (!workspaceDirty()) return true;
	try {
		await ElMessageBox.confirm("当前工作区有未保存的修改（或已修改但未重新生成）。返回列表前要保存吗？", "未保存的修改", {
			type: "warning",
			confirmButtonText: "保存并返回",
			cancelButtonText: "不保存返回",
			distinguishCancelAndClose: true,
			closeOnClickModal: false,
			closeOnPressEscape: false
		});
		await savePosterMeta();
		return true;
	} catch (action) {
		if (action === "cancel") return true;
		return false;
	}
}
/** 清空海报工作区（不触配置/列表），并重置 dirty 基线 */
function clearPosterWorkspace() {
	posterName.value = "";
	htmlPath.value = "";
	pastedHtml.value = "";
	sourceMailId.value = null;
	statsFile.value = "";
	pastedStats.value = "";
	statRows.value = [];
	statsWarnings.value = [];
	definedMetrics.value = [];
	previewHtml.value = "";
	currentPosterId.value = "";
	imageFiles.value = [];
	snapshotWorkspaceBaseline();
}
/** 新建海报：工作区有内容（dirty 或已载入海报）时二次确认丢弃，确认后清空并返回 true */
async function startNewPosterConfirm() {
	if (workspaceDirty() || currentPosterId.value || hasHtml.value) try {
		await ElMessageBox.confirm("当前工作区有内容，新建海报会清空未保存的修改。确认继续吗？", "新建海报", {
			confirmButtonText: "确认新建",
			cancelButtonText: "取消",
			type: "warning",
			closeOnClickModal: false,
			closeOnPressEscape: false
		});
	} catch {
		return false;
	}
	clearPosterWorkspace();
	return true;
}
// tools/badge-studio/src/renderer/pages/GeneratePage.vue?vue&type=script&setup=true&lang.ts
var { withAsyncContext: _withAsyncContext$1, defineComponent: _defineComponent$2 } = window.SSHK;
var { createElementVNode: _createElementVNode$2, createCommentVNode: _createCommentVNode$2, unref: _unref$2, renderList: _renderList, Fragment: _Fragment, openBlock: _openBlock$2, createElementBlock: _createElementBlock$1, resolveComponent: _resolveComponent$2, createBlock: _createBlock$2, withCtx: _withCtx$2, createVNode: _createVNode$2, createTextVNode: _createTextVNode$2, toDisplayString: _toDisplayString$1, withModifiers: _withModifiers, isRef: _isRef$1, withKeys: _withKeys$1, normalizeClass: _normalizeClass, normalizeStyle: _normalizeStyle } = window.SSHK;
var _hoisted_1$1 = { class: "badge-grid" };
var _hoisted_2$1 = { class: "col" };
var _hoisted_3$1 = { class: "panel" };
var _hoisted_4$1 = {
	class: "cfg-row",
	style: { "margin-bottom": "8px" }
};
var _hoisted_5$1 = {
	key: 0,
	class: "recent-picker"
};
var _hoisted_6 = { class: "recent-opt" };
var _hoisted_7 = ["title"];
var _hoisted_8 = { class: "cfg-row" };
var _hoisted_9 = {
	class: "cfg-row editor-tool-row",
	style: { "margin-top": "6px" }
};
var _hoisted_10 = { class: "editor-tool-btns" };
var _hoisted_11 = { class: "panel" };
var _hoisted_12 = { class: "stats-toolbar" };
var _hoisted_13 = { class: "muted stats-origin" };
var _hoisted_14 = {
	key: 0,
	class: "image-list-panel"
};
var _hoisted_15 = { class: "panel-title" };
var _hoisted_16 = { class: "image-strip" };
var _hoisted_17 = ["onClick"];
var _hoisted_18 = ["title"];
var _hoisted_19 = {
	class: "cfg-row",
	style: { "margin-top": "6px" }
};
var _hoisted_20 = {
	key: 1,
	class: "warn"
};
var _hoisted_21 = {
	class: "cfg-row",
	style: { "margin-top": "8px" }
};
var _hoisted_22 = { class: "panel" };
var _hoisted_23 = {
	key: 0,
	style: { "margin-top": "6px" }
};
var _hoisted_24 = { class: "raw" };
var _hoisted_25 = { class: "col side-preview" };
var _hoisted_26 = { class: "panel" };
var _hoisted_27 = { class: "form-inline-row" };
var _hoisted_28 = { class: "form-inline-row" };
var _hoisted_29 = { class: "panel preview-panel" };
var _hoisted_30 = ["srcdoc"];
var _hoisted_31 = {
	key: 1,
	class: "preview-empty-centered"
};
var _hoisted_32 = { class: "preview-empty-title" };
/** Provider 默认模型作为常驻选项合并进模型下拉（组件联动远端列表） */
var GeneratePage_vue_vue_type_script_setup_true_lang_default = /*@__PURE__*/ _defineComponent$2({
	__name: "GeneratePage",
	async setup(__props) {
		let __temp, __restore;
		const { computed, nextTick, ref, watch } = window.SSHK;
		const { ElMessage, ElMessageBox } = window.SSHK.ep;
		const { CodeEditor, formatHtml, compactHtml } = ([__temp, __restore] = _withAsyncContext$1(() => window.SSHK.loadCodeEditor()), __temp = await __temp, __restore(), __temp);
		const { FormHint, openImageViewer, ProviderModelSelect } = window.SSHK.uiKit;
		const { Document, Delete } = window.SSHK.epIcons;
		const defaultModelExtra = computed(() => activeProvider.value?.model ? [activeProvider.value.model] : []);
		/** 海报名聚焦提示（用户 2026-11-18：保存时名字为空 → 自动展开配置并聚焦输入框） */
		const nameInputRef = ref(null);
		watch(nameAttention, () => {
			cfgOpen.value = ["cfg"];
			nextTick(() => nameInputRef.value?.focus());
		});
		/** E-T5：第二个工具零配置复用 @sshk/code-editor —— 统计表 JSON 只读视图 */
		const jsonViewOpen = ref(false);
		const statsJson = computed(() => JSON.stringify(statRows.value, null, 2));
		const cfgOpen = ref([]);
		const cfgCollapsed = computed(() => !cfgOpen.value.includes("cfg"));
		const textPositionLabel = computed(() => badgePositionOptions.find((o) => o.value === badgePositionText.value)?.label ?? "—");
		const imagePositionLabel = computed(() => badgePositionOptions.find((o) => o.value === badgePositionImage.value)?.label ?? "—");
		/**
		* Badge Studio——生成海报页：
		* 模板与布局从单文件原样迁移；状态/业务在 ../state（模块单例），
		* HTML 定位走 Monaco（真高亮 + 居中滚动），previewFrame 由页面绑定、壳的截图按钮消费。
		*/
		const { editorRef: htmlEditorRef, search: htmlSearch, searchPos: htmlSearchPos, locate: locateInHtml } = useMonacoSearch();
		/** 函数式 ref：模板 CodeEditor 实例透传给 composable（字符串 ref 在无 locate 消费者时触发 noUnusedLocals） */
		function bindHtmlEditor(el) {
			htmlEditorRef.value = el;
		}
		/** 项3：格式化 / 压缩编辑器里的 HTML（仅改编辑区内容，不写回源文件） */
		async function applyFormat() {
			const before = pastedHtml.value;
			const next = await formatHtml(before);
			if (next === before) {
				ElMessage.info("HTML 已是格式化状态或内容不完整，未做改动");
				return;
			}
			pastedHtml.value = next;
			ElMessage.success("已格式化，长行现已换行便于查看与修改");
		}
		function applyCompact() {
			const before = pastedHtml.value;
			const next = compactHtml(before);
			if (next === before) {
				ElMessage.info("HTML 已是压缩状态");
				return;
			}
			pastedHtml.value = next;
			ElMessage.success("已压缩 HTML（保留 <pre>/<code> 原文）");
		}
		/** 项5：清空表格二次确认（误点保护；清空只影响工作区 CSV 与表格，不动源文件） */
		function askClearRows() {
			if (!hasStats.value) return;
			ElMessageBox.confirm(`确定清空当前 ${statRows.value.length} 行数据？此操作只影响工作区表格与上方 CSV 文本，不会修改源文件；清空后不可撤销。`, "清空表格确认", {
				type: "warning",
				confirmButtonText: "确认清空",
				cancelButtonText: "取消",
				closeOnClickModal: false,
				closeOnPressEscape: false
			}).then(() => {
				clearRows();
				ElMessage.success("表格已清空");
			}).catch(() => {});
		}
		/** 用户 2026-11-18：最近使用的三种危险操作一律二次确认（清空选择框/清空下拉/单项删除） */
		function confirmAction(title, message, action) {
			ElMessageBox.confirm(message, title, {
				type: "warning",
				confirmButtonText: "确认",
				cancelButtonText: "取消",
				closeOnClickModal: false,
				closeOnPressEscape: false
			}).then(() => void action()).catch(() => {});
		}
		/** 清空选择框：清除已选 + HTML 内容（回调 v='' 时触发；二次确认后生效） */
		function askClearHtmlSelection() {
			confirmAction("清空 HTML 选择", "确定清除当前 HTML 选择吗？已选文件与编辑区中的 HTML 内容都会被清空，且不可撤销（不会删除源文件）。", () => {
				clearHtmlSelection();
				ElMessage.success("已清除 HTML 选择及内容");
			});
		}
		/** 清空下拉：删除所有最近使用记录（二次确认后生效） */
		function askClearRecent() {
			if (!recentHtmls.value.length) return;
			confirmAction("清空最近使用", `确定删除全部 ${recentHtmls.value.length} 条「最近使用」记录吗？只清历史记录，不影响当前编辑区内容，且不可撤销。`, async () => {
				await clearRecent();
			});
		}
		/** 单项删除最近使用记录（二次确认后生效） */
		function askRemoveRecent(item) {
			confirmAction("删除该记录", `确定从「最近使用」中删除「${item.name}」吗？只清历史记录，不影响当前编辑区内容，且不可撤销。`, async () => {
				await removeRecent(item);
			});
		}
		return (_ctx, _cache) => {
			const _component_el_option = _resolveComponent$2("el-option");
			const _component_el_select = _resolveComponent$2("el-select");
			const _component_el_button = _resolveComponent$2("el-button");
			const _component_el_icon = _resolveComponent$2("el-icon");
			const _component_el_input = _resolveComponent$2("el-input");
			const _component_el_image = _resolveComponent$2("el-image");
			const _component_el_table_column = _resolveComponent$2("el-table-column");
			const _component_el_tag = _resolveComponent$2("el-tag");
			const _component_el_tooltip = _resolveComponent$2("el-tooltip");
			const _component_el_input_number = _resolveComponent$2("el-input-number");
			const _component_el_table = _resolveComponent$2("el-table");
			const _component_el_radio_button = _resolveComponent$2("el-radio-button");
			const _component_el_radio_group = _resolveComponent$2("el-radio-group");
			const _component_el_form_item = _resolveComponent$2("el-form-item");
			const _component_el_form = _resolveComponent$2("el-form");
			const _component_el_collapse_item = _resolveComponent$2("el-collapse-item");
			const _component_el_collapse = _resolveComponent$2("el-collapse");
			const _component_el_dialog = _resolveComponent$2("el-dialog");
			return _openBlock$2(), _createElementBlock$1("div", _hoisted_1$1, [
				_createElementVNode$2("div", _hoisted_2$1, [
					_createElementVNode$2("div", _hoisted_3$1, [
						_cache[27] || (_cache[27] = _createElementVNode$2("div", { class: "panel-title" }, "邮件 HTML（只读，不修改原文件）", -1)),
						_createCommentVNode$2(" N5 源邮件衍生：从 EDM 选择源 HTML，打标后源邮件重生成会提示「重新打标」 "),
						_createElementVNode$2("div", _hoisted_4$1, [_createVNode$2(_component_el_select, {
							size: "small",
							clearable: "",
							filterable: "",
							placeholder: "从 EDM 邮件选择源（源邮件重新生成后提示重新打标）",
							style: { "flex": "1" },
							"model-value": _unref$2(sourceMailId) ?? "",
							loading: _unref$2(edmMailsLoading),
							onVisibleChange: _cache[0] || (_cache[0] = (v) => {
								if (v && _unref$2(edmMails).length === 0) _unref$2(loadEdmMails)();
							}),
							onChange: _cache[1] || (_cache[1] = (v) => {
								const m = _unref$2(edmMails).find((x) => x._id === v);
								if (m) _unref$2(pickEdmMail)(m);
								else _unref$2(clearSourceMail)();
							})
						}, {
							default: _withCtx$2(() => [(_openBlock$2(true), _createElementBlock$1(_Fragment, null, _renderList(_unref$2(edmMails), (m) => {
								return _openBlock$2(), _createBlock$2(_component_el_option, {
									key: m._id,
									label: m.name,
									value: m._id
								}, null, 8, ["label", "value"]);
							}), 128))]),
							_: 1
						}, 8, ["model-value", "loading"]), _createVNode$2(_component_el_button, {
							size: "small",
							loading: _unref$2(edmMailsLoading),
							onClick: _cache[2] || (_cache[2] = ($event) => void _unref$2(loadEdmMails)())
						}, {
							default: _withCtx$2(() => [..._cache[21] || (_cache[21] = [_createTextVNode$2("刷新邮件", -1)])]),
							_: 1
						}, 8, ["loading"])]),
						_createCommentVNode$2(" 最近使用：下拉即选择器（项1）——每项尾部删除 icon 单删，下拉右侧清空按钮；底部标签行已去掉 "),
						_unref$2(recentHtmls).length > 0 ? (_openBlock$2(), _createElementBlock$1("div", _hoisted_5$1, [_createVNode$2(_component_el_select, {
							size: "small",
							clearable: "",
							placeholder: "最近使用 · 点选重新载入历史文件",
							class: "recent-select",
							"model-value": _unref$2(htmlPath),
							onChange: _cache[3] || (_cache[3] = (v) => {
								const item = _unref$2(recentHtmls).find((r) => r.path === v);
								if (item) _unref$2(useRecent)(item);
								else if (!v) askClearHtmlSelection();
							})
						}, {
							default: _withCtx$2(() => [(_openBlock$2(true), _createElementBlock$1(_Fragment, null, _renderList(_unref$2(recentHtmls), (r) => {
								return _openBlock$2(), _createBlock$2(_component_el_option, {
									key: r.path,
									label: r.name,
									value: r.path
								}, {
									default: _withCtx$2(() => [_createElementVNode$2("span", _hoisted_6, [_createElementVNode$2("span", {
										class: "recent-opt-name",
										title: r.path
									}, _toDisplayString$1(r.name), 9, _hoisted_7), _createVNode$2(_component_el_icon, {
										class: "recent-opt-del",
										title: "删除该记录",
										onClick: _withModifiers(($event) => askRemoveRecent(r), ["stop"])
									}, {
										default: _withCtx$2(() => [_createVNode$2(_unref$2(Delete))]),
										_: 1
									}, 8, ["onClick"])])]),
									_: 2
								}, 1032, ["label", "value"]);
							}), 128))]),
							_: 1
						}, 8, ["model-value"]), _createVNode$2(_component_el_button, {
							size: "small",
							type: "danger",
							plain: "",
							title: "清空全部历史记录",
							onClick: askClearRecent
						}, {
							default: _withCtx$2(() => [..._cache[22] || (_cache[22] = [_createTextVNode$2("清空", -1)])]),
							_: 1
						})])) : _createCommentVNode$2("v-if", true),
						_createElementVNode$2("div", _hoisted_8, [
							_createVNode$2(_component_el_input, {
								modelValue: _unref$2(htmlSearch),
								"onUpdate:modelValue": _cache[4] || (_cache[4] = ($event) => _isRef$1(htmlSearch) ? htmlSearch.value = $event : null),
								size: "small",
								clearable: "",
								placeholder: "在 HTML 中搜索（url 片段 / 文字 / 属性名）",
								style: { "flex": "1" },
								onKeydown: _cache[5] || (_cache[5] = _withKeys$1(($event) => _unref$2(locateInHtml)(""), ["enter"]))
							}, null, 8, ["modelValue"]),
							_createVNode$2(_component_el_button, {
								size: "small",
								onClick: _cache[6] || (_cache[6] = ($event) => _unref$2(locateInHtml)(_unref$2(htmlSearch)))
							}, {
								default: _withCtx$2(() => [..._cache[23] || (_cache[23] = [_createTextVNode$2("查找下一个", -1)])]),
								_: 1
							}),
							_createCommentVNode$2(" 常驻占位：宽度预留、不可见，首次命中不挤动布局（2026-11-16 用户反馈） "),
							_createElementVNode$2("span", { class: _normalizeClass(["muted search-pos", { on: _unref$2(htmlSearchPos) }]) }, _toDisplayString$1(_unref$2(htmlSearchPos) ? `第 ${_unref$2(htmlSearchPos).index} / ${_unref$2(htmlSearchPos).total} 处` : "—"), 3)
						]),
						_createVNode$2(_unref$2(CodeEditor), {
							ref: bindHtmlEditor,
							modelValue: _unref$2(pastedHtml),
							"onUpdate:modelValue": _cache[7] || (_cache[7] = ($event) => _isRef$1(pastedHtml) ? pastedHtml.value = $event : null),
							language: "html",
							height: "300px"
						}, null, 8, ["modelValue"]),
						_createCommentVNode$2(" 项3：压缩 HTML 单行无高亮 → 一键格式化 / 压缩，仅改编辑区内容，不落盘原文件 "),
						_createCommentVNode$2(" 用户约定：工具栏按钮统一居右——说明文字占左侧剩余空间，按钮组贴右 "),
						_createElementVNode$2("div", _hoisted_9, [_cache[26] || (_cache[26] = _createElementVNode$2("span", { class: "muted" }, "压缩 HTML 换行后即可正常高亮编辑；仅影响编辑区，不修改原文件", -1)), _createElementVNode$2("div", _hoisted_10, [_createVNode$2(_component_el_button, {
							size: "small",
							type: "primary",
							plain: "",
							disabled: !_unref$2(pastedHtml),
							onClick: applyFormat
						}, {
							default: _withCtx$2(() => [..._cache[24] || (_cache[24] = [_createTextVNode$2("格式化", -1)])]),
							_: 1
						}, 8, ["disabled"]), _createVNode$2(_component_el_button, {
							size: "small",
							type: "warning",
							plain: "",
							disabled: !_unref$2(pastedHtml),
							onClick: applyCompact
						}, {
							default: _withCtx$2(() => [..._cache[25] || (_cache[25] = [_createTextVNode$2("压缩", -1)])]),
							_: 1
						}, 8, ["disabled"])])])
					]),
					_createElementVNode$2("div", _hoisted_11, [
						_cache[40] || (_cache[40] = _createElementVNode$2("div", { class: "panel-title" }, "点击统计 · 三种来源统一进可编辑表格", -1)),
						_createVNode$2(_unref$2(CodeEditor), {
							modelValue: _unref$2(pastedStats),
							"onUpdate:modelValue": _cache[8] || (_cache[8] = ($event) => _isRef$1(pastedStats) ? pastedStats.value = $event : null),
							language: "csv",
							height: "110px"
						}, null, 8, ["modelValue"]),
						_createVNode$2(_unref$2(FormHint), { class: "csv-hint" }, {
							default: _withCtx$2(() => [..._cache[28] || (_cache[28] = [_createTextVNode$2("格式：url,clicks,…；粘贴后点「解析文本」进表格。CSV 高亮为共享编辑器 csv 语言。", -1)])]),
							_: 1
						}),
						_createCommentVNode$2(" 项5：按钮精简文案一行 + 彩色化 + 间距收紧；清空带行数并二次确认 "),
						_createElementVNode$2("div", _hoisted_12, [
							_createVNode$2(_component_el_button, {
								size: "small",
								type: "primary",
								plain: "",
								onClick: _unref$2(parsePastedStats)
							}, {
								default: _withCtx$2(() => [..._cache[29] || (_cache[29] = [_createTextVNode$2("解析文本", -1)])]),
								_: 1
							}, 8, ["onClick"]),
							_createVNode$2(_component_el_button, {
								size: "small",
								type: "success",
								plain: "",
								onClick: _unref$2(pickImages)
							}, {
								default: _withCtx$2(() => [..._cache[30] || (_cache[30] = [_createTextVNode$2("选择图片", -1)])]),
								_: 1
							}, 8, ["onClick"]),
							_createVNode$2(_component_el_button, {
								size: "small",
								type: "primary",
								plain: "",
								onClick: _unref$2(addRow)
							}, {
								default: _withCtx$2(() => [..._cache[31] || (_cache[31] = [_createTextVNode$2("新增一行", -1)])]),
								_: 1
							}, 8, ["onClick"]),
							_createVNode$2(_component_el_button, {
								size: "small",
								type: "info",
								plain: "",
								icon: _unref$2(Document),
								onClick: _cache[9] || (_cache[9] = ($event) => jsonViewOpen.value = true)
							}, {
								default: _withCtx$2(() => [..._cache[32] || (_cache[32] = [_createTextVNode$2("JSON", -1)])]),
								_: 1
							}, 8, ["icon"]),
							_createVNode$2(_component_el_button, {
								size: "small",
								type: "danger",
								plain: "",
								disabled: !_unref$2(hasStats),
								onClick: askClearRows
							}, {
								default: _withCtx$2(() => [_createTextVNode$2("清空（" + _toDisplayString$1(_unref$2(statRows).length) + "）", 1)]),
								_: 1
							}, 8, ["disabled"]),
							_createElementVNode$2("span", _hoisted_13, _toDisplayString$1(_unref$2(statsFile) ? `来自 ${_unref$2(statsFile).split(/[\\/]/).pop()}` : `共 ${_unref$2(statRows).length} 行`), 1)
						]),
						_unref$2(imageFiles).length ? (_openBlock$2(), _createElementBlock$1("div", _hoisted_14, [
							_createElementVNode$2("div", _hoisted_15, "已选图片（" + _toDisplayString$1(_unref$2(imageFiles).length) + " 张）· 点图放大核对内容", 1),
							_createElementVNode$2("div", _hoisted_16, [(_openBlock$2(true), _createElementBlock$1(_Fragment, null, _renderList(_unref$2(imageFiles), (file, index) => {
								return _openBlock$2(), _createElementBlock$1("div", {
									key: file,
									class: "image-item"
								}, [
									_createVNode$2(_component_el_image, {
										src: _unref$2(imageThumbs)[file] ?? "",
										fit: "cover",
										class: "image-thumb",
										onClick: ($event) => _unref$2(openImageViewer)({
											sources: _unref$2(previewList),
											index
										}),
										onError: () => _unref$2(loadThumb)(file)
									}, {
										error: _withCtx$2(() => [_createElementVNode$2("div", {
											class: "image-thumb-fallback",
											onClick: () => _unref$2(loadThumb)(file)
										}, "加载", 8, _hoisted_17)]),
										_: 2
									}, 1032, [
										"src",
										"onClick",
										"onError"
									]),
									_createVNode$2(_component_el_button, {
										class: "image-remove",
										size: "small",
										text: "",
										type: "danger",
										onClick: ($event) => _unref$2(imageFiles).splice(index, 1)
									}, {
										default: _withCtx$2(() => [..._cache[33] || (_cache[33] = [_createTextVNode$2("×", -1)])]),
										_: 1
									}, 8, ["onClick"]),
									_createElementVNode$2("span", {
										class: "image-name",
										title: file
									}, _toDisplayString$1(file.split(/[\\/]/).pop()), 9, _hoisted_18)
								]);
							}), 128))]),
							_createElementVNode$2("div", _hoisted_19, [_createVNode$2(_component_el_button, {
								size: "small",
								type: "primary",
								loading: _unref$2(recognizing),
								disabled: _unref$2(vision).provider === "manual",
								onClick: _unref$2(recognizeImages)
							}, {
								default: _withCtx$2(() => [_createTextVNode$2(" 识别并追加到表格（" + _toDisplayString$1(_unref$2(imageFiles).length) + " 张） ", 1)]),
								_: 1
							}, 8, [
								"loading",
								"disabled",
								"onClick"
							])])
						])) : _createCommentVNode$2("v-if", true),
						_unref$2(statsWarnings).length ? (_openBlock$2(), _createElementBlock$1("div", _hoisted_20, _toDisplayString$1(_unref$2(statsWarnings).join("；")), 1)) : _createCommentVNode$2("v-if", true),
						_unref$2(hasStats) ? (_openBlock$2(), _createBlock$2(_component_el_table, {
							key: 2,
							data: _unref$2(statRows),
							size: "small",
							"max-height": "260",
							class: "stat-table"
						}, {
							default: _withCtx$2(() => [
								_createVNode$2(_component_el_table_column, {
									type: "index",
									label: "序号",
									width: "58",
									align: "center"
								}),
								_createVNode$2(_component_el_table_column, {
									label: "URL",
									"min-width": "180"
								}, {
									default: _withCtx$2(({ row }) => [_createVNode$2(_component_el_input, {
										clearable: "",
										modelValue: row.url,
										"onUpdate:modelValue": ($event) => row.url = $event,
										size: "small",
										onInput: _unref$2(syncCsvFromRows)
									}, null, 8, [
										"modelValue",
										"onUpdate:modelValue",
										"onInput"
									])]),
									_: 1
								}),
								_createCommentVNode$2(" 项6：标记列移到 URL 后，便于逐行核对 "),
								_createVNode$2(_component_el_table_column, {
									label: "标记",
									width: "78",
									align: "center"
								}, {
									default: _withCtx$2(({ row }) => [row.matched === void 0 ? (_openBlock$2(), _createElementBlock$1(_Fragment, { key: 0 }, [_createTextVNode$2("—")], 64)) : row.matched > 0 ? (_openBlock$2(), _createBlock$2(_component_el_tag, {
										key: 1,
										size: "small",
										type: "success"
									}, {
										default: _withCtx$2(() => [_createTextVNode$2(_toDisplayString$1(row.matched), 1)]),
										_: 2
									}, 1024)) : (_openBlock$2(), _createBlock$2(_component_el_tooltip, {
										key: 2,
										content: "该 URL 未被标记，点定位检查",
										placement: "top"
									}, {
										default: _withCtx$2(() => [_createVNode$2(_component_el_tag, {
											size: "small",
											type: "danger",
											style: { "cursor": "pointer" },
											onClick: ($event) => _unref$2(locateInHtml)(row.url)
										}, {
											default: _withCtx$2(() => [..._cache[34] || (_cache[34] = [_createTextVNode$2("0 定位", -1)])]),
											_: 1
										}, 8, ["onClick"])]),
										_: 2
									}, 1024))]),
									_: 1
								}),
								_createVNode$2(_component_el_table_column, {
									label: "clicks",
									width: "112"
								}, {
									default: _withCtx$2(({ row }) => [_createVNode$2(_component_el_input_number, {
										modelValue: row.clicks,
										"onUpdate:modelValue": ($event) => row.clicks = $event,
										size: "small",
										min: 0,
										controls: false,
										class: "num-cell",
										onChange: _unref$2(syncCsvFromRows)
									}, null, 8, [
										"modelValue",
										"onUpdate:modelValue",
										"onChange"
									])]),
									_: 1
								}),
								_createVNode$2(_component_el_table_column, {
									label: "totalClicks",
									width: "120"
								}, {
									default: _withCtx$2(({ row }) => [_createVNode$2(_component_el_input_number, {
										modelValue: row.totalClicks,
										"onUpdate:modelValue": ($event) => row.totalClicks = $event,
										size: "small",
										min: 0,
										controls: false,
										class: "num-cell",
										onChange: _unref$2(syncCsvFromRows)
									}, null, 8, [
										"modelValue",
										"onUpdate:modelValue",
										"onChange"
									])]),
									_: 1
								}),
								(_openBlock$2(true), _createElementBlock$1(_Fragment, null, _renderList(_unref$2(customMetricKeys), (key) => {
									return _openBlock$2(), _createBlock$2(_component_el_table_column, {
										key,
										"min-width": "100"
									}, {
										header: _withCtx$2(() => [_createElementVNode$2("span", null, _toDisplayString$1(key), 1), _createVNode$2(_component_el_button, {
											size: "small",
											text: "",
											type: "danger",
											title: "移除该列",
											onClick: ($event) => _unref$2(removeMetric)(key)
										}, {
											default: _withCtx$2(() => [..._cache[35] || (_cache[35] = [_createTextVNode$2("×", -1)])]),
											_: 1
										}, 8, ["onClick"])]),
										default: _withCtx$2(({ row }) => [_createVNode$2(_component_el_input, {
											clearable: "",
											"model-value": _unref$2(metricOf)(row, key),
											size: "small",
											onInput: (v) => _unref$2(setMetric)(row, key, v)
										}, null, 8, ["model-value", "onInput"])]),
										_: 2
									}, 1024);
								}), 128)),
								_createVNode$2(_component_el_table_column, {
									label: "操作",
									width: "70",
									fixed: "right"
								}, {
									default: _withCtx$2(({ $index }) => [_createVNode$2(_component_el_button, {
										size: "small",
										text: "",
										type: "danger",
										onClick: ($event) => _unref$2(removeRow)($index)
									}, {
										default: _withCtx$2(() => [..._cache[36] || (_cache[36] = [_createTextVNode$2("删除", -1)])]),
										_: 1
									}, 8, ["onClick"])]),
									_: 1
								})
							]),
							_: 1
						}, 8, ["data"])) : _createCommentVNode$2("v-if", true),
						_createElementVNode$2("div", _hoisted_21, [
							_createVNode$2(_component_el_input, {
								clearable: "",
								modelValue: _unref$2(newMetricKey),
								"onUpdate:modelValue": _cache[10] || (_cache[10] = ($event) => _isRef$1(newMetricKey) ? newMetricKey.value = $event : null),
								size: "small",
								placeholder: "自定义数值列名，如 uv / 下单数",
								style: { "max-width": "200px" }
							}, null, 8, ["modelValue"]),
							_createVNode$2(_component_el_button, {
								size: "small",
								onClick: _unref$2(addMetric)
							}, {
								default: _withCtx$2(() => [..._cache[37] || (_cache[37] = [_createTextVNode$2("新增数值列", -1)])]),
								_: 1
							}, 8, ["onClick"]),
							_cache[38] || (_cache[38] = _createElementVNode$2("span", { class: "muted" }, "表格改动会同步回上方 CSV 文本", -1))
						]),
						_createVNode$2(_unref$2(FormHint), null, {
							default: _withCtx$2(() => [..._cache[39] || (_cache[39] = [_createTextVNode$2("识别结果可能把 5 认成 S、0 认成 O；请在表格里逐格核对后再生成，识别结果不会自动生效。", -1)])]),
							_: 1
						})
					]),
					_createElementVNode$2("div", _hoisted_22, [
						_cache[48] || (_cache[48] = _createElementVNode$2("div", { class: "panel-title" }, "识别配置（就地修改，保存为默认后重启沿用）", -1)),
						_createCommentVNode$2(" label 等宽对齐 = el-form label-width=\"auto\"（用户 2026-11-19 澄清的规范做法，勿用固定 px） "),
						_createVNode$2(_component_el_form, {
							"label-width": "auto",
							class: "vision-cfg"
						}, {
							default: _withCtx$2(() => [
								_createVNode$2(_component_el_form_item, { label: "识别方式" }, {
									default: _withCtx$2(() => [_createVNode$2(_component_el_radio_group, {
										modelValue: _unref$2(vision).provider,
										"onUpdate:modelValue": _cache[11] || (_cache[11] = ($event) => _unref$2(vision).provider = $event),
										size: "small"
									}, {
										default: _withCtx$2(() => [_createVNode$2(_component_el_radio_button, { value: "cloud" }, {
											default: _withCtx$2(() => [..._cache[41] || (_cache[41] = [_createTextVNode$2("云端模型", -1)])]),
											_: 1
										}), _createVNode$2(_component_el_radio_button, { value: "manual" }, {
											default: _withCtx$2(() => [..._cache[42] || (_cache[42] = [_createTextVNode$2("仅人工校对", -1)])]),
											_: 1
										})]),
										_: 1
									}, 8, ["modelValue"])]),
									_: 1
								}),
								_unref$2(vision).provider === "cloud" ? (_openBlock$2(), _createElementBlock$1(_Fragment, { key: 0 }, [_createCommentVNode$2(" 厂商+模型联动统一走 ui-kit ProviderModelSelect（2026-12-03），交互/结果与 EDM 导入等一致 "), _createVNode$2(_unref$2(ProviderModelSelect), {
									"provider-id": _unref$2(visionProviderId),
									"onUpdate:providerId": _cache[12] || (_cache[12] = ($event) => _isRef$1(visionProviderId) ? visionProviderId.value = $event : null),
									model: _unref$2(visionModel),
									"onUpdate:model": _cache[13] || (_cache[13] = ($event) => _isRef$1(visionModel) ? visionModel.value = $event : null),
									"provider-label": "Provider",
									"load-providers": _unref$2(loadProvidersForSelect),
									"load-models": _unref$2(loadModelsForSelect),
									"extra-models": _unref$2(defaultModelExtra)
								}, {
									hint: _withCtx$2(() => [..._cache[43] || (_cache[43] = [_createTextVNode$2("端点与密钥来自「模型管理」的同一份 Provider；拉取失败可直接手动输入模型名", -1)])]),
									_: 1
								}, 8, [
									"provider-id",
									"model",
									"load-providers",
									"load-models",
									"extra-models"
								])], 64)) : (_openBlock$2(), _createBlock$2(_unref$2(FormHint), { key: 1 }, {
									default: _withCtx$2(() => [..._cache[44] || (_cache[44] = [_createTextVNode$2(" 仅人工校对：直接在上方粘贴 CSV，或点「新增一行 / 新增数值列」在表格里录入。 ", -1)])]),
									_: 1
								})),
								_unref$2(vision).provider !== "manual" ? (_openBlock$2(), _createBlock$2(_component_el_form_item, {
									key: 2,
									class: "vision-cfg-save"
								}, {
									default: _withCtx$2(() => [_cache[46] || (_cache[46] = _createElementVNode$2("span", { class: "muted" }, "不保存则本次会话内有效", -1)), _createVNode$2(_component_el_button, {
										size: "small",
										onClick: _unref$2(saveVisionConfig)
									}, {
										default: _withCtx$2(() => [..._cache[45] || (_cache[45] = [_createTextVNode$2("保存为默认配置", -1)])]),
										_: 1
									}, 8, ["onClick"])]),
									_: 1
								})) : _createCommentVNode$2("v-if", true)
							]),
							_: 1
						}),
						_unref$2(visionRaw) ? (_openBlock$2(), _createElementBlock$1("details", _hoisted_23, [_cache[47] || (_cache[47] = _createElementVNode$2("summary", {
							class: "muted",
							style: { "cursor": "pointer" }
						}, "查看识别原文", -1)), _createElementVNode$2("pre", _hoisted_24, _toDisplayString$1(_unref$2(visionRaw)), 1)])) : _createCommentVNode$2("v-if", true)
					])
				]),
				_createElementVNode$2("div", _hoisted_25, [_createElementVNode$2("div", _hoisted_26, [_createCommentVNode$2(" 表单布局按项目约定（el-form label-width=auto）统一；折叠给下方预览腾空间（2026-11-17 用户反馈） "), _createVNode$2(_component_el_collapse, {
					modelValue: _unref$2(cfgOpen),
					"onUpdate:modelValue": _cache[19] || (_cache[19] = ($event) => _isRef$1(cfgOpen) ? cfgOpen.value = $event : null),
					class: "badge-cfg"
				}, {
					default: _withCtx$2(() => [_createVNode$2(_component_el_collapse_item, { name: "cfg" }, {
						title: _withCtx$2(() => [_cache[49] || (_cache[49] = _createElementVNode$2("span", { class: "panel-title cfg-title" }, "badge 配置（作用于预览与生成）", -1)), _createElementVNode$2("span", { class: _normalizeClass(["muted cfg-summary", { on: _unref$2(cfgCollapsed) }]) }, _toDisplayString$1(_unref$2(badgeAttr)) + " · " + _toDisplayString$1(_unref$2(textPositionLabel)) + "/" + _toDisplayString$1(_unref$2(imagePositionLabel)) + " · 列 " + _toDisplayString$1(_unref$2(clicksField) || "—"), 3)]),
						default: _withCtx$2(() => [_createVNode$2(_component_el_form, {
							"label-width": "auto",
							size: "small",
							class: "badge-cfg-form"
						}, {
							default: _withCtx$2(() => [
								_createElementVNode$2("div", _hoisted_27, [_createVNode$2(_component_el_form_item, {
									label: "海报名",
									required: "",
									class: "grow-item"
								}, {
									default: _withCtx$2(() => [_createVNode$2(_component_el_input, {
										ref_key: "nameInputRef",
										ref: nameInputRef,
										clearable: "",
										modelValue: _unref$2(posterName),
										"onUpdate:modelValue": _cache[14] || (_cache[14] = ($event) => _isRef$1(posterName) ? posterName.value = $event : null),
										placeholder: "海报名称（必填；列表与导出文件名）"
									}, null, 8, ["modelValue"])]),
									_: 1
								}), _createVNode$2(_component_el_form_item, {
									label: "属性名",
									class: "grow-item"
								}, {
									default: _withCtx$2(() => [_createVNode$2(_component_el_input, {
										clearable: "",
										modelValue: _unref$2(badgeAttr),
										"onUpdate:modelValue": _cache[15] || (_cache[15] = ($event) => _isRef$1(badgeAttr) ? badgeAttr.value = $event : null)
									}, null, 8, ["modelValue"])]),
									_: 1
								})]),
								_createElementVNode$2("div", _hoisted_28, [_createVNode$2(_component_el_form_item, {
									label: "文本位置",
									class: "grow-item"
								}, {
									default: _withCtx$2(() => [_createVNode$2(_component_el_select, {
										modelValue: _unref$2(badgePositionText),
										"onUpdate:modelValue": _cache[16] || (_cache[16] = ($event) => _isRef$1(badgePositionText) ? badgePositionText.value = $event : null)
									}, {
										default: _withCtx$2(() => [(_openBlock$2(true), _createElementBlock$1(_Fragment, null, _renderList(_unref$2(badgePositionOptions), (opt) => {
											return _openBlock$2(), _createBlock$2(_component_el_option, {
												key: opt.value,
												label: opt.label,
												value: opt.value
											}, null, 8, ["label", "value"]);
										}), 128))]),
										_: 1
									}, 8, ["modelValue"])]),
									_: 1
								}), _createVNode$2(_component_el_form_item, {
									label: "图片位置",
									class: "grow-item"
								}, {
									default: _withCtx$2(() => [_createVNode$2(_component_el_select, {
										modelValue: _unref$2(badgePositionImage),
										"onUpdate:modelValue": _cache[17] || (_cache[17] = ($event) => _isRef$1(badgePositionImage) ? badgePositionImage.value = $event : null)
									}, {
										default: _withCtx$2(() => [(_openBlock$2(true), _createElementBlock$1(_Fragment, null, _renderList(_unref$2(badgePositionOptions), (opt) => {
											return _openBlock$2(), _createBlock$2(_component_el_option, {
												key: opt.value,
												label: opt.label,
												value: opt.value
											}, null, 8, ["label", "value"]);
										}), 128))]),
										_: 1
									}, 8, ["modelValue"])]),
									_: 1
								})]),
								_createVNode$2(_component_el_form_item, {
									label: " ",
									class: "pos-hint-item"
								}, {
									default: _withCtx$2(() => [_createVNode$2(_unref$2(FormHint), null, {
										default: _withCtx$2(() => [..._cache[50] || (_cache[50] = [_createTextVNode$2("生成时写入 data-badge-position；<a> 上手写的属性优先", -1)])]),
										_: 1
									})]),
									_: 1
								}),
								_createVNode$2(_component_el_form_item, { label: "数值列" }, {
									default: _withCtx$2(() => [_createVNode$2(_component_el_select, {
										modelValue: _unref$2(clicksField),
										"onUpdate:modelValue": _cache[18] || (_cache[18] = ($event) => _isRef$1(clicksField) ? clicksField.value = $event : null),
										filterable: "",
										"allow-create": "",
										"default-first-option": "",
										placeholder: "选择或输入自定义列名"
									}, {
										default: _withCtx$2(() => [(_openBlock$2(true), _createElementBlock$1(_Fragment, null, _renderList(_unref$2(fieldOptions), (field) => {
											return _openBlock$2(), _createBlock$2(_component_el_option, {
												key: field,
												label: field,
												value: field
											}, null, 8, ["label", "value"]);
										}), 128))]),
										_: 1
									}, 8, ["modelValue"]), _cache[51] || (_cache[51] = _createElementVNode$2("div", { class: "muted pos-note" }, "内置两列或左侧表格里的任意自定义数值列", -1))]),
									_: 1
								})
							]),
							_: 1
						})]),
						_: 1
					})]),
					_: 1
				}, 8, ["modelValue"])]), _createElementVNode$2("div", _hoisted_29, [_createCommentVNode$2(" 空状态：标题与提示合并居中展示（用户 2026-11-17 反馈：两处文案分开不够友好）；\n             有预览时标题回到顶部，iframe 撑满 "), _unref$2(previewHtml) ? (_openBlock$2(), _createElementBlock$1(_Fragment, { key: 0 }, [_createCommentVNode$2(" 用户 2026-11-18：生成后不再显示「badge 副本预览」标题行，iframe 直接撑满预览区 "), _createElementVNode$2("iframe", {
					ref: (el) => {
						previewFrame.value = el;
					},
					class: "preview-frame",
					style: _normalizeStyle({ width: _unref$2(posterWidth) + "px" }),
					srcdoc: _unref$2(previewHtml),
					sandbox: "allow-same-origin allow-scripts"
				}, null, 12, _hoisted_30)], 64)) : (_openBlock$2(), _createElementBlock$1("div", _hoisted_31, [_createElementVNode$2("span", _hoisted_32, "badge 副本预览（" + _toDisplayString$1(_unref$2(posterWidth)) + "px）", 1), _cache[52] || (_cache[52] = _createElementVNode$2("span", { class: "preview-empty-hint" }, "生成后在此预览 badge 副本", -1))]))])]),
				_createVNode$2(_component_el_dialog, {
					modelValue: _unref$2(jsonViewOpen),
					"onUpdate:modelValue": _cache[20] || (_cache[20] = ($event) => _isRef$1(jsonViewOpen) ? jsonViewOpen.value = $event : null),
					title: "点击统计 · JSON（只读）",
					width: "720px",
					"destroy-on-close": "",
					"close-on-click-modal": false,
					"close-on-press-escape": false
				}, {
					default: _withCtx$2(() => [_createVNode$2(_unref$2(CodeEditor), {
						"model-value": _unref$2(statsJson),
						language: "json",
						height: "420px",
						readonly: ""
					}, null, 8, ["model-value"])]),
					_: 1
				}, 8, ["modelValue"])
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
// tools/badge-studio/src/renderer/pages/GeneratePage.vue
var GeneratePage_default = /*#__PURE__*/ _plugin_vue_export_helper_default(GeneratePage_vue_vue_type_script_setup_true_lang_default, [["__scopeId", "data-v-54d6add1"]]);
// tools/badge-studio/src/renderer/pages/PostersPage.vue?vue&type=script&setup=true&lang.ts
var { defineComponent: _defineComponent$1 } = window.SSHK;
var { createCommentVNode: _createCommentVNode$1, unref: _unref$1, resolveComponent: _resolveComponent$1, openBlock: _openBlock$1, createBlock: _createBlock$1, createElementVNode: _createElementVNode$1, withKeys: _withKeys, createVNode: _createVNode$1, withCtx: _withCtx$1, createTextVNode: _createTextVNode$1, toDisplayString: _toDisplayString, createElementBlock: _createElementBlock } = window.SSHK;
var _hoisted_1 = { class: "poster-list-panel" };
var _hoisted_2 = { class: "f-item" };
var _hoisted_3 = { class: "f-item" };
var _hoisted_4 = { class: "f-item" };
var _hoisted_5 = { class: "op-row" };
// tools/badge-studio/src/renderer/pages/PostersPage.vue
var PostersPage_default = /*#__PURE__*/ _plugin_vue_export_helper_default(/* @__PURE__ */ _defineComponent$1({
	__name: "PostersPage",
	setup(__props) {
		const { onMounted, watch } = window.SSHK;
		const { useRoute, useRouter } = window.SSHK.vueRouter;
		const { ElMessage, ElMessageBox } = window.SSHK.ep;
		const { EmptyState, ListPageShell, ListPagination, TimeText, useTablePage, useToolId } = window.SSHK.uiKit;
		const { inMsRange } = window.SSHK.shared;
		const route = useRoute();
		const router = useRouter();
		const toolId = useToolId();
		const table = useTablePage({
			fetch: async () => posters.value,
			rowKey: (r) => r._id,
			filters: () => ({
				kw: "",
				state: "all",
				dateRange: null
			}),
			clientFilter: (list, f) => {
				const k = f.kw.trim().toLowerCase();
				return list.filter((row) => {
					if (k && !row.name.toLowerCase().includes(k)) return false;
					if (f.state !== "all" && posterState(row) !== f.state) return false;
					if (!inMsRange(row.lastGeneratedAt ?? row.updatedAt, f.dateRange?.[0], f.dateRange?.[1])) return false;
					return true;
				});
			},
			selection: true
		});
		const rowKey = table.rowKey;
		const selection = table.selection;
		watch(posters, () => {
			table.refresh().then(() => selection.prune(new Set(posters.value.map(rowKey))));
		});
		/** 批量勾选单一真相 = useSelection（§七）：el-table selection-change 全量同步（reserve-selection 跨页保留） */
		function syncSelection(tableRows) {
			selection.clear();
			selection.selectMany(tableRows.map(rowKey));
		}
		/** 页面内切视图：走路由（宿主菜单/高亮/URL 全同步），不再用 emit 补丁 */
		function navigateToGenerate() {
			router.push("/tool/" + (toolId.value || String(route.params.toolId)) + "/generate");
		}
		async function createPoster() {
			if (!await startNewPosterConfirm()) return;
			navigateToGenerate();
		}
		async function editPoster(row) {
			navigateToGenerate();
			await loadPosterIntoWorkspace(row);
			ElMessage.success("已载入「" + row.name + "」到工作区，改完点「生成海报」覆盖该海报");
		}
		/** 勾选单一真相（§七）：从 useSelection 反查行集合 */
		function selectedRows() {
			return posters.value.filter((p) => selection.has(p._id));
		}
		/** 批量删除（危险操作二次确认：禁遮罩禁 ESC）；删除后 prune 清理失效勾选（§七） */
		async function doBatchDelete() {
			const rows = selectedRows();
			if (rows.length === 0) {
				ElMessage.warning("请先勾选要删除的海报");
				return;
			}
			try {
				await ElMessageBox.confirm(`确定删除选中的 ${rows.length} 个海报？记录将归档（产物文件保留）。`, "批量删除", {
					type: "warning",
					confirmButtonText: "删除",
					cancelButtonText: "取消",
					closeOnClickModal: false,
					closeOnPressEscape: false
				});
			} catch {
				return;
			}
			await batchDeletePosters(rows);
			selection.prune(new Set(posters.value.map(rowKey)));
		}
		async function doBatchExport() {
			await batchExportHtml(selectedRows());
		}
		function posterState(row) {
			if (sourceStates.value[row._id]?.stale) return "stale";
			return row.outputs.badged ? "generated" : "draft";
		}
		/** 「更多」下拉是否还有剩余项（分享/删除已提为内联 #246；全空则隐藏「更多」按钮） */
		function hasMoreOps(row) {
			return Boolean(row.outputs.badged) || Boolean(row.outputs.poster) || Boolean(sourceStates.value[row._id]?.stale);
		}
		onMounted(() => {
			table.refresh();
			refreshShareLinks();
		});
		watch(() => shareDialog.open, (open) => {
			if (!open) refreshShareLinks();
		});
		return (_ctx, _cache) => {
			const _component_el_alert = _resolveComponent$1("el-alert");
			const _component_el_input = _resolveComponent$1("el-input");
			const _component_el_option = _resolveComponent$1("el-option");
			const _component_el_select = _resolveComponent$1("el-select");
			const _component_el_date_picker = _resolveComponent$1("el-date-picker");
			const _component_el_button = _resolveComponent$1("el-button");
			const _component_el_divider = _resolveComponent$1("el-divider");
			const _component_el_table_column = _resolveComponent$1("el-table-column");
			const _component_el_tag = _resolveComponent$1("el-tag");
			const _component_el_tooltip = _resolveComponent$1("el-tooltip");
			const _component_el_dropdown_item = _resolveComponent$1("el-dropdown-item");
			const _component_el_dropdown_menu = _resolveComponent$1("el-dropdown-menu");
			const _component_el_dropdown = _resolveComponent$1("el-dropdown");
			const _component_el_table = _resolveComponent$1("el-table");
			return _openBlock$1(), _createElementBlock("div", _hoisted_1, [
				_createCommentVNode$1(" N5 源更新提示：源邮件重新生成后，行级标黄 + 一键重新打标 "),
				_unref$1(staleCount) > 0 ? (_openBlock$1(), _createBlock$1(_component_el_alert, {
					key: 0,
					type: "warning",
					closable: false,
					"show-icon": "",
					class: "stale-banner",
					title: `有 ${_unref$1(staleCount)} 个海报的源邮件已重新生成，产物仍是旧数据`,
					description: "点对应行「重新打标」即可用新源覆盖重生成（统计与角标配置沿用该海报已存的快照）。"
				}, null, 8, ["title"])) : _createCommentVNode$1("v-if", true),
				_createVNode$1(_unref$1(ListPageShell), {
					flush: "",
					loading: _unref$1(listLoading) || _unref$1(table).loading.value
				}, {
					filter: _withCtx$1(() => [
						_createElementVNode$1("div", _hoisted_2, [_cache[5] || (_cache[5] = _createElementVNode$1("span", { class: "f-label" }, "搜索", -1)), _createVNode$1(_component_el_input, {
							modelValue: _unref$1(table).draft.value.kw,
							"onUpdate:modelValue": _cache[0] || (_cache[0] = ($event) => _unref$1(table).draft.value.kw = $event),
							size: "small",
							clearable: "",
							placeholder: "名称",
							style: { "width": "180px" },
							onKeyup: _withKeys(_unref$1(table).search, ["enter"])
						}, null, 8, ["modelValue", "onKeyup"])]),
						_createElementVNode$1("div", _hoisted_3, [_cache[6] || (_cache[6] = _createElementVNode$1("span", { class: "f-label" }, "状态", -1)), _createVNode$1(_component_el_select, {
							modelValue: _unref$1(table).draft.value.state,
							"onUpdate:modelValue": _cache[1] || (_cache[1] = ($event) => _unref$1(table).draft.value.state = $event),
							size: "small",
							style: { "width": "180px" }
						}, {
							default: _withCtx$1(() => [
								_createVNode$1(_component_el_option, {
									label: "全部",
									value: "all"
								}),
								_createVNode$1(_component_el_option, {
									label: "已生成",
									value: "generated"
								}),
								_createVNode$1(_component_el_option, {
									label: "草稿",
									value: "draft"
								}),
								_createVNode$1(_component_el_option, {
									label: "源已更新",
									value: "stale"
								})
							]),
							_: 1
						}, 8, ["modelValue"])]),
						_createElementVNode$1("div", _hoisted_4, [_cache[7] || (_cache[7] = _createElementVNode$1("span", { class: "f-label" }, "生成时间", -1)), _createVNode$1(_component_el_date_picker, {
							modelValue: _unref$1(table).draft.value.dateRange,
							"onUpdate:modelValue": _cache[2] || (_cache[2] = ($event) => _unref$1(table).draft.value.dateRange = $event),
							size: "small",
							type: "datetimerange",
							"range-separator": "至",
							"start-placeholder": "开始时间",
							"end-placeholder": "结束时间",
							"value-format": "YYYY-MM-DD HH:mm:ss",
							"default-time": [new Date(2e3, 0, 1, 0, 0, 0), new Date(2e3, 0, 1, 23, 59, 59)],
							style: { "width": "360px" }
						}, null, 8, ["modelValue", "default-time"])]),
						_createVNode$1(_component_el_button, {
							size: "small",
							type: "primary",
							onClick: _unref$1(table).search
						}, {
							default: _withCtx$1(() => [..._cache[8] || (_cache[8] = [_createTextVNode$1("查询", -1)])]),
							_: 1
						}, 8, ["onClick"]),
						_createVNode$1(_component_el_button, {
							size: "small",
							onClick: _unref$1(table).reset
						}, {
							default: _withCtx$1(() => [..._cache[9] || (_cache[9] = [_createTextVNode$1("重置", -1)])]),
							_: 1
						}, 8, ["onClick"])
					]),
					ops: _withCtx$1(() => [
						_createVNode$1(_component_el_button, {
							size: "small",
							type: "warning",
							plain: "",
							disabled: _unref$1(selection).count.value === 0,
							onClick: doBatchExport
						}, {
							default: _withCtx$1(() => [_createTextVNode$1("批量导出（" + _toDisplayString(_unref$1(selection).count.value) + "）", 1)]),
							_: 1
						}, 8, ["disabled"]),
						_createVNode$1(_component_el_button, {
							size: "small",
							type: "danger",
							plain: "",
							disabled: _unref$1(selection).count.value === 0,
							onClick: doBatchDelete
						}, {
							default: _withCtx$1(() => [_createTextVNode$1("批量删除（" + _toDisplayString(_unref$1(selection).count.value) + "）", 1)]),
							_: 1
						}, 8, ["disabled"]),
						_createVNode$1(_component_el_divider, { direction: "vertical" }),
						_createVNode$1(_component_el_button, {
							size: "small",
							type: "primary",
							plain: "",
							onClick: createPoster
						}, {
							default: _withCtx$1(() => [..._cache[10] || (_cache[10] = [_createTextVNode$1("新建海报", -1)])]),
							_: 1
						}),
						_createVNode$1(_component_el_button, {
							size: "small",
							type: "success",
							plain: "",
							loading: _unref$1(shareDialog).loading,
							onClick: _unref$1(openListShare)
						}, {
							default: _withCtx$1(() => [..._cache[11] || (_cache[11] = [_createTextVNode$1("分享列表", -1)])]),
							_: 1
						}, 8, ["loading", "onClick"])
					]),
					footer: _withCtx$1(() => [_createVNode$1(_unref$1(ListPagination), {
						page: _unref$1(table).page.value,
						"onUpdate:page": _cache[3] || (_cache[3] = ($event) => _unref$1(table).page.value = $event),
						pageSize: _unref$1(table).pageSize.value,
						"onUpdate:pageSize": _cache[4] || (_cache[4] = ($event) => _unref$1(table).pageSize.value = $event),
						total: _unref$1(table).total.value
					}, null, 8, [
						"page",
						"pageSize",
						"total"
					])]),
					default: _withCtx$1(() => [_unref$1(table).data.value.length > 0 ? (_openBlock$1(), _createBlock$1(_component_el_table, {
						key: 0,
						data: _unref$1(table).data.value,
						size: "small",
						height: "100%",
						"row-key": _unref$1(rowKey),
						onSelectionChange: syncSelection
					}, {
						default: _withCtx$1(() => [
							_createVNode$1(_component_el_table_column, {
								type: "index",
								label: "#",
								width: "46",
								index: (i) => (_unref$1(table).page.value - 1) * _unref$1(table).pageSize.value + i + 1
							}, null, 8, ["index"]),
							_createVNode$1(_component_el_table_column, {
								type: "selection",
								width: "40",
								"reserve-selection": ""
							}),
							_createVNode$1(_component_el_table_column, {
								prop: "name",
								label: "名称",
								"min-width": "160",
								"show-overflow-tooltip": ""
							}, {
								default: _withCtx$1(({ row }) => [_createTextVNode$1(_toDisplayString(row.name) + " ", 1), _unref$1(sourceStates)[row._id]?.stale ? (_openBlock$1(), _createBlock$1(_component_el_tag, {
									key: 0,
									size: "small",
									type: "warning",
									class: "stale-tag"
								}, {
									default: _withCtx$1(() => [..._cache[12] || (_cache[12] = [_createTextVNode$1("源已更新", -1)])]),
									_: 1
								})) : !row.outputs.badged ? (_openBlock$1(), _createBlock$1(_component_el_tag, {
									key: 1,
									size: "small",
									type: "info",
									effect: "plain",
									class: "stale-tag"
								}, {
									default: _withCtx$1(() => [..._cache[13] || (_cache[13] = [_createTextVNode$1("草稿", -1)])]),
									_: 1
								})) : _createCommentVNode$1("v-if", true)]),
								_: 1
							}),
							_createVNode$1(_component_el_table_column, {
								label: "生成时间",
								width: "160"
							}, {
								default: _withCtx$1(({ row }) => [_createVNode$1(_unref$1(TimeText), { value: row.lastGeneratedAt ?? row.updatedAt }, null, 8, ["value"])]),
								_: 1
							}),
							_createVNode$1(_component_el_table_column, {
								label: "链接",
								width: "120",
								align: "center"
							}, {
								default: _withCtx$1(({ row }) => [_createCommentVNode$1(" 2026-12-07 对齐邮件管理「分享状态」列：未分享=tag、失效=tag、可访问=复制链接按钮\n                 （颜色口径同邮件：公用/顶部=蓝，私有/自身=橙；tooltip 区分来源） "), !_unref$1(posterLinkState)(row).type ? (_openBlock$1(), _createBlock$1(_component_el_tag, {
									key: 0,
									size: "small",
									type: "info",
									effect: "plain"
								}, {
									default: _withCtx$1(() => [..._cache[14] || (_cache[14] = [_createTextVNode$1("未分享", -1)])]),
									_: 1
								})) : !_unref$1(posterLinkState)(row).alive ? (_openBlock$1(), _createBlock$1(_component_el_tag, {
									key: 1,
									size: "small",
									type: "danger",
									effect: "plain"
								}, {
									default: _withCtx$1(() => [..._cache[15] || (_cache[15] = [_createTextVNode$1("已失效", -1)])]),
									_: 1
								})) : (_openBlock$1(), _createBlock$1(_component_el_tooltip, {
									key: 2,
									content: _unref$1(posterLinkState)(row).type === "顶部" ? "公用分享：全部海报共用一个链接前缀" : "私有分享：仅本海报的独立链接",
									placement: "top"
								}, {
									default: _withCtx$1(() => [_createVNode$1(_component_el_button, {
										size: "small",
										text: "",
										type: _unref$1(posterLinkState)(row).type === "顶部" ? "primary" : "warning",
										onClick: ($event) => _unref$1(copyPosterLink)(row)
									}, {
										default: _withCtx$1(() => [..._cache[16] || (_cache[16] = [_createTextVNode$1("复制链接", -1)])]),
										_: 1
									}, 8, ["type", "onClick"])]),
									_: 2
								}, 1032, ["content"]))]),
								_: 1
							}),
							_createVNode$1(_component_el_table_column, {
								label: "操作",
								width: "240",
								align: "center",
								fixed: "right"
							}, {
								default: _withCtx$1(({ row }) => [_createCommentVNode$1(" 操作列 #246 定版（2026-12-07）：分享/删除提出「更多」外层内联（对齐邮件管理内联优先口径），\n                 复制链接入口在「链接」列；编辑恒可用；分享依赖 badged 产物；\n                 复制代码/导出依赖 badged、下载图片依赖截图产物、重新打标依赖源更新——全部条件显示，全空隐藏「更多」。\n                 （条件随行变化，TableOpsColumn 静态 actions 表达不了 per-row v-if，保持手写 op-row） "), _createElementVNode$1("div", _hoisted_5, [
									row.outputs.badged ? (_openBlock$1(), _createBlock$1(_component_el_button, {
										key: 0,
										size: "small",
										type: "success",
										plain: "",
										onClick: ($event) => _unref$1(onPosterCommand)("share", row)
									}, {
										default: _withCtx$1(() => [..._cache[17] || (_cache[17] = [_createTextVNode$1("分享", -1)])]),
										_: 1
									}, 8, ["onClick"])) : _createCommentVNode$1("v-if", true),
									_createVNode$1(_component_el_button, {
										size: "small",
										type: "primary",
										plain: "",
										onClick: ($event) => editPoster(row)
									}, {
										default: _withCtx$1(() => [_createTextVNode$1(_toDisplayString(row.outputs.badged ? "编辑" : "去生成"), 1)]),
										_: 2
									}, 1032, ["onClick"]),
									_createVNode$1(_component_el_button, {
										size: "small",
										type: "danger",
										plain: "",
										onClick: ($event) => _unref$1(onPosterCommand)("delete", row)
									}, {
										default: _withCtx$1(() => [..._cache[18] || (_cache[18] = [_createTextVNode$1("删除", -1)])]),
										_: 1
									}, 8, ["onClick"]),
									hasMoreOps(row) ? (_openBlock$1(), _createBlock$1(_component_el_dropdown, {
										key: 1,
										trigger: "click",
										onCommand: (cmd) => _unref$1(onPosterCommand)(cmd, row)
									}, {
										dropdown: _withCtx$1(() => [_createVNode$1(_component_el_dropdown_menu, null, {
											default: _withCtx$1(() => [
												row.outputs.badged ? (_openBlock$1(), _createBlock$1(_component_el_dropdown_item, {
													key: 0,
													command: "copy"
												}, {
													default: _withCtx$1(() => [..._cache[20] || (_cache[20] = [_createTextVNode$1("复制代码", -1)])]),
													_: 1
												})) : _createCommentVNode$1("v-if", true),
												row.outputs.badged ? (_openBlock$1(), _createBlock$1(_component_el_dropdown_item, {
													key: 1,
													command: "export"
												}, {
													default: _withCtx$1(() => [..._cache[21] || (_cache[21] = [_createTextVNode$1("导出（HTML+长图）", -1)])]),
													_: 1
												})) : _createCommentVNode$1("v-if", true),
												row.outputs.poster ? (_openBlock$1(), _createBlock$1(_component_el_dropdown_item, {
													key: 2,
													command: "download-png"
												}, {
													default: _withCtx$1(() => [..._cache[22] || (_cache[22] = [_createTextVNode$1("下载图片", -1)])]),
													_: 1
												})) : _createCommentVNode$1("v-if", true),
												_unref$1(sourceStates)[row._id]?.stale ? (_openBlock$1(), _createBlock$1(_component_el_dropdown_item, {
													key: 3,
													command: "regenerate"
												}, {
													default: _withCtx$1(() => [..._cache[23] || (_cache[23] = [_createTextVNode$1("重新打标（用新源覆盖）", -1)])]),
													_: 1
												})) : _createCommentVNode$1("v-if", true)
											]),
											_: 2
										}, 1024)]),
										default: _withCtx$1(() => [_createVNode$1(_component_el_button, {
											size: "small",
											plain: ""
										}, {
											default: _withCtx$1(() => [..._cache[19] || (_cache[19] = [_createTextVNode$1("更多", -1)])]),
											_: 1
										})]),
										_: 2
									}, 1032, ["onCommand"])) : _createCommentVNode$1("v-if", true)
								])]),
								_: 1
							})
						]),
						_: 1
					}, 8, ["data", "row-key"])) : (_openBlock$1(), _createBlock$1(_unref$1(EmptyState), {
						key: 1,
						description: _unref$1(posters).length === 0 ? "还没有海报记录" : "没有符合条件的海报，试试调整筛选条件",
						"action-text": "新建海报",
						onAction: createPoster
					}, null, 8, ["description"]))]),
					_: 1
				}, 8, ["loading"])
			]);
		};
	}
}), [["__scopeId", "data-v-69b48c89"]]);
// tools/badge-studio/src/renderer/BadgeStudioPage.vue?vue&type=script&setup=true&lang.ts
var { withAsyncContext: _withAsyncContext, defineComponent: _defineComponent } = window.SSHK;
var { createCommentVNode: _createCommentVNode, unref: _unref, createTextVNode: _createTextVNode, resolveComponent: _resolveComponent, withCtx: _withCtx, createVNode: _createVNode, resolveDynamicComponent: _resolveDynamicComponent, openBlock: _openBlock, createBlock: _createBlock, createElementVNode: _createElementVNode, isRef: _isRef, createSlots: _createSlots } = window.SSHK;
// tools/badge-studio/src/renderer/BadgeStudioPage.vue
var BadgeStudioPage_default = /*#__PURE__*/ _plugin_vue_export_helper_default(/* @__PURE__ */ _defineComponent({
	__name: "BadgeStudioPage",
	props: {
		menu: {},
		toolId: {}
	},
	async setup(__props) {
		let __temp, __restore;
		const { computed, onMounted } = window.SSHK;
		const { useRouter, useRoute } = window.SSHK.vueRouter;
		const { ToolPageLayout, ConfirmDialog, provideToolId } = window.SSHK.uiKit;
		const { ShareDialog } = ([__temp, __restore] = _withAsyncContext(() => window.SSHK.loadShareCoreUi()), __temp = await __temp, __restore(), __temp);
		const { ArrowDown } = window.SSHK.epIcons;
		const props = __props;
		toolId.value = props.toolId ?? "";
		provideToolId(() => props.toolId ?? "");
		const tab = computed(() => props.menu ?? "posters");
		const pages = {
			generate: GeneratePage_default,
			posters: PostersPage_default
		};
		const active = computed(() => pages[tab.value] ?? GeneratePage_default);
		const isPosters = computed(() => tab.value === "posters");
		const router = useRouter();
		const route = useRoute();
		/** 返回列表（流程定版 2026-11-18）：工作区 dirty 时二次确认（保存并返回/不保存返回/留页） */
		async function backToList() {
			if (await backToListConfirm()) router.push("/tool/" + String(props.toolId ?? route.params.toolId) + "/posters");
		}
		onMounted(() => {
			loadConfigAndRecent();
			loadPosters();
		});
		return (_ctx, _cache) => {
			const _component_el_button = _resolveComponent("el-button");
			const _component_el_icon = _resolveComponent("el-icon");
			const _component_el_button_group = _resolveComponent("el-button-group");
			const _component_el_dropdown_item = _resolveComponent("el-dropdown-item");
			const _component_el_dropdown_menu = _resolveComponent("el-dropdown-menu");
			const _component_el_dropdown = _resolveComponent("el-dropdown");
			return _openBlock(), _createBlock(_unref(ToolPageLayout), {
				title: "Badge Studio",
				description: "邮件 HTML + 点击统计（文件 / 粘贴 / 多图识别）→ 可编辑表格人工校对 → 注入 badge 副本 → 海报长图（原文件永不修改）"
			}, _createSlots({
				default: _withCtx(() => [
					(_openBlock(), _createBlock(_resolveDynamicComponent(_unref(active)), { menu: __props.menu }, null, 8, ["menu"])),
					_createVNode(_unref(ConfirmDialog), {
						open: _unref(deleteOpen),
						"onUpdate:open": _cache[3] || (_cache[3] = ($event) => _isRef(deleteOpen) ? deleteOpen.value = $event : null),
						title: "删除海报",
						targets: _unref(deleteTarget) ? [_unref(deleteTarget).name] : [],
						"confirm-text": "删除",
						onConfirm: _unref(confirmDelete)
					}, null, 8, [
						"open",
						"targets",
						"onConfirm"
					]),
					_createVNode(_unref(ShareDialog), {
						open: _unref(shareDialog).open,
						"onUpdate:open": _cache[4] || (_cache[4] = ($event) => _unref(shareDialog).open = $event),
						"tool-id": _unref(toolId),
						label: _unref(shareDialog).label,
						"default-root": _unref(shareDialog).root,
						"default-entry": _unref(shareDialog).entry
					}, null, 8, [
						"open",
						"tool-id",
						"label",
						"default-root",
						"default-entry"
					])
				]),
				_: 2
			}, [!_unref(isPosters) ? {
				name: "actions",
				fn: _withCtx(() => [
					_createVNode(_component_el_button, {
						size: "small",
						onClick: _unref(pickHtml)
					}, {
						default: _withCtx(() => [..._cache[5] || (_cache[5] = [_createTextVNode("选择 HTML", -1)])]),
						_: 1
					}, 8, ["onClick"]),
					_createVNode(_component_el_button, {
						size: "small",
						onClick: _unref(pickStats)
					}, {
						default: _withCtx(() => [..._cache[6] || (_cache[6] = [_createTextVNode("选择数据源", -1)])]),
						_: 1
					}, 8, ["onClick"]),
					_createCommentVNode(" 项4：数据源模板下载——点击主按钮直接下 Excel，右侧箭头下拉可选 CSV / JSON "),
					_createVNode(_component_el_dropdown, {
						trigger: "click",
						onCommand: _cache[1] || (_cache[1] = (cmd) => void _unref(downloadTemplate)(cmd))
					}, {
						dropdown: _withCtx(() => [_createVNode(_component_el_dropdown_menu, null, {
							default: _withCtx(() => [
								_createVNode(_component_el_dropdown_item, { command: "xlsx" }, {
									default: _withCtx(() => [..._cache[8] || (_cache[8] = [_createTextVNode("Excel 模板（.xlsx · 默认）", -1)])]),
									_: 1
								}),
								_createVNode(_component_el_dropdown_item, { command: "csv" }, {
									default: _withCtx(() => [..._cache[9] || (_cache[9] = [_createTextVNode("CSV 模板（.csv）", -1)])]),
									_: 1
								}),
								_createVNode(_component_el_dropdown_item, { command: "json" }, {
									default: _withCtx(() => [..._cache[10] || (_cache[10] = [_createTextVNode("JSON 模板（.json）", -1)])]),
									_: 1
								})
							]),
							_: 1
						})]),
						default: _withCtx(() => [_createVNode(_component_el_button_group, null, {
							default: _withCtx(() => [_createVNode(_component_el_button, {
								size: "small",
								type: "success",
								plain: "",
								onClick: _cache[0] || (_cache[0] = ($event) => void _unref(downloadTemplate)("xlsx"))
							}, {
								default: _withCtx(() => [..._cache[7] || (_cache[7] = [_createTextVNode("模板下载", -1)])]),
								_: 1
							}), _createVNode(_component_el_button, {
								size: "small",
								type: "success",
								plain: ""
							}, {
								default: _withCtx(() => [_createVNode(_component_el_icon, null, {
									default: _withCtx(() => [_createVNode(_unref(ArrowDown))]),
									_: 1
								})]),
								_: 1
							})]),
							_: 1
						})]),
						_: 1
					}),
					_createVNode(_component_el_button, {
						size: "small",
						disabled: !_unref(hasHtml),
						onClick: _unref(markBeforeGenerate)
					}, {
						default: _withCtx(() => [..._cache[11] || (_cache[11] = [_createTextVNode("批量补属性", -1)])]),
						_: 1
					}, 8, ["disabled", "onClick"]),
					_createVNode(_component_el_button, {
						type: "primary",
						size: "small",
						loading: _unref(generating),
						disabled: !_unref(hasHtml),
						onClick: _unref(generate)
					}, {
						default: _withCtx(() => [..._cache[12] || (_cache[12] = [_createTextVNode(" 生成海报 ", -1)])]),
						_: 1
					}, 8, [
						"loading",
						"disabled",
						"onClick"
					]),
					_createVNode(_component_el_button, {
						size: "small",
						onClick: _unref(savePosterMeta)
					}, {
						default: _withCtx(() => [..._cache[13] || (_cache[13] = [_createTextVNode("保存修改", -1)])]),
						_: 1
					}, 8, ["onClick"]),
					_createVNode(_component_el_button, {
						size: "small",
						loading: _unref(capturing),
						disabled: !_unref(currentGenerated),
						onClick: _unref(capturePoster)
					}, {
						default: _withCtx(() => [..._cache[14] || (_cache[14] = [_createTextVNode("截图保存 PNG", -1)])]),
						_: 1
					}, 8, [
						"loading",
						"disabled",
						"onClick"
					]),
					_createVNode(_component_el_button, {
						type: "success",
						size: "small",
						loading: _unref(downloading),
						disabled: !_unref(currentGenerated),
						onClick: _unref(downloadPoster)
					}, {
						default: _withCtx(() => [..._cache[15] || (_cache[15] = [_createTextVNode("下载图片", -1)])]),
						_: 1
					}, 8, [
						"loading",
						"disabled",
						"onClick"
					]),
					_createVNode(_component_el_button, {
						size: "small",
						type: "warning",
						plain: "",
						loading: _unref(shareDialog).loading,
						disabled: !_unref(currentGenerated),
						onClick: _cache[2] || (_cache[2] = ($event) => _unref(openShare)({
							_id: _unref(currentPosterId),
							name: _unref(posterName) || "海报"
						}))
					}, {
						default: _withCtx(() => [..._cache[16] || (_cache[16] = [_createTextVNode(" 分享 ", -1)])]),
						_: 1
					}, 8, ["loading", "disabled"]),
					_createCommentVNode(" 按钮按工作流排序（用户 2026-11-18 定版；门控 2026-11-19）：返回列表 → 选源（HTML/数据源/模板/补属性）→ 生成 → 保存 → 截图/下载/分享。\n           补属性/生成只要求 HTML（数据可空，无数据时二次确认）；保存只要求海报名（新海报未生成可先存草稿）；\n           截图/下载/分享要求已生成（存在 badge 副本），仅保存草稿不解锁 "),
					_createVNode(_component_el_button, {
						size: "small",
						plain: "",
						onClick: backToList
					}, {
						default: _withCtx(() => [..._cache[17] || (_cache[17] = [_createTextVNode("返回列表", -1)])]),
						_: 1
					})
				]),
				key: "0"
			} : void 0, !_unref(isPosters) ? {
				name: "footer",
				fn: _withCtx(() => [_cache[18] || (_cache[18] = _createElementVNode("span", { class: "muted" }, "原 HTML 全程只读 · 产物覆盖式生成", -1))]),
				key: "1"
			} : void 0]), 1024);
		};
	}
}), [["__scopeId", "data-v-e75b79ff"]]);
export { BadgeStudioPage_default as default };
