import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const PACKAGE_DIR = path.join(CLIENT_ROOT, "packages/xadmin-sdk");
const BUILD_SCRIPT = path.join(CLIENT_ROOT, "scripts/build-sdk-package.mjs");
const FACADE_PATH = path.join(CLIENT_ROOT, "src/sdk/plugin/index.ts");

let workDir = "";
let outDir = "";

/** 收集 TS/JS 源文件的运行时命名导出名（跳过 export type / type 说明符） */
function collectNamedExports(filePath: string, scriptKind: ts.ScriptKind) {
  const source = ts.createSourceFile(
    filePath,
    readFileSync(filePath, "utf-8"),
    ts.ScriptTarget.Latest,
    true,
    scriptKind
  );
  const names: string[] = [];
  for (const statement of source.statements) {
    if (
      ts.isExportDeclaration(statement) &&
      !statement.isTypeOnly &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const element of statement.exportClause.elements) {
        if (element.isTypeOnly) continue;
        names.push(element.name.text);
      }
    }
  }
  return names.sort();
}

describe("@xadmin-io/sdk 独立分发包", () => {
  beforeAll(() => {
    workDir = mkdtempSync(path.join(tmpdir(), "xadmin-sdk-"));
    outDir = path.join(workDir, "dist");
    execFileSync(process.execPath, [BUILD_SCRIPT, "--out-dir", outDir], {
      cwd: CLIENT_ROOT,
      stdio: "pipe"
    });
  }, 60000);

  afterAll(() => {
    if (workDir) rmSync(workDir, { recursive: true, force: true });
  });

  it("包清单声明独立分发所需的字段", () => {
    const manifest = JSON.parse(
      readFileSync(path.join(PACKAGE_DIR, "package.json"), "utf-8")
    );
    expect(manifest.name).toBe("@xadmin-io/sdk");
    // 版本随发版 bump：这里只校验合法 semver，具体版本由 package.json 决定。
    expect(manifest.version).toMatch(
      /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/
    );
    expect(manifest.type).toBe("module");
    expect(manifest.sideEffects).toBe(false);
    expect(manifest.types).toBe("./dist/index.d.ts");
    expect(manifest.exports["."]).toEqual({
      types: "./dist/index.d.ts",
      import: "./dist/index.js"
    });
    expect(manifest.files).toContain("dist");
    expect(manifest.peerDependencies.vue).toBeTruthy();
    expect(manifest.peerDependenciesMeta.vue.optional).toBe(true);
  });

  it("入口与宿主门面导出面保持同步（--check 通过）", () => {
    expect(() =>
      execFileSync(process.execPath, [BUILD_SCRIPT, "--check"], {
        cwd: CLIENT_ROOT,
        stdio: "pipe"
      })
    ).not.toThrow();
  });

  it("构建产出 dist/index.js 与 dist/index.d.ts", () => {
    expect(existsSync(path.join(outDir, "index.js"))).toBe(true);
    expect(existsSync(path.join(outDir, "index.d.ts"))).toBe(true);
  });

  it("类型声明包含稳定门面的关键符号", () => {
    const dts = readFileSync(path.join(outDir, "index.d.ts"), "utf-8");
    for (const symbol of [
      "reloadRuntimeExtension",
      "defineExtension",
      "invokeExtensionPoint",
      "loadRuntimeExtension",
      "parseRuntimeExtensionManifest",
      "defineListPage",
      "ExtensionPointDefinition"
    ]) {
      expect(dts).toContain(symbol);
    }
  });

  it("ESM 产物可被 Node 语法解析且导出面与宿主门面一致", () => {
    const jsPath = path.join(outDir, "index.js");
    const checkDir = path.join(workDir, "node-check");
    const checkedJs = path.join(checkDir, "index.js");
    mkdirSync(checkDir, { recursive: true });
    copyFileSync(jsPath, checkedJs);
    writeFileSync(
      path.join(checkDir, "package.json"),
      '{"type":"module"}\n',
      "utf-8"
    );
    expect(() =>
      execFileSync(process.execPath, ["--check", checkedJs], { stdio: "pipe" })
    ).not.toThrow();

    const facadeNames = collectNamedExports(FACADE_PATH, ts.ScriptKind.TS);
    const builtNames = collectNamedExports(jsPath, ts.ScriptKind.JS);
    expect(builtNames).toEqual(facadeNames);
  });

  it("产物不打包宿主业务 / Vue / Element 实现，宿主模块与共享运行时全部外置", () => {
    const jsPath = path.join(outDir, "index.js");
    const code = readFileSync(jsPath, "utf-8");
    expect(statSync(jsPath).size).toBeLessThan(200 * 1024);
    expect(code).not.toContain("node_modules/");
    const specifiers = [
      ...code.matchAll(/(?:from|import)\s*["']([^"']+)["']/g)
    ].map(match => match[1]);
    expect(specifiers.length).toBeGreaterThan(0);
    for (const specifier of specifiers) {
      expect(specifier.startsWith(".")).toBe(false);
    }
    const vueRuntimeSpecifiers = specifiers.filter(specifier =>
      specifier.startsWith("vue")
    );
    expect(vueRuntimeSpecifiers.length).toBeGreaterThan(0);
    expect(specifiers).toContain("@/components/RePlusPage");
  });
});
