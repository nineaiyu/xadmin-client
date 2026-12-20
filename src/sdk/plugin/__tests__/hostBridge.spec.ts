import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as hostBridge from "../hostBridge";
import * as sdk from "../index";

/**
 * SDK 宿主耦合单点桥接守护：`src/sdk/plugin/**` 生产源码只有 `hostBridge.ts`
 * 允许直接导入宿主 `@/...` 模块（含 type-only），其余模块一律经桥接再导出；
 * 稳定门面导出的宿主能力仍与桥接层 / 宿主源模块是同一对象引用。
 * （`__tests__` 为验证「门面导出 === 宿主源模块」的同一引用而直接导入宿主模块，不在此扫描面。）
 */

const PLUGIN_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const BRIDGE_FILE = "hostBridge.ts";
const HOST_IMPORT_PATTERN = /(?:from\s+|import\s*\(\s*)["']@\//g;

function collectProductionSources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "__tests__") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectProductionSources(full, out);
      continue;
    }
    if (/\.(?:ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out;
}

describe("SDK 宿主耦合桥接（src/sdk/plugin/hostBridge.ts）", () => {
  it("除 hostBridge.ts 外生产源码不直接导入宿主 @/ 模块（含 type-only）", () => {
    const files = collectProductionSources(PLUGIN_DIR);
    expect(files.some(file => path.basename(file) === BRIDGE_FILE)).toBe(true);
    const violations: string[] = [];
    for (const file of files) {
      if (path.basename(file) === BRIDGE_FILE) continue;
      const source = readFileSync(file, "utf-8");
      for (const match of source.matchAll(HOST_IMPORT_PATTERN)) {
        const line = source.slice(0, match.index).split("\n").length;
        const rel = path.relative(PLUGIN_DIR, file).split(path.sep).join("/");
        violations.push(`${rel}:${line}: ${match[0].trim()}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("稳定门面导出的宿主能力与桥接层保持同一引用", () => {
    expect(sdk.RePlusPage).toBe(hostBridge.RePlusPage);
    expect(sdk.defineListPage).toBe(hostBridge.defineListPage);
    expect(sdk.DataTable).toBe(hostBridge.DataTable);
    expect(sdk.ReStateContainer).toBe(hostBridge.ReStateContainer);
    expect(sdk.ExtensionSlot).toBe(hostBridge.ExtensionSlot);
    expect(sdk.usePageAuth).toBe(hostBridge.usePageAuth);
    expect(sdk.transformI18n).toBe(hostBridge.transformI18n);
    expect(sdk.useDict).toBe(hostBridge.useDict);
    expect(sdk.addDialog).toBe(hostBridge.addDialog);
    expect(sdk.addDrawer).toBe(hostBridge.addDrawer);
    expect(sdk.BaseApi).toBe(hostBridge.BaseApi);
    expect(sdk.listRows).toBe(hostBridge.listRows);
    expect(sdk.SUCCESS_CODE).toBe(hostBridge.SUCCESS_CODE);
    expect(sdk.isSuccess).toBe(hostBridge.isSuccess);
  });
});
