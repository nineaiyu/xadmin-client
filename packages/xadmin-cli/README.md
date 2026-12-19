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
| `--json`            | 仅向 stdout 输出 JSON 摘要                                                                    |
| `-h`, `--help`      | 显示帮助                                                                                      |

退出码：成功 `0`，任意校验或构建失败 `1`（失败信息写 stderr，`--json` 时摘要写入 stdout）。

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
  `{ ok, id, version, outDir, manifestPath, files, entry, styles, locales, signed, problems }`。

## 共享运行时外置

扩展产物不打包宿主共享依赖。以下 **7 个**说明符统一外置，由宿主 import map 提供：

`vue`、`vue-router`、`pinia`、`element-plus`、`@element-plus/icons-vue`、
`echarts`、`@xadmin-io/sdk`。

唯一清单源是 `src/runtime-shared.json`（宿主 import map、shim、CLI 白名单与边界门禁同源派生）。
`import { MagicStick } from "@element-plus/icons-vue"` 可用；宿主侧该 shim 是按需 chunk
`static/runtime/element-plus-icons-vue.js`，不是全量内联进主包。

除上述清单外的**任何裸模块**（包括宿主的 `@/`、`@build/` 前缀）都不再外置，构建期直接报错；
扩展请只用清单内模块，或改用相对导入（如 `./helper` 会打包进 `entry.js`）。编程调用可读取
导出的 `SHARED_RUNTIME_EXTERNALS`。

参考：`@xadmin-io/sdk` 自包含 bundle 自身只外置 6 个共享运行时包（不含 `@xadmin-io/sdk` 自身），
见 `packages/xadmin-sdk/README.md`；扩展产物与 SDK bundle 的清单不同，勿混用。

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
xadmin-ext ./my-extension --out ./dist/extensions --version 1.0.0 --sign-key ./signing.pem
python manage.py xadmin package build <package_dir> \
  --frontend-dir ./dist/extensions/acme-demo/1.0.0 \
  --output ./acme-demo-1.0.0.xadminpkg --force
python manage.py xadmin package verify ./acme-demo-1.0.0.xadminpkg --json
python manage.py xadmin runtime install ./acme-demo-1.0.0.xadminpkg --enable --json
```

`--frontend-dir` 指向 `<out>/<id>/<version>`（含重写后的 `xadmin.extension.json` 与
`entry.js` 等产物）；产物以 `frontend/<相对路径>` 条目写入归档并纳入 `checksums.txt` 与
`sbom.json`。后端会再次校验清单、`files` SHA-256 与签名策略（`verify` 输出 `frontend_files`）；
`runtime install/upgrade` 联动把前端扩展装到 `<extensions_dir>/<id>/<version>/`（默认
`settings.BASE_DIR/extensions`），前端安装失败会回滚后端插件目录。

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
(--otp <6 位数字> | --provenance) [--registry <url>] [--tag latest|next|beta|rc] [--access public|restricted] [--json]`。
  `--publish` 时 `--release-tag` 必填且必须为 `npm-cli-v<version>`，宽松 tag 会在打包与上传前被拒绝；
  还需目标 registry 凭据（`NPM_TOKEN` 或 `NODE_AUTH_TOKEN`）及 OTP 或 GitHub Actions OIDC
  provenance 至少一项。
- CI 发布只走 `.github/workflows/publish-cli.yml`（`workflow_dispatch`，`dry_run` 默认 `true`）：
  真实发布必须由 tag ref 触发，tag 名取自 `github.ref_name`（不提供自由填写的 tag 输入），
  该 `npm-cli-vX.Y.Z` 必须指向 HEAD。`Verify release tag` 步骤先 `git fetch --force --tags origin`，
  再以 `--manifest packages/xadmin-cli/package.json --tag-prefix npm-cli-v --ref-type "$RELEASE_REF_TYPE" --ref-name "$RELEASE_REF_NAME"`
  调用 `scripts/verify-release-tag.mjs`；`--tag-prefix` 必须与 manifest 包名匹配，脚本同时校验
  ref 类型为 tag、ref 名等于 `npm-cli-v<version>` 且本地 `git tag --points-at HEAD` 含该 tag。
  发布 job 绑定 `npm-release` 受保护环境（required reviewers）并申请 `id-token: write` 走 provenance。
