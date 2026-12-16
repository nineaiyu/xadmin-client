/**
 * 流程定义配置的纯逻辑入口（门面）：类型 / 常量、校验与条件值解析、编辑态与载荷装配
 * 分文件维护（flowConfigTypes / flowConfigValidate / flowConfigPayload）
 * （拆分自 FlowConfigDrawer.vue，行为不变；便于单测）。
 *
 * 导出面与拆分前完全一致，外部一律按本路径引用。
 */
export * from "./flowConfigTypes";
export * from "./flowConfigValidate";
export * from "./flowConfigPayload";
