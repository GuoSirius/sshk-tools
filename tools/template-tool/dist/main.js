// tools/template-tool/src/main/index.ts
/**
* 模板工具主进程入口（builtin 契约：默认导出 (ipcMain, deps) => void）。
*
* 这里集中演示「工具包可能拥有的全部 6 项宿主能力」（CF-5/P7-1 本机 OCR 已移除）：
*   getToolSecret / setToolSecret / chat / listProviders /
*   chatByProvider / listModelsByProvider
* 每个能力都注册一个 IPC 通道，渲染层经 window.api.ipc.invoke 调用，
* 主进程再把调用转发给宿主注入的 deps.host（密钥永不下发到渲染层）。
*
* 注意：builtin 工具与运行时外部包共用同一份逻辑，区别只在入口签名：
*   builtin -> (ipcMain, deps)
*   external -> (deps) 且 deps.ipcMain 内嵌
* 下方默认导出兼容 builtin；external 版见 examples/template-tool/dist/main.js。
*
* 通道前缀一律用宿主注入的 deps.toolId（源自 manifest.id），不在源码里写死工具 id，
* 保证「id 源唯一、便于维护」。
*/
function registerToolMain(ipcMain, deps) {
	const host = deps.host;
	const ch = (name) => `${deps.toolId}:${name}`;
	ipcMain.handle(ch("listProviders"), () => host.listProviders());
	ipcMain.handle(ch("chat"), async (_event, req) => host.chat(req));
	ipcMain.handle(ch("chatByProvider"), async (_event, req) => host.chatByProvider(req));
	ipcMain.handle(ch("listModelsByProvider"), async (_event, providerId, apiKey) => host.listModelsByProvider(providerId, apiKey));
	ipcMain.handle(ch("setSecret"), async (_event, name, value) => {
		await host.setToolSecret(deps.toolId, name, value);
		return true;
	});
	ipcMain.handle(ch("getSecret"), (_event, name) => host.getToolSecret(deps.toolId, name));
}
// tools/template-tool/.tmp/sshk-main-entry.js
function sshkExternalMain(deps) {
	registerToolMain(deps.ipcMain, deps);
}
export { sshkExternalMain as default };
