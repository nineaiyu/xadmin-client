import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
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
  RELEASE_TAG_PREFIX_BY_PACKAGE: Readonly<Record<string, string>>;
  releaseTagPrefixFor: (packageName: unknown) => string | null;
  expectedReleaseTag: (packageName: unknown, version: unknown) => string | null;
  validateDistTag: (tag: unknown) => string | null;
  normalizeReleaseTag: (tag: unknown) => string;
  validateReleaseTag: (
    releaseTag: unknown,
    version: unknown,
    packageName: unknown
  ) => string | null;
  validateReleaseTagPrefix: (
    tagPrefix: unknown,
    packageName: unknown
  ) => string | null;
  validatePublishRefType: (refType: unknown) => string | null;
  parseTagsPointingAtHead: (output: unknown) => string[];
  validateTagPointsAtHead: (
    tags: unknown,
    version: unknown,
    packageName: unknown
  ) => string | null;
  validateOtp: (otp: unknown) => string | null;
  validatePublishAuth: (options?: {
    otp?: string;
    provenance?: boolean;
    registryKind?: string;
  }) => string | null;
  validateProvenanceEnv: (
    env?: Record<string, string | undefined>
  ) => string | null;
  NPM_PUBLIC_REGISTRY_HOST: string;
  PRIVATE_REGISTRY_URL_ENV: string;
  PRIVATE_REGISTRY_TOKEN_ENV: string;
  validateRegistryHost: (
    target: {
      protocol: string;
      hostname: string;
    },
    options?: { allowPrivateRegistry?: boolean }
  ) => string | null;
  validateRegistryUrl: (
    registry: unknown,
    options?: { allowPrivateRegistry?: boolean }
  ) => { registry: string; problem: string | null };
  resolveRegistryKind: (target?: {
    hostname?: unknown;
  }) => "npmjs" | "loopback" | "private" | "unknown";
  resolveProvenancePolicy: (options?: {
    target?: { protocol?: unknown; hostname?: unknown } | null;
    provenance?: boolean;
    noProvenance?: boolean;
  }) => {
    enabled: boolean;
    required: boolean;
    reason: string;
    problem: string | null;
  };
  resolveRegistryToken: (
    env?: Record<string, string | undefined>,
    options?: { registryKind?: string }
  ) => string;
}

interface PublishSummary {
  ok: boolean;
  action: string;
  dryRun: boolean;
  version: string | null;
  registry: string;
  provenance?: { enabled: boolean; required: boolean; reason: string };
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
    tagPrefix?: unknown;
    refType: unknown;
    refName: unknown;
    cwd?: string;
    tagsAtHead?: unknown;
  }) => {
    ok: boolean;
    package: string | null;
    version: string;
    tagPrefix: string;
    expectedTag: string | null;
    tags: string[];
    problems: string[];
  };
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
const CLI_RELEASE_TAG = `npm-cli-v${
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
  it("npm 发布 tag 前缀按包名映射且各有专属规则", () => {
    expect({ ...policy.RELEASE_TAG_PREFIX_BY_PACKAGE }).toEqual({
      "@xadmin-io/sdk": "npm-sdk-v",
      "@xadmin-io/cli": "npm-cli-v"
    });
    expect(policy.releaseTagPrefixFor("@xadmin-io/sdk")).toBe("npm-sdk-v");
    expect(policy.releaseTagPrefixFor("@xadmin-io/cli")).toBe("npm-cli-v");
    expect(policy.releaseTagPrefixFor("@xadmin-io/other")).toBeNull();
    expect(policy.expectedReleaseTag("@xadmin-io/sdk", "1.0.0")).toBe(
      "npm-sdk-v1.0.0"
    );
    expect(policy.expectedReleaseTag("@xadmin-io/cli", "1.0.0")).toBe(
      "npm-cli-v1.0.0"
    );
    expect(policy.expectedReleaseTag("@xadmin-io/other", "1.0.0")).toBeNull();

    expect(
      policy.validateReleaseTagPrefix("npm-sdk-v", "@xadmin-io/sdk")
    ).toBeNull();
    expect(
      policy.validateReleaseTagPrefix("npm-cli-v", "@xadmin-io/cli")
    ).toBeNull();
    const mismatch =
      policy.validateReleaseTagPrefix("npm-cli-v", "@xadmin-io/sdk") ?? "";
    expect(mismatch).toContain("前缀与包名不匹配");
    expect(mismatch).toContain("npm-sdk-v");
    expect(
      policy.validateReleaseTagPrefix("", "@xadmin-io/sdk") ?? ""
    ).toContain("--tag-prefix npm-sdk-v");
    expect(
      policy.validateReleaseTagPrefix("npm-sdk-v", "@xadmin-io/other") ?? ""
    ).toContain("未登记");
  });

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

  it("registry 主机只允许 npm 公共仓或本机回环（回环仅供 dry-run / 本地桩测试）", () => {
    expect(policy.NPM_PUBLIC_REGISTRY_HOST).toBe("registry.npmjs.org");
    const allowed = [
      { protocol: "https:", hostname: "registry.npmjs.org" },
      { protocol: "http:", hostname: "127.0.0.1" },
      { protocol: "http:", hostname: "127.0.0.2" },
      { protocol: "http:", hostname: "localhost" },
      { protocol: "http:", hostname: "[::1]" }
    ];
    for (const target of allowed) {
      expect(
        policy.validateRegistryHost(target),
        `${target.protocol}//${target.hostname}`
      ).toBeNull();
    }
    const rejected = [
      // 任意外部主机：令牌会随 .npmrc 认证行发往该主机
      { protocol: "https:", hostname: "registry.example.test" },
      { protocol: "https:", hostname: "npm.pkg.github.com" },
      // 主机名前后缀伪装不算 npmjs
      { protocol: "https:", hostname: "registry.npmjs.org.evil.test" },
      { protocol: "https:", hostname: "evil-registry.npmjs.org" },
      { protocol: "https:", hostname: "127.0.0.1.evil.test" },
      { protocol: "https:", hostname: "localhost.evil.test" }
    ];
    for (const target of rejected) {
      expect(
        policy.validateRegistryHost(target),
        `${target.protocol}//${target.hostname}`
      ).toContain("白名单");
    }
    // npmjs 只走 https：主机在白名单内但协议是明文，同样拒绝
    expect(
      policy.validateRegistryHost({
        protocol: "http:",
        hostname: "registry.npmjs.org"
      })
    ).toContain("仅允许 https");

    // 自建 registry：默认拒绝；显式 allowPrivateRegistry 后仅允许 https
    const privateTarget = {
      protocol: "https:",
      hostname: "npm.example.test"
    };
    expect(policy.validateRegistryHost(privateTarget) ?? "").toContain(
      "白名单"
    );
    expect(
      policy.validateRegistryHost(privateTarget, {
        allowPrivateRegistry: true
      })
    ).toBeNull();
    expect(
      policy.validateRegistryHost(
        { protocol: "http:", hostname: "npm.example.test" },
        { allowPrivateRegistry: true }
      ) ?? ""
    ).toContain("仅允许 https");
    expect(
      policy.validateRegistryHost(
        { protocol: "http:", hostname: "registry.npmjs.org" },
        { allowPrivateRegistry: true }
      ) ?? ""
    ).toContain("仅允许 https");
    // URL 规范化：自建仍受开关控制，且禁止内嵌凭据
    expect(
      policy.validateRegistryUrl("https://npm.example.test/repo/npm").problem ??
        ""
    ).toContain("白名单");
    expect(
      policy.validateRegistryUrl("https://npm.example.test/repo/npm", {
        allowPrivateRegistry: true
      })
    ).toEqual({
      registry: "https://npm.example.test/repo/npm/",
      problem: null
    });
    expect(
      policy.validateRegistryUrl("https://user:pass@npm.example.test/", {
        allowPrivateRegistry: true
      }).problem ?? ""
    ).toContain("不能包含用户名");
    expect(policy.PRIVATE_REGISTRY_URL_ENV).toBe("XADMIN_NPM_REGISTRY_URL");
    expect(policy.PRIVATE_REGISTRY_TOKEN_ENV).toBe("XADMIN_NPM_PUBLISH_TOKEN");
  });

  it("provenance 策略：npmjs 必开且禁止关闭；自建 registry 可显式关闭并标注原因", () => {
    const npmjsTarget = {
      protocol: "https:",
      hostname: "registry.npmjs.org"
    };
    const privateTarget = { protocol: "https:", hostname: "npm.example.test" };
    expect(policy.resolveRegistryKind(npmjsTarget)).toBe("npmjs");
    expect(policy.resolveRegistryKind({ hostname: "127.0.0.1" })).toBe(
      "loopback"
    );
    expect(policy.resolveRegistryKind(privateTarget)).toBe("private");

    const npmjsOk = policy.resolveProvenancePolicy({
      target: npmjsTarget,
      provenance: true
    });
    expect(npmjsOk).toMatchObject({
      enabled: true,
      required: true,
      problem: null
    });
    const npmjsRequired = policy.resolveProvenancePolicy({
      target: npmjsTarget,
      provenance: false
    });
    expect(npmjsRequired.enabled).toBe(false);
    expect(npmjsRequired.required).toBe(true);
    expect(npmjsRequired.problem ?? "").toContain("--provenance");
    const npmjsNo = policy.resolveProvenancePolicy({
      target: npmjsTarget,
      noProvenance: true
    });
    expect(npmjsNo.problem ?? "").toContain("不允许关闭");

    const privateOff = policy.resolveProvenancePolicy({
      target: privateTarget,
      noProvenance: true
    });
    expect(privateOff).toEqual({
      enabled: false,
      required: false,
      reason: "explicitly-disabled-self-hosted",
      problem: null
    });
    const privateOn = policy.resolveProvenancePolicy({
      target: privateTarget,
      provenance: true
    });
    expect(privateOn.enabled).toBe(true);
    expect(privateOn.problem).toBeNull();
    const conflict = policy.resolveProvenancePolicy({
      target: privateTarget,
      provenance: true,
      noProvenance: true
    });
    expect(conflict.problem ?? "").toContain("不能同时使用");
  });

  it("凭据解析与鉴权：自建 registry 使用 XADMIN_NPM_PUBLISH_TOKEN，不强制 OTP / OIDC", () => {
    expect(
      policy.resolveRegistryToken(
        {
          NPM_TOKEN: "npm-token",
          XADMIN_NPM_PUBLISH_TOKEN: "private-token"
        },
        { registryKind: "private" }
      )
    ).toBe("private-token");
    // 自建源不回退 NPM_TOKEN，避免公网令牌被发往自建主机
    expect(
      policy.resolveRegistryToken(
        { NPM_TOKEN: "npm-token" },
        { registryKind: "private" }
      )
    ).toBe("");
    expect(
      policy.resolveRegistryToken(
        { NODE_AUTH_TOKEN: "node-token" },
        { registryKind: "private" }
      )
    ).toBe("node-token");
    expect(
      policy.resolveRegistryToken(
        { XADMIN_NPM_PUBLISH_TOKEN: "private-token" },
        { registryKind: "npmjs" }
      )
    ).toBe("private-token");
    expect(policy.validatePublishAuth({ registryKind: "private" })).toBeNull();
    expect(policy.validatePublishAuth({ registryKind: "loopback" })).toBeNull();
  });

  it("发布 tag 必须使用包专属前缀并与版本一致；通用 normalize 不放行发布", () => {
    expect(policy.normalizeReleaseTag("v1.0.0")).toBe("1.0.0");
    expect(policy.normalizeReleaseTag("npm-sdk-v1.0.0")).toBe("npm-sdk-v1.0.0");
    expect(
      policy.validateReleaseTag("npm-sdk-v1.0.0", "1.0.0", "@xadmin-io/sdk")
    ).toBeNull();
    expect(
      policy.validateReleaseTag("npm-cli-v1.0.0", "1.0.0", "@xadmin-io/cli")
    ).toBeNull();

    for (const loose of ["v1.0.0", "1.0.0"]) {
      const sdk =
        policy.validateReleaseTag(loose, "1.0.0", "@xadmin-io/sdk") ?? "";
      expect(sdk).toContain("缺少包专属前缀 npm-sdk-v");
      expect(sdk).toContain("npm-sdk-v1.0.0");
      const cli =
        policy.validateReleaseTag(loose, "1.0.0", "@xadmin-io/cli") ?? "";
      expect(cli).toContain("缺少包专属前缀 npm-cli-v");
      expect(cli).toContain("npm-cli-v1.0.0");
    }
    const wrongPackage =
      policy.validateReleaseTag("npm-cli-v1.0.0", "1.0.0", "@xadmin-io/sdk") ??
      "";
    expect(wrongPackage).toContain("其他包的前缀 npm-cli-v");
    expect(wrongPackage).toContain("npm-sdk-v1.0.0");
    expect(
      policy.validateReleaseTag("npm-sdk-v1.0.0", "1.0.0", "@xadmin-io/cli") ??
        ""
    ).toContain("其他包的前缀 npm-sdk-v");
    expect(
      policy.validateReleaseTag("npm-sdk-v1.0.1", "1.0.0", "@xadmin-io/sdk") ??
        ""
    ).toContain("不一致");
    expect(
      policy.validateReleaseTag("dev", "1.0.0", "@xadmin-io/sdk") ?? ""
    ).toContain("缺少包专属前缀");
    const empty =
      policy.validateReleaseTag("", "1.0.0", "@xadmin-io/sdk") ?? "";
    expect(empty).toContain("缺少发布 tag");
    expect(empty).toContain("npm-sdk-v1.0.0");
    expect(
      policy.validateReleaseTag(
        "npm-sdk-v1.0.0",
        "1.0.0",
        "@xadmin-io/other"
      ) ?? ""
    ).toContain("未登记专属前缀");
    expect(
      policy.validateReleaseTag("npm-sdk-v1.0.0", "", "@xadmin-io/sdk") ?? ""
    ).toContain("缺少 package.json version");
  });

  it("仅 tag ref 可发布；分支 / PR 的 ref_type 一律拒绝", () => {
    expect(policy.validatePublishRefType("tag")).toBeNull();
    for (const refType of ["branch", "pull_request", "", undefined]) {
      const problem = policy.validatePublishRefType(refType) ?? "";
      expect(problem).toContain("仅允许从 git tag 触发发布");
      expect(problem).toContain("github.ref_type");
    }
  });

  it("git tag --points-at HEAD 必须包含包专属发布 tag", () => {
    expect(policy.parseTagsPointingAtHead("v1.0.0\nv1.0.0-rc.1\n\n")).toEqual([
      "v1.0.0",
      "v1.0.0-rc.1"
    ]);
    expect(policy.parseTagsPointingAtHead("  \n")).toEqual([]);
    expect(policy.parseTagsPointingAtHead(undefined)).toEqual([]);
    expect(
      policy.validateTagPointsAtHead(
        ["npm-sdk-v1.0.0"],
        "1.0.0",
        "@xadmin-io/sdk"
      )
    ).toBeNull();
    expect(
      policy.validateTagPointsAtHead(
        ["npm-cli-v1.0.0", "npm-sdk-v1.0.0"],
        "1.0.0",
        "@xadmin-io/sdk"
      )
    ).toBeNull();
    for (const loose of ["v1.0.0", "1.0.0", "npm-cli-v1.0.0"]) {
      const rejected =
        policy.validateTagPointsAtHead([loose], "1.0.0", "@xadmin-io/sdk") ??
        "";
      expect(rejected).toContain("HEAD 上没有包专属 npm 发布 tag");
      expect(rejected).toContain("npm-sdk-v1.0.0");
    }
    const missing =
      policy.validateTagPointsAtHead(
        ["npm-sdk-v1.0.0"],
        "1.0.1",
        "@xadmin-io/sdk"
      ) ?? "";
    expect(missing).toContain("HEAD 上没有包专属 npm 发布 tag");
    expect(missing).toContain("version=1.0.1");
    const empty =
      policy.validateTagPointsAtHead([], "1.0.0", "@xadmin-io/sdk") ?? "";
    expect(empty).toContain("<空>");
    expect(
      policy.validateTagPointsAtHead(
        ["npm-sdk-v1.0.0"],
        "",
        "@xadmin-io/sdk"
      ) ?? ""
    ).toContain("缺少 package.json version");
    expect(
      policy.validateTagPointsAtHead(
        ["npm-sdk-v1.0.0"],
        "1.0.0",
        "@xadmin-io/other"
      ) ?? ""
    ).toContain("未登记专属前缀");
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
  const prefixByWorkflow: Record<string, string> = {
    "publish-sdk.yml": "npm-sdk-v",
    "publish-cli.yml": "npm-cli-v"
  };

  it("两个 workflow 声明 id-token: write、--provenance，并由触发 tag 推导 --release-tag，不开放自由输入", () => {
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
      // npm 发布 tag 必须带本包专属前缀，与平台 release tag vX.Y.Z 区分。
      expect(text).toContain(`--tag-prefix ${prefixByWorkflow[workflow.name]}`);
      expect(text).toContain("npm 发布 tag");
    }
  });

  it("两个 workflow 仅允许 tag ref 发布，并校验专属前缀、HEAD 上的 tag 与包版本一致", () => {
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
      expect(text).toContain(`--tag-prefix ${prefixByWorkflow[workflow.name]}`);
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

  it("两个 workflow 不暴露 registry 自由输入：默认 npm 公共仓，自建源只来自仓库 secrets", () => {
    for (const workflow of workflows) {
      const text = readFileSync(workflow.path, "utf-8");
      // 不提供可自由填写的 registry 输入（避免凭据被发往任意外部主机）。
      expect(text).not.toMatch(/^[ \t]*registry:[ \t]*$/m);
      expect(text).not.toContain("inputs.registry");
      expect(text).toContain('--registry "https://registry.npmjs.org/"');
      // 自建 registry URL / 发布 token 只从 repository secrets 读取。
      expect(text).toContain(
        "XADMIN_NPM_REGISTRY_URL: ${{ secrets.XADMIN_NPM_REGISTRY_URL }}"
      );
      expect(text).toContain(
        "XADMIN_NPM_PUBLISH_TOKEN: ${{ secrets.XADMIN_NPM_PUBLISH_TOKEN }}"
      );
      expect(text).toContain("--allow-private-registry");
      expect(text).toContain("--no-provenance");
      expect(text).toContain('--registry "$XADMIN_NPM_REGISTRY_URL"');
      // 默认 npm 公共仓分支仍带 --provenance，不默认关闭公网 provenance。
      expect(text).toMatch(
        /--registry "https:\/\/registry\.npmjs\.org\/" \\\n\s+--release-tag "\$RELEASE_TAG" \\\n\s+--provenance/
      );
    }
  });

  it("两个 workflow 在真实发布分支包含发布后核验步骤（干净 cache npm view）", () => {
    const manifestByWorkflow: Record<string, string> = {
      "publish-sdk.yml": "packages/xadmin-sdk/package.json",
      "publish-cli.yml": "packages/xadmin-cli/package.json"
    };
    for (const workflow of workflows) {
      const text = readFileSync(workflow.path, "utf-8");
      expect(text).toContain("name: Verify published package");
      expect(text).toContain("scripts/verify-published-package.mjs");
      expect(text).toContain(`--manifest ${manifestByWorkflow[workflow.name]}`);
      expect(text).toContain("npm view");
      expect(text).toContain("--allow-private-registry");
      // 发布后核验只跑在真实发布分支（!dry_run 且 tag ref）。
      const verifySection = text.slice(
        text.indexOf("name: Verify published package")
      );
      expect(verifySection).toMatch(
        /if: \$\{\{ !inputs\.dry_run && github\.ref_type == 'tag' \}\}/
      );
      expect(verifySection).toContain("verify-published-package.mjs");
    }
  });

  it("verify-release-tag 聚合前缀匹配 / ref 类型 / 专属 tag 名 / HEAD tag 校验", () => {
    const dir = makeTempDir("xadmin-release-tag-");
    const manifestPath = path.join(dir, "package.json");
    writeFileSync(
      manifestPath,
      JSON.stringify({ name: "@xadmin-io/sdk", version: "1.2.3" })
    );

    const ok = releaseTagModule.verifyReleaseTag({
      manifestPath,
      tagPrefix: "npm-sdk-v",
      refType: "tag",
      refName: "npm-sdk-v1.2.3",
      tagsAtHead: ["npm-sdk-v1.2.3"]
    });
    expect(ok).toMatchObject({
      ok: true,
      package: "@xadmin-io/sdk",
      version: "1.2.3",
      tagPrefix: "npm-sdk-v",
      expectedTag: "npm-sdk-v1.2.3",
      problems: []
    });
    expect(ok.tags).toEqual(["npm-sdk-v1.2.3"]);

    const noPrefix = releaseTagModule.verifyReleaseTag({
      manifestPath,
      refType: "tag",
      refName: "npm-sdk-v1.2.3",
      tagsAtHead: ["npm-sdk-v1.2.3"]
    });
    expect(noPrefix.ok).toBe(false);
    expect(noPrefix.problems.join("\n")).toContain("缺少 npm 发布 tag 前缀");
    expect(noPrefix.problems.join("\n")).toContain("--tag-prefix npm-sdk-v");

    const wrongPrefix = releaseTagModule.verifyReleaseTag({
      manifestPath,
      tagPrefix: "npm-cli-v",
      refType: "tag",
      refName: "npm-sdk-v1.2.3",
      tagsAtHead: ["npm-sdk-v1.2.3"]
    });
    expect(wrongPrefix.ok).toBe(false);
    expect(wrongPrefix.problems.join("\n")).toContain("前缀与包名不匹配");
    expect(wrongPrefix.problems.join("\n")).toContain("npm-sdk-v");

    const branch = releaseTagModule.verifyReleaseTag({
      manifestPath,
      tagPrefix: "npm-sdk-v",
      refType: "branch",
      refName: "npm-sdk-v1.2.3",
      tagsAtHead: ["npm-sdk-v1.2.3"]
    });
    expect(branch.ok).toBe(false);
    expect(branch.problems.join("\n")).toContain("仅允许从 git tag 触发发布");

    const wrongName = releaseTagModule.verifyReleaseTag({
      manifestPath,
      tagPrefix: "npm-sdk-v",
      refType: "tag",
      refName: "npm-sdk-v1.2.4",
      tagsAtHead: ["npm-sdk-v1.2.4"]
    });
    expect(wrongName.ok).toBe(false);
    expect(wrongName.problems.join("\n")).toContain("不一致");

    const looseTag = releaseTagModule.verifyReleaseTag({
      manifestPath,
      tagPrefix: "npm-sdk-v",
      refType: "tag",
      refName: "v1.2.3",
      tagsAtHead: ["v1.2.3"]
    });
    expect(looseTag.ok).toBe(false);
    const looseProblems = looseTag.problems.join("\n");
    expect(looseProblems).toContain("缺少包专属前缀 npm-sdk-v");
    expect(looseProblems).toContain("HEAD 上没有包专属 npm 发布 tag");

    const notAtHead = releaseTagModule.verifyReleaseTag({
      manifestPath,
      tagPrefix: "npm-sdk-v",
      refType: "tag",
      refName: "npm-sdk-v1.2.3",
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
        tagPrefix: "npm-sdk-v",
        refType: "tag",
        refName: "npm-sdk-v1.2.3",
        tagsAtHead: ["npm-sdk-v1.2.3"]
      })
    ).toThrow("缺少 version");
  });

  it("verify-release-tag CLI 与函数真实读取 git tag --points-at HEAD（临时 git 仓库）", () => {
    const dir = makeTempDir("xadmin-release-tag-git-");
    const manifestPath = path.join(dir, "package.json");
    writeFileSync(
      manifestPath,
      JSON.stringify({ name: "@xadmin-io/sdk", version: "5.0.0" })
    );
    const git = (args: string[]) =>
      execFileSync("git", args, { cwd: dir, stdio: "ignore" });
    git(["init", "-q"]);
    git(["config", "user.email", "release@example.com"]);
    git(["config", "user.name", "release-bot"]);
    git(["add", "."]);
    git(["-c", "commit.gpgsign=false", "commit", "-qm", "release"]);
    git(["tag", "npm-sdk-v5.0.0"]);

    const ok = releaseTagModule.verifyReleaseTag({
      manifestPath,
      tagPrefix: "npm-sdk-v",
      refType: "tag",
      refName: "npm-sdk-v5.0.0",
      cwd: dir
    });
    expect(ok.ok).toBe(true);
    expect(ok.expectedTag).toBe("npm-sdk-v5.0.0");
    expect(ok.tags).toContain("npm-sdk-v5.0.0");

    const runVerifyCli = (args: string[]) =>
      spawnSync(process.execPath, [RELEASE_TAG_SCRIPT, ...args], {
        cwd: dir,
        encoding: "utf-8"
      });
    const cliOk = runVerifyCli([
      "--manifest",
      manifestPath,
      "--tag-prefix",
      "npm-sdk-v",
      "--ref-type",
      "tag",
      "--ref-name",
      "npm-sdk-v5.0.0"
    ]);
    expect(cliOk.status, cliOk.stderr).toBe(0);
    expect(cliOk.stdout).toContain("[release-tag] ok");
    expect(cliOk.stdout).toContain("npm-sdk-v5.0.0");

    const cliWrongPrefix = runVerifyCli([
      "--manifest",
      manifestPath,
      "--tag-prefix",
      "npm-cli-v",
      "--ref-type",
      "tag",
      "--ref-name",
      "npm-sdk-v5.0.0"
    ]);
    expect(cliWrongPrefix.status).not.toBe(0);
    expect(cliWrongPrefix.stderr).toContain("前缀与包名不匹配");

    const cliNoPrefix = runVerifyCli([
      "--manifest",
      manifestPath,
      "--ref-type",
      "tag",
      "--ref-name",
      "npm-sdk-v5.0.0"
    ]);
    expect(cliNoPrefix.status).not.toBe(0);
    expect(cliNoPrefix.stderr).toContain("缺少 npm 发布 tag 前缀");

    const cliLoose = runVerifyCli([
      "--manifest",
      manifestPath,
      "--tag-prefix",
      "npm-sdk-v",
      "--ref-type",
      "tag",
      "--ref-name",
      "v5.0.0"
    ]);
    expect(cliLoose.status).not.toBe(0);
    expect(cliLoose.stderr).toContain("缺少包专属前缀 npm-sdk-v");

    git(["tag", "-d", "npm-sdk-v5.0.0"]);
    const missing = releaseTagModule.verifyReleaseTag({
      manifestPath,
      tagPrefix: "npm-sdk-v",
      refType: "tag",
      refName: "npm-sdk-v5.0.0",
      cwd: dir
    });
    expect(missing.ok).toBe(false);
    expect(missing.problems.join("\n")).toContain("HEAD 上没有");

    const cliMissing = runVerifyCli([
      "--manifest",
      manifestPath,
      "--tag-prefix",
      "npm-sdk-v",
      "--ref-type",
      "tag",
      "--ref-name",
      "npm-sdk-v5.0.0"
    ]);
    expect(cliMissing.status).not.toBe(0);
    expect(cliMissing.stderr).toContain("HEAD 上没有包专属 npm 发布 tag");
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
    expect(missing.problems.join("\n")).toContain("npm-sdk-v1.0.0");
    expect(missingCalls).toEqual([]);

    const mismatchCalls: CommandCall[] = [];
    const mismatch = sdkModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        releaseTag: "npm-sdk-v1.0.1",
        otp: "123456"
      },
      deps(mismatchCalls, { NPM_TOKEN: "t" })
    );
    expect(mismatch.ok).toBe(false);
    expect(mismatch.problems.join("\n")).toContain("不一致");
    expect(mismatchCalls).toEqual([]);
  });

  it("--publish 对裸 vX.Y.Z / X.Y.Z / 其他包前缀一律拒绝且不调用上传", () => {
    const dir = createSdkFixture();
    for (const looseTag of ["v1.0.0", "1.0.0", "npm-cli-v1.0.0"]) {
      const runCalls: CommandCall[] = [];
      let verifyCalls = 0;
      const summary = sdkModule.publishSdk(
        {
          packageDir: dir,
          skipBuild: true,
          publish: true,
          releaseTag: looseTag,
          otp: "123456"
        },
        {
          ...deps(runCalls, { NPM_TOKEN: "t" }),
          verifySdkPackage: () => {
            verifyCalls += 1;
            return SDK_VERIFY_OK;
          }
        }
      );
      expect(summary.ok, looseTag).toBe(false);
      const problems = summary.problems.join("\n");
      expect(problems).toContain("npm-sdk-v1.0.0");
      expect(problems).toMatch(/专属前缀|其他包的前缀/);
      expect(runCalls).toEqual([]);
      expect(verifyCalls).toBe(0);
    }
  });

  it("--publish 既无 --otp 也无 --provenance 时拒绝发布", () => {
    const dir = createSdkFixture();
    const runCalls: CommandCall[] = [];
    const summary = sdkModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        releaseTag: "npm-sdk-v1.0.0"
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
        releaseTag: "npm-sdk-v1.0.0",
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
        releaseTag: "npm-sdk-v1.0.0",
        provenance: true
      },
      deps(runCalls, { NPM_TOKEN: "t", ...OIDC_ENV })
    );
    expect(ok.ok, ok.problems.join("\n")).toBe(true);
    expect(runCalls).toHaveLength(1);
    expect(runCalls[0]!.args).toContain("--provenance");
    expect(runCalls[0]!.args).not.toContain("--otp");
  });

  it("--otp 传入 npm publish（本机回环桩）；dist-tag 不在白名单内时提前失败", () => {
    const dir = createSdkFixture();
    const runCalls: CommandCall[] = [];
    const ok = sdkModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        registry: "http://127.0.0.1:4321/npm/",
        releaseTag: "npm-sdk-v1.0.0",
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
        registry: "http://127.0.0.1:4321/npm/",
        releaseTag: "npm-sdk-v1.0.0",
        otp: "654321",
        tag: "canary"
      },
      deps(blockedCalls, { NPM_TOKEN: "t" })
    );
    expect(blocked.ok).toBe(false);
    expect(blocked.problems.join("\n")).toContain("白名单");
    expect(blockedCalls).toEqual([]);
  });

  it("npmjs 发布必须启用 --provenance，显式 --no-provenance 被拒绝", () => {
    const dir = createSdkFixture();
    const runCalls: CommandCall[] = [];
    const missing = sdkModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        releaseTag: "npm-sdk-v1.0.0",
        otp: "654321"
      },
      deps(runCalls, { NPM_TOKEN: "t" })
    );
    expect(missing.ok).toBe(false);
    expect(missing.problems.join("\n")).toContain("--provenance");
    expect(runCalls).toEqual([]);

    const noProvenanceCalls: CommandCall[] = [];
    const disabled = sdkModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        releaseTag: "npm-sdk-v1.0.0",
        provenance: true,
        noProvenance: true
      },
      deps(noProvenanceCalls, { NPM_TOKEN: "t", ...OIDC_ENV })
    );
    expect(disabled.ok).toBe(false);
    expect(noProvenanceCalls).toEqual([]);
  });

  it("自建 registry：需 --allow-private-registry + https，token 鉴权，显式关闭 provenance 并在摘要标注", () => {
    const dir = createSdkFixture();
    const privateToken = "private_registry_secret_token";
    // 未显式开启开关：即便 https 自建主机也拒绝
    const blocked = sdkModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        registry: "https://npm.example.test/",
        noProvenance: true,
        releaseTag: "npm-sdk-v1.0.0"
      },
      deps([], { XADMIN_NPM_PUBLISH_TOKEN: privateToken })
    );
    expect(blocked.ok).toBe(false);
    expect(blocked.problems.join("\n")).toContain("白名单");

    // 自建源明文 http 即便开启开关也拒绝
    const insecure = sdkModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        registry: "http://npm.example.test/",
        allowPrivateRegistry: true,
        noProvenance: true,
        releaseTag: "npm-sdk-v1.0.0"
      },
      deps([], { XADMIN_NPM_PUBLISH_TOKEN: privateToken })
    );
    expect(insecure.ok).toBe(false);
    expect(insecure.problems.join("\n")).toContain("仅允许 https");

    const runCalls: CommandCall[] = [];
    const ok = sdkModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        registry: "https://npm.example.test/repo/npm",
        allowPrivateRegistry: true,
        noProvenance: true,
        releaseTag: "npm-sdk-v1.0.0"
      },
      deps(runCalls, { XADMIN_NPM_PUBLISH_TOKEN: privateToken })
    );
    expect(ok.ok, ok.problems.join("\n")).toBe(true);
    expect(ok.registry).toBe("https://npm.example.test/repo/npm/");
    expect(ok.provenance).toEqual({
      enabled: false,
      required: false,
      reason: "explicitly-disabled-self-hosted"
    });
    expect(runCalls).toHaveLength(1);
    expect(runCalls[0]!.args).not.toContain("--provenance");
    expect(runCalls[0]!.args).toContain("--registry");
    expect(runCalls[0]!.args).toContain("https://npm.example.test/repo/npm/");
    expect(JSON.stringify(ok)).not.toContain(privateToken);
  });

  it("参数解析识别 --allow-private-registry 与 --no-provenance 并校验冲突", () => {
    const parsed = sdkModule.parsePublishArgs([
      "--publish",
      "--registry",
      "https://npm.example.test/",
      "--allow-private-registry",
      "--no-provenance",
      "--release-tag",
      "npm-sdk-v1.0.0"
    ]);
    expect(parsed.registry).toBe("https://npm.example.test/");
    expect(parsed.allowPrivateRegistry).toBe(true);
    expect(parsed.noProvenance).toBe(true);
    expect(parsed.provenance).toBe(false);
    expect(() =>
      sdkModule.parsePublishArgs([
        "--publish",
        "--provenance",
        "--no-provenance"
      ])
    ).toThrow("不能同时使用");
    expect(() =>
      sdkModule.parsePublishArgs([
        "--publish",
        "--registry",
        "https://npm.example.test/"
      ])
    ).toThrow("白名单");
  });

  it("dry-run 不强制 release tag，但显式传入错误 / 宽松 tag 时仍报错", () => {
    const dir = createSdkFixture();
    const runCalls: CommandCall[] = [];
    const noTag = sdkModule.publishSdk(
      { packageDir: dir, skipBuild: true },
      deps(runCalls, {})
    );
    // dryRun 默认 true；skipBuild + 校验 mock 通过即可
    expect(noTag.ok, noTag.problems.join("\n")).toBe(true);

    const wrongTag = sdkModule.publishSdk(
      { packageDir: dir, skipBuild: true, releaseTag: "npm-sdk-v9.9.9" },
      deps([], {})
    );
    expect(wrongTag.ok).toBe(false);
    expect(wrongTag.problems.join("\n")).toContain("不一致");

    const looseTag = sdkModule.publishSdk(
      { packageDir: dir, skipBuild: true, releaseTag: "v1.0.0" },
      deps([], {})
    );
    expect(looseTag.ok).toBe(false);
    expect(looseTag.problems.join("\n")).toContain("缺少包专属前缀 npm-sdk-v");
  });

  it("registry 主机不在白名单时拒绝发布：参数解析与直接调用两处都拦，且不调用 npm", () => {
    const dir = createSdkFixture();
    for (const [registry, expected] of [
      ["https://registry.example.test/", "白名单"],
      ["https://npm.pkg.github.com/", "白名单"],
      ["http://registry.npmjs.org/", "仅允许 https"]
    ] as const) {
      expect(() =>
        sdkModule.parsePublishArgs([
          "--publish",
          "--registry",
          registry,
          "--release-tag",
          "npm-sdk-v1.0.0",
          "--otp",
          "123456"
        ])
      ).toThrow(expected);

      const runCalls: CommandCall[] = [];
      let verifyCalls = 0;
      const summary = sdkModule.publishSdk(
        {
          packageDir: dir,
          skipBuild: true,
          publish: true,
          registry,
          releaseTag: "npm-sdk-v1.0.0",
          otp: "123456"
        },
        {
          ...deps(runCalls, { NPM_TOKEN: "t" }),
          verifySdkPackage: () => {
            verifyCalls += 1;
            return SDK_VERIFY_OK;
          }
        }
      );
      expect(summary.ok, registry).toBe(false);
      expect(summary.problems.join("\n"), registry).toContain(expected);
      expect(runCalls).toEqual([]);
      expect(verifyCalls).toBe(0);
    }

    // 回环桩 registry 仍可用于本地离线测试
    const loopbackCalls: CommandCall[] = [];
    const loopback = sdkModule.publishSdk(
      {
        packageDir: dir,
        skipBuild: true,
        publish: true,
        registry: "http://127.0.0.1:4321/npm",
        releaseTag: "npm-sdk-v1.0.0",
        otp: "123456"
      },
      deps(loopbackCalls, { NPM_TOKEN: "t" })
    );
    expect(loopback.ok, loopback.problems.join("\n")).toBe(true);
    expect(loopback.registry).toBe("http://127.0.0.1:4321/npm/");
    expect(loopbackCalls).toHaveLength(1);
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
      "npm-cli-v1.0.1",
      "--otp",
      "123456",
      "--provenance"
    ]);
    expect(parsed.releaseTag).toBe("npm-cli-v1.0.1");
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
    expect(missingTag.problems.join("\n")).toContain(CLI_RELEASE_TAG);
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

  it("--publish 对裸 vX.Y.Z / X.Y.Z / 其他包前缀一律拒绝且不调用上传", () => {
    const version = CLI_RELEASE_TAG.slice("npm-cli-v".length);
    for (const looseTag of [`v${version}`, version, `npm-sdk-v${version}`]) {
      const runCalls: CommandCall[] = [];
      let verifyCalls = 0;
      const summary = cliModule.publishCli(
        {
          publish: true,
          releaseTag: looseTag,
          otp: "123456"
        },
        {
          ...cliDeps(runCalls, { NPM_TOKEN: "t" }),
          verifyCliPackage: () => {
            verifyCalls += 1;
            return CLI_VERIFY_OK;
          }
        }
      );
      expect(summary.ok, looseTag).toBe(false);
      const problems = summary.problems.join("\n");
      expect(problems).toContain(CLI_RELEASE_TAG);
      expect(problems).toMatch(/专属前缀|其他包的前缀/);
      expect(runCalls).toEqual([]);
      expect(verifyCalls).toBe(0);
    }
  });

  it("--publish 在 tag 一致且带 OTP（本机回环桩）时把 --otp 传给 npm", () => {
    const runCalls: CommandCall[] = [];
    const summary = cliModule.publishCli(
      {
        publish: true,
        registry: "http://127.0.0.1:4321/npm/",
        releaseTag: CLI_RELEASE_TAG,
        otp: "123456"
      },
      cliDeps(runCalls, { NPM_TOKEN: "t" })
    );
    expect(summary.ok, summary.problems.join("\n")).toBe(true);
    expect(runCalls).toHaveLength(1);
    expect(runCalls[0]!.args.slice(-2)).toEqual(["--otp", "123456"]);
  });

  it("自建 registry 发布使用 XADMIN_NPM_PUBLISH_TOKEN 且显式关闭 provenance", () => {
    const runCalls: CommandCall[] = [];
    const token = "private_cli_secret_token";
    const summary = cliModule.publishCli(
      {
        publish: true,
        registry: "https://npm.example.test/",
        allowPrivateRegistry: true,
        noProvenance: true,
        releaseTag: CLI_RELEASE_TAG
      },
      cliDeps(runCalls, { XADMIN_NPM_PUBLISH_TOKEN: token })
    );
    expect(summary.ok, summary.problems.join("\n")).toBe(true);
    expect(summary.provenance).toEqual({
      enabled: false,
      required: false,
      reason: "explicitly-disabled-self-hosted"
    });
    expect(runCalls).toHaveLength(1);
    expect(runCalls[0]!.args).not.toContain("--provenance");
    expect(JSON.stringify(summary)).not.toContain(token);
  });

  it("npmjs 发布缺少 --provenance 时拒绝（与 SDK 一致）", () => {
    const runCalls: CommandCall[] = [];
    const summary = cliModule.publishCli(
      { publish: true, releaseTag: CLI_RELEASE_TAG, otp: "123456" },
      cliDeps(runCalls, { NPM_TOKEN: "t" })
    );
    expect(summary.ok).toBe(false);
    expect(summary.problems.join("\n")).toContain("--provenance");
    expect(runCalls).toEqual([]);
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

  it("registry 主机不在白名单时拒绝发布且不调用 npm（与 SDK 一致）", () => {
    for (const [registry, expected] of [
      ["https://registry.example.test/", "白名单"],
      ["https://npm.pkg.github.com/", "白名单"],
      ["http://registry.npmjs.org/", "仅允许 https"]
    ] as const) {
      expect(() =>
        cliModule.parsePublishArgs([
          "--publish",
          "--registry",
          registry,
          "--release-tag",
          CLI_RELEASE_TAG,
          "--otp",
          "123456"
        ])
      ).toThrow(expected);

      const runCalls: CommandCall[] = [];
      let verifyCalls = 0;
      const summary = cliModule.publishCli(
        {
          publish: true,
          registry,
          releaseTag: CLI_RELEASE_TAG,
          otp: "123456"
        },
        {
          ...cliDeps(runCalls, { NPM_TOKEN: "t" }),
          verifyCliPackage: () => {
            verifyCalls += 1;
            return CLI_VERIFY_OK;
          }
        }
      );
      expect(summary.ok, registry).toBe(false);
      expect(summary.problems.join("\n"), registry).toContain(expected);
      expect(runCalls).toEqual([]);
      expect(verifyCalls).toBe(0);
    }
  });
});
