#!/usr/bin/env node
// 兼容转发层：runtime 扩展构建的规范实现位于 `@xadmin-io/cli` 包
// （packages/xadmin-cli/src/build-runtime-extension.mjs），这里只保留宿主
// `pnpm build:runtime-extension` 与既有导入路径的兼容。
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  SHARED_RUNTIME_EXTERNALS,
  buildRuntimeExtension,
  canonicalJson,
  createSignaturePayload,
  main,
  parseCliArgs
} from "../packages/xadmin-cli/src/build-runtime-extension.mjs";

export {
  SHARED_RUNTIME_EXTERNALS,
  buildRuntimeExtension,
  canonicalJson,
  createSignaturePayload,
  parseCliArgs
};

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2)).then(code => {
    process.exitCode = code;
  });
}
