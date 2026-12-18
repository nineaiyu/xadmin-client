import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const POLICY_MODULE = path.join(CLIENT_ROOT, "scripts/lib/publish-policy.mjs");
const SDK_PUBLISH = path.join(CLIENT_ROOT, "scripts/publish-sdk.mjs");
const CLI_PUBLISH = path.join(CLIENT_ROOT, "scripts/publish-cli.mjs");
const RELEASE_TAG_SCRIPT = path.join(
  CLIENT_ROOT,
  "scripts/verify-release-tag.mjs"
);
const SDK_WORKFLOW = path.join(
  CLIENT_ROOT,
  ".github/workflows/publish-sdk.yml"
);
const CLI_WORKFLOW = path.join(
  CLIENT_ROOT,
  ".github/workflows/publish-cli.yml"
);

interface PolicyModule {
  DIST_TAG_WHITELIST: readonly string[];
  validateDistTag: (tag: unknown) => string | null;
  normalizeReleaseTag: (tag: unknown) => string;
  validateReleaseTag: (releaseTag: unknown, version: unknown) => string | null;
  validatePublishRefType: (refType: unknown) => string | null;
  parseTagsPointingAtHead: (output: unknown) => string[];
  validateTagPointsAtHead: (tags: unknown, version: unknown) => string | null;
  validateOtp: (otp: unknown) => string | null;
  validatePublishAuth: (options?: {
    otp?: string;
    provenance?: boolean;
  }) => string | null;
  validateProvenanceEnv: (
    env?: Record<string, string | undefined>
  ) => string | null;
}

interface PublishSummary {
  ok: boolean;
  action: string;
  dryRun: boolean;
  version: string | null;
  problems: string[];
}

interface CommandCall {
  command: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string | undefined>;
}

let policy: PolicyModule;
let sdkModule: {
  parsePublishArgs: (argv?: string[]) => Record<string, unknown>;
  publishSdk: (
    options: Record<string, unknown>,
    deps: Record<string, unknown>
  ) => PublishSummary;
};
let cliModule: {
  parsePublishArgs: (argv?: string[]) => Record<string, unknown>;
  publishCli: (
    options: Record<string, unknown>,
    deps: Record<string, unknown>
  ) => PublishSummary;
};
let releaseTagModule: {
  verifyReleaseTag: (options: {
    manifestPath: string;
    refType: unknown;
    refName: unknown;
    cwd?: string;
    tagsAtHead?: unknown;
  }) => { ok: boolean; version: string; tags: string[]; problems: string[] };
};

beforeAll(async () => {
  policy = (await import(pathToFileURL(POLICY_MODULE).href)) as PolicyModule;
  sdkModule = (await import(
    pathToFileURL(SDK_PUBLISH).href
  )) as typeof sdkModule;
  cliModule = (await import(
    pathToFileURL(CLI_PUBLISH).href
  )) as typeof cliModule;
  releaseTagModule = (await import(
    pathToFileURL(RELEASE_TAG_SCRIPT).href
  )) as typeof releaseTagModule;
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

const SDK_BUILD_FILES = [
  "dist/index.js",
  "dist/index.d.ts",
  "dist-bundle/index.js",
  "dist-bundle/index.d.ts",
  "dist-bundle/style.css"
];

/** 构造只用于发布校验的最小 SDK 包目录（版本 1.0.0） */
function createSdkFixture() {
  const dir = makeTempDir("xadmin-sdk-guard-");
  copyFileSync(
    path.join(CLIENT_ROOT, "packages/xadmin-sdk/package.json"),
    path.join(dir, "package.json")
  );
  // 夹具固定 version 为 1.0.0，与用例里的 release tag 字面量配套；
  // 真实清单版本由 sdkPackage.spec 守护，发版 bump 不会牵连发布纪律用例。
  const manifestPath = path.join(dir, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as {
    version: string;
  };
  manifest.version = "1.0.0";
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf-8");
  for (const rel of SDK_BUILD_FILES) {
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, "export {};\n", "utf-8");
  }
  return dir;
}

/** CLI 发布用例直接读真实包目录，release tag 跟随 package.json 当前版本 */
const CLI_RELEASE_TAG = `v${
  (
    JSON.parse(
      readFileSync(
        path.join(CLIENT_ROOT, "packages/xadmin-cli/package.json"),
        "utf-8"
      )
    ) as { version: string }
  ).version
}`;

const SDK_VERIFY_OK = {
  ok: true,
  files: ["package.json", "README.md", ...SDK_BUILD_FILES],
  size: 1024,
  problems: []
};

const CLI_VERIFY_OK = {
  ok: true,
  files: ["package.json", "README.md", "bin/xadmin-ext.mjs"],
  size: 1024,
  problems: []
};

const OIDC_ENV = {
  ACTIONS_ID_TOKEN_REQUEST_URL: "https://token.actions.githubusercontent.com/",
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: "oidc-request-token"
};

describe("npm 发布安全策略（publish-policy）", () => {
  it("dist-tag 只允许白名单取值", () => {
    expect([...policy.DIST_TAG_WHITELIST]).toEqual([
      "latest",
      "next",
      "beta",
      "rc"
    ]);
    for (const tag of policy.DIST_TAG_WHITELIST) {
      expect(policy.validateDistTag(tag)).toBeNull();
    }
    for (const tag of ["canary", "latest2", "foo bar"]) {
      expect(policy.validateDistTag(tag) ?? "").toContain("白名单");
    }
    expect(policy.validateDistTag("") ?? "").toContain("无效的 dist-tag");
  });

  it("发布 tag 必须与包版本一致（允许 v 前缀）", () => {
    expect(policy.normalizeReleaseTag("v1.0.0")).toBe("1.0.0");
    expect(policy.validateReleaseTag("v1.0.0", "1.0.0")).toBeNull();
    expect(policy.validateReleaseTag("1.0.0", "1.0.0")).toBeNull();
    expect(policy.validateReleaseTag("v1.0.1", "1.0.0") ?? "").toContain(
      "不一致"
    );
    expect(policy.validateReleaseTag("dev", "1.0.0") ?? "").toContain("不一致");
    expect(policy.validateReleaseTag("", "1.0.0") ?? "").toContain(
      "缺少发布 tag"
    );
  });

  it("仅 tag ref 可发布；分支 / PR 的 ref_type 一律拒绝", () => {
    expect(policy.validatePublishRefType("tag")).toBeNull();
    for (const refType of ["branch", "pull_request", "", undefined]) {
      const problem = policy.validatePublishRefType(refType) ?? "";
      expect(problem).toContain("仅允许从 git tag 触发发布");
      expect(problem).toContain("github.ref_type");
    }
  });

  it("git tag --points-at HEAD 必须包含与包版本一致的 tag", () => {
    expect(policy.parseTagsPointingAtHead("v1.0.0\nv1.0.0-rc.1\n\n")).toEqual([
      "v1.0.0",
      "v1.0.0-rc.1"
    ]);
    expect(policy.parseTagsPointingAtHead("  \n")).toEqual([]);
    expect(policy.parseTagsPointingAtHead(undefined)).toEqual([]);
    expect(policy.validateTagPointsAtHead(["v1.0.0"], "1.0.0")).toBeNull();
    expect(policy.validateTagPointsAtHead(["1.0.0"], "1.0.0")).toBeNull();
    expect(
      policy.validateTagPointsAtHead(["v1.0.1", "v1.0.0"], "1.0.0")
    ).toBeNull();
    const missing = policy.validateTagPointsAtHead(["v1.0.0"], "1.0.1") ?? "";
    expect(missing).toContain("HEAD 上没有与包版本一致的 git tag");
    expect(missing).toContain("version=1.0.1");
    const empty = policy.validateTagPointsAtHead([], "1.0.0") ?? "";
    expect(empty).toContain("<空>");
    expect(policy.validateTagPointsAtHead(["v1.0.0"], "") ?? "").toContain(
      "缺少 package.json version"
    );
  });

  it("OTP 需为 6 位数字；未提供时交由发布鉴权判断", () => {
    expect(policy.validateOtp("123456")).toBeNull();
    expect(policy.validateOtp("")).toBeNull();
    expect(policy.validateOtp(undefined)).toBeNull();
    expect(policy.validateOtp("12345") ?? "").toContain("--otp");
    expect(policy.validateOtp("12ab56") ?? "").toContain("--otp");
  });

  it("发布鉴权要求 OTP 或 OIDC provenance 至少一项", () => {
    expect(
      policy.validatePublishAuth({ otp: "123456", provenance: false })
    ).toBeNull();
    expect(policy.validatePublishAuth({ provenance: true })).toBeNull();
    const problem = policy.validatePublishAuth({
      otp: "",
      provenance: false
    });
    expect(problem ?? "").toContain("--otp");
    expect(problem ?? "").toContain("--provenance");
  });

  it("provenance 仅在 GitHub Actions OIDC 环境可用", () => {
    expect(policy.validateProvenanceEnv(OIDC_ENV)).toBeNull();
    const problem = policy.validateProvenanceEnv({});
    expect(problem ?? "").toContain("id-token");
    expect(problem ?? "").toContain("ACTIONS_ID_TOKEN_REQUEST_URL");
  });
});

describe("npm 发布 workflow 安全守卫", () => {
  const workflows = [
    { name: "publish-sdk.yml", path: SDK_WORKFLOW },
    { name: "publish-cli.yml", path: CLI_WORKFLOW }
  ];

  it("两个 workflow 声明 id-token: write、--provenance，并由触发 tag 推导 --release-tag", () => {
    for (const workflow of workflows) {
      const text = readFileSync(workflow.path, "utf-8");
      expect(text).toContain("id-token: write");
      expect(text).toMatch(
        /permissions:\s*\n\s+contents: read\s*\n\s+id-token: write/
      );
      expect(text).toContain("--provenance");
      expect(text).toContain("--release-tag");
      expect(text).toContain('--release-tag "$RELEASE_TAG"');
      expect(text).toContain("RELEASE_TAG: ${{ github.ref_name }}");
      // 不再接受可自由填写的发布 tag：tag 只能由触发 ref 推导并在发布前校验。
      expect(text).not.toContain("release_tag:");
      expect(text).not.toContain("inputs.release_tag");
      expect(text).toContain("白名单");
    }
  });

  it("两个 workflow 仅允许 tag ref 发布，并校验 HEAD 上的 tag 与包版本一致", () => {
    const manifestByWorkflow: Record<string, string> = {
      "publish-sdk.yml": "packages/xadmin-sdk/package.json",
      "publish-cli.yml": "packages/xadmin-cli/package.json"
    };
    for (const workflow of workflows) {
      const text = readFileSync(workflow.path, "utf-8");
      // 发布 step 自身也要求 tag ref（校验 step 会在非 tag ref 时失败退出）。
      expect(text).toMatch(
        /if: \$\{\{ !inputs\.dry_run && github\.ref_type == 'tag' \}\}/
      );
      expect(text).toContain("scripts/verify-release-tag.mjs");
      expect(text).toContain(`--manifest ${manifestByWorkflow[workflow.name]}`);
      expect(text).toContain('--ref-type "$RELEASE_REF_TYPE"');
      expect(text).toContain('--ref-name "$RELEASE_REF_NAME"');
      expect(text).toContain("RELEASE_REF_TYPE: ${{ github.ref_type }}");
      expect(text).toContain("RELEASE_REF_NAME: ${{ github.ref_name }}");
      // 浅克隆先补拉 tags，确保 git tag --points-at HEAD 能看到发布 tag。
      expect(text).toContain("git fetch --force --tags origin");
      // 发布 job 绑定受保护环境（required reviewers 属仓库侧配置，workflow 只声明环境名）。
      expect(text).toMatch(/environment:\s*\n\s+name: npm-release/);
      expect(text).toContain("required reviewers");
      // actions 固定到完整 commit SHA（附版本注释）。
      expect(text).toMatch(/uses: actions\/checkout@[0-9a-f]{40} # v7/);
      expect(text).toMatch(/uses: actions\/setup-node@[0-9a-f]{40} # v7/);
      expect(text).toMatch(/uses: pnpm\/action-setup@[0-9a-f]{40} # v6/);
      expect(text).not.toMatch(/uses: [\w-]+\/[\w-]+@v\d/);
    }
  });

  it("dry-run 路径保持可用且不要求发布 tag / OIDC", () => {
    for (const workflow of workflows) {
      const text = readFileSync(workflow.path, "utf-8");
      expect(text).toContain("dry_run");
      expect(text).toMatch(/if: \$\{\{ inputs\.dry_run \}\}/);
      expect(text).toContain("--dry-run --json");
    }
  });

  it("verify-release-tag 聚合 ref 类型 / tag 名 / HEAD tag 三层校验", () => {
    const dir = makeTempDir("xadmin-release-tag-");
    const manifestPath = path.join(dir, "package.json");
    writeFileSync(manifestPath, JSON.stringify({ version: "1.2.3" }));

    const ok = releaseTagModule.verifyReleaseTag({
      manifestPath,
      refType: "tag",
      refName: "v1.2.3",
      tagsAtHead: ["v1.2.3"]
    });
    expect(ok).toMatchObject({ ok: true, version: "1.2.3", problems: [] });
    expect(ok.tags).toEqual(["v1.2.3"]);

    const branch = releaseTagModule.verifyReleaseTag({
      manifestPath,
      refType: "branch",
      refName: "v1.2.3",
      tagsAtHead: ["v1.2.3"]
    });
    expect(branch.ok).toBe(false);
    expect(branch.problems.join("\n")).toContain("仅允许从 git tag 触发发布");

    const wrongName = releaseTagModule.verifyReleaseTag({
      manifestPath,
      refType: "tag",
      refName: "v1.2.4",
      tagsAtHead: ["v1.2.4"]
    });
    expect(wrongName.ok).toBe(false);
    expect(wrongName.problems.join("\n")).toContain("不一致");

    const notAtHead = releaseTagModule.verifyReleaseTag({
      manifestPath,
      refType: "tag",
      refName: "v1.2.3",
      tagsAtHead: []
    });
    expect(notAtHead.ok).toBe(false);
    expect(notAtHead.problems.join("\n")).toContain("HEAD 上没有");

    const noVersionDir = makeTempDir("xadmin-release-tag-noversion-");
    const noVersionManifest = path.join(noVersionDir, "package.json");
    writeFileSync(noVersionManifest, JSON.stringify({ name: "no-version" }));
    expect(() =>
      releaseTagModule.verifyReleaseTag({
        manifestPath: noVersionManifest,
        refType: "tag",
        refName: "v1.2.3",
        tagsAtHead: ["v1.2.3"]
      })
    ).toThrow("缺少 version");
  });

  it("verify-release-tag 真实读取 git tag --points-at HEAD（临时 git 仓库）", () => {
    const dir = makeTempDir("xadmin-release-tag-git-");
    const manifestPath = path.join(dir, "package.json");
    writeFileSync(manifestPath, JSON.stringify({ version: "5.0.0" }));
    const git = (args: string[]) =>
      execFileSync("git", args, { cwd: dir, stdio: "ignore" });
    git(["init", "-q"]);
    git(["config", "user.email", "release@example.com"]);
    git(["config", "user.name", "release-bot"]);
    git(["add", "."]);
    git(["-c", "commit.gpgsign=false", "commit", "-qm", "release"]);
    git(["tag", "v5.0.0"]);

    const ok = releaseTagModule.verifyReleaseTag({
      manifestPath,
      refType: "tag",
      refName: "v5.0.0",
      cwd: dir
    });
    expect(ok.ok).toBe(true);
    expect(ok.tags).toContain("v5.0.0");

    git(["tag", "-d", "v5.0.0"]);
    const missing = releaseTagModule.verifyReleaseTag({
      manifestPath,
      refType: "tag",
      refName: "v5.0.0",
      cwd: dir
    });
    expect(missing.ok).toBe(false);
    expect(missing.problems.join("\n")).toContain("HEAD 上没有");
  });

  it("SDK 包清单声明 repository（npm provenance 的必需前提）", () => {
    const manifest = JSON.parse(
      readFileSync(
        path.join(CLIENT_ROOT, "packages/xadmin-sdk/package.json"),
        "utf-8"
      )
    ) as {
      repository?: { type?: string; url?: string; directory?: string };
    };
    expect(manifest.repository?.type).toBe("git");
    expect(manifest.repository?.url).toBe(
      "git+https://github.com/nineaiyu/xadmin-client.git"
    );
    expect(manifest.repository?.directory).toBe("packages/xadmin-sdk");
  });
});

describe("publishSdk 发布纪律（OTP / provenance / tag / dist-tag）", () => {
  function deps(
    runCalls: CommandCall[],
    env: Record<string, string | undefined>
  ) {
    return {
      env,
      verifySdkPackage: () => SDK_VERIFY_OK,
      runCommand: (call: CommandCall) => {
        runCalls.push(call);
        return { status: 0, stdout: "", stderr: "" };
      }
    };
  }

  it("--publish 缺少 release tag 或 tag 与版本不一致时拒绝发布", () => {
    const dir = createSdkFixture();
    const missingCalls: CommandCall[] = [];
    const missing = sdkModule.publishSdk(
      { packageDir: dir, skipBuild: true, publish: true, otp: "123456" },
      deps(missingCalls, { NPM_TOKEN: "t" })
    );
    expect(missing.ok).toBe(false);
    expect(missing.problems.join("\n")).toContain("缺少发布 tag");
    expect(missingCalls).toEqual([]);

    const mismatchCalls: CommandCall[] = [];
    const mismatch = sdkModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        releaseTag: "v1.0.1",
        otp: "123456"
      },
      deps(mismatchCalls, { NPM_TOKEN: "t" })
    );
    expect(mismatch.ok).toBe(false);
    expect(mismatch.problems.join("\n")).toContain("不一致");
    expect(mismatchCalls).toEqual([]);
  });

  it("--publish 既无 --otp 也无 --provenance 时拒绝发布", () => {
    const dir = createSdkFixture();
    const runCalls: CommandCall[] = [];
    const summary = sdkModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        releaseTag: "v1.0.0"
      },
      deps(runCalls, { NPM_TOKEN: "t" })
    );
    expect(summary.ok).toBe(false);
    expect(summary.problems.join("\n")).toContain("缺少发布鉴权");
    expect(runCalls).toEqual([]);
  });

  it("--provenance 缺少 OIDC 环境时提前失败；具备时把 --provenance 传给 npm", () => {
    const dir = createSdkFixture();
    const blockedCalls: CommandCall[] = [];
    const blocked = sdkModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        releaseTag: "v1.0.0",
        provenance: true
      },
      deps(blockedCalls, { NPM_TOKEN: "t" })
    );
    expect(blocked.ok).toBe(false);
    expect(blocked.problems.join("\n")).toContain("id-token");
    expect(blockedCalls).toEqual([]);

    const runCalls: CommandCall[] = [];
    const ok = sdkModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        releaseTag: "v1.0.0",
        provenance: true
      },
      deps(runCalls, { NPM_TOKEN: "t", ...OIDC_ENV })
    );
    expect(ok.ok, ok.problems.join("\n")).toBe(true);
    expect(runCalls).toHaveLength(1);
    expect(runCalls[0]!.args).toContain("--provenance");
    expect(runCalls[0]!.args).not.toContain("--otp");
  });

  it("--otp 传入 npm publish；dist-tag 不在白名单内时提前失败", () => {
    const dir = createSdkFixture();
    const runCalls: CommandCall[] = [];
    const ok = sdkModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        releaseTag: "v1.0.0",
        otp: "654321"
      },
      deps(runCalls, { NPM_TOKEN: "t" })
    );
    expect(ok.ok, ok.problems.join("\n")).toBe(true);
    expect(runCalls[0]!.args.slice(-2)).toEqual(["--otp", "654321"]);

    const blockedCalls: CommandCall[] = [];
    const blocked = sdkModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        releaseTag: "v1.0.0",
        otp: "654321",
        tag: "canary"
      },
      deps(blockedCalls, { NPM_TOKEN: "t" })
    );
    expect(blocked.ok).toBe(false);
    expect(blocked.problems.join("\n")).toContain("白名单");
    expect(blockedCalls).toEqual([]);
  });

  it("dry-run 不强制 release tag，但显式传入错误 tag 时仍报错", () => {
    const dir = createSdkFixture();
    const runCalls: CommandCall[] = [];
    const noTag = sdkModule.publishSdk(
      { packageDir: dir, skipBuild: true },
      deps(runCalls, {})
    );
    // dryRun 默认 true；skipBuild + 校验 mock 通过即可
    expect(noTag.ok, noTag.problems.join("\n")).toBe(true);

    const wrongTag = sdkModule.publishSdk(
      { packageDir: dir, skipBuild: true, releaseTag: "v9.9.9" },
      deps([], {})
    );
    expect(wrongTag.ok).toBe(false);
    expect(wrongTag.problems.join("\n")).toContain("不一致");
  });
});

describe("publishCli 发布纪律与 SDK 一致", () => {
  function cliDeps(
    runCalls: CommandCall[],
    env: Record<string, string | undefined>
  ) {
    return {
      env,
      verifyCliPackage: () => CLI_VERIFY_OK,
      runCommand: (call: CommandCall) => {
        runCalls.push(call);
        return { status: 0, stdout: "", stderr: "" };
      },
      tmpDir: makeTempDir("xadmin-cli-guard-")
    };
  }

  it("参数解析识别 --release-tag / --otp / --provenance 并校验白名单", () => {
    const parsed = cliModule.parsePublishArgs([
      "--publish",
      "--release-tag",
      "v1.0.1",
      "--otp",
      "123456",
      "--provenance"
    ]);
    expect(parsed.releaseTag).toBe("v1.0.1");
    expect(parsed.otp).toBe("123456");
    expect(parsed.provenance).toBe(true);
    expect(() => cliModule.parsePublishArgs(["--tag", "canary"])).toThrow(
      "白名单"
    );
    expect(() => cliModule.parsePublishArgs(["--otp", "abc"])).toThrow("--otp");
  });

  it("--publish 缺少 release tag 或 OTP/provenance 时拒绝调用 npm", () => {
    const missingTagCalls: CommandCall[] = [];
    const missingTag = cliModule.publishCli(
      { publish: true, otp: "123456" },
      cliDeps(missingTagCalls, { NPM_TOKEN: "t" })
    );
    expect(missingTag.ok).toBe(false);
    expect(missingTag.problems.join("\n")).toContain("缺少发布 tag");
    expect(missingTagCalls).toEqual([]);

    const missingAuthCalls: CommandCall[] = [];
    const missingAuth = cliModule.publishCli(
      { publish: true, releaseTag: CLI_RELEASE_TAG },
      cliDeps(missingAuthCalls, { NPM_TOKEN: "t" })
    );
    expect(missingAuth.ok).toBe(false);
    expect(missingAuth.problems.join("\n")).toContain("缺少发布鉴权");
    expect(missingAuthCalls).toEqual([]);
  });

  it("--publish 在 tag 一致且带 OTP 时把 --otp 传给 npm", () => {
    const runCalls: CommandCall[] = [];
    const summary = cliModule.publishCli(
      { publish: true, releaseTag: CLI_RELEASE_TAG, otp: "123456" },
      cliDeps(runCalls, { NPM_TOKEN: "t" })
    );
    expect(summary.ok, summary.problems.join("\n")).toBe(true);
    expect(runCalls).toHaveLength(1);
    expect(runCalls[0]!.args.slice(-2)).toEqual(["--otp", "123456"]);
  });

  it("--publish 带 --provenance 且具备 OIDC 环境时调用成功", () => {
    const runCalls: CommandCall[] = [];
    const summary = cliModule.publishCli(
      { publish: true, releaseTag: CLI_RELEASE_TAG, provenance: true },
      cliDeps(runCalls, { NPM_TOKEN: "t", ...OIDC_ENV })
    );
    expect(summary.ok, summary.problems.join("\n")).toBe(true);
    expect(runCalls[0]!.args).toContain("--provenance");
  });
});
