import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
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
const VERIFY_SCRIPT = path.join(
  CLIENT_ROOT,
  "scripts/verify-published-package.mjs"
);

interface VerifySummary {
  ok: boolean;
  package: string | null;
  version: string | null;
  registry: string;
  integrity: string | null;
  problems: string[];
}

interface CommandCall {
  command: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string | undefined>;
}

interface VerifyModule {
  DEFAULT_REGISTRY: string;
  parseVerifyArgs: (argv?: string[]) => {
    manifest: string;
    registry: string;
    allowPrivateRegistry: boolean;
    json: boolean;
  };
  verifyPublishedPackage: (
    options: Record<string, unknown>,
    deps: Record<string, unknown>
  ) => VerifySummary;
}

let verifyModule: VerifyModule;

beforeAll(async () => {
  verifyModule = (await import(
    pathToFileURL(VERIFY_SCRIPT).href
  )) as VerifyModule;
});

const tempDirs: string[] = [];

function makeTempDir(prefix: string) {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function createManifest(version = "1.0.0") {
  const dir = makeTempDir("xadmin-verify-manifest-");
  const manifestPath = path.join(dir, "package.json");
  writeFileSync(
    manifestPath,
    JSON.stringify({ name: "@xadmin-io/sdk", version }, null, 2),
    "utf-8"
  );
  return manifestPath;
}

describe("发布后核验脚本（verify-published-package.mjs）", () => {
  it("参数解析：默认 npm 公共仓，自建 https 需显式开关，缺 manifest / 非白名单报错", () => {
    const manifest = createManifest();
    const defaults = verifyModule.parseVerifyArgs(["--manifest", manifest]);
    expect(defaults.registry).toBe(verifyModule.DEFAULT_REGISTRY);
    expect(defaults.allowPrivateRegistry).toBe(false);
    expect(defaults.json).toBe(false);

    const privateArgs = verifyModule.parseVerifyArgs([
      "--manifest",
      manifest,
      "--registry",
      "https://npm.example.test/repo/npm",
      "--allow-private-registry",
      "--json"
    ]);
    expect(privateArgs.registry).toBe("https://npm.example.test/repo/npm/");
    expect(privateArgs.allowPrivateRegistry).toBe(true);
    expect(privateArgs.json).toBe(true);

    expect(() => verifyModule.parseVerifyArgs(["--json"])).toThrow(
      "--manifest"
    );
    expect(() =>
      verifyModule.parseVerifyArgs([
        "--manifest",
        manifest,
        "--registry",
        "https://npm.example.test/"
      ])
    ).toThrow("白名单");
    expect(() =>
      verifyModule.parseVerifyArgs([
        "--manifest",
        manifest,
        "--registry",
        "http://npm.example.test/",
        "--allow-private-registry"
      ])
    ).toThrow("仅允许 https");
  });

  it("干净目录/cache 执行 npm view，校验版本与 integrity，0600 临时 npmrc 用后清理", () => {
    const manifest = createManifest("1.0.0");
    const tmpBase = makeTempDir("xadmin-verify-tmp-");
    const token = "private_verify_secret_token";
    const calls: CommandCall[] = [];
    let npmrcContent = "";
    let npmrcMode = 0;
    const summary = verifyModule.verifyPublishedPackage(
      {
        manifest,
        registry: "https://npm.example.test/repo/npm",
        allowPrivateRegistry: true
      },
      {
        env: { XADMIN_NPM_PUBLISH_TOKEN: token },
        tmpDir: tmpBase,
        runCommand: (call: CommandCall) => {
          calls.push(call);
          const npmrcPath = call.env?.NPM_CONFIG_USERCONFIG ?? "";
          npmrcContent = readFileSync(npmrcPath, "utf-8");
          npmrcMode = statSync(npmrcPath).mode & 0o777;
          expect(call.env?.NPM_CONFIG_CACHE ?? "").toContain(
            "xadmin-verify-publish-"
          );
          return {
            status: 0,
            stdout: JSON.stringify({
              version: "1.0.0",
              "dist.integrity": "sha512-abc"
            }),
            stderr: ""
          };
        }
      }
    );
    expect(summary.ok, summary.problems.join("\n")).toBe(true);
    expect(summary.package).toBe("@xadmin-io/sdk");
    expect(summary.version).toBe("1.0.0");
    expect(summary.integrity).toBe("sha512-abc");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.args).toEqual([
      "view",
      "@xadmin-io/sdk@1.0.0",
      "version",
      "dist.integrity",
      "--json",
      "--registry",
      "https://npm.example.test/repo/npm/"
    ]);
    expect(npmrcMode).toBe(0o600);
    expect(npmrcContent).toContain(
      "registry=https://npm.example.test/repo/npm/"
    );
    expect(npmrcContent).toContain(
      `//npm.example.test/repo/npm/:_authToken=${token}`
    );
    expect(JSON.stringify(summary)).not.toContain(token);
    const npmrcPath = calls[0]!.env?.NPM_CONFIG_USERCONFIG ?? "";
    expect(existsSync(npmrcPath)).toBe(false);
    expect(existsSync(path.dirname(npmrcPath))).toBe(false);
  });

  it("registry 返回版本不一致时失败并给出问题描述", () => {
    const manifest = createManifest("1.0.0");
    const tmpBase = makeTempDir("xadmin-verify-tmp-");
    const summary = verifyModule.verifyPublishedPackage(
      { manifest, registry: "https://registry.npmjs.org/" },
      {
        env: {},
        tmpDir: tmpBase,
        runCommand: () => ({
          status: 0,
          stdout: JSON.stringify({
            version: "1.0.1",
            "dist.integrity": "sha512-abc"
          }),
          stderr: ""
        })
      }
    );
    expect(summary.ok).toBe(false);
    expect(summary.problems.join("\n")).toContain("版本不一致");
  });

  it("npm view 失败时脱敏 token、清理临时目录并返回失败摘要", () => {
    const manifest = createManifest("1.0.0");
    const tmpBase = makeTempDir("xadmin-verify-tmp-");
    const token = "private_verify_failing_token";
    let npmrcPath = "";
    const summary = verifyModule.verifyPublishedPackage(
      {
        manifest,
        registry: "https://npm.example.test/",
        allowPrivateRegistry: true
      },
      {
        env: { XADMIN_NPM_PUBLISH_TOKEN: token },
        tmpDir: tmpBase,
        runCommand: (call: CommandCall) => {
          npmrcPath = call.env?.NPM_CONFIG_USERCONFIG ?? "";
          return {
            status: 1,
            stdout: "",
            stderr: `npm ERR! 401 token=${token}`
          };
        }
      }
    );
    expect(summary.ok).toBe(false);
    expect(summary.problems.join("\n")).toContain("npm view 失败");
    expect(summary.problems.join("\n")).toContain("***");
    expect(JSON.stringify(summary)).not.toContain(token);
    expect(npmrcPath).not.toBe("");
    expect(existsSync(npmrcPath)).toBe(false);
  });

  it("自建 registry 缺少读取凭据时提前失败且不调用 npm", () => {
    const manifest = createManifest("1.0.0");
    let called = false;
    const summary = verifyModule.verifyPublishedPackage(
      {
        manifest,
        registry: "https://npm.example.test/",
        allowPrivateRegistry: true
      },
      {
        env: {},
        runCommand: () => {
          called = true;
          return { status: 0, stdout: "", stderr: "" };
        }
      }
    );
    expect(summary.ok).toBe(false);
    expect(summary.problems.join("\n")).toContain("XADMIN_NPM_PUBLISH_TOKEN");
    expect(called).toBe(false);
  });
});
