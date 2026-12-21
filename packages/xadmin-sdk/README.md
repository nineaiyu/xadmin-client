# `@xadmin-io/sdk`（独立分发包）

xadmin 插件前端 SDK 稳定门面的独立包形态：`package.json`（`name: "@xadmin-io/sdk"`、
`type: module`、`exports` / `types` / `files`）与两套产物：

- 发布包默认入口 `.`（`main` / `module` / `types` 同源）：自包含产物 `dist-bundle/index.js` +
  `dist-bundle/index.d.ts` + `dist-bundle/style.css` + `dist-bundle/THIRD_PARTY_NOTICES.md`
  （宿主源码 / 组件打包进单文件，只外置 6 个共享运行时包，契约见下「分发契约」）；
- 兼容别名 `./bundle`（与 `./bundle/style.css`）：指向同一份自包含产物，保留给既有消费者；
  `./style.css` 为同份样式表的别名；
- 宿主内旧产物 `dist/index.js` + `dist/index.d.ts`（宿主耦合模块与共享运行时全部外置，仅在
  宿主仓内可用；保留给宿主内构建 / 测试，仍随包发布并被 `verify:sdk:package` 要求存在）。

## 构建

```bash
cd xadmin-client
pnpm build:sdk            # 宿主内旧产物 dist/ 构建（等价于在 packages/xadmin-sdk 下执行 node ../../scripts/build-sdk-package.mjs）
pnpm check:sdk            # 仅校验包清单（默认入口 / ./bundle 别名 / types / files）与生成入口是否与宿主门面同步（不写文件）
pnpm build:sdk:bundle     # 自包含默认入口产物构建，输出 packages/xadmin-sdk/dist-bundle/
pnpm verify:sdk:package   # 发布包内容校验（npm pack --dry-run，不落盘 tarball；含清单入口一致性）
```

也可在 `packages/xadmin-sdk` 下执行 `pnpm build` / `pnpm build:bundle` / `pnpm check` / `pnpm verify`
（对应 `scripts` 中的同名命令）。

产物落在 `packages/xadmin-sdk/dist/` 与 `packages/xadmin-sdk/dist-bundle/`（均已被仓库
`.gitignore` 忽略，不入库）。

### 入口定位（先读）

发布包默认入口 `.` 与兼容别名 `./bundle` 指向**同一份**自包含产物（`dist-bundle/`）；`dist/`
是宿主内旧构建产物，不再是默认入口。三者关系与边界：

|                                                                                                  | 默认入口 `.` / 兼容别名 `./bundle`（`dist-bundle/`）                                                      | 宿主内旧产物 `dist/`                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 宿主耦合模块（`@/components/RePlusPage`、`@/router/utils`、`@/plugins/i18n`、`@/utils/dict` 等） | 自带一份宿主实现（打包进单文件）                                                                          | 经 `src/sdk/plugin/hostBridge.ts` 单点桥接后原样外部导入                                                                                                                                                                                                      |
| 共享运行时（`vue` 等 6 个包）                                                                    | 外置（含其子路径）                                                                                        | 外置（连同 `@/…` 一并外置）                                                                                                                                                                                                                                   |
| 能用在哪                                                                                         | 任何能解析 `vue` 等 6 个共享包的独立项目（也可在宿主内使用）                                              | **只在宿主仓内可用**：宿主的 Vite / Vitest / TypeScript 经 `build/utils.ts` 的 `alias` 与 `tsconfig.json` 的 `paths` 把 `@xadmin-io/sdk` 指向 `src/sdk/plugin/index.ts`（同一模块实例）；仓外项目解析不了 `@/…` 导入；`dist/` 仅为宿主内构建 / 测试与兼容保留 |
| 扩展注册表                                                                                       | **私有的一份**：`registerExtension` / `registerExtensionPoint` 写进自包含产物内部的注册表，宿主永远看不到 | 与宿主是**同一份**                                                                                                                                                                                                                                            |

因此：

- **runtime 扩展不要用 `./bundle` 或本包的自包含产物。** 扩展产物在浏览器里由宿主加载，必须与宿主
  共用同一个注册表和同一份 Vue；`xadmin-ext` 的构建守卫会直接拒绝 `@xadmin-io/sdk/bundle` 等子路径。
  runtime 扩展在源码里写 `import … from "@xadmin-io/sdk"` 即可（扩展构建期外置，运行时由宿主
  import map 提供宿主 shim）。
- 对 runtime 扩展作者，安装本包的实际用途是**类型**：在扩展项目的 `tsconfig.json` 里用 `paths`
  把 `@xadmin-io/sdk` 指向本包默认类型声明（`types` 已自包含，根映射即可；也可指向 `./bundle`
  别名或宿主仓的 `src/sdk/plugin/index.ts`）；不要混用自包含产物的私有注册表。
- 自包含默认入口适用于「独立页面 / 独立应用想复用宿主组件与 SDK 协议、但不运行在宿主页面里」的场景；
  `./bundle` 是同一产物的兼容别名，行为与默认入口完全一致。

### 宿主内旧产物（`dist/`，非默认入口）

- `dist/index.js`：ESM，纯 SDK 协议 / 扩展运行时逻辑打包；宿主耦合模块与共享运行时
  （`vue`、`@/components/...`、`@/plugins/...` 等）一律**外置**，不把 Vue / Element Plus /
  宿主业务代码打入包体；仅供宿主仓内构建 / 测试与兼容保留；
- `dist/index.d.ts`：与宿主门面同源的显式导出声明（由构建脚本按 `src/sdk/plugin/index.ts`
  的导出面生成，含 `defineExtension` / `invokeExtensionPoint` / `reloadRuntimeExtension` 等），
  为宿主桥接声明，需宿主源码树可达时才能完成类型解析；不是发布包默认类型入口。

### 自包含产物（`dist-bundle/`，默认入口 `.` 与兼容别名 `./bundle`）

`scripts/build-sdk-bundle.mjs` 产出：

- `dist-bundle/index.js`（8,708,255 B，gzip 2,500,879 B，构建约 4.5 s）：宿主源码 / 组件打包进单文件；
  只外置 6 个共享运行时包的根及其子路径（`vue` / `vue-router` / `pinia` / `element-plus` /
  `@element-plus/icons-vue` / `echarts`；`element-plus/es/...`、`echarts/core` 等子路径原样保留）；
  `@xadmin-io/sdk` 自身不出现在任何 import 说明符里；其余 66 个第三方包（含 axios、lodash-es、
  dayjs、vue-i18n、@vueuse/core 等）已内联；产物无宿主内部别名、相对导入、自身说明符与
  `node_modules/` 残留；支持 `--out-dir` / `--json`；
- `dist-bundle/style.css`（222,995 B，约 223 KB）：打包内联样式，经 `@xadmin-io/sdk/style.css`（兼容旧名 `@xadmin-io/sdk/bundle/style.css`）引用；
- `dist-bundle/THIRD_PARTY_NOTICES.md`（88,532 B，约 88 KB）：随包发布的第三方许可证清单，已被 `verify:sdk:package` 必需文件清单守护；
- `dist-bundle/index.d.ts`（24,315 B，约 24 KB）：**自包含类型声明**，不引用任何宿主源码路径或宿主内部
  别名，仅依赖共享运行时 `vue` 的类型；可被独立消费者 TS 项目直接解析（`paths` 映射
  `@xadmin-io/sdk` 即可，无需宿主 `paths` 别名）。声明头部与生成脚本均标注精度边界：

  - 插件 SDK 自身 API 精确声明：扩展定义（`defineExtension` / `registerExtension` /
    `unregisterExtension` / `ExtensionDefinition` / `ExtensionContributions` /
    `ExtensionPages` / `ExtensionPageComponent`）、扩展点（`defineExtensionPoint` /
    `registerExtensionPoint` / `invokeExtensionPoint` / `getExtensionPointContributions` /
    `unregisterExtensionPoint` / `ExtensionPoint*`）、runtime 扩展加载器
    （`loadRuntimeExtension` / `reloadRuntimeExtension` / `unloadRuntimeExtension` /
    `listLoadedRuntimeExtensions` / `getLoadedRuntimeExtension` /
    `isRuntimeExtensionLoaded` / `resetRuntimeExtensions` / `parseRuntimeExtensionManifest` /
    `RuntimeExtensionError` / `RuntimeExtensionManifest` / `RuntimeExtensionLoadOptions` /
    `RuntimeExtensionLoadResult` / `LoadedRuntimeExtension`）、`PLUGIN_SDK_VERSION`、
    `transformI18n`、数据字典（`useDict` / `getDictItem` / `getDictItems` / `clearDictCache`）、
    `BaseApi` / `listRows` / `SUCCESS_CODE` / `isSuccess`、`usePageAuth`、`defineListPage`、
    `addDialog` / `addDrawer`；
  - 宿主组件（`RePlusPage` / `DataTable` / `ReStateContainer` / `ExtensionSlot`）声明为
    Vue 的 `Component`；宿主复杂 props（`RePlusPageProps` / `PageColumn` / `DialogOptions` /
    `DrawerOptions` 等）按简化形态声明（保留常用字段与开放索引签名），**不保证与宿主内部
    类型逐字段一致**；
  - 需要消费者可解析 `vue` 类型（6 个 optional peer 之一）并启用 DOM lib（`fetch` / `AbortSignal` /
    `File` 等类型）；`RuntimeExtensionError` 类型声明随包提供（宿主门面当前未直接导出该
    运行时类，运行时错误码以 `loadRuntimeExtension` 返回的 `code` / `error` 为准）。

### 分发契约（自包含默认入口的外部依赖）

自包含默认入口（`dist-bundle/`，即 `.` 与 `./bundle`）只把 **6 个共享运行时包**视为外部依赖，`peerDependencies` 全部标记 optional：

| 包                        | 版本范围  |
| ------------------------- | --------- |
| `vue`                     | `^3.5.0`  |
| `vue-router`              | `^5.6.0`  |
| `pinia`                   | `^4.0.0`  |
| `element-plus`            | `^2.14.0` |
| `@element-plus/icons-vue` | `^2.3.0`  |
| `echarts`                 | `^6.0.0`  |

消费方构建需能解析这 6 个共享包（宿主 import map 提供，或自行按需安装）；其余 66 个第三方包
已内联进 `dist-bundle/index.js`，无需安装。`@xadmin-io/sdk` 自身已打进自包含产物，不再出现在任何
import 说明符里 —— 这与浏览器 runtime 扩展把 `@xadmin-io/sdk` 作为第 7 个外置共享项不同，勿混用。
`dist-bundle/THIRD_PARTY_NOTICES.md` 随包发布。

默认入口用法（消费者）：

```ts
// 消费方构建需能解析 6 个共享运行时包（宿主 import map 或自行安装）；@xadmin-io/sdk 自身已打进自包含产物
import { defineExtension, loadRuntimeExtension } from "@xadmin-io/sdk";
import "@xadmin-io/sdk/style.css";
// 兼容旧引用（同一产物）："@xadmin-io/sdk/bundle" 与 "@xadmin-io/sdk/bundle/style.css"
```

**体积与发布评估（2026-12-20 实测）**：自包含默认入口 `dist-bundle/index.js` 8,708,255 B（gzip 2,500,879 B）+
`style.css` 222,995 B，构建约 4.5 s；宿主内旧产物 `dist/index.js` 40,774 B（仅宿主内使用，不再是
默认入口）。自包含入口较旧外置版 4.38 MB 约翻倍（换取消费方无需安装 66 个第三方依赖）；2026-12-18 已用本地 tarball 做干净消费者实测（Vite build + 裸说明符解析，仅剩 6 个共享包根及 element-plus / echarts 子路径）；2026-12-19 已用 npm 发布的 `@xadmin-io/sdk@1.0.1` 在全新项目复验（105 packages、Vite 构建通过且产物无 `@xadmin-io/sdk` 外部说明符、TS 7.1.2 `tsc --noEmit` 通过；TS 消费方需为 CSS 副作用导入补充 `declare module "@xadmin-io/sdk/style.css" {}`，兼容旧名 `@xadmin-io/sdk/bundle/style.css`）。`pnpm verify:sdk:package` 会校验发布包必须包含
`dist-bundle/index.js`、`dist-bundle/index.d.ts`、`dist-bundle/style.css`、
`dist-bundle/THIRD_PARTY_NOTICES.md`、`dist/index.js`、`dist/index.d.ts`、`README.md`、`package.json`，
且不含 `src/`、`node_modules/` 与测试文件，并校验 `package.json` 声明的主入口 / 类型 / 导出目标都在包内。2026-12-20 实测 `node scripts/verify-sdk-package.mjs`
→ `{ok:true, files:[README.md, dist-bundle/THIRD_PARTY_NOTICES.md, dist-bundle/index.d.ts,
dist-bundle/index.js, dist-bundle/style.css, dist/index.d.ts, dist/index.js, package.json], problems:[]}`
（`size` 为 npm pack 计算的压缩包字节数，随包内容变化）。

## 发布

已发布到 npm：`@xadmin-io/sdk`（`latest` = 1.0.1，2026-12-18 确认）；仓库 `NPM_TOKEN` secret 已配置（granular token，scope `@xadmin-io`）。
若需发布到自建 npm registry，另在仓库 secrets 配置 `XADMIN_NPM_REGISTRY_URL`（仅 https）与
`XADMIN_NPM_PUBLISH_TOKEN`（只列名称，不写入仓库 / 文档 / 日志）。
发布链路为 `scripts/publish-sdk.mjs`：默认只做**预演（dry-run）**，显式传 `--publish`
才真正执行 `npm publish`；凭据缺失时拒绝联网并以非零退出。

### 发布 tag 规则（npm 专属前缀）

- 平台发布 tag 仍是 `vX.Y.Z`；npm 发布 tag 必须使用包专属前缀且与包版本一致：
  `@xadmin-io/sdk` 只接受 `npm-sdk-vX.Y.Z`（如 `npm-sdk-v1.0.1`，其中 `X.Y.Z` 必须等于
  `packages/xadmin-sdk/package.json` 的 `version`），同仓 `@xadmin-io/cli` 使用
  `npm-cli-vX.Y.Z`，两者不可混用（每个 npm 包只能使用自己的专属前缀）。
- `--publish` 时 `--release-tag` 必填且必须为 `npm-sdk-v<version>`；传 `vX.Y.Z`、裸 `X.Y.Z`
  或他包前缀（如 `npm-cli-v...`）会在构建与上传前被拒绝，不会调用 `npm publish`。
- 真实发布的 CI 入口只有 `.github/workflows/publish-sdk.yml`（`workflow_dispatch`，
  `dry_run` 默认 `true`）：必须从 tag ref 触发，tag 名取自 `github.ref_name`（不提供自由填写的
  tag 输入，也不提供 registry 自由输入），且 `npm-sdk-vX.Y.Z` 必须指向 HEAD。
  - 默认（仓库 secret `XADMIN_NPM_REGISTRY_URL` 为空）：发布目标为 npm 公共仓
    `https://registry.npmjs.org/`，使用 `NPM_TOKEN` 与 OIDC `--provenance`（公网 provenance 必开）；
  - 若 `XADMIN_NPM_REGISTRY_URL` 非空：发布目标为自建 registry（仅 https，脚本强制
    `--allow-private-registry` 校验主机），使用 `XADMIN_NPM_PUBLISH_TOKEN`，显式
    `--no-provenance` 并在 JSON 摘要 / 发布记录中标注 provenance 关闭；
  - 真实发布后执行 `Verify published package` 步骤：干净目录 + 独立 cache 调
    `scripts/verify-published-package.mjs`（内部执行 `npm view @xadmin-io/sdk@<version>`），
    校验版本与 `dist.integrity` 可见，失败则 job 失败。
- `Verify release tag` 步骤先执行
  `git fetch --force --tags origin`，再运行
  `node scripts/verify-release-tag.mjs --manifest packages/xadmin-sdk/package.json --tag-prefix npm-sdk-v --ref-type "$RELEASE_REF_TYPE" --ref-name "$RELEASE_REF_NAME"`；
  `--tag-prefix` 必须与 manifest 包名匹配，脚本同时校验 ref 类型为 tag、ref 名等于
  `npm-sdk-v<version>` 且本地 `git tag --points-at HEAD` 含该 tag。
- dry-run（默认）不要求发布 tag，可在分支上运行；若显式传入 `--release-tag`，同样按上述专属前缀规则校验。

### 本地构建与预演

```bash
cd xadmin-client
pnpm build:sdk && pnpm build:sdk:bundle   # 生成 dist/（宿主内旧产物）与 dist-bundle/（默认入口自包含产物；发布包校验要求两套同时存在）
pnpm verify:sdk:package                   # npm pack --dry-run --ignore-scripts 内容校验
pnpm publish:sdk:dry                      # 预演：完整构建 + 校验 + 打包清单摘要（不发布、不联网）
pnpm publish:sdk:dry --json               # 同上，stdout 仅输出单个 JSON 摘要
pnpm publish:sdk:dry --skip-build         # 复用已构建产物，跳过构建步骤
```

### 实际发布

```bash
cd xadmin-client
# npm 公共仓：需具备 NPM_TOKEN 或 NODE_AUTH_TOKEN，且必须启用 --provenance（GitHub Actions OIDC）
pnpm publish:sdk --publish --registry https://registry.npmjs.org/ --tag latest --access public \
  --release-tag npm-sdk-v1.0.1 --provenance

# 自建 registry（https）：需具备 XADMIN_NPM_PUBLISH_TOKEN，显式 --allow-private-registry，
# 自建源不支持 OIDC provenance 时显式 --no-provenance（摘要会标注 provenance 已关闭）
pnpm publish:sdk --publish --registry https://npm.example.com/ --allow-private-registry \
  --tag latest --access public --release-tag npm-sdk-v1.0.1 --no-provenance
```

脚本参数（`node scripts/publish-sdk.mjs` 同）：

- `--dry-run`：预演（默认行为，可显式传）；
- `--publish`：真正执行 `npm publish`（与 `--dry-run` 互斥）；
- `--registry <url>`：目标 registry，默认 `https://registry.npmjs.org/`。默认只接受 npm 公共仓主机
  （`registry.npmjs.org`，仅 https）或本机回环地址（`localhost` / `127.0.0.0/8` / `[::1]`，仅供
  dry-run 与本地桩 registry 测试）；自建 registry 需同时传 `--allow-private-registry` 且仅允许 https
  （workflow 仅在仓库 secret `XADMIN_NPM_REGISTRY_URL` 非空时传入）。发布令牌会写进临时 `.npmrc`
  并随 `npm publish` 发往该主机，未开启开关时任意外部主机在参数解析阶段直接报错（`--json` 仍输出
  单个 JSON 摘要，退出码 2），不会调用 npm。URL 不得内嵌用户名 / 口令；路径尾部斜杠自动补齐；
  缺少协议 / 不支持的协议 / 空值同样在参数解析阶段报错；
- `--allow-private-registry`：显式允许非 npmjs 的 https 自建 registry 主机（防任意重定向）；
- `--tag <dist-tag>`：dist-tag，默认 `latest`；
- `--access public|restricted`：访问级别，默认 `public`（与 `publishConfig.access` 一致）；
- `--release-tag <npm-sdk-vX.Y.Z>`：npm 发布 tag，必须等于 `npm-sdk-` + `package.json` 的 `version`；
  `--publish` 时必填，错误 / 裸 v / 裸版本 / 他包前缀一律拒绝；dry-run 显式传入时同样校验；
- `--otp <6 位数字>`：一次性口令（本机回环 / 非 npmjs 兼容）；
- `--provenance`：让 npm 生成 OIDC provenance 声明，需要 GitHub Actions OIDC 环境
  （`ACTIONS_ID_TOKEN_REQUEST_URL` 与 `ACTIONS_ID_TOKEN_REQUEST_TOKEN`，由 `id-token: write` 提供）；
  发布到 npm 公共仓时必开；
- `--no-provenance`：显式关闭 provenance（仅自建 / 本机回环 registry 允许；npm 公共仓拒绝）；
  摘要与发布记录中标注 `provenance.reason`；
- `--skip-build`：跳过 `build:sdk` / `build:sdk:bundle`（要求两套产物已存在）；
- `--json`：stdout 仅输出单个合法 JSON 摘要（npm 子进程输出被捕获，不混入 stdout）。

流程：校验包目录与清单 → 依次构建 `build:sdk`（`dist/`，宿主内旧产物）与 `build:sdk:bundle`
（`dist-bundle/`，默认入口自包含产物）→ 运行 `verify-sdk-package.mjs` 校验发布包内容 → `--dry-run` 输出将发布的
文件清单 / 大小 / 版本 / 包名摘要（退出 0）或 `--publish` 执行发布。摘要结构：

```json
{
  "ok": true,
  "action": "dry-run",
  "package": "@xadmin-io/sdk",
  "version": "1.0.0",
  "files": [
    "README.md",
    "dist-bundle/THIRD_PARTY_NOTICES.md",
    "dist-bundle/index.d.ts",
    "dist-bundle/index.js",
    "dist-bundle/style.css",
    "dist/index.d.ts",
    "dist/index.js",
    "package.json"
  ],
  "totalSize": 123456,
  "registry": "https://registry.npmjs.org/",
  "tag": "latest",
  "dryRun": true,
  "provenance": {
    "enabled": false,
    "required": true,
    "reason": "npmjs-provenance-required"
  },
  "problems": []
}
```

### 凭据、registry 与包名归属

- 凭据只从环境变量读取：发布到 npm 公共仓用 `NPM_TOKEN`（优先）或 `NODE_AUTH_TOKEN`；
  发布到自建 registry 用 `XADMIN_NPM_PUBLISH_TOKEN`（不回退 `NPM_TOKEN`，避免公网令牌被发往
  自建主机）；缺失时脚本输出指引并以非零退出，不尝试联网。
- token 通过权限 `0600` 的临时 `.npmrc`（`NPM_CONFIG_USERCONFIG`）传给 npm，发布结束后立即
  删除；日志、错误信息与 JSON 摘要均不输出 token（错误输出会脱敏为 `***`）。
- 包名 `@xadmin-io/sdk` 的归属属外部条件：需先在目标 registry 创建 `@xadmin` 作用域并有发布权限
  （npm 公共仓需 `--access public`）。发布目标只能是 npm 公共仓、本机回环桩（见上 `--registry`）
  或显式 `--allow-private-registry` 的 https 自建 registry；本包不硬编码私有 registry，
  `publishConfig` 仅声明 `access: public`。
- 发布后核验：`scripts/verify-published-package.mjs` 在干净目录 + 独立 cache 执行
  `npm view @xadmin-io/sdk@<version> version dist.integrity --registry <url>`，校验版本与完整性
  信息可见，并用 0600 临时 `.npmrc` 传递自建源读取 token（不泄露 token）。
- 发布前脚本会先跑 `verify-sdk-package.mjs`；包内 `prepublishOnly` 亦挂了同一校验，手动在
  `packages/xadmin-sdk` 下执行 `npm publish` 时同样受保护（本脚本使用 `--ignore-scripts` 避免
  重复执行，校验由脚本前置完成）。
- `npm pack` 校验（`pnpm verify:sdk:package`）基于 `npm pack --dry-run --json --ignore-scripts`，
  不落盘 tarball、不触发生命周期脚本；`files` 白名单仅包含 `dist`、`dist-bundle`、`README.md`
  （`package.json` 由 npm 自动携带）。

## 入口与兼容

- 发布包默认入口 `.`（`main` / `module` / `types`）与兼容别名 `./bundle` 都指向自包含产物
  `dist-bundle/index.js` + `dist-bundle/index.d.ts`；`./style.css` 与 `./bundle/style.css` 都指向
  `dist-bundle/style.css`；`dist/` 为宿主内旧产物（仍随包发布并被校验要求存在，但不是默认入口）；
- 宿主内旧产物入口源码 `packages/xadmin-sdk/src/index.ts` 由 `scripts/build-sdk-package.mjs` 从宿主门面
  `xadmin-client/src/sdk/plugin/index.ts` 的导出面生成（只再导出、不复制实现），导出名与
  宿主内 `@xadmin-io/sdk` / `@/sdk/plugin` 保持一致；自包含产物直接以宿主门面为打包入口，
  运行时导出面与门面一致（由 `sdkPackage.spec.ts` 守护）；
- 宿主仓库内 Vite / Vitest / TypeScript 仍经 `build/utils.ts` 的 `alias` 与
  `tsconfig.json` 的 `paths` 把 `@xadmin-io/sdk` 指向 `src/sdk/plugin/index.ts`（同一模块实例），
  本包不改变既有构建与运行链路；
- 浏览器运行时（runtime 扩展包）经宿主注入的 import map 把裸说明符 `@xadmin-io/sdk` 映射到宿主
  shim（`src/sdk/runtimeShims/xadmin-sdk.ts`），扩展产物的 `@xadmin-io/sdk` 保持 external（扩展构建
  外置 7 项，见 `packages/xadmin-cli/README.md`）。**自包含产物自身不 import `@xadmin-io/sdk`**，
  只外置 6 个共享运行时包；这 6 项均为 optional peerDependencies（宿主提供，消费方按需安装）。
