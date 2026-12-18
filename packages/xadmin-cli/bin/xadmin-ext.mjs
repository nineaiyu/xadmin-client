#!/usr/bin/env node
// @xadmin-io/cli 可执行入口：薄封装，转发到规范构建模块的 CLI 入口。
import { main } from "../src/build-runtime-extension.mjs";

main(process.argv.slice(2)).then(code => {
  process.exitCode = code;
});
