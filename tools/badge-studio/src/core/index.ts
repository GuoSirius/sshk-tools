// core 聚合入口：仅暴露 main/ipc.ts 消费的 3 项。其余公共 API 由包根 src/index.ts
// 直接从各 core/* 子模块 re-export（不经本文件），避免重复转发形成未用导出。
export { parseDatasource } from './datasource.js'
export { injectBadges, markBadges } from './badge.js'
