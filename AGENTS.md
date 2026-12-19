# AGENTS.md — xadmin-client（前端）

> 继承 [工作区根](../AGENTS.md)；优先级：用户当前指令 > 本文件 > 工作区根。
> 施工前先读 [ai-dev-playbook.md](../xadmin-server/docs/ai-dev-playbook.md) 的通用开工协议与对应章节，
> 按任务从 [.agents/skills/README.md](../xadmin-server/.agents/skills/README.md) 加载 `xadmin-*` skill。
> 本文件只留前端导航、红线与发布事实卡；命令全表、门禁清单和长步骤在链接文档。

## 一、导航

- 文档地图与跨仓入口：[docs/README.md](docs/README.md)、[CONTRIBUTING.md](CONTRIBUTING.md)。
- E2E 运行表、定位陷阱与历史教训：[e2e/README.md](e2e/README.md)。
- 页面是 **RePlusPage + 后端元数据**：页面壳 `index.vue` + `utils/hook.tsx` 列 / 搜索 / 按钮工厂，
  标准模型 CRUD 用后端元数据表单；选型先看
  [component-handbook.md](../xadmin-server/docs/architecture/component-handbook.md) §六。
- 契约镜像在 `contract/`；改接口形状先在 server 的 `docs/schema/` 与代码改，再 `pnpm sync:contract`。
- `src/views/` 放页面，`src/components/` 是自研组件，`src/store/` 是 Pinia，`src/style/` 是令牌与主题，
  `locales/` 是 zh/en 词条，`scripts/` 是门禁与 E2E 编排，`public/platform-config.json` 是站点偏好。

## 二、前端红线

1. **列表页走元数据**：用 RePlusPage + 后端元数据，不手写 `el-table` + 权限逻辑；只读 / 弹窗表格用
   `DataTable`（裸 `el-table` 由 `check:tables` 拦，存量只减不增）。只读或无批量操作的页面传
   `:selection="false"`。权限从 `auth` 快照来，跨资源 / 自定义按钮用 `hasAuth("动作:组件名")`。
2. **弹层 / 表单**：用 `addDialog` / `addDrawer`，常驻面板用 `OverlayDialog` / `OverlayDrawer`；
   直接写 `el-dialog` / `el-drawer` 被 `check:overlays` 拦。新表单按 §六「表单选型判定」选型：
   标准模型走 `addOrEditOptions`；只有无模型元数据 / schema 不同源 / 元数据表达不了的混合形态才
   手写 `XxxForm.vue` + `getPayload()`（校验失败返回 null），并登记 `scripts/handwritten-forms-exempt.json`。
   **先 `done()` 关弹层再 `await load*()` 刷新**。
3. **API 与错误**：手写调用统一 `.catch(normalizeError)`（`@/utils/apiError`），不要手写 `String(error)`
   或同构 `{code:-1, detail}`；列表页的请求 / 错误由 RePlusPage / defineListPage 消化，页面零 try/catch。
   HTTP 2xx 但业务码非 `SUCCESS_CODE` 的分支必须页面显式 `ElMessage.error`（拦截器只管 4xx/5xx）。
4. **i18n 与偏好**：新增 / 改页面同步 zh-CN / en 词条（对称，`pnpm check:i18n`；YAML 裸 `@` 写 `{'@'}`）。
   新增平台偏好只改 `src/store/modules/siteConfigFields.ts` 注册表 + `types/global.d.ts` 两处类型 +
   `public/platform-config.json` 与后端 `settings/seeds/systemconfig.json` 的 `WEB_SITE_CONFIG` 同值，
   再跑 `check:platform-config` 与偏好单测。
5. **样式 / 组件**：用 Tailwind v4 语义令牌，**不写死颜色 / 字号 / 间距 / 字重 / 行高 / 阴影 / z-index**，
   不用调色板类（`text-gray-500` / `bg-white`）；定尺寸走登记只减不增。暗色用令牌，不靠 `!important`。
   新用 Element Plus 组件同时登记组件与 `element-plus/es/components/xxx/style/css`
   （`src/plugins/elementPlus.ts`）；图表统一 `useECharts`；组合式函数 ≥120 行、单文件 >500 行、
   单函数 >100 有效行均会被门禁拦，拆分而不是登记基线；模块环由 `check:module-cycles` 拦。
6. **SFC 必须单根**：模板注释写在根元素内部（`<template>` 后不能直接跟注释，否则 dev 多根与
   `<Transition mode="out-in">` 卡死）；`check:template-root` 守护。所有前端改动的文件 ≤500 行。

## 三、验证与收工

- 环境需 **Node ≥26 / pnpm ≥11**（pnpm 用 `npm i -g pnpm@11.25.0`）。日常命令：
  `pnpm install`、`pnpm dev`（:8848，代理 `/api` `/media` `/api-docs` 与 `/ws` → :8896）、
  `pnpm build`、`pnpm test:run`、`pnpm typecheck`、`pnpm lint`。
- 收工门禁：`pnpm test:run`、`pnpm typecheck`、`pnpm lint`、相关 `pnpm check:*` 与
  `node scripts/check-file-length.mjs`；**全量清单与 CI 归属**见
  [ci-gates.md](../xadmin-server/docs/ci-gates.md)。新增行为要有 vitest；UI 改动要用真实浏览器
  跑目标路径 + 截图；不改环境 / 数据来凑绿。
- **E2E 铁律**：改了后端（模型 / 视图 / 迁移 / 配置）必须用 `*:fresh` 变体（会杀旧进程并重置
  `xadmin_e2e`）；定向单 spec 用 `node scripts/e2e-run.mjs run e2e/xxx.e2e.ts --project=chromium`，
  **不要用 `pnpm test:e2e -- <spec>`**（会跑全量）。用例必须幂等（双浏览器共享库，唯一名 + 自清理）。
  视觉基线、定位陷阱、环境变量与端口先看 [e2e/README.md](e2e/README.md)。
- 提交前自检：工作区根 [ci-gates](../xadmin-server/docs/ci-gates.md)、
  [workspace_health](../xadmin-server/docs/ops/workspace-health.md)；无命令证据不写「已通过」。

## 四、发布通道事实卡

- **平台通道**：客户端平台版本在 `package.json` 的 `version`（须等于
  `xadmin-server/server/const.py` 的 `VERSION`）；平台 `vX.Y.Z` tag 触发 `build-image.yml`
  构建 `nineaiyu/xadmin-client` 并上传 SBOM。`v*` 属于平台镜像 / Release，**不得用于 npm 或普通包 tag**。
- **npm 通道**（2 个公开包，版本独立于平台）：`@xadmin-io/sdk` → `npm-sdk-vX.Y.Z` →
  `publish-sdk.yml`；`@xadmin-io/cli` → `npm-cli-vX.Y.Z` → `publish-cli.yml`。可独立发布；workflow
  仅 `workflow_dispatch`、`dry_run` 默认 true，真实发布必须 tag-ref + `dry_run=false`，经
  `npm-release` environment 审批，使用 `NPM_TOKEN` + `--provenance`。tag 前缀事实源是
  `scripts/lib/publish-policy.mjs` 的 `RELEASE_TAG_PREFIX_BY_PACKAGE`。
- **唯一矩阵**：[release-channels](../xadmin-server/docs/ops/release-channels.md)。平台 → `xadmin-release`；
  npm → `xadmin-npm-release`。不自行改公开版本、不移动 tag；未明确授权不真实发布。
