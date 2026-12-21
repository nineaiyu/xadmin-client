# src/extensions/ —— 二开页面扩展区

> 插件页面优先从 `@xadmin-io/sdk` 导入稳定面（`RePlusPage` / `DataTable` /
> `ReStateContainer` / `addDialog` / `addDrawer` / `BaseApi` / `usePageAuth` /
> `useDict` 等字典读取 / 契约类型）；`@/sdk/plugin` 作为兼容别名保留，两种写法
> 指向同一门面文件与同一模块实例（导出对象引用一致）。不要直接依赖组件与接口层的
> 内部实现路径。
>
> 二开（含插件）的前端页面放这里，不污染 `src/views/`。
> 路由是**菜单驱动**的：本目录已被动态路由 glob 覆盖
> （`src/router/utils/async-routes.ts` 经模块裁剪虚拟加载表同时扫
> `/src/views/**` 与 `/src/extensions/**`），**新增页面不需要改任何前端路由文件**。

## 当前官方自带扩展

- 官方 bundled 源码扩展（目录均带 `.xadmin-source-plugin.json` 标记）：`ai`、`approval`、
  `dataset`、`message`、`open_platform`、`plugin_market`、`ldap`、`ops_monitor`、`datamask`。
- 目录名以服务端官方包 `frontend.extensions` 为准；`ops_monitor` 对应官方包 `ops_monitor`
  （因根 `ops/` 冲突使用 `ops_monitor`，模块 id 仍为 `ops`）。
- `src/modules/` 仅保留 `demo`、`devtools`、`task_center` 的前端归属（views / api / i18n）与语言包，
  其余官方模块的页面、接口与词条均已迁入本目录对应扩展。

## 接线三步（以 demo-plugin 为例）

活示例：`src/extensions/demo-plugin/`（配套后端插件
`xadmin-server/examples/plugins/xadmin-demo-plugin`）。

1. **写页面组件**：`extensions/<module>/index.vue`。
   `defineOptions({ name })` 是路由匹配键，**必须定义且与后端菜单种子的
   `name` 一致**（也是权限点 `<动作>:<组件名>` 的后缀）——改名即断路由，
   且无编译期报错（守护门禁：`pnpm check:menu-components`）。
2. **登记菜单种子（后端）**：在所属应用 / 插件包的 `seeds/menu.json` 写
   页面菜单（`menu_type=1`、`component="extensions/<module>/index"`）与
   权限点（`menu_type=2`、`name="<动作>:<组件名>"`）。`component` 片段以
   `extensions/` 开头时由 `resolve-component.ts` 定位到本目录（见其候选链）。
3. **灌种子**：宿主侧 `python manage.py load_init_json`（应用需在
   `XADMIN_APPS` 中，插件同理——装了才收集，未装不残留菜单）。

## 扩展骨架生成

扩展页面与扩展词条可用脚手架生成（不写 `src/views/` 与 `src/api/`）：

```bash
pnpm gen:module <module> [page] --extension [--force]
```

- `page` 省略时与 `module` 同名；命名规则与普通 `gen:module` 一致（组件名即菜单 `name` 与权限点后缀）。
- 产物：
  - `src/extensions/<module>/<page>/index.vue`：仅从 `@xadmin-io/sdk`（兼容别名
    `@/sdk/plugin`）导入 `BaseApi` / `RePlusPage` / `defineListPage` 的最小元数据列表页；
  - `src/extensions/<module>/locales/{zh-CN,en}.yaml`：顶层键为扩展词条命名空间，zh/en 对称的最小词条；
  - `scaffold/<module>/menu.json`：待合入后端种子的菜单与权限点片段
    （`component="extensions/<module>/<page>/index"`、`path="/<module>/<page>/index"`）。
- 生成后按提示把 `menu.json` 合入所属应用 / 插件包的 `seeds/menu.json` 与 `seeds/menumeta.json` 并做权限点对账；
  `pnpm check:extension-boundary` 校验导入边界，`pnpm check:i18n` 校验扩展词条对称，
  `pnpm check:menu-components` 校验菜单组件片段可解析。

## 扩展贡献运行时（SDK）

`@xadmin-io/sdk`（兼容别名 `@/sdk/plugin`）导出 `defineExtension` / `registerExtension` 等扩展贡献 API，
可声明元数据 `inputType` 渲染器贡献（`inputRenderers`，注册时写入 RePlusPage
既有 search / form / detail 渲染器表）与宿主壳层插槽贡献（`shellSlots`，排序
按 `order` 升序、缺省 0）。最小用法：

```ts
import { defineExtension, registerExtension } from "@xadmin-io/sdk";

const ext = defineExtension({
  id: "my-plugin",
  contributions: {
    shellSlots: [{ slot: "navbar-actions", component: MyButton, order: 10 }]
  }
});
registerExtension(ext);
```

`defineExtension` 只校验并返回冻结副本；`registerExtension` 先做完整校验
（含 id 重复），失败不留下半注册状态。

## runtime 扩展包加载器（默认开启）

> 宿主接入默认开启 runtime 扩展加载：仅当 `VITE_RUNTIME_EXTENSIONS` 显式为 `0` / `false` 时关闭（见下文「宿主接入」）。
> **信任策略**由宿主侧决定：生产语义默认 `signed-only`（仅信任通过 Ed25519 验签且公钥在可信目录中的扩展，未签名扩展不进入公开索引）；
> 开发 / 测试 / Django `DEBUG` 环境默认 `allow-unsigned`（显式配置 `XADMIN_PACKAGE_SIGNATURE_POLICY=allow-unsigned` 亦可放行未签名产物）。
> 统一归档（`frontend/` 随包）还要求内层清单单独签名 + 外层归档签名（`signed-only` 下缺一不可，外层签名不替代内层信任根）；受统一包托管的前端目录不可独立覆盖 / 移除（`XADM-PKG-428`）。
> 扩展页面可通过 `pages` 贡献由动态宿主组件响应式渲染（重载自动切新页面、卸载回退兜底，见文末与后端限制页 §1.6）。

`@xadmin-io/sdk`（兼容别名 `@/sdk/plugin`）额外导出 runtime 扩展包加载 API：`parseRuntimeExtensionManifest` /
`loadRuntimeExtension` / `reloadRuntimeExtension` / `unloadRuntimeExtension` /
`listRuntimeExtensions` / `listLoadedRuntimeExtensions` / `getLoadedRuntimeExtension` /
`isRuntimeExtensionLoaded` / `resetRuntimeExtensions`（管理 / 测试辅助：清空已加载扩展并取消在途操作）
与 `unregisterExtension`（从注册表移除指定扩展，不清渲染器表）。
清单协议与错误码 `XADM-EXT-001~009` 见后端
`docs/plans/插件化Phase3-接口协议-2026.12.md` §4：
清单校验（严格字段白名单 / 安全相对路径 / semver 版本）→ host/sdk 兼容范围 →
同源资源 URL 校验 → 声明 `files` 的 SHA-256 校验和 → 动态加载默认导出
`ExtensionDefinition`（id 与清单一致）→ 注册并注入带 `data-xadmin-runtime-ext`
标记的样式 `<link>`；同 id 新版本完整成功后才切换，失败保留旧版本并返回
`{ ok: false, code, error }`（不向顶层抛错）。

**资产地址带内容哈希**：清单为某文件提供了 SHA-256 时，其地址追加 `?v=<sha256 前 16 位>`
（入口、`styles`、`locales`、`files` 声明的资产一致）；清单缺该项哈希时保持原地址。
校验和拉取、样式 `<link href>`、词条拉取与资产加载共用同一带哈希地址：内容变化即哈希变化
即地址变化，同版本重发不会命中浏览器模块映射里的旧实例，也不会被 immutable 缓存挡住。

**入口校验字节即执行字节**：入口校验通过后用响应字节构造 `Blob`（`text/javascript`）的
blob URL 执行并在结束后 revoke（校验 fetch 只拉取一次，不二次请求）；同入口 URL 重复加载
复用已校验模块不重复求值。环境无 `URL.createObjectURL`、CSP 禁止 `blob:` 或入口非自包含
（含相对导入）时回退入口 URL 动态导入，并 `console.warn` 一次。

### 热更新（热加载 / 热卸载 / 热更新）

```ts
import {
  getLoadedRuntimeExtension,
  isRuntimeExtensionLoaded,
  listLoadedRuntimeExtensions,
  reloadRuntimeExtension,
  unloadRuntimeExtension
} from "@xadmin-io/sdk";

// 重新拉取清单（缺省取 `${baseUrl}/index.json` 中该 id 的最高版本）与资源并校验加载；
// 也可用 options.manifest 直接指定目标清单（仍走完整校验 / 加载）
const result = await reloadRuntimeExtension("acme-demo", {
  fetchImpl,
  loadModule
});
if (!result.ok) console.warn(result.code, result.error); // 旧版本保持 loaded 可继续使用

getLoadedRuntimeExtension("acme-demo"); // 已加载副本（未加载返回 undefined）
isRuntimeExtensionLoaded("acme-demo");
listLoadedRuntimeExtensions(); // 完整快照数组（按 id 升序）

unloadRuntimeExtension("acme-demo"); // 幂等：取消在途操作并移除注册、词条、样式与已加载表条目
```

- `reloadRuntimeExtension(id, options?)`：任一阶段失败返回 `{ ok: false, code, error }`
  且旧版本保持已加载状态（注册 / 样式 / 已加载表 / runtime 词条均保留）；错误码沿用
  `XADM-EXT-001~009`。**同 id 的加载 / 重载调用按到达顺序串行执行**，并发调用不会产生
  并发切换或脏状态；目标清单可在索引中按 semver 选取最高版本。成功重载会按新清单的
  `locales` 拉取并原子替换该扩展的 runtime 词条（清单不再声明 `locales` 时清空旧词条），
  词条拉取失败 / 超时 / 冲突只告警并保留旧词条。
- `unloadRuntimeExtension(id)`：同步清理注册、带标记样式、已加载表与 runtime 词条，
  重复调用无副作用；同时递增该 id 的操作代次并**中止该扩展在途网络请求**，使此前
  **在途 / 排队的加载与重载全部失效**（返回 `{ ok: false, code: "XADM-EXT-009",
cancelled: true }` 且不注册、不写样式、不写表、不写词条，不向顶层抛错）；卸载之后
  入队的新操作按新代次正常执行。
- `resetRuntimeExtensions()`（管理 / 测试辅助）：清空全部已加载扩展并递增全局代次，
  使所有 id 的在途 / 排队操作失效并中止其请求；不改变宿主其它注册表。
- **同版本重发**：入口、样式、词条与资产地址均带内容哈希，同版本覆盖后的新内容可被 reload 取到；
  签名仍必须重做并在服务端覆盖安装。`xadmin-ext` 检测到「同版本覆盖且内容已变」会告警。
  **发布新内容仍建议升版本**。

### 取消、AbortSignal 与超时

- **请求级中止**：清单索引、校验和文件、词条 JSON 等 `fetch` 都串入请求级
  `AbortSignal`。`unloadRuntimeExtension(id)` / `resetRuntimeExtensions()` 或传入
  `options.signal` 外部取消时，同步中止对应扩展在途请求（共享加载器、热重载索引与
  宿主连接入的词条同步器均覆盖）；被中止的请求统一收敛为 `XADM-EXT-009` cancelled
  结果（`cancelled: true`），不产生未处理 rejection、不打印无意义告警、不提交注册 /
  样式 / 已加载表 / 词条。若中止发生在提交前，旧版本与旧词条保持不变。环境缺少
  `AbortController` 时自动降级为按代次丢弃结果的既有行为。
- **队列取消**：同 id 操作正常时仍严格串行；代次失效 / 外部取消后，排队任务不再等待
  前序 Promise，立即以 `XADM-EXT-009` 结束（注入的 `loadModule` 永不 resolve 也不会
  悬挂队列），随后入队的新操作按新代次正常加载。动态 `import` Promise 本身无法被
  浏览器真正中断，仍以丢弃结果、防止提交副作用的方式兜底。
- **词条超时**：词条 JSON 拉取新增单阶段超时，优先沿用 `options.timeoutMs`，未指定时
  默认 `5000ms`（`DEFAULT_RUNTIME_EXTENSION_LOCALE_TIMEOUT_MS`）；超时后中止请求、
  以 `XADM-EXT-008` 告警并保留旧词条，不撤销已加载扩展。

宿主接入在 `src/plugins/runtimeExtensions.ts`：默认开启，仅当
`VITE_RUNTIME_EXTENSIONS` 显式为 `0` / `false`（忽略大小写与首尾空白）时关闭；
开启时拉取 `${baseUrl}/index.json`（`{"extensions":[manifest...]}`，默认
`baseUrl="/api/xadmin/extensions"`）并逐个加载；单条失败只告警不阻塞启动。
索引级失败（网络 / HTTP / 超时 / 非法格式）按 `retryDelaysMs` 有界自动重试
（默认 `[1000, 2000, 4000]`，传 `[]` 关闭；负数 / 非有限值被忽略，超大值钳制到定时器安全上限）；
失败不永久缓存 Promise，`getRuntimeExtensionsInitState()` 返回 `{status, attempts, error?}`，
`retryRuntimeExtensionsInit()` 可手动重试，`resetRuntimeExtensionsHost()` 中止在途初始化、
清理未决重试计时器并复位状态；外部 `signal` 中止或重置后旧任务不会回写状态或注册扩展。

初始化成功后 `initRuntimeExtensions()` 保持幂等，**不会感知索引变化**（新装的扩展不会出现在已打开的
页面里）。安装 / 移除后的联动入口：

- `rescanRuntimeExtensions(options?)`：中止在途初始化并重新拉取 `index.json`、逐个加载；已加载的扩展
  按新索引重新校验加载，索引中已不存在的已加载扩展被卸载。返回结束后的状态快照。
  「代码生成 → 扩展管理」抽屉在安装 / 移除 / 刷新后调用它；
- `getRuntimeExtensionLoadStates()`：最近一轮初始化中每个扩展的加载结果
  `{id, version, status: "loaded" | "failed", code?, error?}`（按索引顺序，返回副本）；
  单条失败只告警、不拖垮其余扩展，失败原因在这里可读。管理面板的「本页加载状态」列即取自这里；
- `whenRuntimeExtensionsSettled()` / `isRuntimeExtensionsSettled()`：等待（或判断）初始化是否结束，
  只等待、不发起初始化。动态路由构建时若菜单 `component` 未命中，会等到初始化结束后仍未命中才报
  「动态路由组件未匹配」，避免把「扩展尚未加载」误报成「缺页面文件」。
  共享运行时注入（`build/runtimeExtensionShared.ts`，import map 与 shim chunk）使用同一
  开关语义，默认注入；设为 `0` / `false` 时既不注入标签也不产出额外 chunk，首屏闭包与
  体积不变。生产启用扩展保持默认开启即可（也可显式 `VITE_RUNTIME_EXTENSIONS=1`），
  扩展入口经 import map 消费宿主共享依赖。

扩展资产同源托管地址：`/api/xadmin/extensions/<id>/<version>/<relative_path>`
（示例扩展包见 `xadmin-server/extensions/acme-demo/1.0.0/`，目录布局与清单
`files` 校验和协议见后端 `docs/plans/插件化Phase3-第二批-数据结构-2026.12.md`）。
清单声明 `locales` 时，扩展加载成功后宿主逐个拉取对应 JSON 并调用
`src/plugins/i18n.ts` 的 `registerRuntimeExtensionLocale` / `replaceRuntimeExtensionLocales`，
把顶层命名空间注册进 `zh-CN` / `en`（`zh` 归一为 `zh-CN`）；顶层键与宿主 / 静态扩展 /
模块 / 其它 runtime 扩展冲突时 fail-fast，词条拉取或注册失败仅告警，不撤销已加载扩展。
runtime 词条**只支持 `zh-CN` 与 `en` 两种语言**（与宿主当前语言集一致）：`locales` 里声明其它语言时，
该语言的词条在加载时被跳过并告警，扩展其余部分照常加载。
`unregisterRuntimeExtensionLocales(extensionId)` 按扩展注销其注入的词条（`extensionId`
可传扩展 id 或 `runtime:<id>`），只移除该扩展且归属未变的顶层键并恢复响应式刷新；
宿主既有同名 key 与其它扩展词条不受影响。

## Shell 槽位

宿主壳层通过 `ExtensionSlot`（`@xadmin-io/sdk` 同名导出，与
`@/components/ExtensionSlot` 同一引用）预留扩展注入点：

```vue
<template>
  <ExtensionSlot name="navbar-actions" />
</template>

<script setup lang="ts">
import { ExtensionSlot } from "@xadmin-io/sdk";
</script>
```

- **宿主槽位名**：`navbar-actions`，挂载在顶栏右侧动作区（纵向 / 混合 / 横向布局共用，
  `NavbarActions` 内）；扩展用 `shellSlots: [{ slot: "navbar-actions", component, order? }]`
  贡献组件，按 `order` 升序（缺省 0，同 order 保持注册顺序）渲染，每个贡献平铺直出、无额外包裹。
- **无贡献零 DOM**：槽位没有任何贡献时不渲染元素 / 文本 / 注释占位，默认顶栏视觉与布局零变化。
- **响应式**：已挂载的 `ExtensionSlot` 会随 `registerExtension` / `resetExtensions` 自动更新，
  不要求在页面加载期一次性注册。

## 动态扩展点（贡献注册、版本兼容与异常隔离）

扩展可在 `contributions.extensionPoints` 声明任意扩展点贡献（通用、无需改动宿主注册表）：

```ts
import {
  defineExtension,
  defineExtensionPoint,
  getExtensionPointContributions,
  invokeExtensionPoint,
  registerExtension,
  registerExtensionPoint
} from "@xadmin-io/sdk";

// 宿主声明扩展点（可选：版本与旧主版本适配器）
registerExtensionPoint({
  id: "editor.toolbar",
  version: "1.0.0",
  adapter: (contribution, ctx) => ({
    handler: (...args) => contribution.handler?.(...args)
  })
});

// runtime 扩展对外提供扩展点时带上归属：扩展被卸载 / 重载时加载器会清理这个定义，
// 入口模块重新求值再次注册才不会抛「扩展点已注册」
registerExtensionPoint(
  { id: "my-plugin.tools", version: "1.0.0" },
  { owner: "my-plugin" }
);

registerExtension(
  defineExtension({
    id: "my-plugin",
    contributions: {
      extensionPoints: {
        "editor.toolbar": [
          { id: "save", handler: () => save(), priority: 10, version: "1.0.0" }
        ]
      }
    }
  })
);

// 查询：按 priority 降序（缺省 0）、同优先级保持注册顺序，返回副本并附带 extensionId
const contributions = getExtensionPointContributions("editor.toolbar");

// 调用：依次执行带 handler 的贡献（同步 / 异步均 await），单个抛错不影响其它贡献
const summary = await invokeExtensionPoint("editor.toolbar", payload);
// summary = { pointId, ok, results: [{ contributionId, extensionId, value }], errors: [...] }
```

- **唯一性**：同一扩展点下的贡献 `id` 在单个扩展内与跨扩展均唯一，冲突在
  `defineExtension` / `registerExtension` 阶段 fail-fast（不留下半注册状态）；不同扩展点
  可使用相同贡献 id。
- **注销即清理**：`unregisterExtension` / `resetExtensions` 移除扩展定义时，其全部
  `extensionPoints`（以及 shellSlots / 注册表查询）贡献一并消失；`unregisterExtensionPoint`
  仅移除扩展点定义（适配器与版本元数据），重复调用幂等。
- **扩展点定义的归属**：`registerExtensionPoint(def, { owner: <扩展 id> })` 会记录定义归谁所有。
  runtime 扩展**卸载**时它注册的扩展点定义一并清理；不卸载直接**重载**且入口地址变化（内容变了）时，
  加载器先摘除旧定义再求值新入口，新入口未成功提交（失败 / 取消 / 冲突）则恢复旧定义；
  入口地址未变（同版本同内容）时入口命中浏览器模块映射、不会重新求值，旧定义保持不动。
  不带 `owner` 注册的扩展点（宿主 / 静态注册）不随任何扩展清理。
- **向下兼容**：贡献版本取 `apiVersion ?? version`；与扩展点主版本（缺省 `1`）一致时直接生效，
  主版本不同或版本无法解析时——扩展点声明了 `adapter` 则先适配（返回部分贡献字段或 `null`），
  否则告警并跳过该贡献，**不会抛错阻断其它贡献**（`console.warn` 带 `[extensions]` 前缀）。
  未注册的扩展点按默认版本 `1` 校验。
- **异常隔离**：`invokeExtensionPoint` 对每个贡献独立 try/catch，失败进入 `errors` 并告警，
  其余贡献照常返回；仅提供 `component` 的贡献不参与调用。宿主壳层渲染继续复用
  `ExtensionSlot` 与 `app.config.errorHandler` / `reportGlobalError` 的全局错误处理模式。

## 导入边界

扩展代码只能从三类来源导入，越界会被 `pnpm check:extension-boundary` 拦下：

- 同一扩展根目录内的相对路径（`./` / `../` 不得越出 `src/extensions/<ext>/`）；
- SDK 门面 `@xadmin-io/sdk` 或兼容别名 `@/sdk/plugin`（精确匹配，禁止 `@/components/*`、
  `@/views/*` 等内部路径）；
- 白名单共享依赖：`vue`、`vue-router`、`pinia`、`element-plus`、`@element-plus/icons-vue`、
  `echarts`（与 `runtime-shared.json` 的 7 项清单一致，第 7 项即 SDK 门面自身）。

例外：官方 bundled 源码插件可在扩展根放置 `.xadmin-source-plugin.json`
（`{"schemaVersion":1,"package_id":"<id>","kind":"official","hostImports":true}`），
声明编译期受信源码并允许宿主 `@/` 内部导入；该标记只由官方源码包使用，第三方源码插件与
runtime 扩展仍须遵守上述 `@xadmin-io/sdk` 边界。

本地复跑：`pnpm check:extension-boundary`（加 `--report` 仅报告不失败）。

## 扩展词条（i18n）

- 词条目录：`src/extensions/<ext>/locales/zh-CN.yaml` 与 `en.yaml`（可选；存在时必须成对，兼容 `.yml`）。
- 顶层键即扩展词条命名空间（如 `pluginNote:`），不得与宿主 `locales/*.yaml` 或其它扩展的顶层键重名；
  冲突由启动期命名空间占位、懒加载增量合并与 `pnpm check:i18n` 三侧 fail-fast（报错含冲突键与扩展目录）。
- 运行时由 `src/plugins/i18n.ts` 按扩展懒加载并合并：构建期模块裁剪插件在
  `virtual:xadmin-module-locales` 生成按扩展的 `zh` / `en` 动态 import 映射（扩展 YAML 不再随首屏
  eager 合并）；扩展视图加载器与扩展全屏路由声明在加载页面前 `await ensureExtensionLocale(<扩展 id>)`，
  首次加载 zh，当前语言为 en 或已调用 `ensureLocale("en")` 时同时补齐 en；宿主 en 切换时仅补齐已加载
  扩展的 en。`RePlusPage` 的 `locale-name="<命名空间>"` 自动翻译对扩展词条同样生效。
- 每个语言内部沿用宿主词条规则（zh/en 键集合与占位符对称、禁止 HTML 标签与裸 `|` / `@`）；
  校验入口：`pnpm check:i18n`。

## 约定与边界

- 页面形态与 `views/` 完全同构：列表页用 `RePlusPage`（列 / 表单 / 按钮可全部
  来自后端元数据，见 demo-plugin 的最小形态），API 走 `BaseApi` 家族。
- 词条照常登记 `locales/{zh-CN,en}.yaml`（zh/en 对称，`pnpm check:i18n` 会拦）。
- 菜单种子引用的每个 `component` 都必须能在本目录或 `views/` 解析到真实文件
  （`pnpm check:menu-components`，与后端 `sync_menu_permissions --dry-run`
  的「缺口 0 条」共同构成断链守护）。
- 插件页面的存活周期跟随插件：插件卸载后请同步移除对应 extensions 页面，
  避免种子已删、页面残留的孤儿组件。

## runtime 扩展构建（`@xadmin-io/cli` / `xadmin-ext`）

第三方 runtime 扩展（免宿主构建）用独立工具包 `@xadmin-io/cli`（位于 `packages/xadmin-cli/`，包名 `@xadmin-io/cli`，bin `xadmin-ext`）产出宿主可加载的版本化产物；宿主仓内 `pnpm build:runtime-extension` 与 `scripts/lib/runtime-extension-manifest.mjs` 保留为兼容转发，行为不变，第三方无需检出宿主前端仓：

```bash
# 独立工具（npm i -g @xadmin-io/cli 后任意目录可用；宿主仓根目录没有 xadmin-ext bin，
# `pnpm exec xadmin-ext` 会报 not found）
xadmin-ext <source-dir> --out <out-dir> \
  [--version x.y.z] [--minify] [--sign-key <pem>] [--key-id <id>] [--json]

# 宿主仓内兼容入口（在 xadmin-client/ 下执行，转发到 @xadmin-io/cli 同一实现）
pnpm build:runtime-extension <source-dir> --out <out-dir> \
  [--version x.y.z] [--minify] [--sign-key <pem>] [--key-id <id>] [--json]

# 不装全局包、直接跑仓内 CLI（在 xadmin-client/ 下）
node packages/xadmin-cli/bin/xadmin-ext.mjs --help
```

- 输入 `<source-dir>`：`xadmin.extension.json` 及清单声明的 `entry` / `styles` / `locales` 源文件；
- 输出 `<out-dir>/<id>/<version>/`：`xadmin.extension.json`、`entry.js`、`style.css`、`locales/*.json`；
  清单 `entry` 统一重写为 `entry.js`，剔除旧 `files` / `signature` 后按实际产物重算 SHA-256；
- 共享运行时（**7 项**：`vue` / `vue-router` / `pinia` / `element-plus` / `@element-plus/icons-vue` / `echarts` / `@xadmin-io/sdk`）
  外置；唯一清单源是 `packages/xadmin-cli/src/runtime-shared.json`，宿主 import map、shim、CLI 白名单与边界门禁同源派生。
  `import { MagicStick } from "@element-plus/icons-vue"` 合法；宿主侧为按需 chunk `static/runtime/element-plus-icons-vue.js`。
- **普通 npm 依赖会被打包**：清单之外、能在扩展目录（或其上层）`node_modules` 里解析到的依赖
  （日期库、校验库、组件库等，ESM / CommonJS 均可）由 Vite 打进单文件 `entry.js`，不复制进产物目录；
- **宿主内部不可用**：宿主别名 `@/`、`@build/` 与 `@xadmin-io/sdk` 子路径（如 `@xadmin-io/sdk/bundle`）
  构建期直接报错；解析不到的裸说明符（未安装 / 拼写错误）与 Node 内置模块同样报错；
  构建后再次核对产物只残留相对导入与共享清单内的裸说明符。
  扩展自身相对导入（如 `./helper`）参与打包；
  支持 `.ts/.tsx/.js/.jsx/.vue`（`.vue` 需已安装可选 peer `@vitejs/plugin-vue`；`@xadmin-io/cli` 依赖 `vite ^8.3.5`，
  构建机需 Node ≥ 26——与宿主前端仓对齐的硬要求，原因见 `packages/xadmin-cli/README.md`）；
- 清单 `locales` 只支持 `zh-CN`（可写 `zh`）与 `en`；`host` / `sdk` 是版本区间，前端按 npm 语义化版本规则解析
  （支持 `^ ~ >= < ||`，实现在 `src/sdk/plugin/runtimeVersion.ts`）。它与后端 `host` / `sdk.backend` 的
  版本区间写法不是同一套规则，算符差异以后端插件作者文档为准。
- **同版本重发建议升版本**：宿主按 `<id>/<version>` 缓存资产；入口 / 样式 / 词条地址带清单文件哈希，
  同版本重发内容变化可被感知，`xadmin-ext` 对同版本覆盖且内容已变告警；签名必须重做并在服务端覆盖安装；
- 可编程 API：`import { buildRuntimeExtension, SHARED_RUNTIME_EXTERNALS } from "@xadmin-io/cli/extension"`，
  清单规范化 / 签名负载工具从 `@xadmin-io/cli/manifest` 导出；
- `--sign-key` 为 Ed25519 PKCS8 PEM，签名输入与宿主 `extensions_trust.canonical_signature_payload` 一致，
  输出 `signature: {algorithm: "ed25519", keyId, value}`；`--key-id` 缺省取私钥文件名去扩展名
  （私钥 `signing.pem` → keyId `signing` → 宿主需放 `trusted_keys/signing.pub`），不一致时请显式传 `--key-id`；
  `--json` 输出 `{ok, id, version, outDir, manifestPath, files, entry, styles, locales, signed, problems, warnings}`。
- 产物目录布局与宿主扩展资产地址 `/api/xadmin/extensions/<id>/<version>/<relative_path>` 对应。
- 产物校验与托管：`xadmin extension verify <built-dir>` 校验清单 / `files` SHA-256 / 签名策略，
  `xadmin extension install <built-dir> --dir <BASE_DIR>/extensions` 原子落位（`list` / `remove` 管理已装扩展）；
  也可交给后端统一归档：`python manage.py xadmin package build <包目录> --frontend-dir <built-dir> --output <file>` 将产物写入归档 `frontend/` 条目，随 `xadmin runtime install/upgrade` 联动安装到 `<extensions_dir>/<ext_id>/<version>/`（失败回滚后端目录）；
- runtime 扩展 `pages` 页面贡献由动态宿主组件响应式渲染：重载自动切换到新页面、卸载回退兜底提示；未登录 / 无权限时按宿主鉴权链处理。
- 扩展产物校验与托管遵循宿主签名策略：生产默认 `signed-only`，未签名产物仅在显式 `allow-unsigned`（开发 / 测试）时进入索引。
- 源码样例：`xadmin-server/examples/extensions/acme-demo/`（与仓内已签名产物 `extensions/acme-demo/1.0.0/` 对应，
  并补齐 `pages` 页面贡献、`extensionPoints` 贡献与带归属的扩展点定义；README 说明如何用自己的密钥构建与签名）。
