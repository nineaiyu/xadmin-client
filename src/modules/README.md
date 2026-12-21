# 前端模块清单与模块化裁剪

本目录的 `manifest.json` 是前端模块等级、依赖、源码归属与 i18n 命名空间归属的构建期输入，
**由后端官方包 `xadmin.json` 单源派生**（生成物，不再手工维护）。构建期 Vite 插件
（`build/modulePrune.ts`）读取它生成虚拟加载表，门禁脚本也读取它做一致性校验。

## 单源与生成

- **唯一事实源**：后端各官方包 `xadmin.json` 的 `modules[]`（`id` / `level` / `depends`）与
  `modules[].frontend`（`views` / `api` / `i18n` 前端贡献声明）；包级 `frontend` 声明
  `package` / `mode` / `i18n` / `contributions` / `extensions`。
- **生成物**：`src/modules/manifest.json` 仅保留构建期所需投影（`packages` + `modules` +
  `ownership.views` / `ownership.api` / `ownership.i18n`）。其中 `packages` 保留服务端官方包 →
  模块归属映射（由各 `xadmin.json` 的 `backend.assembly` 与 `modules[].id` 派生，含无模块包）。
  改完后端清单后执行 `pnpm sync:module-manifest`（等价 `node scripts/check-module-manifest.mjs --write`）
  重新生成。
- **命名约定**：官方包前端包名 `@xadmin-io/<包 id 的 kebab-case>-ui`，`mode` 固定 `bundled`；
  包级 `frontend.i18n` 仅兼容单命名空间第三方包，官方包各模块命名空间以
  `modules[].frontend.i18n` 为准；内置模块页面/API 归属各自落到 `modules[].frontend`。
- **单仓检出**：缺少兄弟仓 `xadmin-server` 时，`pnpm check:module-manifest` 仅校验结构/语言包并
  打印 `[skip]` 以 `0` 退出；`--write` 因无服务端清单会明确失败提示。

## 清单字段

```json
{
  "schemaVersion": 1,
  "packages": {
    "open_platform": {
      "assembly": "optional",
      "modules": ["open_platform", "webhook"]
    },
    "integrations": { "assembly": "optional", "modules": [] }
  },
  "modules": [
    {
      "id": "chat",
      "level": "optional",
      "depends": ["core_file", "core_log", "core_notify", "core_rbac"]
    }
  ],
  "ownership": {
    "views": { "chat": ["chat/**"] },
    "api": { "chat": ["chat/index.ts"] },
    "i18n": { "chat": ["chat"] }
  }
}
```

| 字段                  | 说明                                                                            |
| --------------------- | ------------------------------------------------------------------------------- |
| `schemaVersion`       | 固定为 `1`                                                                      |
| `packages`            | 服务端官方包 id → `{ assembly, modules }` 映射；22 个官方包全量收录，含无模块包 |
| `packages.*.assembly` | 官方包装配等级：`core` / `optional` / `xadmin-apps` / `demo-seed` / `manual`    |
| `packages.*.modules`  | 该包拥有的模块 id 数组（按 id 排序；无前端模块为空数组）                        |
| `modules[].id`        | 模块 id（小写字母/数字/下划线/连字符），与后端官方 `xadmin.json` 的模块 id 一致 |
| `modules[].level`     | `core` / `standard` / `optional`；预设 `core ⊂ standard ⊂ full`                 |
| `modules[].depends`   | 依赖的模块 id 数组，必须指向已声明模块且整体无环；启用时依赖必须闭合            |
| `ownership.views`     | 模块 id → 相对 `src/views/` 的 glob 数组；命中文件归该模块所有                  |
| `ownership.api`       | 模块 id → 相对 `src/api/` 的 glob 数组；命中文件归该模块所有                    |
| `ownership.i18n`      | 模块 id → 独占的顶层词条命名空间数组，对应 `src/modules/<id>/locales/*.yaml`    |

约定：

- `packages` 与 `modules` 一一对应：每个模块必须归属且仅归属一个官方包；包归属与官方清单不一致时
  跨仓核对失败。
- 同一文件命中多个模块规则由门禁判失败；未命中任何模块规则的文件视为共享文件（始终打入产物）。
- `src/extensions/**` 不参与模块裁剪，扩展代码始终可用。
- 模块语言包在 `src/modules/<id>/locales/` 下成对提供 `zh-CN.yaml` 与 `en.yaml`，顶层键集合必须与
  `ownership.i18n[<id>]` 完全一致；跨模块/宿主共享的命名空间不归属模块，保留在宿主 `locales/*.yaml`。
- 宿主未拆出的共享命名空间（如 `menus`、`layout`、`buttons`、`labels`、`status` 等）保持在
  `locales/zh-CN.yaml` / `locales/en.yaml`，随首屏 eager 加载；模块独占命名空间按需懒加载并合并。
- 运行时视图加载器与模块全屏页加载器会在加载页面前 `await ensureModuleLocale(moduleId)`；
  模块词条加载后失效并重建 `transformI18n` 的 flat key 缓存，顶层命名空间冲突 fail-fast（含键名与来源）。

## 构建环境变量

| 变量                         | 取值                         | 默认   | 语义                                                |
| ---------------------------- | ---------------------------- | ------ | --------------------------------------------------- |
| `VITE_MODULE_PRESET`         | `core` / `standard` / `full` | `full` | 预设启用等级集合                                    |
| `VITE_MODULE_ENABLE`         | 逗号或空白分隔的模块 id      | 空     | 追加启用模块（需满足依赖闭合）                      |
| `VITE_MODULE_DISABLE`        | 逗号或空白分隔的模块 id      | 空     | 停用模块（内核模块不可停用）                        |
| `VITE_PACKAGE_DISABLE`       | 逗号或空白分隔的官方包 id    | 空     | 停用官方包拥有的全部模块（与 `VITE_MODULE_*` 合并） |
| `XADMIN_MODULE_BUILD_REPORT` | 输出文件路径                 | 空     | 构建结束写出 JSON 报告（启停模块、保留/排除文件）   |

`VITE_PACKAGE_DISABLE` 是后端 `PACKAGE_DISABLE` 的构建期对应通道：按清单 `packages` 把包拥有的
全部模块并入模块禁用集合，再与预设 / 显式增删合并；未知包 id、包内含 `core` 等级模块、或显式
`VITE_MODULE_ENABLE` 启用了被停用包的模块均 fail-fast；无前端模块归属的包（如 `integrations`、
`demo_seed`）只输出构建告警，不失败（后端摘除即可）。

非法组合（未知预设、未知模块、未知包、停用内核模块、显式启用被停用包模块、依赖未满足）在配置
解析阶段抛错，构建直接失败。
禁用模块归属的视图 / API / 路由声明 / 语言包不会进入虚拟模块与构建产物；构建结束会断言产物
模块图中不存在禁用模块文件，违反即失败。

示例：

```bash
# 仅内核模块构建，并输出裁剪报告
VITE_MODULE_PRESET=core XADMIN_MODULE_BUILD_REPORT=/tmp/module-build-core.json pnpm build

# 在 standard 预设上停用 ops，并在 core 预设上追加审批与任务中心
VITE_MODULE_PRESET=standard VITE_MODULE_DISABLE=ops pnpm build
VITE_MODULE_PRESET=core VITE_MODULE_ENABLE=approval,task_center pnpm build

# 按官方包停用前端归属模块（与后端 PACKAGE_DISABLE 对应）
VITE_PACKAGE_DISABLE=open_platform pnpm build
VITE_PACKAGE_DISABLE=open_platform,message VITE_MODULE_DISABLE=ops pnpm build
```

## i18n 命名空间布局

- 宿主共享词条：`locales/zh-CN.yaml`、`locales/en.yaml`（首屏 eager，放框架/公共命名空间）。
- 模块独占词条：`src/modules/<moduleId>/locales/zh-CN.yaml`、`en.yaml`（成对，按启用模块懒加载）。
- 扩展词条：`src/extensions/<name>/locales/zh-CN.yaml`、`en.yaml`（成对，按扩展懒加载，视图与全屏路由加载前 ensure）。
- 宿主 / 扩展 / 模块之间顶层命名空间不得重名；`ownership.i18n` 中同一命名空间只能归属一个模块。
- 词条加载入口由虚拟模块 `virtual:xadmin-module-locales` 提供：模块映射仅包含当前启用且带语言包的模块，
  值为 `{ zh: () => import(...), en: () => import(...) }`（禁用模块的语言包不进入产物）；同一虚拟模块
  另导出按扩展懒加载的 `extensionLocaleLoaders`、顶层命名空间占位表 `extensionLocaleNamespaces` 与
  `extensionLocaleIds`。
- `src/plugins/i18n.ts` 导出 `ensureModuleLocale(moduleId)` / `ensureExtensionLocale(extensionId)`（首次加载 zh，
  当前语言为 en 或 `ensureLocale("en")` 已调用时同时加载 en；并发复用同一 Promise；按模块 / 扩展缓存）
  与 `ensureAllModuleLocales()` / `ensureAllExtensionLocales()`（测试环境预加载，不进入生产首屏路径）。

## dev 模式热失效

`build/modulePrune.ts` 的 `configureServer` 监听 `server.watcher` 的
`add` / `unlink` / `addDir` / `unlinkDir` 事件：路径位于 `src/views`、`src/extensions`、
`src/modules` 下时清空虚拟模块文件缓存，使 `virtual:xadmin-module-view-loaders`、
`virtual:xadmin-module-route-declarations`、`virtual:xadmin-module-locales` 三个模块在
`server.moduleGraph` 中失效并发送 `full-reload` 整页刷新，新增 / 删除视图或模块语言包
无需重启 dev server。

## 门禁

```bash
pnpm check:module-manifest   # 模块清单结构 / 依赖 / 归属 glob / i18n 命名空间与语言包一致性
pnpm check:module-manifest -- --report  # 仅报告，恒不失败
pnpm sync:module-manifest    # 从后端官方 xadmin.json 重新生成 src/modules/manifest.json
pnpm check:i18n              # 宿主 + 模块 + 扩展词条：zh/en 对称、引用命中、语法与命名空间唯一
pnpm check:i18n -- --report  # 仅报告
```

`check:module-manifest` 同时做跨仓核对：同工作区存在 `xadmin-server/*/xadmin.json`（或
`XADMIN_SERVER_DIR` 指向服务端目录）时，校验前端 `modules` 的 `id` / `level` / `depends`、
`ownership.views` / `ownership.api` / `ownership.i18n` 与官方清单一致，并校验 `packages` 的
包 id / `assembly` / 模块归属与官方清单一致，以及官方包 `frontend`
（`package` / `mode` / `i18n` / `contributions` / `extensions`）与模块前端声明字段合法；
单仓检出缺少服务端目录时打印 `[skip]` 并以 `0` 退出。
