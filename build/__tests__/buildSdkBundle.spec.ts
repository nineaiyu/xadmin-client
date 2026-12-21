import { execFileSync } from "node:child_process";
import {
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
import { SHARED_RUNTIME_EXTERNALS } from "../../scripts/build-sdk-bundle.mjs";

const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const BUNDLE_SCRIPT = path.join(CLIENT_ROOT, "scripts/build-sdk-bundle.mjs");

/** 独立消费者示例：只经 @xadmin-io/sdk 与 vue 类型解析，不含宿主别名 */
const CONSUMER_SOURCE = `import {
  defineExtension,
  registerExtension,
  unregisterExtension,
  defineExtensionPoint,
  invokeExtensionPoint,
  getExtensionPointContributions,
  loadRuntimeExtension,
  reloadRuntimeExtension,
  parseRuntimeExtensionManifest,
  listLoadedRuntimeExtensions,
  PLUGIN_SDK_VERSION,
  RePlusPage,
  DataTable,
  BaseApi,
  addDialog,
  addDrawer,
  useDict,
  usePageAuth,
  transformI18n,
  defineListPage,
  type ExtensionDefinition,
  type ExtensionPointDefinition,
  type RuntimeExtensionManifest,
  type RuntimeExtensionLoadResult,
  type RuntimeExtensionError,
  type DialogOptions,
  type DrawerOptions,
  type ExtensionSlotProps,
  type RePlusPageProps
} from "@xadmin-io/sdk";

const extension: ExtensionDefinition = defineExtension({ id: "demo", name: "Demo" });
registerExtension(extension);
unregisterExtension(extension.id);
const point: ExtensionPointDefinition = defineExtensionPoint({ id: "demo.point", version: "1" });
void point;

async function run(): Promise<void> {
  const manifest: RuntimeExtensionManifest = parseRuntimeExtensionManifest({
    schemaVersion: 1,
    id: "demo",
    name: "Demo",
    version: "1.0.0",
    entry: "index.js"
  });
  const result: RuntimeExtensionLoadResult = await loadRuntimeExtension(manifest);
  await reloadRuntimeExtension("demo");
  await invokeExtensionPoint("demo.point", result);
  getExtensionPointContributions("demo.point");
  listLoadedRuntimeExtensions();
}
void run();

const api = new BaseApi("/api/demo");
const pageProps: RePlusPageProps = { api, auth: { list: true }, title: "Demo" };
void pageProps;
void RePlusPage;
void DataTable;
const { auth, listColumnsFormat } = defineListPage({ api, localeName: "demo" });
void auth;
void listColumnsFormat;
const pageAuth = usePageAuth(["extra"]);
void pageAuth;
const dict = useDict("gender");
void dict.items.value;
void transformI18n("demo");
const dialogOptions: DialogOptions = { title: "Demo", props: { a: 1 } };
addDialog(dialogOptions);
const drawerOptions: DrawerOptions = { title: "Demo", direction: "rtl" };
addDrawer(drawerOptions);
const slotProps: ExtensionSlotProps = { name: "navbar-actions" };
void slotProps;
const runtimeError: RuntimeExtensionError | undefined = undefined;
void runtimeError;
const version: "1" = PLUGIN_SDK_VERSION;
void version;
`;

let workDir = "";
let outDir = "";
let summary: {
  ok: boolean;
  outDir: string;
  files: string[];
  exports: string[];
  size: number;
  bundledPackages: string[];
};

/** 裸说明符所属的 npm 包根（`@scope/pkg/sub` → `@scope/pkg`，`pkg/sub` → `pkg`） */
function packageRoot(specifier: string): string {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

/** 解析 ESM 产物中的静态 / 动态导入说明符与命名导出名 */
function inspectBundle(code: string, filePath: string) {
  const source = ts.createSourceFile(
    filePath,
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS
  );
  const specifiers: string[] = [];
  const exported = new Set<string>();
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      specifiers.push(statement.moduleSpecifier.text);
    }
    if (ts.isExportDeclaration(statement)) {
      if (statement.moduleSpecifier)
        specifiers.push(statement.moduleSpecifier.text);
      if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) {
          exported.add(element.name.text);
        }
      }
    }
  }
  for (const match of code.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)) {
    specifiers.push(match[1]);
  }
  return { specifiers, exported };
}

describe("@xadmin-io/sdk 自包含分发包", () => {
  beforeAll(() => {
    workDir = mkdtempSync(path.join(tmpdir(), "xadmin-sdk-bundle-"));
    outDir = path.join(workDir, "dist-bundle");
    const stdout = execFileSync(
      process.execPath,
      [BUNDLE_SCRIPT, "--out-dir", outDir, "--json"],
      { cwd: CLIENT_ROOT, encoding: "utf-8" }
    );
    summary = JSON.parse(stdout);
  }, 240000);

  afterAll(() => {
    if (workDir) rmSync(workDir, { recursive: true, force: true });
  });

  it("输出单文件 index.js / style.css / index.d.ts 并返回摘要", () => {
    expect(summary.ok).toBe(true);
    expect(path.resolve(summary.outDir)).toBe(path.resolve(outDir));
    expect(summary.files).toContain("index.js");
    expect(summary.files).toContain("style.css");
    expect(summary.files).toContain("index.d.ts");
    expect(summary.files).toContain("THIRD_PARTY_NOTICES.md");
    expect(summary.bundledPackages.length).toBeGreaterThan(20);
    expect(summary.size).toBe(statSync(path.join(outDir, "index.js")).size);
    expect(summary.exports).toContain("defineExtension");
    expect(summary.exports).toContain("loadRuntimeExtension");
    expect(summary.exports).toContain("invokeExtensionPoint");
    expect(existsSync(path.join(outDir, "index.js"))).toBe(true);
    expect(existsSync(path.join(outDir, "style.css"))).toBe(true);
    expect(statSync(path.join(outDir, "style.css")).size).toBeGreaterThan(0);
  });

  it("产物不残留宿主别名 / 相对导入 / 自身说明符 / node_modules 路径", () => {
    const code = readFileSync(path.join(outDir, "index.js"), "utf-8");
    // 打包器会在模块边界写 `// node_modules/...` 注释（归属说明）；只看实际代码
    const codeWithoutLineComments = code
      .split("\n")
      .filter(line => !line.trimStart().startsWith("//"))
      .join("\n");
    expect(codeWithoutLineComments).not.toContain("node_modules/");
    const { specifiers } = inspectBundle(code, path.join(outDir, "index.js"));
    expect(specifiers.length).toBeGreaterThan(0);
    for (const specifier of specifiers) {
      expect(specifier.startsWith(".")).toBe(false);
      expect(specifier.startsWith("/")).toBe(false);
      expect(specifier.startsWith("@/")).toBe(false);
      expect(specifier.startsWith("@build/")).toBe(false);
      expect(specifier).not.toBe("@xadmin-io/sdk");
    }
    expect(code).not.toMatch(/(?:from|import\()\s*["']@(?:build)?\//);
  }, 60_000);

  it("裸说明符的包根只属于声明的共享运行时清单（其余第三方依赖已内联）", () => {
    const jsPath = path.join(outDir, "index.js");
    const { specifiers } = inspectBundle(readFileSync(jsPath, "utf-8"), jsPath);
    const roots = new Set(specifiers.map(packageRoot));
    expect([...roots].sort()).toEqual([...SHARED_RUNTIME_EXTERNALS].sort());
    for (const specifier of specifiers) {
      expect(SHARED_RUNTIME_EXTERNALS).toContain(packageRoot(specifier));
    }
    // 第三方依赖不再作为裸说明符出现（已内联）
    for (const previouslyExternal of [
      "axios",
      "lodash-es",
      "dayjs",
      "vue-i18n",
      "@vueuse/core",
      "dompurify"
    ]) {
      expect(roots.has(previouslyExternal)).toBe(false);
    }
  }, 60_000);

  it("被内联的第三方包附许可声明；外置共享运行时不列入", () => {
    const notices = readFileSync(
      path.join(outDir, "THIRD_PARTY_NOTICES.md"),
      "utf-8"
    );
    for (const bundled of ["lodash-es", "axios", "dayjs", "vue-i18n"]) {
      expect(notices).toContain(`| ${bundled} |`);
    }
    for (const shared of SHARED_RUNTIME_EXTERNALS) {
      expect(notices).not.toMatch(
        new RegExp(
          `^\\| ${shared.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\|`,
          "m"
        )
      );
    }
    expect(notices).toContain("## lodash-es@");
    expect(notices).toContain("MIT");
  }, 60_000);

  it("门面运行时导出完整且共享运行时外置（未把 vue 实现打入包体）", () => {
    const jsPath = path.join(outDir, "index.js");
    const code = readFileSync(jsPath, "utf-8");
    const { specifiers, exported } = inspectBundle(code, jsPath);
    for (const name of [
      "defineExtension",
      "loadRuntimeExtension",
      "invokeExtensionPoint",
      "RePlusPage",
      "BaseApi"
    ]) {
      expect(exported.has(name)).toBe(true);
    }
    expect(specifiers).toContain("vue");
    expect(specifiers).toContain("element-plus");
    // vue 运行时内部标记不应出现在包体（说明 vue 被外置而非内联）
    expect(code).not.toContain("__v_isRef");
  }, 60_000);

  it("类型声明为自包含声明：保留关键符号且无宿主路径残留", () => {
    const dts = readFileSync(path.join(outDir, "index.d.ts"), "utf-8");
    for (const symbol of [
      "defineExtension",
      "registerExtension",
      "unregisterExtension",
      "loadRuntimeExtension",
      "reloadRuntimeExtension",
      "unloadRuntimeExtension",
      "parseRuntimeExtensionManifest",
      "RuntimeExtensionError",
      "RuntimeExtensionManifest",
      "ExtensionPointDefinition",
      "ExtensionDefinition",
      "PLUGIN_SDK_VERSION",
      "RePlusPage",
      "DataTable",
      "addDialog",
      "addDrawer",
      "BaseApi",
      "usePageAuth",
      "useDict",
      "transformI18n"
    ]) {
      expect(dts).toContain(symbol);
    }
    for (const forbidden of [
      "@/",
      "@build/",
      "../../../src",
      "node_modules/"
    ]) {
      expect(dts).not.toContain(forbidden);
    }
    expect(dts).not.toMatch(/from\s+["']\.\.?\//);
    expect(dts).not.toMatch(/import\s*\(\s*["']\.\.?\//);
    expect(dts).toContain("自包含类型声明");
  });

  it("独立消费者 TS 项目可解析自包含声明（tsc --noEmit 通过）", () => {
    const dtsPath = path.join(outDir, "index.d.ts");
    const consumerDir = path.join(workDir, "consumer");
    mkdirSync(consumerDir, { recursive: true });
    writeFileSync(
      path.join(consumerDir, "consumer.ts"),
      CONSUMER_SOURCE,
      "utf-8"
    );
    const vueTypesPath = path.join(CLIENT_ROOT, "node_modules/vue");
    const tsconfig = {
      compilerOptions: {
        target: "ESNext",
        module: "ESNext",
        moduleResolution: "bundler",
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        lib: ["ESNext", "DOM"],
        types: [],
        paths: {
          "@xadmin-io/sdk": [path.relative(consumerDir, dtsPath)],
          vue: [path.relative(consumerDir, vueTypesPath)]
        }
      },
      include: ["consumer.ts"]
    };
    const configPath = path.join(consumerDir, "tsconfig.json");
    writeFileSync(configPath, JSON.stringify(tsconfig, null, 2), "utf-8");
    const parsed = ts.getParsedCommandLineOfConfigFile(
      configPath,
      {},
      {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic: diagnostic => {
          throw new Error(
            ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")
          );
        }
      }
    );
    expect(parsed).toBeTruthy();
    expect(parsed?.errors ?? []).toEqual([]);
    const program = ts.createProgram({
      rootNames: parsed?.fileNames ?? [],
      options: parsed?.options ?? {}
    });
    const messages = ts
      .getPreEmitDiagnostics(program)
      .map(diagnostic =>
        ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")
      );
    expect(messages).toEqual([]);
  });
});
