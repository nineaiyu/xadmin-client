# @xadmin-io/cli

xadmin 前端 runtime 扩展的独立构建 / 校验工具包，提供 `xadmin-ext` 命令行与可编程 API。
第三方无需检出宿主仓 `xadmin-client`，即可把扩展源码打成宿主可加载的版本化产物。

## 安装

```bash
# 全局安装
npm i -g @xadmin-io/cli

# 本地开发 / 仓内调试
npm link
# 或直接执行：node packages/xadmin-cli/bin/xadmin-ext.mjs --help
```

需要 Node ≥ 26 与 Vite 8（作为本包依赖安装）。
入口为 `.vue` 时还需安装可选 peer 依赖 `@vitejs/plugin-vue`；仅使用 JS / TS / JSX / TSX 时无需安装。

Node 与 Vite 的门槛是**与宿主前端仓对齐的硬要求**，不按需降级：本包不做自己的打包实现，
构建完全委托 Vite（本包唯一的运行时依赖 `vite ^8.3.5`），而 Vite 8 的运行时要求 Node ≥ 26。
好处是扩展产物与宿主前端使用同一代打包器（转换、CommonJS 互操作、产物形态一致）；
代价是构建机必须装 Node 26+。只在构建机需要这个门槛，扩展运行在浏览器里，与 Node 版本无关。

## 用法

```bash
xadmin-ext <source-dir> --out <out-dir> \
  [--version <x.y.z>] [--minify] [--sign-key <pem>] [--key-id <id>] [--json]

xadmin-ext --help
```

| 参数                | 说明                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------- |
| `<source-dir>`      | 扩展源码目录，需含 `xadmin.extension.json` 及清单声明的 `entry` / `styles` / `locales` 源文件 |
| `--out <out-dir>`   | 输出根目录，产物写入 `<out-dir>/<id>/<version>/`                                              |
| `--version <x.y.z>` | 覆盖扩展清单 `version`（需为 `x.y.z` 或带预发布后缀）                                         |
| `--minify`          | 压缩入口 bundle                                                                               |
| `--sign-key <pem>`  | Ed25519 PKCS8 私钥 PEM 路径，签名写入清单 `signature`                                         |
| `--key-id <id>`     | 签名键标识，缺省取私钥文件名去扩展名；必须与 `--sign-key` 同用                                |
| `--json`            | 仅向 stdout 输出 JSON 摘要（告警走 stderr）                                                   |
| `-h`, `--help`      | 显示帮助                                                                                      |

退出码：成功 `0`，任意校验或构建失败 `1`（失败信息写 stderr，`--json` 时摘要写入 stdout）。

**keyId 的来源**：不传 `--key-id` 时取私钥文件名去掉扩展名——私钥叫 `signing.pem`，keyId 就是
`signing`，宿主可信目录里必须有 `trusted_keys/signing.pub`。私钥文件名与 keyId 不一致时请显式传
`--key-id`（例如私钥 `acme-signing.pem`、`--key-id acme-demo` → 宿主放 `trusted_keys/acme-demo.pub`）。

## 源码目录示例

```
my-extension/
├── xadmin.extension.json
├── entry.ts                 # 或 entry.js / entry.tsx / entry.jsx / entry.vue
├── style.css
└── locales/
    ├── zh-CN.json
    └── en.json
```

`xadmin.extension.json` 最小示例：

```json
{
  "schemaVersion": 1,
  "id": "acme-demo",
  "name": "Acme Demo",
  "version": "1.0.0",
  "entry": "entry.ts",
  "styles": ["style.css"],
  "locales": { "zh-CN": "locales/zh-CN.json", "en": "locales/en.json" }
}
```

清单里的 `host` / `sdk` 是版本区间（如 `">=6.0,<7"`、`"^1"`），前端按 npm 语义化版本规则解析
（支持 `^ ~ >= < ||`）。清单 `version` 必须是 `x.y.z`（可带预发布后缀）。
`locales` 的键请只用 `zh-CN`（可写 `zh`）与 `en`：构建工具不限制键名，但宿主 runtime 词条只支持
这两种语言，其它语言的词条在加载时会被跳过并告警（不影响扩展其余部分加载）。

带 `pages`、`extensionPoints` 与扩展点定义的完整源码样例见
`xadmin-server/examples/extensions/acme-demo/`（与仓内已签名产物 `extensions/acme-demo/1.0.0/` 对应）。

## 输出布局

与宿主 `extensions_store` 规范布局一致：

```
<out-dir>/<id>/<version>/
├── xadmin.extension.json    # 重写后的清单（含 files 校验和与可选 signature）
├── entry.js                 # 入口单文件 ESM bundle（样式会产出 entry.css 并自动登记）
├── <styles 声明的相对路径>
└── <locales 声明的相对路径>
```

构建约定：

- 清单 `entry` 统一重写为 `entry.js`，不继承源码清单里的旧 `files` / `signature`；
- 输出目录内除清单自身外的所有文件按实际内容重算 SHA-256，写入 `files`；
- `--json` 摘要结构为
  `{ ok, id, version, outDir, manifestPath, files, entry, styles, locales, signed, problems, warnings }`，
  `warnings` 是不阻断构建的提醒（始终为数组），非 `--json` 模式与 `--json` 模式都会把告警写到 stderr；
- 产物里每个被内联的模块前会有一行路径注释（打包器的固定输出，`--minify` 也会保留），
  引入 npm 依赖后注释里会出现 `node_modules/<包名>/...` 的相对路径。

### 同版本重发请升版本

宿主按 `<id>/<version>` 地址缓存扩展资产（一年 `immutable`）。同一版本目录被覆盖且产物内容已变化时，
本工具会覆盖输出并给出告警（`同版本 <id>@<version> 的输出目录已存在且产物内容已变化…`）。
入口地址会带清单里的文件哈希，所以已打开的页面能拿到新入口模块；但样式与词条仍按原地址缓存，
已签名的清单也必须**重新签名并在服务端覆盖安装**才能生效。发布新内容请升版本
（改清单 `version` 或传 `--version x.y.z`），不要依赖同版本覆盖。

## 共享运行时外置

扩展产物不打包宿主共享依赖。以下 **7 个**说明符统一外置，由宿主 import map 提供：

`vue`、`vue-router`、`pinia`、`element-plus`、`@element-plus/icons-vue`、
`echarts`、`@xadmin-io/sdk`。

唯一清单源是 `src/runtime-shared.json`（宿主 import map、shim、CLI 白名单与边界门禁同源派生）。
`import { MagicStick } from "@element-plus/icons-vue"` 可用；宿主侧该 shim 是按需 chunk
`static/runtime/element-plus-icons-vue.js`，不是全量内联进主包。

清单之外的导入分两类：

- **普通 npm 依赖会被打包**：日期库、校验库、组件库等只要能在扩展目录（或其上层，例如 monorepo 根）
  的 `node_modules` 里解析到，就交给 Vite 打进单文件 `entry.js`（ESM 与 CommonJS 都支持，嵌套依赖一并内联）。
  请在扩展目录里正常 `npm install` 并提交 lockfile，不要把依赖源码拷进项目。
  依赖不会复制进产物目录，也不会出现在清单 `files` 里；
- **宿主内部不可用**：宿主别名 `@/…`、`@build/…` 与 `@xadmin-io/sdk` 的子路径（如
  `@xadmin-io/sdk/bundle`）在构建期直接报错——扩展运行在宿主之外，拿不到宿主内部模块；
  `@xadmin-io/sdk/bundle` 自带的是另一份宿主实现，注册表与宿主不互通。请从 `@xadmin-io/sdk`
  根入口导入公开能力，或使用相对路径（如 `./helper` 会打包进 `entry.js`）。

解析不到的裸说明符（没安装、拼写错误）与 Node 内置模块（`node:fs` 等）同样在构建期报错，
而不是产出宿主运行时 404 的 import。构建完成后还会再核对一次：产物里只允许相对导入与上述
清单内的裸说明符。编程调用可读取导出的 `SHARED_RUNTIME_EXTERNALS`。

参考：`@xadmin-io/sdk` 的自包含产物（发布包默认入口 `.`，`./bundle` 为同一产物的兼容别名）
自身只外置 6 个共享运行时包（不含 `@xadmin-io/sdk` 自身），见 `packages/xadmin-sdk/README.md`；
扩展产物与 SDK 自包含产物的清单不同，勿混用。

## 签名与安全

- `--sign-key` 接收 Ed25519 PKCS8 PEM 私钥，输出
  `signature: { algorithm: "ed25519", keyId, value }`（`value` 为 base64）；
- 签名输入为去除 `signature` 字段后的规范化 JSON（key 按 Unicode 码点排序、无空格分隔、
  非 ASCII 不转义），与宿主服务端 `extensions_trust.canonical_signature_payload` 的
  Python `json.dumps(..., ensure_ascii=False, sort_keys=True, separators=(",", ":"))`
  逐字节一致；
- 私钥只从本地文件读取、不落盘不打印；产物清单不包含私钥信息；
- 宿主生产环境默认仅信任可信公钥验签通过的产物（`signed-only`），未签名产物仅在
  开发 / 显式 `allow-unsigned` 场景可用。

## 与宿主归档衔接

产物目录可直接交给后端统一归档（打包进扩展包并入库）：

```bash
# 内层 xadmin.extension.json 必须 --sign-key 签名（公钥放 <extensions_dir>/trusted_keys/）
xadmin-ext ./my-extension --out ./dist/extensions --version 1.0.0 --sign-key ./signing.pem
# 外层归档同样要 --sign-key（signed-only 下外层保证完整性与内层信任缺一不可）
python manage.py xadmin package build <package_dir> \
  --frontend-dir ./dist/extensions/acme-demo/1.0.0 \
  --output ./acme-demo-1.0.0.xadminpkg --force --sign-key ./archive-signing.pem
python manage.py xadmin package verify ./acme-demo-1.0.0.xadminpkg --trusted-keys ./trusted_keys --json
python manage.py xadmin runtime install ./acme-demo-1.0.0.xadminpkg --enable --json
```

`--frontend-dir` 指向 `<out>/<id>/<version>`（含重写后的 `xadmin.extension.json` 与
`entry.js` 等产物）；产物以 `frontend/<相对路径>` 条目写入归档并纳入 `checksums.txt` 与
`sbom.json`。后端会再次校验清单、`files` SHA-256 与签名策略（`verify` 输出 `frontend_files`）；生产 `signed-only` 下外层归档与内层清单
都必须签名且公钥在 `<extensions_dir>/trusted_keys/`，否则 `XADM-PKG-403` 且不落位一半；
`runtime install/upgrade` 联动把前端扩展装到 `<extensions_dir>/<id>/<version>/`（默认
`settings.BASE_DIR/extensions`），前端安装失败会回滚后端插件目录；受统一包托管的前端目录不能单独覆盖 / 移除（`XADM-PKG-428`）。

## 编程调用

```js
import {
  buildRuntimeExtension,
  SHARED_RUNTIME_EXTERNALS
} from "@xadmin-io/cli/extension";
import {
  canonicalJson,
  createSignaturePayload,
  normalizeSourceManifest
} from "@xadmin-io/cli/manifest";

const summary = await buildRuntimeExtension({
  sourceDir: "./my-extension",
  outDir: "./dist/extensions",
  version: "1.0.0",
  minify: true,
  signKeyPath: "./signing.pem",
  keyId: "acme-key"
});
```

宿主仓 `scripts/build-runtime-extension.mjs` 与 `scripts/lib/runtime-extension-manifest.mjs`
保留为兼容转发层，实现统一来自本包，避免双份漂移。

## npm 包发布

npm 发布 tag 与平台发布 tag（`vX.Y.Z`）及其他 npm 包分离：`@xadmin-io/cli` 只接受包专属
前缀 `npm-cli-vX.Y.Z`，其中 `X.Y.Z` 必须等于 `packages/xadmin-cli/package.json` 的 `version`；
`vX.Y.Z`、裸 `X.Y.Z` 或他包前缀（如 `npm-sdk-v...`）一律拒绝，不能用于真实 npm 发布。

- 预演（默认，不要求发布 tag，可在分支运行）：`pnpm publish:cli:dry` 或
  `node scripts/publish-cli.mjs --dry-run --json`；本包 `prepublishOnly` 同样执行 dry-run 校验。
- 真实发布：`node scripts/publish-cli.mjs --publish --release-tag npm-cli-v<version>
[--registry <url>] [--allow-private-registry] [--provenance | --no-provenance] [--tag latest|next|beta|rc] [--access public|restricted] [--json]`。
  `--publish` 时 `--release-tag` 必填且必须为 `npm-cli-v<version>`，宽松 tag 会在打包与上传前被拒绝；
  发布到 npm 公共仓还需 `NPM_TOKEN` 或 `NODE_AUTH_TOKEN` 并启用 `--provenance`（GitHub Actions OIDC）；
  发布到自建 registry 用 `XADMIN_NPM_PUBLISH_TOKEN`，不强制 OTP / OIDC。
- `--registry` 默认 `https://registry.npmjs.org/`，默认**只接受 npm 公共仓主机（仅 https）或本机回环地址**
  （`localhost` / `127.0.0.0/8` / `[::1]`，仅供 dry-run 与本地桩 registry 测试）；自建 registry 需显式
  `--allow-private-registry` 且仅允许 https（URL 不得内嵌凭据）。发布令牌会写进临时 `.npmrc` 的认证行并随
  `npm publish` 发往该主机，所以未开启开关时任意外部主机在参数解析阶段即报错（`--json` 时仍输出单个 JSON
  摘要，退出码 2），不会调用 npm。
- `--no-provenance` 仅自建 / 本机回环 registry 允许（npm 公共仓必须 `--provenance`，拒绝关闭）；
  关闭结果会在 JSON 摘要 / 发布记录的 `provenance` 字段标注原因。
- CI 发布只走 `.github/workflows/publish-cli.yml`（`workflow_dispatch`，`dry_run` 默认 `true`）：
  真实发布必须由 tag ref 触发，tag 名取自 `github.ref_name`（不提供自由填写的 tag 输入或 registry
  自由输入），该 `npm-cli-vX.Y.Z` 必须指向 HEAD。默认发布目标为 npm 公共仓
  `https://registry.npmjs.org/`（`NPM_TOKEN` + `--provenance`）；若仓库 secrets 配置了
  `XADMIN_NPM_REGISTRY_URL` 与 `XADMIN_NPM_PUBLISH_TOKEN`，则发布到自建 https registry 并显式
  `--no-provenance`。`Verify release tag` 步骤先 `git fetch --force --tags origin`，
  再以 `--manifest packages/xadmin-cli/package.json --tag-prefix npm-cli-v --ref-type "$RELEASE_REF_TYPE" --ref-name "$RELEASE_REF_NAME"`
  调用 `scripts/verify-release-tag.mjs`；`--tag-prefix` 必须与 manifest 包名匹配，脚本同时校验
  ref 类型为 tag、ref 名等于 `npm-cli-v<version>` 且本地 `git tag --points-at HEAD` 含该 tag。
  发布 job 绑定 `npm-release` 受保护环境（required reviewers）并申请 `id-token: write` 走 provenance。
  真实发布后执行 `Verify published package` 步骤：干净目录 + 独立 cache 调
  `scripts/verify-published-package.mjs`（内部 `npm view @xadmin-io/cli@<version>`），校验版本与
  `dist.integrity`，失败则 job 失败。
