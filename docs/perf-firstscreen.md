# 首屏画像与体积治理

> 2026-10-09 建立。回答两个问题：**首屏到底装了什么**（体积构成 + 资源瀑布 + 主线程阻塞），
> 以及**这一轮拆包做了什么、还差多少**。
>
> 三个数据源，口径互不替代：
>
> | 数据源                              | 口径                                                                                      | 命令                                   |
> | ----------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------- |
> | `scripts/bundle-size-baseline.json` | 首屏**静态** JS 闭包（index.html 的 module 入口 + 全部 modulepreload，逐文件 gzip9 求和） | `pnpm build && pnpm check:bundle-size` |
> | `scripts/bundle-analyze.mjs`        | 闭包内**模块级**构成（npm 包 / src 目录聚合）                                             | `pnpm analyze:bundle`                  |
> | `scripts/firstscreen-profile.mjs`   | 运行时**资源瀑布 + Long Task/TBT + LCP**（chromium，CDP + PerformanceObserver）           | 见下文                                 |
>
> 数字随机器变化，**只看同环境趋势**；运行时档位键 = `平台-CI`（`e2e/perf-baseline.json`）。

## 一、体积构成（治理前）

`pnpm analyze:bundle`（闭包内，renderedLength / 模块数）：

| chunk                            | rendered  | gzip≈    |
| -------------------------------- | --------- | -------- |
| `element.js`                     | 1740.5 KB | 608.6 KB |
| `index.js`                       | 814.2 KB  | 235.7 KB |
| `vue.js`                         | 596.4 KB  | 160.6 KB |
| `i18n.js`                        | 554.8 KB  | 103.9 KB |
| `dist.js`（wangeditor 附件插件） | 118.3 KB  | 43.1 KB  |
| `plus.js`                        | 100.0 KB  | 32.8 KB  |

分组 Top（renderedLength）：`element-plus` 1521.8 KB / 722 模块、`virtual:intlify-i18n` 434.7 KB、
`src/components` 345.0 KB、`@vue` 253.6 KB、`axios` 110.3 KB、`vue-tippy` 107.0 KB、
`plus-pro-components` 97.0 KB、`lodash-es` 83.5 KB、`@zxcvbn-ts` 68.1 KB。

门禁口径（gzip9，基线 2026-10-08）：闭包 **567.5 KB**（12 chunks），其中代码 496.3 / i18n 71.1；
主 chunk `index.js` **142.8 KB**；`element-plus` 239.3 KB。

**结论**：闭包的四成是 element-plus，而它由两件事撑起来——
① `src/plugins/elementPlus.ts` 的 78 个组件全量急加载注册；② `plus-pro-components`
（PlusSearch/PlusForm）从 `element-plus` 桶文件具名导入整套 EP 组件。
主 chunk 的头部则被入口模块图里的 **RePlusPage**（含 plus-pro / 表格栈）占据。

## 二、资源瀑布 / Long Task / LCP

`scripts/firstscreen-profile.mjs`：Playwright chromium + CDP `Network.*` 事件与
`PerformanceObserver`（`longtask` / `largest-contentful-paint`），整页直达目标路由。
采集页在脚本的 `PAGES` 登记（`--pages <name>` 可筛）：`login`（匿名 context，未登录
落地）、`welcome`（登录后首页 / 仪表盘卡片）、`dashboard-display`（全屏仪表盘）与
`system-user`（重列表页）；新增核心页时在 `PAGES` 加名称 + 路由 + 就绪选择器。
TBT = FCP 之后、load 之前 Long Task 超出 50ms 的累计。

**生产产物口径**（dist + `/api` 代理，`scripts/csp-page-server.mjs`，darwin-local）：

| 页面        | TTFB | FCP    | LCP    | DCL   | TBT  | Long Task |
| ----------- | ---- | ------ | ------ | ----- | ---- | --------- |
| welcome     | 1 ms | 160 ms | 760 ms | 45 ms | 0 ms | 1         |
| system-user | 1 ms | 188 ms | 188 ms | 46 ms | 0 ms | 2         |

dev 链路口径（vite 未打包，模块按需转换，只用于对比趋势）：welcome FCP 316 / LCP 928 ms，
system-user FCP/LCP 556 ms、Script 请求 **1000 个 / 1546 KB**——**dev 的数字不能当首屏结论**，
生产态由 modulepreload 闭包决定（上表）。

瀑布里的两个大件与首屏闭包无关，是**懒加载**被提前触发：

- `echarts`（raw 1062 KB）——`src/plugins/echarts.ts` 的启动预热。本轮已从「启动即预热」
  改为「load 后空闲预热」，首屏不再争带宽；图表页仍由 `echartsReady` 门控（见下节改进项）。
  追加轮次（下节 §五）已把预热整体移除，改为消费方门控——非图表页不再拉取这块。
- `ri` 图标集（raw 750 KB）——离线图标集按需加载（`ReIcon/src/iconRegistry.ts`），
  由用 `ri:` 图标的组件触发。

## 三、本轮改动与体积账

| 改动                          | 手法                                                                                                                                                                                                                                                                                                                         | 前 → 后                                                                    |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| RePlusPage 移出入口模块图     | `src/views/system/apiSearch.ts` 由 `@/components/RePlusPage` 桶导入改为 `.../utils/apiSearch` + `.../utils/suggest` 子路径；`main.ts` 里 RePlusPage 改 `defineAsyncComponent`                                                                                                                                                | 主 chunk 142.8 → 105.6 KB（该步之后主态）                                  |
| element-plus 桶文件退出入口图 | 急加载组件一律改用 `element-plus/es/components/<dir>/index.mjs` 子路径（`elementPlus.ts` / `App.vue` / `utils/cellRender.ts` / `utils/tagTone.ts` / `utils/message.ts` / `utils/http/*.ts` / `store/modules/notice.ts` / `hooks/useConfirm.ts`）；`@pureadmin/table` 取消全局 `app.use`（唯一消费方 RePlusPage 内部 import） | —                                                                          |
| 页面级 EP 组件按需            | `elementPlus.ts` 拆 `components`（外壳急加载）/ `lazyComponents`（`defineAsyncComponent`，同一 EP 模块共用一次动态 import）；漂移守卫同步识别两档                                                                                                                                                                            | 按需块脱离入口图                                                           |
| plus-pro 按需                 | `plusProComponents.ts` 全局 `app.use` 改为 `PlusSearch`/`PlusForm` 异步组件注册；取消 `plus-pro` / `element-plus` 的 `advancedChunks` 手工分组（分组会把「外壳共享内部模块」与「按需组件」并成同一 chunk，该 chunk 一旦被急加载侧引用就整体回到首屏，实测闭包无收益）                                                        | `plus-pro` chunk 249.6 → 按需                                              |
| 启动期带宽                    | `plugins/echarts.ts` 预热推迟到 `load` 后的空闲窗口（并记住 app 引用，页面自行 `loadEcharts()` 时同样能挂 `$echarts`）；`utils/routePrefetch.ts` 的无 `requestIdleCallback` 兜底由「固定 2s」改为「`load` 事件之后」                                                                                                         | LCP 改善（perf 门禁 welcome -48ms、user -64ms、monitor -56ms、logs -32ms） |
| 单测同步                      | 4 个 spec 的 `vi.mock("element-plus")` 改指子路径（message / message-box）                                                                                                                                                                                                                                                   | —                                                                          |

**最终对比**：

| 指标                  | 基线（2026-10-08） | 本轮                                | 目标               | 达成 |
| --------------------- | ------------------ | ----------------------------------- | ------------------ | ---- |
| 首屏 JS 闭包（gzip9） | 567.5 KB           | **432.6 KB**（-134.9 / **-23.8%**） | ≤ 482 KB（-15%）   | ✅   |
| 主 chunk（gzip9）     | 142.8 KB           | **78.2 KB**（-45.2%）               | ≤ 128.5 KB（-10%） | ✅   |
| 代码账本              | 496.3 KB           | 359.3 KB                            | —                  | —    |
| i18n 账本             | 71.1 KB            | 73.3 KB（+2.2，分账内部搬移）       | ≤ +15 KB           | ✅   |

**代价与遗留**：

1. **闭包内 chunk 数 13 → 94**：取消 EP/plus-pro 手工分组后，共享模块按 import 边界粒度拆分。
   总字节大幅下降，但首屏 `<link rel="modulepreload">` 数量上升（HTTP/2 多路复用下可接受）。
   若要收敛请求数，可评估 `advancedChunks` 的 `minSize` 类选项，或只为**纯懒加载**的
   EP 目录设组（注意 §三 记录的「分组把按需拉回急加载」陷阱）。
2. ~~**echarts 预热仍会在 load 后的空闲窗口拉取**（非图表页也会）。~~ **已解决（2026-10-09
   追加轮，见 §五）**：预热整体移除，改为「谁用谁加载」+ 消费方门控。
3. **i18n 账本 +2.2 KB**：`vue-i18n` / 少量共享模块被划入 i18n chunk，非语料增长。

## 四、复跑方式

```bash
# 1) 体积（静态闭包）
pnpm build && node scripts/check-bundle-size.mjs --format md

# 2) 模块级构成
KEEP_ANALYSIS_DIR=1 pnpm analyze:bundle

# 3) 运行时画像（需先在跑 E2E 栈）
#    后端：cd xadmin-server && DJANGO_SETTINGS_MODULE=tests.settings_e2e \
#          .venv/bin/python -m daphne -b 127.0.0.1 -p 18896 server.asgi:application
#    前端（dev 口径）：cd xadmin-client && E2E_API_PORT=18896 pnpm dev --port 8848 --strictPort
#    生产口径：pnpm build && node scripts/csp-page-server.mjs   # 18899：dist + /api 代理
node scripts/firstscreen-profile.mjs                       # 打印读数
E2E_BASE_URL=http://127.0.0.1:18899 node scripts/firstscreen-profile.mjs --update
```

`--update` 写入 `e2e/perf-baseline.json` 的 `firstscreen.<平台-CI>.<页面>` 键
（`{ ttfb, fcp, lcp, dcl, load, tbt, longTaskCount, longTasks[], waterfall[], heaviest[] }`），
与既有 `perf.e2e.ts` 的 TTFB/FCP/LCP/CLS 档位并存、互不覆盖。

## 五、追加轮：首屏之后的「不该花的字节」（2026-10-09）

§三 解决的是「首屏闭包多少字节」，本轮收口的是「首屏之后仍然花掉的字节」，并修掉
一处拆包本身引入的渲染回归（拆包后必须跑到的用例此前不在验收面内，全量跑批才暴露）。

| 改动                    | 内容                                                                                                                                                                                                                                          | 影响                                                                                                                                                                     |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| echarts 预热整体移除    | `plugins/echarts.ts` 不再在 `load` 后空闲拉取；共用图表卡新增门控包装 `views/dashboard/components/ChartCardAsync.ts`（`await loadEcharts()` 后再挂载 `ChartCard`），仪表盘 / 大屏展示 / 看板设计器 / 报表设计器统一改经包装挂载（4 个消费方） | 非图表页不再拉取 raw 1062 KB；图表页行为不变（挂载即加载、共用同一 promise），且冷启动直链不再依赖「预热是否刚好跑赢页面挂载」的竞态                                     |
| descriptions 改同步注册 | `plugins/elementPlus.ts` 的 `ElDescriptions` / `ElDescriptionsItem` 由异步档移回急加载档                                                                                                                                                      | `el-descriptions` 用 `flattedChildren` 扫描插槽 vnode 并按 `type.name === "ElDescriptionsItem"` 收集子项；异步包装（AsyncComponentWrapper）匹配不到 → 描述列表渲染成空表 |
| 守护                    | `plugins/__tests__/elementPlus.spec.ts` 新增用例：`ElDescriptionsItem` 必须登记在 `components`（同步档）                                                                                                                                      | 同类「父组件按类型名收集子组件」的组件被移入异步档时立即失败，不再等 E2E                                                                                                 |

**回归的暴露面**：受影响的抽屉资料区（成员详情 / 提交详情 / 审批详情 / 岗位预览 / MCP 配置等）
在双浏览器全部失败且重试同挂——**稳定失败即真回归**，不是 flaky；定位靠失败快照里
`el-descriptions` 渲染出「table + 空 rowgroup」这一特征形态。

**非图表页实测**（darwin-local，生产产物 + `csp-page-server` 口径，同 §二 环境，2026-10-23 复测）：

| 页面    | TTFB | FCP    | LCP    | DCL   | TBT  | Long Task | LCP 元素         |
| ------- | ---- | ------ | ------ | ----- | ---- | --------- | ---------------- |
| welcome | 1 ms | 172 ms | 244 ms | 49 ms | 0 ms | 1         | 操作日志时间线行 |
| login   | 4 ms | 120 ms | 120 ms | 51 ms | 0 ms | 0         | 登录页波浪背景图 |

## 六、首屏 LCP 收口（2026-10-23）

**现象**：生产产物 welcome 页 LCP **792 ms**（FCP 172 ms、TBT 0），LCP 元素是操作日志时间线的一行；
XHR 在 ~210 ms 已全部结束，说明瓶颈不在网络。

**根因**：两组渲染时序叠加——

1. 卡片 `v-motion` 入场初始 `opacity: 0` 且错峰延迟最高 640 ms，LCP 元素要等动画开始才可见；
2. 活跃用户卡片初始为空数组，数据到达后一次性插入 4 张卡，把下方图表/操作日志整行推下 140 px。

**改动**：

- welcome 卡片移除入场动画（内容首帧可见，不再用 opacity/位移动画）；
- `createDashboardState` 预分配 4 张活跃用户卡（1/3/7/30 天）占位，数值加载态用骨架；
- `firstscreen-profile.mjs` 增加 LCP 元素记录（`lcpElement`），基线同步更新。

**结果**（darwin-local，生产产物，多次复测）：

| 指标 | 改动前     | 改动后        | 变化            |
| ---- | ---------- | ------------- | --------------- |
| LCP  | 792 ms     | 244–280 ms    | **-65% ~ -69%** |
| FCP  | 172–184 ms | 172–180 ms    | 持平            |
| CLS  | 0.0095     | 0.0088–0.0095 | 无回退          |
| TBT  | 0 ms       | 0 ms          | 持平            |

**复跑**：`pnpm build` + `E2E_BASE_URL=http://127.0.0.1:18899 node scripts/firstscreen-profile.mjs`；
基线用 `--update` 回写。`perf.e2e.ts` 的 dev 链路数字受登录快路径影响，不作为首屏结论。

## 三、异步大 chunk 审计（2026-10-26）

构建产物 `dist/index.html` 的 modulepreload 闭包**不包含**下列 chunk；入口只保留动态
import 引用（`grep -Eo '(echarts|ri-|fa-solid|vanilla-jsoneditor)[^" ]*\.js' dist/index.html`
为空）。因此它们是按需下载，不属于首屏体积问题；本节只评估「首次进入对应页面」是否还能更快。

| chunk                | raw              | gzip             | 加载时机                                            | 结论 |
| -------------------- | ---------------- | ---------------- | --------------------------------------------------- | ---- |
| `echarts`            | 1060.8 KB        | 345.6 KB         | 图表页挂载时 `loadEcharts()` 动态加载               | 保留 |
| `ri` / `fa-solid`    | 749.9 / 631.2 KB | 184.4 / 197.5 KB | 首次命中该图标集（`iconRegistry` 动态 import 子集） | 保留 |
| `vanilla-jsoneditor` | 639.2 KB         | 176.4 KB         | JSON 字段编辑器/查看器挂载时异步加载                | 保留 |

审计结论：

1. **ECharts**：`src/plugins/echarts.ts` 已按需注册 Line/Bar/Pie + SVG renderer + 6 个组件，
   但注册入口必须从 `echarts/charts` / `echarts/components` 桶文件取具名导出；ECharts 的
   `package.json` 将 `lib/chart/*.js` / `lib/component/*.js` 声明为 sideEffects，且 exports
   未暴露深层 install 路径，桶内未用图表不会被摇掉，因此 345.6 KB 是「已注册图表集」的
   实际成本。按路由拆 line/bar/pie 需要页面级注册 + 动态注册表，收益只落在首次图表页，
   复杂度与回归风险不成比例，暂不做。
2. **vanilla-jsoneditor**：仅在 JSON 字段编辑器/查看器挂载时加载（`JsonInput.vue` 经
   `defineAsyncComponent` 进入表单渲染链），库本身为单体包，无安全拆分点。
3. **ri / fa-solid**：子集 JSON 已按图标集懒加载；进一步按 shard 拆分需要同时改
   `gen-icon-subset` 生成器与 `iconRegistry` 的 icon→shard 映射，属于独立优化项。
4. 首屏闭包门禁（`pnpm check:bundle-size`）继续作为回归护栏；若图表页 TTI 或首次
   菜单渲染成为目标，再按上述第 1/3 点单独立项。

> 数据来自本机 `pnpm build`（gzip 列取构建日志）；不同机器只比较趋势。

## 2026-12-22 源码扩展词条按需懒加载：i18n 账本回收

**背景（根因）**：官方功能（ai / approval / dataset / message / open_platform / plugin_market / ldap /
ops_monitor / datamask / demo-plugin）前端迁入 `src/extensions/<ext>/` 后，`src/plugins/i18n.ts` 用
eager glob 把全部 `../extensions/*/locales/zh-CN.{yaml,yml}` 合入宿主 zh 语料，全量 `full` 构建的
i18n 账本从 55.2 KB 增至 79.7 KB（+24.5 KB，超过单窗口 15 KB 预算）；2026-12-21 曾按例外流程刷新
基线（closure 557.1 / code 477.3 / i18n 79.7 KB）。

**方案**：

- 构建期由模块裁剪插件扫描 `src/extensions/*/locales`（成对 `zh-CN` + `en`，兼容 yml），在
  `virtual:xadmin-module-locales` 生成 `extensionLocaleLoaders` / `extensionLocaleNamespaces` /
  `extensionLocaleIds` 映射，扩展 YAML 改为按扩展 `zh` / `en` 独立动态 import，不再进入首屏闭包；
- 宿主只 eager 加载 `locales/zh-CN.yaml`；扩展词条由 `ensureExtensionLocale(extensionId)` 按需加载：
  首次加载 zh，当前语言为 en 或已调用 `ensureLocale("en")` 时同时加载 en，并发复用 Promise 并做
  顶层命名空间冲突 fail-fast；切换 en 时仅补齐「已加载 zh」的扩展 en；
- 扩展页面首帧词条就绪：生成的动态视图加载器在 import 扩展页面前 `await ensureExtensionLocale`，
  扩展自带的全屏路由声明（`src/extensions/<ext>/**/routes.ts`）由
  `wrapExtensionRouteDeclarations` 包装组件加载器，先确保词条再加载页面；
- 静态扩展命名空间在模块初始化时按构建映射预留（`extensionLocaleNamespaces`），runtime 扩展与
  未加载静态扩展同名时同样在注册阶段 fail-fast；显式 ensure 时的增量合并（`mergeLazyExtensionLocale`）
  继续拦截宿主 / 其它扩展 / 模块 / runtime 冲突；
- 单测环境由 `src/tests/setup.ts` 统一预加载全部扩展词条（`ensureAllExtensionLocales`），
  生产首屏不调用该函数。

**实测数据**（本机 `vite build` + `node scripts/check-bundle-size.mjs`）：closure **533.6 KB** /
code **478.0 KB** / i18n **55.6 KB**（均在各自预算内）。较 2026-12-21 例外基线 closure −23.5 KB、
i18n −24.1 KB；与迁移前基线（closure 531.9 / code 476.7 / i18n 55.2 KB）相比 i18n +0.4 KB、
代码 +1.3 KB（新增懒加载状态机、命名空间占位与构建生成包装代码），closure 531.9 → 533.6 KB。
按 `check-bundle-size.mjs` 规范以本次实测刷新
`scripts/bundle-size-baseline.json`（脚本按 UTC 记录 updated 为 2026-12-21，本机日期 2026-12-22）；
后续扩展词条仅影响按需 chunk，不再计入首屏闭包。
