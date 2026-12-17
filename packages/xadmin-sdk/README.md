# `@xadmin/sdk`（独立分发包）

xadmin 插件前端 SDK 稳定门面的独立包形态：`package.json`（`name: "@xadmin/sdk"`、
`type: module`、`exports` / `types` / `files`）与 `dist/index.js` + `dist/index.d.ts` 构建产物。

## 构建

```bash
cd xadmin-client
pnpm build:sdk     # 等价于在 packages/xadmin-sdk 下执行 node ../../scripts/build-sdk-package.mjs
pnpm check:sdk     # 仅校验包清单与生成入口是否与宿主门面同步（不写文件）
```

产物落在 `packages/xadmin-sdk/dist/`（已被仓库 `.gitignore` 忽略，不入库）：

- `dist/index.js`：ESM，纯 SDK 协议 / 扩展运行时逻辑打包；宿主耦合模块与共享运行时
  （`vue`、`@/components/...`、`@/plugins/...` 等）一律**外置**，不把 Vue / Element Plus /
  宿主业务代码打入包体；
- `dist/index.d.ts`：与宿主门面同源的显式导出声明（由构建脚本按 `src/sdk/plugin/index.ts`
  的导出面生成，含 `defineExtension` / `invokeExtensionPoint` / `reloadRuntimeExtension` 等）。

## 入口与兼容

- 包入口 `src/index.ts` 由 `scripts/build-sdk-package.mjs` 从宿主门面
  `xadmin-client/src/sdk/plugin/index.ts` 的导出面生成（只再导出、不复制实现），导出名与
  宿主内 `@xadmin/sdk` / `@/sdk/plugin` 保持一致；
- 宿主仓库内 Vite / Vitest / TypeScript 仍经 `build/utils.ts` 的 `alias` 与
  `tsconfig.json` 的 `paths` 把 `@xadmin/sdk` 指向 `src/sdk/plugin/index.ts`（同一模块实例），
  本包不改变既有构建与运行链路；
- 浏览器运行时（runtime 扩展包）经宿主注入的 import map 把裸说明符 `@xadmin/sdk` 映射到宿主
  shim（`src/sdk/runtimeShims/xadmin-sdk.ts`），插件产物的 `@xadmin/sdk` 应保持 external；
  `vue` 声明为可选 peer 依赖（共享运行时由宿主提供）。
