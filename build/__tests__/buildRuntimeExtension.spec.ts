import { spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, verify } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SHARED_RUNTIME_EXTERNALS } from "../../packages/xadmin-cli/src/build-runtime-extension.mjs";

const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const SCRIPT = path.join(CLIENT_ROOT, "scripts/build-runtime-extension.mjs");
const EXT_ID = "acme-build-test";
const MANIFEST_NAME = "xadmin.extension.json";

interface BuildSummary {
  ok: boolean;
  id: string | null;
  version: string | null;
  outDir: string | null;
  manifestPath: string | null;
  files: Record<string, string>;
  entry: string | null;
  styles: string[];
  locales: Record<string, string>;
  signed: boolean;
  problems: string[];
  warnings: string[];
}

interface ExtensionManifest {
  schemaVersion: number;
  id: string;
  name: string;
  version: string;
  host?: string;
  sdk?: string;
  entry: string;
  styles?: string[];
  locales?: Record<string, string>;
  files?: Record<string, string>;
  signature?: { algorithm: string; keyId: string; value: string };
}

function runCli(args: string[]) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: CLIENT_ROOT,
    encoding: "utf8"
  });
  return {
    status: result.status ?? -1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? ""
  };
}

function expectFailure(args: string[], pattern: string) {
  const result = runCli(args);
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain(pattern);
}

function sha256(filePath: string): string {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function writeExtensionSource(
  sourceDir: string,
  manifestOverrides: Record<string, unknown> = {}
): void {
  mkdirSync(path.join(sourceDir, "locales"), { recursive: true });
  const manifest = {
    schemaVersion: 1,
    id: EXT_ID,
    name: 'Acme 构建测试 "引号" \\ 斜杠',
    version: "1.0.0",
    host: ">=5.1,<6",
    sdk: "^1",
    entry: "entry.ts",
    styles: ["style.css"],
    locales: { "zh-CN": "locales/zh-CN.json", en: "locales/en.json" },
    files: { "stale.js": "0".repeat(64) },
    signature: { algorithm: "ed25519", keyId: "stale", value: "AAAA" },
    ...manifestOverrides
  };
  writeFileSync(
    path.join(sourceDir, MANIFEST_NAME),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8"
  );
  writeFileSync(
    path.join(sourceDir, "entry.ts"),
    [
      'import { ref } from "vue";',
      'import { defineExtension } from "@xadmin-io/sdk";',
      'import { greeting } from "./helper";',
      "",
      "export default defineExtension({",
      `  id: "${EXT_ID}",`,
      '  name: "Acme",',
      "  setup() {",
      "    const count = ref(0);",
      "    return { count, greeting };",
      "  }",
      "});",
      ""
    ].join("\n"),
    "utf8"
  );
  writeFileSync(
    path.join(sourceDir, "helper.ts"),
    'export const greeting = "HELPER_BUNDLED_MARKER";\n',
    "utf8"
  );
  writeFileSync(
    path.join(sourceDir, "style.css"),
    ".acme-build-test { color: red; }\n",
    "utf8"
  );
  writeFileSync(
    path.join(sourceDir, "locales/zh-CN.json"),
    '{\n  "acme": { "title": "测试" }\n}\n',
    "utf8"
  );
  writeFileSync(
    path.join(sourceDir, "locales/en.json"),
    '{\n  "acme": { "title": "Test" }\n}\n',
    "utf8"
  );
}

/** 独立实现的规范化 JSON（用于校验脚本签名输入与 Python 序列化一致） */
function canonicalString(value: string): string {
  let out = '"';
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\b") out += "\\b";
    else if (ch === "\f") out += "\\f";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, "0")}`;
    else out += ch;
  }
  return `${out}"`;
}

function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string") return canonicalString(value);
  if (typeof value === "number" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(item => canonicalJson(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort((a, b) => {
    const left = Array.from(a, ch => ch.codePointAt(0) ?? 0);
    const right = Array.from(b, ch => ch.codePointAt(0) ?? 0);
    const length = Math.min(left.length, right.length);
    for (let index = 0; index < length; index += 1) {
      if (left[index] !== right[index]) return left[index] - right[index];
    }
    return left.length - right.length;
  });
  const body = keys
    .map(key => `${canonicalString(key)}:${canonicalJson(record[key])}`)
    .join(",");
  return `{${body}}`;
}

function signaturePayload(manifest: ExtensionManifest): Buffer {
  const { signature: _signature, ...payload } = manifest;
  return Buffer.from(canonicalJson(payload), "utf8");
}

/** 用宿主同款 Python json.dumps 参数重算签名输入；环境无 python3 时返回 null */
function pythonCanonicalPayload(manifest: ExtensionManifest): string | null {
  const script = [
    "import json, sys",
    "manifest = json.load(sys.stdin)",
    'payload = {k: v for k, v in manifest.items() if k != "signature"}',
    'sys.stdout.write(json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")))'
  ].join("\n");
  const result = spawnSync("python3", ["-c", script], {
    input: JSON.stringify(manifest),
    encoding: "utf8"
  });
  if (result.error || result.status !== 0) return null;
  return result.stdout;
}

let workRoot = "";
let sourceDir = "";
let basicOut = "";
let basicSummary: BuildSummary;
let basicVersionDir = "";

beforeAll(() => {
  workRoot = mkdtempSync(path.join(tmpdir(), "xadmin-runtime-ext-test-"));
  sourceDir = path.join(workRoot, "source");
  basicOut = path.join(workRoot, "out-basic");
  writeExtensionSource(sourceDir);
  const result = runCli([sourceDir, "--out", basicOut, "--json"]);
  if (result.status !== 0) {
    throw new Error(`基础构建失败：${result.stderr || result.stdout}`);
  }
  basicSummary = JSON.parse(result.stdout) as BuildSummary;
  basicVersionDir = path.join(basicOut, EXT_ID, "1.0.0");
}, 60000);

afterAll(() => {
  if (workRoot) rmSync(workRoot, { recursive: true, force: true });
});

/** 写一份最小扩展清单（entry.ts） */
function writeMinimalExtension(
  dir: string,
  id: string,
  entryLines: string[]
): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, MANIFEST_NAME),
    JSON.stringify({
      schemaVersion: 1,
      id,
      name: id,
      version: "1.0.0",
      entry: "entry.ts"
    }),
    "utf8"
  );
  writeFileSync(path.join(dir, "entry.ts"), entryLines.join("\n"), "utf8");
}

/**
 * 在扩展目录内自建一个本地 npm 包（不依赖任何真实 npm 依赖，也不联网）：
 * `<dir>/node_modules/<name>/{package.json,<files>}`。
 */
function writeLocalPackage(
  dir: string,
  name: string,
  files: Record<string, string>
): void {
  const packageDir = path.join(dir, "node_modules", name);
  mkdirSync(packageDir, { recursive: true });
  for (const [relPath, content] of Object.entries(files)) {
    const target = path.join(packageDir, relPath);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content, "utf8");
  }
}

function packageJson(name: string, extra: Record<string, unknown> = {}) {
  return `${JSON.stringify({ name, version: "1.0.0", ...extra }, null, 2)}\n`;
}

/** 产物 entry.js 中残留的全部裸说明符（不含相对 / data / blob） */
function bareSpecifiersOf(code: string): string[] {
  return [...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*)["']([^"']+)["']/g)]
    .map(match => match[1])
    .filter(
      specifier =>
        !specifier.startsWith(".") &&
        !specifier.startsWith("data:") &&
        !specifier.startsWith("blob:")
    );
}

describe("runtime 扩展构建脚本", () => {
  it("产出规范版本化布局并重写清单与 files 哈希", () => {
    expect(basicSummary.ok).toBe(true);
    expect(basicSummary.problems).toEqual([]);
    expect(existsSync(path.join(basicVersionDir, "entry.js"))).toBe(true);
    expect(existsSync(path.join(basicVersionDir, "style.css"))).toBe(true);
    expect(existsSync(path.join(basicVersionDir, "locales/zh-CN.json"))).toBe(
      true
    );
    expect(existsSync(path.join(basicVersionDir, "locales/en.json"))).toBe(
      true
    );

    const manifest = JSON.parse(
      readFileSync(path.join(basicVersionDir, MANIFEST_NAME), "utf8")
    ) as ExtensionManifest;
    expect(manifest.id).toBe(EXT_ID);
    expect(manifest.version).toBe("1.0.0");
    expect(manifest.name).toBe('Acme 构建测试 "引号" \\ 斜杠');
    expect(manifest.entry).toBe("entry.js");
    expect(manifest.styles).toEqual(["style.css"]);
    expect(manifest.locales).toEqual({
      "zh-CN": "locales/zh-CN.json",
      en: "locales/en.json"
    });
    expect(manifest.signature).toBeUndefined();
    expect(Object.keys(manifest.files ?? {})).toEqual([
      "entry.js",
      "locales/en.json",
      "locales/zh-CN.json",
      "style.css"
    ]);
    for (const [relPath, digest] of Object.entries(manifest.files ?? {})) {
      expect(digest).toBe(sha256(path.join(basicVersionDir, relPath)));
    }
    expect(readFileSync(path.join(basicVersionDir, "style.css"), "utf8")).toBe(
      ".acme-build-test { color: red; }\n"
    );
    expect(
      readFileSync(path.join(basicVersionDir, "locales/zh-CN.json"), "utf8")
    ).toBe('{\n  "acme": { "title": "测试" }\n}\n');
  });

  it("入口保留共享运行时外置且打包扩展自身相对导入", () => {
    const code = readFileSync(path.join(basicVersionDir, "entry.js"), "utf8");
    expect(code).toMatch(/from\s+["']vue["']/);
    expect(code).toMatch(/from\s+["']@xadmin-io\/sdk["']/);
    expect(code).toContain("HELPER_BUNDLED_MARKER");
    expect(code).not.toMatch(/from\s+["']\.\/helper["']/);
    expect(code).not.toContain("node_modules/");
    expect(code).not.toContain("createRenderer");
    expect(code.length).toBeLessThan(50 * 1024);
  });

  it("--json 输出单个合法 JSON 摘要", () => {
    const result = runCli([sourceDir, "--out", basicOut, "--json"]);
    expect(result.status).toBe(0);
    const summary = JSON.parse(result.stdout) as BuildSummary;
    expect(summary).toMatchObject({
      ok: true,
      id: EXT_ID,
      version: "1.0.0",
      outDir: basicVersionDir,
      manifestPath: path.join(basicVersionDir, MANIFEST_NAME),
      entry: "entry.js",
      styles: ["style.css"],
      locales: { "zh-CN": "locales/zh-CN.json", en: "locales/en.json" },
      signed: false,
      problems: []
    });
    expect(summary.files).toEqual(basicSummary.files);
  });

  it("--version 覆盖版本并支持 --minify", () => {
    const outDir = path.join(workRoot, "out-version");
    const result = runCli([
      sourceDir,
      "--out",
      outDir,
      "--version",
      "2.1.0",
      "--minify",
      "--json"
    ]);
    expect(result.status).toBe(0);
    const summary = JSON.parse(result.stdout) as BuildSummary;
    expect(summary.version).toBe("2.1.0");
    expect(summary.outDir).toBe(path.join(outDir, EXT_ID, "2.1.0"));
    const manifest = JSON.parse(
      readFileSync(path.join(outDir, EXT_ID, "2.1.0", MANIFEST_NAME), "utf8")
    ) as ExtensionManifest;
    expect(manifest.version).toBe("2.1.0");
    const minified = readFileSync(
      path.join(outDir, EXT_ID, "2.1.0", "entry.js"),
      "utf8"
    );
    const unminified = readFileSync(
      path.join(basicVersionDir, "entry.js"),
      "utf8"
    );
    expect(minified.length).toBeLessThan(unminified.length);
  }, 60000);

  it("--sign-key 用 Ed25519 私钥签名且与 Python 规范化输入一致", () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const keyPath = path.join(workRoot, "acme-signing.pem");
    writeFileSync(
      keyPath,
      privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      "utf8"
    );
    const outDir = path.join(workRoot, "out-signed");
    const result = runCli([
      sourceDir,
      "--out",
      outDir,
      "--sign-key",
      keyPath,
      "--json"
    ]);
    expect(result.status).toBe(0);
    const summary = JSON.parse(result.stdout) as BuildSummary;
    expect(summary.signed).toBe(true);
    const manifestPath = path.join(outDir, EXT_ID, "1.0.0", MANIFEST_NAME);
    const manifest = JSON.parse(
      readFileSync(manifestPath, "utf8")
    ) as ExtensionManifest;
    expect(manifest.signature?.algorithm).toBe("ed25519");
    expect(manifest.signature?.keyId).toBe("acme-signing");
    expect(typeof manifest.signature?.value).toBe("string");
    const payload = signaturePayload(manifest);
    const verified = verify(
      null,
      payload,
      publicKey,
      Buffer.from(manifest.signature?.value ?? "", "base64")
    );
    expect(verified).toBe(true);

    const pythonPayload = pythonCanonicalPayload(manifest);
    if (pythonPayload !== null) {
      expect(pythonPayload).toBe(payload.toString("utf8"));
    }

    const customOut = path.join(workRoot, "out-signed-custom");
    const customResult = runCli([
      sourceDir,
      "--out",
      customOut,
      "--sign-key",
      keyPath,
      "--key-id",
      "custom-key",
      "--json"
    ]);
    expect(customResult.status).toBe(0);
    const customManifest = JSON.parse(
      readFileSync(path.join(customOut, EXT_ID, "1.0.0", MANIFEST_NAME), "utf8")
    ) as ExtensionManifest;
    expect(customManifest.signature?.keyId).toBe("custom-key");
    expect(
      verify(
        null,
        signaturePayload(customManifest),
        publicKey,
        Buffer.from(customManifest.signature?.value ?? "", "base64")
      )
    ).toBe(true);
  }, 60000);

  it("支持 .vue 入口（依赖已安装的 @vitejs/plugin-vue）", () => {
    const vueSource = path.join(workRoot, "vue-source");
    const vueOut = path.join(workRoot, "out-vue");
    mkdirSync(vueSource, { recursive: true });
    writeFileSync(
      path.join(vueSource, MANIFEST_NAME),
      JSON.stringify({
        schemaVersion: 1,
        id: "acme-vue-entry",
        name: "Acme Vue Entry",
        version: "1.0.0",
        entry: "entry.vue"
      }),
      "utf8"
    );
    writeFileSync(
      path.join(vueSource, "entry.vue"),
      [
        '<script setup lang="ts">',
        'import { ref } from "vue";',
        "const count = ref(0);",
        "</script>",
        '<template><button @click="count++">{{ count }}</button></template>',
        ""
      ].join("\n"),
      "utf8"
    );
    const result = runCli([vueSource, "--out", vueOut, "--json"]);
    expect(result.status).toBe(0);
    const code = readFileSync(
      path.join(vueOut, "acme-vue-entry", "1.0.0", "entry.js"),
      "utf8"
    );
    expect(code).toMatch(/from\s+["']vue["']/);
    expect(code).not.toContain("node_modules/");
  }, 60000);

  it("失败场景返回非 0 退出码与清晰错误", () => {
    const failOut = path.join(workRoot, "out-fail");
    const missingManifestDir = path.join(workRoot, "missing-manifest");
    mkdirSync(missingManifestDir, { recursive: true });
    expectFailure([missingManifestDir, "--out", failOut], "未找到扩展清单");

    const missingEntryDir = path.join(workRoot, "missing-entry");
    writeExtensionSource(missingEntryDir, { entry: "missing.ts" });
    expectFailure([missingEntryDir, "--out", failOut], "入口文件不存在");

    const invalidJsonDir = path.join(workRoot, "invalid-json");
    mkdirSync(invalidJsonDir, { recursive: true });
    writeFileSync(
      path.join(invalidJsonDir, MANIFEST_NAME),
      "{ invalid",
      "utf8"
    );
    expectFailure([invalidJsonDir, "--out", failOut], "不是合法 JSON");

    const invalidIdDir = path.join(workRoot, "invalid-id");
    writeExtensionSource(invalidIdDir, { id: "Bad_ID" });
    expectFailure([invalidIdDir, "--out", failOut], "id 不合法");

    expectFailure(
      [sourceDir, "--out", failOut, "--version", "bad"],
      "--version 不合法"
    );
    expectFailure(
      [sourceDir, "--out", failOut, "--key-id", "orphan"],
      "--key-id 需要与 --sign-key 一起使用"
    );
    expectFailure([sourceDir], "缺少 --out");

    const jsonFailure = runCli([
      missingManifestDir,
      "--out",
      failOut,
      "--json"
    ]);
    expect(jsonFailure.status).not.toBe(0);
    const failureSummary = JSON.parse(jsonFailure.stdout) as BuildSummary;
    expect(failureSummary.ok).toBe(false);
    expect(failureSummary.problems.join("\n")).toContain("未找到扩展清单");
  }, 60000);

  it("共享运行时（图标等）正常外置，产物只残留共享清单内的裸说明符", () => {
    const iconsSource = path.join(workRoot, "icons-source");
    const iconsOut = path.join(workRoot, "out-icons");
    mkdirSync(iconsSource, { recursive: true });
    writeFileSync(
      path.join(iconsSource, MANIFEST_NAME),
      JSON.stringify({
        schemaVersion: 1,
        id: "acme-icons",
        name: "Acme Icons",
        version: "1.0.0",
        entry: "entry.ts"
      }),
      "utf8"
    );
    writeFileSync(
      path.join(iconsSource, "entry.ts"),
      [
        'import { MagicStick } from "@element-plus/icons-vue";',
        'import { defineExtension } from "@xadmin-io/sdk";',
        "",
        "export default defineExtension({",
        '  id: "acme-icons",',
        '  name: "Acme Icons",',
        "  setup() {",
        "    return { icon: MagicStick };",
        "  }",
        "});",
        ""
      ].join("\n"),
      "utf8"
    );
    const iconsResult = runCli([iconsSource, "--out", iconsOut, "--json"]);
    expect(iconsResult.status).toBe(0);
    const code = readFileSync(
      path.join(iconsOut, "acme-icons", "1.0.0", "entry.js"),
      "utf8"
    );
    expect(code).toMatch(/from\s+["']@element-plus\/icons-vue["']/);
    expect(code).not.toContain("node_modules/");
    const bareSpecifiers = [
      ...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*)["']([^"']+)["']/g)
    ]
      .map(match => match[1])
      .filter(specifier => !specifier.startsWith("."));
    expect(bareSpecifiers.length).toBeGreaterThan(0);
    for (const specifier of bareSpecifiers) {
      expect(SHARED_RUNTIME_EXTERNALS).toContain(specifier);
    }
  }, 120000);

  it("可解析的 npm 依赖（含嵌套依赖与 CommonJS）被打包进单文件 entry.js，不残留裸说明符", () => {
    const depSource = path.join(workRoot, "dep-source");
    // 扩展自己的 node_modules：lib 依赖 core，验证解析沿依赖树向下延伸
    writeLocalPackage(depSource, "acme-fixture-core", {
      "package.json": packageJson("acme-fixture-core", {
        type: "module",
        exports: { ".": "./src/index.js" }
      }),
      "src/index.js": 'export const CORE_MARKER = "acme-core";\n'
    });
    writeLocalPackage(depSource, "acme-fixture-lib", {
      "package.json": packageJson("acme-fixture-lib", {
        type: "module",
        main: "index.js",
        dependencies: { "acme-fixture-core": "1.0.0" }
      }),
      "index.js": [
        'import { CORE_MARKER } from "acme-fixture-core";',
        "export const greet = name => `${CORE_MARKER}:${name}`;",
        'export const LIB_MARKER = "acme-lib";',
        ""
      ].join("\n")
    });
    // CommonJS 依赖同样参与打包（经打包器的 CJS 互操作转换）
    writeLocalPackage(depSource, "acme-fixture-cjs", {
      "package.json": packageJson("acme-fixture-cjs", { main: "index.cjs" }),
      "index.cjs": [
        'const CJS_MARKER = "acme-cjs";',
        "module.exports = { CJS_MARKER };",
        ""
      ].join("\n")
    });
    writeMinimalExtension(depSource, "acme-deps", [
      'import { defineExtension } from "@xadmin-io/sdk";',
      'import { greet, LIB_MARKER } from "acme-fixture-lib";',
      'import pkg from "acme-fixture-cjs";',
      "",
      "export default defineExtension({",
      '  id: "acme-deps",',
      "  name: pkg.CJS_MARKER,",
      "  setup() {",
      "    return { text: greet(LIB_MARKER) };",
      "  }",
      "});",
      ""
    ]);
    const depOut = path.join(workRoot, "out-deps");
    const depResult = runCli([depSource, "--out", depOut, "--json"]);
    expect(depResult.status, depResult.stderr).toBe(0);
    const depSummary = JSON.parse(depResult.stdout) as BuildSummary;
    expect(depSummary.problems).toEqual([]);
    const depVersionDir = path.join(depOut, "acme-deps", "1.0.0");
    const code = readFileSync(path.join(depVersionDir, "entry.js"), "utf8");
    // 依赖代码确实被打进单文件产物（标记字符串来自三个本地包，含一个 CommonJS 包）
    expect(code).toContain("acme-core");
    expect(code).toContain("acme-lib");
    expect(code).toContain("acme-cjs");
    // 依赖不再以裸说明符导入残留：产物只剩共享清单内的裸导入（此处即外置的 SDK 根入口）。
    // 说明：打包器会为每个内联模块输出路径注释，故这里只核对 import / from 语句。
    expect(bareSpecifiersOf(code)).toEqual(["@xadmin-io/sdk"]);
    for (const specifier of bareSpecifiersOf(code)) {
      expect(SHARED_RUNTIME_EXTERNALS).toContain(specifier);
    }
    // 依赖只打包进 entry.js：不复制进产物目录，清单 files 只列产物文件
    expect(existsSync(path.join(depVersionDir, "node_modules"))).toBe(false);
    expect(Object.keys(depSummary.files)).toEqual(["entry.js"]);
  }, 120000);

  it("解析不到的裸模块在构建期明确报错并给出安装指引", () => {
    const missingSource = path.join(workRoot, "missing-dep-source");
    writeMinimalExtension(missingSource, "acme-missing-dep", [
      'import { debounce } from "lodash-es";',
      "export default { debounce };",
      ""
    ]);
    const missingOut = path.join(workRoot, "out-missing-dep");
    expectFailure([missingSource, "--out", missingOut], "无法解析的裸模块导入");
    const detail = runCli([missingSource, "--out", missingOut]);
    expect(detail.stderr).toContain("lodash-es");
    expect(detail.stderr).toContain("npm i lodash-es");
    expect(existsSync(path.join(missingOut, "acme-missing-dep"))).toBe(false);
  }, 120000);

  it("宿主别名与 SDK 子路径仍被拒绝：扩展不能依赖宿主内部实现", () => {
    // 导入必须被真正使用：未使用的命名导入会被打包器摇掉，不触发模块解析
    const cases: Array<{ id: string; line: string; ident: string }> = [
      {
        id: "acme-host-alias",
        line: 'import { api } from "@/api/system/user";',
        ident: "api"
      },
      {
        id: "acme-build-alias",
        line: 'import { helper } from "@build/utils";',
        ident: "helper"
      },
      {
        id: "acme-sdk-bundle",
        line: 'import { defineExtension } from "@xadmin-io/sdk/bundle";',
        ident: "defineExtension"
      }
    ];
    for (const item of cases) {
      const dir = path.join(workRoot, `${item.id}-source`);
      writeMinimalExtension(dir, item.id, [
        item.line,
        `export default { value: ${item.ident} };`,
        ""
      ]);
      const result = runCli([
        dir,
        "--out",
        path.join(workRoot, `${item.id}-out`)
      ]);
      expect(result.status, item.line).not.toBe(0);
      expect(result.stderr, item.line).toContain("宿主内部");
      expect(result.stderr, item.line).toContain("@xadmin-io/sdk");
      expect(existsSync(path.join(workRoot, `${item.id}-out`, item.id))).toBe(
        false
      );
    }
  }, 120000);

  it("Node 内置模块导入被拒绝：扩展入口在浏览器中执行", () => {
    const nodeSource = path.join(workRoot, "node-builtin-source");
    writeMinimalExtension(nodeSource, "acme-node-builtin", [
      'import { readFile } from "node:fs";',
      "export default { value: readFile };",
      ""
    ]);
    expectFailure(
      [nodeSource, "--out", path.join(workRoot, "out-node-builtin")],
      "不支持的 Node 内置模块导入"
    );
  }, 120000);

  it("同版本覆盖输出目录且内容已变时明确告警；首次构建 / 内容未变 / 升版本不告警", () => {
    const source = path.join(workRoot, "same-version-source");
    const out = path.join(workRoot, "out-same-version");
    const writeSource = (label: string) =>
      writeMinimalExtension(source, "acme-same-version", [
        'import { defineExtension } from "@xadmin-io/sdk";',
        "export default defineExtension({",
        '  id: "acme-same-version",',
        `  name: ${JSON.stringify(label)}`,
        "});",
        ""
      ]);
    const summaryOf = (result: ReturnType<typeof runCli>) =>
      JSON.parse(result.stdout) as BuildSummary;

    // 首次构建：输出目录不存在，无告警
    writeSource("first");
    const first = runCli([source, "--out", out, "--json"]);
    expect(first.status, first.stderr).toBe(0);
    expect(summaryOf(first).warnings).toEqual([]);
    expect(first.stderr).toBe("");

    // 同版本、内容未变：不告警
    const unchanged = runCli([source, "--out", out, "--json"]);
    expect(unchanged.status, unchanged.stderr).toBe(0);
    expect(summaryOf(unchanged).warnings).toEqual([]);

    // 同版本、内容已变：覆盖并告警（宿主按 <id>/<version> 缓存资产，旧页面可能继续用旧文件）
    writeSource("second");
    const changed = runCli([source, "--out", out, "--json"]);
    expect(changed.status, changed.stderr).toBe(0);
    const changedSummary = summaryOf(changed);
    expect(changedSummary.ok).toBe(true);
    expect(changedSummary.version).toBe("1.0.0");
    expect(changedSummary.warnings).toHaveLength(1);
    expect(changedSummary.warnings[0]).toContain("同版本");
    expect(changedSummary.warnings[0]).toContain("acme-same-version@1.0.0");
    expect(changedSummary.warnings[0]).toContain("重新签名");
    expect(changedSummary.warnings[0]).toContain("升版本");
    // --json 模式下告警走 stderr，stdout 仍只有单个合法 JSON
    expect(changed.stderr).toContain("同版本");
    expect(
      readFileSync(
        path.join(out, "acme-same-version", "1.0.0", "entry.js"),
        "utf8"
      )
    ).toContain("second");

    // 非 --json 模式同样在输出中给出告警
    writeSource("third");
    const plain = runCli([source, "--out", out]);
    expect(plain.status, plain.stderr).toBe(0);
    expect(`${plain.stdout}${plain.stderr}`).toContain("同版本");

    // 升版本：写入新的版本目录，不告警
    const bumped = runCli([
      source,
      "--out",
      out,
      "--version",
      "1.0.1",
      "--json"
    ]);
    expect(bumped.status, bumped.stderr).toBe(0);
    expect(summaryOf(bumped).warnings).toEqual([]);
  }, 120000);
});
