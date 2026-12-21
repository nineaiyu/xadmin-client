import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const PACKAGE_DIR = path.join(CLIENT_ROOT, "packages/xadmin-sdk");
const VERIFY_SCRIPT = path.join(CLIENT_ROOT, "scripts/verify-sdk-package.mjs");
const PUBLISH_SCRIPT = path.join(CLIENT_ROOT, "scripts/publish-sdk.mjs");
const REQUIRED_FILES = [
  "package.json",
  "README.md",
  "dist/index.js",
  "dist/index.d.ts",
  "dist-bundle/index.js",
  "dist-bundle/index.d.ts",
  "dist-bundle/style.css",
  "dist-bundle/THIRD_PARTY_NOTICES.md"
];

interface VerifySummary {
  ok: boolean;
  files: string[];
  size: number;
  problems: string[];
}

interface PublishSummary {
  ok: boolean;
  action: string;
  package: string | null;
  version: string | null;
  files: string[];
  totalSize: number;
  registry: string;
  tag: string;
  dryRun: boolean;
  problems: string[];
}

interface PublishOptions {
  dryRun?: boolean;
  publish?: boolean;
  registry?: string;
  tag?: string;
  access?: string;
  skipBuild?: boolean;
  json?: boolean;
  packageDir?: string;
  releaseTag?: string;
  otp?: string;
  provenance?: boolean;
}

interface CommandCall {
  command: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string | undefined>;
}

interface CommandResult {
  status: number;
  stdout: string;
  stderr: string;
  error?: string;
}

interface PublishDeps {
  runCommand?: (call: CommandCall) => CommandResult;
  verifySdkPackage?: (options: { packageDir: string }) => VerifySummary;
  env?: Record<string, string | undefined>;
  tmpDir?: string;
}

interface PublishModule {
  DEFAULT_REGISTRY: string;
  DEFAULT_TAG: string;
  DEFAULT_ACCESS: string;
  parsePublishArgs: (argv?: string[]) => Required<PublishOptions>;
  resolvePublishToken: (env?: Record<string, string | undefined>) => string;
  buildAuthLine: (registry: string, token: string) => string;
  renderNpmrc: (options: { registry: string; token: string }) => string;
  createTempNpmrc: (options: {
    registry: string;
    token: string;
    tmpDir?: string;
  }) => { dir: string; file: string };
  cleanupTempNpmrc: (dir?: string) => void;
  redactSecret: (text: string, secret?: string) => string;
  publishSdk: (options?: PublishOptions, deps?: PublishDeps) => PublishSummary;
  formatSummary: (summary: PublishSummary) => string;
}

let publishModule: PublishModule;

beforeAll(async () => {
  publishModule = (await import(
    pathToFileURL(PUBLISH_SCRIPT).href
  )) as PublishModule;
});

const tempDirs: string[] = [];

function makeTempDir(prefix: string) {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** 构造一个可被 npm pack 打包的临时包目录（仅含 manifest 与必需产物） */
function createPackageFixture(options: { omit?: string[] } = {}) {
  const dir = makeTempDir("xadmin-sdk-pack-");
  const omit = new Set(options.omit ?? []);
  copyFileSync(
    path.join(PACKAGE_DIR, "package.json"),
    path.join(dir, "package.json")
  );
  // 夹具固定 version 为 1.0.0（dry-run 的结果与 release tag 字面量配套）；
  // 真实清单版本由 sdkPackage.spec 守护，发版 bump 不影响本文件的流程断言。
  const manifestPath = path.join(dir, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as {
    version: string;
  };
  manifest.version = "1.0.0";
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf-8");
  writeFileSync(path.join(dir, "README.md"), "# @xadmin-io/sdk\n", "utf-8");
  const files: Record<string, string> = {
    "dist/index.js": "export {};\n",
    "dist/index.d.ts": "export {};\n",
    "dist-bundle/index.js": "export {};\n",
    "dist-bundle/index.d.ts": "export {};\n",
    "dist-bundle/style.css": ".demo { color: red; }\n",
    "dist-bundle/THIRD_PARTY_NOTICES.md": "# Third-party notices\n",
    // 以下文件不在 files 白名单内，不应进入发布包
    "src/index.ts": "export {};\n",
    "build/__tests__/fixture.spec.ts": "export {};\n"
  };
  for (const [rel, content] of Object.entries(files)) {
    if (omit.has(rel)) continue;
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, "utf-8");
  }
  return dir;
}

function runVerify(packageDir: string) {
  const result = spawnSync(
    process.execPath,
    [VERIFY_SCRIPT, "--package-dir", packageDir],
    { cwd: CLIENT_ROOT, encoding: "utf-8" }
  );
  const stdout = result.stdout ?? "";
  let summary: VerifySummary | null = null;
  try {
    summary = JSON.parse(stdout) as VerifySummary;
  } catch {
    summary = null;
  }
  return {
    status: result.status ?? -1,
    stdout,
    stderr: result.stderr ?? "",
    summary
  };
}

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("@xadmin-io/sdk 发布就绪打包", () => {
  it("包清单默认入口指向自包含 bundle，./bundle 为同一产物的兼容别名", () => {
    const manifest = JSON.parse(
      readFileSync(path.join(PACKAGE_DIR, "package.json"), "utf-8")
    );
    expect(manifest.name).toBe("@xadmin-io/sdk");
    expect(manifest.type).toBe("module");
    expect(manifest.sideEffects).toBe(false);
    expect(manifest.main).toBe("./dist-bundle/index.js");
    expect(manifest.module).toBe("./dist-bundle/index.js");
    expect(manifest.types).toBe("./dist-bundle/index.d.ts");
    expect(manifest.exports["."]).toEqual({
      types: "./dist-bundle/index.d.ts",
      import: "./dist-bundle/index.js"
    });
    expect(manifest.exports["./bundle"]).toEqual({
      types: "./dist-bundle/index.d.ts",
      import: "./dist-bundle/index.js"
    });
    expect(manifest.exports["./bundle/style.css"]).toBe(
      "./dist-bundle/style.css"
    );
    expect(manifest.exports["./style.css"]).toBe("./dist-bundle/style.css");
    expect(manifest.files).toEqual(
      expect.arrayContaining(["dist", "dist-bundle", "README.md"])
    );
    expect(manifest.scripts["build:bundle"]).toContain("build-sdk-bundle.mjs");
    expect(manifest.scripts.verify).toContain("verify-sdk-package.mjs");
    expect(manifest.scripts.prepublishOnly).toContain("verify-sdk-package.mjs");
    expect(manifest.publishConfig).toEqual({ access: "public" });
    expect(manifest.peerDependencies.vue).toBeTruthy();
    expect(manifest.peerDependenciesMeta.vue.optional).toBe(true);
  });

  it("根仓库 package.json 暴露 publish:sdk 与 publish:sdk:dry 脚本", () => {
    const rootManifest = JSON.parse(
      readFileSync(path.join(CLIENT_ROOT, "package.json"), "utf-8")
    );
    expect(rootManifest.scripts["publish:sdk"]).toBe(
      "node scripts/publish-sdk.mjs"
    );
    expect(rootManifest.scripts["publish:sdk:dry"]).toBe(
      "node scripts/publish-sdk.mjs --dry-run"
    );
  });

  it("校验脚本通过：必需产物齐全且不含源码 / 测试文件", () => {
    const dir = createPackageFixture();
    const { status, summary, stdout } = runVerify(dir);
    expect(status, stdout).toBe(0);
    expect(summary).toBeTruthy();
    expect(summary?.ok).toBe(true);
    expect(summary?.problems).toEqual([]);
    for (const required of REQUIRED_FILES) {
      expect(summary?.files).toContain(required);
    }
    expect(summary?.files.some(file => file.startsWith("src/"))).toBe(false);
    expect(summary?.files.some(file => file.includes("__tests__"))).toBe(false);
    expect(summary?.size).toBeGreaterThan(0);
  });

  it("缺少 bundle 产物时校验失败且退出码非 0", () => {
    const dir = createPackageFixture({ omit: ["dist-bundle/style.css"] });
    const { status, summary, stdout } = runVerify(dir);
    expect(status, stdout).not.toBe(0);
    expect(summary?.ok).toBe(false);
    expect(summary?.problems.join("\n")).toContain("dist-bundle/style.css");
  });

  it("包清单入口指向未打包文件时校验失败且退出码非 0", () => {
    const dir = createPackageFixture();
    const manifestPath = path.join(dir, "package.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));
    manifest.main = "./dist-bundle/missing.js";
    manifest.exports["."] = {
      types: "./dist-bundle/index.d.ts",
      import: "./dist-bundle/missing.js"
    };
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf-8");
    const { status, summary, stdout } = runVerify(dir);
    expect(status, stdout).not.toBe(0);
    expect(summary?.ok).toBe(false);
    const problems = summary?.problems.join("\n") ?? "";
    expect(problems).toContain("main");
    expect(problems).toContain("dist-bundle/missing.js");
  });

  it("包内混入源码 / 测试文件时校验失败", () => {
    const dir = makeTempDir("xadmin-sdk-bad-");
    const manifest = JSON.parse(
      readFileSync(path.join(PACKAGE_DIR, "package.json"), "utf-8")
    );
    manifest.files = ["dist", "dist-bundle", "README.md", "src", "tests"];
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify(manifest, null, 2),
      "utf-8"
    );
    writeFileSync(path.join(dir, "README.md"), "# @xadmin-io/sdk\n", "utf-8");
    for (const rel of REQUIRED_FILES) {
      if (rel === "package.json" || rel === "README.md") continue;
      const full = path.join(dir, rel);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, "export {};\n", "utf-8");
    }
    mkdirSync(path.join(dir, "src"), { recursive: true });
    writeFileSync(path.join(dir, "src/index.ts"), "export {};\n", "utf-8");
    mkdirSync(path.join(dir, "tests"), { recursive: true });
    writeFileSync(
      path.join(dir, "tests/demo.spec.ts"),
      "export {};\n",
      "utf-8"
    );
    const { status, summary, stdout } = runVerify(dir);
    expect(status, stdout).not.toBe(0);
    expect(summary?.ok).toBe(false);
    expect(summary?.problems.join("\n")).toContain("src/index.ts");
    expect(summary?.problems.join("\n")).toContain("tests/demo.spec.ts");
  });
});

const MOCK_VERIFY_OK: VerifySummary = {
  ok: true,
  files: [
    "README.md",
    "dist-bundle/index.d.ts",
    "dist-bundle/index.js",
    "dist-bundle/style.css",
    "dist/index.d.ts",
    "dist/index.js",
    "package.json"
  ],
  size: 1234,
  problems: []
};

describe("@xadmin-io/sdk 发布脚本（publish-sdk.mjs）", () => {
  it("参数解析：默认预演，显式 flag 与 --key=value 均可识别", () => {
    const defaults = publishModule.parsePublishArgs([]);
    expect(defaults.dryRun).toBe(true);
    expect(defaults.publish).toBe(false);
    expect(defaults.skipBuild).toBe(false);
    expect(defaults.json).toBe(false);
    expect(defaults.registry).toBe(publishModule.DEFAULT_REGISTRY);
    expect(defaults.tag).toBe(publishModule.DEFAULT_TAG);
    expect(defaults.access).toBe(publishModule.DEFAULT_ACCESS);
    expect(defaults.packageDir).toBe(PACKAGE_DIR);
    expect(defaults.releaseTag).toBe("");
    expect(defaults.otp).toBe("");
    expect(defaults.provenance).toBe(false);

    const explicitDry = publishModule.parsePublishArgs(["--dry-run"]);
    expect(explicitDry.dryRun).toBe(true);
    expect(explicitDry.publish).toBe(false);

    const publish = publishModule.parsePublishArgs([
      "--publish",
      "--registry=http://127.0.0.1:4321/npm/",
      "--tag",
      "next",
      "--access",
      "restricted",
      "--release-tag",
      "npm-sdk-v1.0.0",
      "--otp",
      "123456",
      "--provenance",
      "--skip-build",
      "--json"
    ]);
    expect(publish.dryRun).toBe(false);
    expect(publish.publish).toBe(true);
    expect(publish.registry).toBe("http://127.0.0.1:4321/npm/");
    expect(publish.tag).toBe("next");
    expect(publish.access).toBe("restricted");
    expect(publish.skipBuild).toBe(true);
    expect(publish.json).toBe(true);
    expect(publish.releaseTag).toBe("npm-sdk-v1.0.0");
    expect(publish.otp).toBe("123456");
    expect(publish.provenance).toBe(true);
  });

  it("参数解析：互斥 / 非法取值 / 缺值 / 未知参数均抛错", () => {
    expect(() =>
      publishModule.parsePublishArgs(["--dry-run", "--publish"])
    ).toThrow("不能同时使用");
    expect(() =>
      publishModule.parsePublishArgs(["--access", "internal"])
    ).toThrow("--access");
    expect(() => publishModule.parsePublishArgs(["--registry"])).toThrow(
      "缺少参数值"
    );
    expect(() => publishModule.parsePublishArgs(["--unknown"])).toThrow(
      "未知参数"
    );
    expect(() => publishModule.parsePublishArgs(["--tag", "canary"])).toThrow(
      "白名单"
    );
    expect(() => publishModule.parsePublishArgs(["--otp", "12ab"])).toThrow(
      "--otp"
    );
  });

  it("凭据解析：NPM_TOKEN 优先，其次 NODE_AUTH_TOKEN，缺失返回空串；自建源用 XADMIN_NPM_PUBLISH_TOKEN", () => {
    const { resolvePublishToken } = publishModule;
    expect(resolvePublishToken({})).toBe("");
    expect(resolvePublishToken({ NPM_TOKEN: "  token-a  " })).toBe("token-a");
    expect(resolvePublishToken({ NODE_AUTH_TOKEN: "token-b" })).toBe("token-b");
    expect(
      resolvePublishToken({ NPM_TOKEN: "token-a", NODE_AUTH_TOKEN: "token-b" })
    ).toBe("token-a");
    expect(
      resolvePublishToken(
        { XADMIN_NPM_PUBLISH_TOKEN: "  private-c  " },
        { registryKind: "private" }
      )
    ).toBe("private-c");
    expect(
      resolvePublishToken({ NPM_TOKEN: "token-a" }, { registryKind: "private" })
    ).toBe("");
  });

  it("npmrc 认证行按 registry 主机与路径生成", () => {
    const { buildAuthLine, renderNpmrc } = publishModule;
    expect(buildAuthLine("https://registry.npmjs.org/", "t")).toBe(
      "//registry.npmjs.org/:_authToken=t"
    );
    expect(buildAuthLine("https://npm.pkg.github.com/npm", "t")).toBe(
      "//npm.pkg.github.com/npm/:_authToken=t"
    );
    expect(() => buildAuthLine("not-a-url", "t")).toThrow("无效的 registry");
    const content = renderNpmrc({
      registry: "https://registry.example.test/",
      token: "secret"
    });
    expect(content).toContain("registry=https://registry.example.test/");
    expect(content).toContain("//registry.example.test/:_authToken=secret");
  });

  it("dry-run：跳过构建与发布，返回包名 / 版本 / 文件 / 大小摘要", () => {
    const dir = createPackageFixture();
    const verifyCalls: string[] = [];
    const runCalls: CommandCall[] = [];
    const summary = publishModule.publishSdk(
      { packageDir: dir, skipBuild: true },
      {
        env: {},
        verifySdkPackage: ({ packageDir }) => {
          verifyCalls.push(packageDir);
          return MOCK_VERIFY_OK;
        },
        runCommand: call => {
          runCalls.push(call);
          return { status: 0, stdout: "", stderr: "" };
        }
      }
    );
    expect(summary.ok).toBe(true);
    expect(summary.action).toBe("dry-run");
    expect(summary.dryRun).toBe(true);
    expect(summary.package).toBe("@xadmin-io/sdk");
    expect(summary.version).toBe("1.0.0");
    expect(summary.files).toEqual(MOCK_VERIFY_OK.files);
    expect(summary.totalSize).toBe(MOCK_VERIFY_OK.size);
    expect(summary.registry).toBe(publishModule.DEFAULT_REGISTRY);
    expect(summary.tag).toBe(publishModule.DEFAULT_TAG);
    expect(summary.problems).toEqual([]);
    expect(verifyCalls).toEqual([dir]);
    expect(runCalls).toEqual([]);
    expect(publishModule.formatSummary(summary)).toContain(
      "@xadmin-io/sdk@1.0.0"
    );
  });

  it("未指定 --skip-build 时依次执行 build:sdk 与 build:sdk:bundle 再校验", () => {
    const dir = createPackageFixture();
    const order: string[] = [];
    const runCalls: CommandCall[] = [];
    const summary = publishModule.publishSdk(
      { packageDir: dir },
      {
        env: {},
        verifySdkPackage: () => {
          order.push("verify");
          return MOCK_VERIFY_OK;
        },
        runCommand: call => {
          runCalls.push(call);
          order.push(call.args.join(" "));
          return { status: 0, stdout: "", stderr: "" };
        }
      }
    );
    expect(summary.ok).toBe(true);
    expect(runCalls.map(call => call.args)).toEqual([
      ["run", "build:sdk"],
      ["run", "build:sdk:bundle"]
    ]);
    expect(order).toEqual(["run build:sdk", "run build:sdk:bundle", "verify"]);
  });

  it("--skip-build 且缺少 dist / dist-bundle 产物时明确失败且不校验", () => {
    const dir = makeTempDir("xadmin-sdk-partial-");
    copyFileSync(
      path.join(PACKAGE_DIR, "package.json"),
      path.join(dir, "package.json")
    );
    writeFileSync(path.join(dir, "README.md"), "# @xadmin-io/sdk\n", "utf-8");
    mkdirSync(path.join(dir, "dist"), { recursive: true });
    writeFileSync(path.join(dir, "dist/index.js"), "export {};\n", "utf-8");
    let verifyCalled = false;
    let runCalled = false;
    const summary = publishModule.publishSdk(
      { packageDir: dir, skipBuild: true },
      {
        env: {},
        verifySdkPackage: () => {
          verifyCalled = true;
          return MOCK_VERIFY_OK;
        },
        runCommand: () => {
          runCalled = true;
          return { status: 0, stdout: "", stderr: "" };
        }
      }
    );
    expect(summary.ok).toBe(false);
    expect(summary.problems.join("\n")).toContain("--skip-build");
    expect(summary.problems.join("\n")).toContain("dist-bundle/index.js");
    expect(verifyCalled).toBe(false);
    expect(runCalled).toBe(false);
  });

  it("--publish 缺少凭据时拒绝发布且不调用 npm", () => {
    const dir = createPackageFixture();
    const runCalls: CommandCall[] = [];
    const summary = publishModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        registry: "http://127.0.0.1:4321/npm/",
        releaseTag: "npm-sdk-v1.0.0",
        otp: "123456"
      },
      {
        env: {},
        verifySdkPackage: () => MOCK_VERIFY_OK,
        runCommand: call => {
          runCalls.push(call);
          return { status: 0, stdout: "", stderr: "" };
        }
      }
    );
    expect(summary.ok).toBe(false);
    expect(summary.action).toBe("publish");
    expect(summary.dryRun).toBe(false);
    expect(summary.problems.join("\n")).toContain("NPM_TOKEN");
    expect(summary.problems.join("\n")).toContain("NODE_AUTH_TOKEN");
    expect(runCalls).toEqual([]);
  });

  it("--publish 通过临时 npmrc 传递 token，发布后清理且摘要不含 token", () => {
    const dir = createPackageFixture();
    const tmpBase = makeTempDir("xadmin-sdk-home-");
    const token = "npm_super_secret_token_123";
    const captured: Array<{
      args: string[];
      cwd?: string;
      npmrcPath: string;
      npmrc: string;
    }> = [];
    const summary = publishModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        registry: "http://127.0.0.1:4321/npm/",
        tag: "next",
        access: "restricted",
        releaseTag: "npm-sdk-v1.0.0",
        otp: "123456"
      },
      {
        env: { NPM_TOKEN: token },
        tmpDir: tmpBase,
        verifySdkPackage: () => MOCK_VERIFY_OK,
        runCommand: call => {
          const npmrcPath = call.env?.NPM_CONFIG_USERCONFIG ?? "";
          captured.push({
            args: call.args,
            cwd: call.cwd,
            npmrcPath,
            npmrc: readFileSync(npmrcPath, "utf-8")
          });
          return { status: 0, stdout: "", stderr: "" };
        }
      }
    );
    expect(summary.ok).toBe(true);
    expect(summary.action).toBe("publish");
    expect(summary.dryRun).toBe(false);
    expect(summary.registry).toBe("http://127.0.0.1:4321/npm/");
    expect(summary.tag).toBe("next");
    expect(summary.files).toEqual(MOCK_VERIFY_OK.files);
    expect(summary.totalSize).toBe(MOCK_VERIFY_OK.size);
    expect(summary.problems).toEqual([]);
    const shot = captured[0]!;
    expect(shot.cwd).toBe(dir);
    expect(shot.args).toEqual([
      "publish",
      "--ignore-scripts",
      "--registry",
      "http://127.0.0.1:4321/npm/",
      "--tag",
      "next",
      "--access",
      "restricted",
      "--otp",
      "123456"
    ]);
    expect(shot.npmrc).toContain("registry=http://127.0.0.1:4321/npm/");
    expect(shot.npmrc).toContain(`//127.0.0.1:4321/npm/:_authToken=${token}`);
    expect(existsSync(shot.npmrcPath)).toBe(false);
    expect(existsSync(path.dirname(shot.npmrcPath))).toBe(false);
    expect(JSON.stringify(summary)).not.toContain(token);
  });

  it("--publish 失败时返回问题摘要并脱敏 token、清理临时 npmrc", () => {
    const dir = createPackageFixture();
    const tmpBase = makeTempDir("xadmin-sdk-home-fail-");
    const token = "npm_failing_secret_456";
    let npmrcPath = "";
    const summary = publishModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        registry: "http://127.0.0.1:4321/npm/",
        releaseTag: "npm-sdk-v1.0.0",
        otp: "123456"
      },
      {
        env: { NODE_AUTH_TOKEN: token },
        tmpDir: tmpBase,
        verifySdkPackage: () => MOCK_VERIFY_OK,
        runCommand: call => {
          npmrcPath = call.env?.NPM_CONFIG_USERCONFIG ?? "";
          return {
            status: 1,
            stdout: "",
            stderr: `npm ERR! 401 Unauthorized token=${token}`
          };
        }
      }
    );
    expect(summary.ok).toBe(false);
    expect(summary.action).toBe("publish");
    expect(summary.problems.join("\n")).toContain("npm publish 失败");
    expect(summary.problems.join("\n")).toContain("***");
    expect(summary.problems.join("\n")).not.toContain(token);
    expect(JSON.stringify(summary)).not.toContain(token);
    expect(npmrcPath).not.toBe("");
    expect(existsSync(npmrcPath)).toBe(false);
  });

  it("CLI --json 参数错误时 stdout 仅单个合法 JSON 且退出码非 0", () => {
    const result = spawnSync(
      process.execPath,
      [PUBLISH_SCRIPT, "--dry-run", "--publish", "--json"],
      { cwd: CLIENT_ROOT, encoding: "utf-8" }
    );
    expect(result.status).not.toBe(0);
    const stdout = (result.stdout ?? "").trim();
    const parsed = JSON.parse(stdout) as PublishSummary;
    expect(parsed.ok).toBe(false);
    expect(parsed.problems.join("\n")).toContain("不能同时使用");
    expect(stdout.startsWith("{")).toBe(true);
    expect(stdout.endsWith("}")).toBe(true);
  });
});
