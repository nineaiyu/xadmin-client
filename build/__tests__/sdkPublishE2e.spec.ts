import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  ".."
);
const PACKAGE_DIR = path.join(CLIENT_ROOT, "packages/xadmin-sdk");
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

interface RegistryRequest {
  method: string;
  url: string;
  authHeader: string;
  bodySize: number;
  body: string;
}

interface StubNpmRecord {
  args: string[];
  cwd: string;
  userconfig: string;
  npmrcExists: boolean;
  npmrcMode: number;
  npmrcHasRegistry: boolean;
  registryLine: string;
  authTokenHash: string;
}

const tempDirs: string[] = [];

function makeTempDir(prefix: string) {
  // 解析符号链接（macOS 的 /var -> /private/var），保证脚本入口判断与真实路径一致
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  tempDirs.push(dir);
  return dir;
}

function sha256(text: string) {
  return createHash("sha256").update(text).digest("hex");
}

/** 在临时目录复刻 client 布局（scripts + packages/xadmin-sdk），隔离真实构建产物与仓库状态 */
function createIsolatedClient() {
  const root = makeTempDir("xadmin-sdk-cli-");
  const scriptsDir = path.join(root, "scripts");
  const packageDir = path.join(root, "packages/xadmin-sdk");
  mkdirSync(scriptsDir, { recursive: true });
  mkdirSync(packageDir, { recursive: true });
  for (const name of ["publish-sdk.mjs", "verify-sdk-package.mjs"]) {
    copyFileSync(
      path.join(CLIENT_ROOT, "scripts", name),
      path.join(scriptsDir, name)
    );
  }
  const libDir = path.join(scriptsDir, "lib");
  mkdirSync(libDir, { recursive: true });
  copyFileSync(
    path.join(CLIENT_ROOT, "scripts/lib/publish-policy.mjs"),
    path.join(libDir, "publish-policy.mjs")
  );
  copyFileSync(
    path.join(PACKAGE_DIR, "package.json"),
    path.join(packageDir, "package.json")
  );
  // 夹具固定 version 为 1.0.0：桩 npm 输出与 release tag 字面量都按 1.0.0 书写，
  // 真实清单版本由 sdkPackage.spec 守护，发版 bump 不牵连离线 E2E。
  const manifestPath = path.join(packageDir, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as {
    version: string;
  };
  manifest.version = "1.0.0";
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf-8");
  writeFileSync(
    path.join(packageDir, "README.md"),
    "# @xadmin-io/sdk\n",
    "utf-8"
  );
  const files: Record<string, string> = {
    "dist/index.js": "export {};\n",
    "dist/index.d.ts": "export {};\n",
    "dist-bundle/index.js": "export {};\n",
    "dist-bundle/index.d.ts": "export {};\n",
    "dist-bundle/style.css": ".demo { color: red; }\n",
    "dist-bundle/THIRD_PARTY_NOTICES.md": "# Third-party notices\n"
  };
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(packageDir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, "utf-8");
  }
  return { root, packageDir };
}

function makeEnv(
  home: string,
  tmpBase: string,
  extra: Record<string, string> = {}
) {
  return {
    PATH: process.env.PATH ?? "",
    HOME: home,
    TMPDIR: tmpBase,
    NPM_CONFIG_UPDATE_NOTIFIER: "false",
    ...extra
  };
}

/** 异步执行 CLI（不用 spawnSync：桩 registry 跑在测试进程内，阻塞事件循环会死锁） */
function runCli(
  clientRoot: string,
  args: string[],
  env: Record<string, string>
) {
  const script = path.join(clientRoot, "scripts/publish-sdk.mjs");
  return new Promise<{
    status: number;
    stdout: string;
    stderr: string;
    summary: PublishSummary | null;
  }>(resolve => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd: clientRoot,
      env,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 60_000);
    child.stdout?.setEncoding("utf-8");
    child.stderr?.setEncoding("utf-8");
    child.stdout?.on("data", chunk => {
      stdout += String(chunk);
    });
    child.stderr?.on("data", chunk => {
      stderr += String(chunk);
    });
    child.on("error", error => {
      clearTimeout(timer);
      resolve({
        status: -1,
        stdout,
        stderr: `${stderr}${error.message}`,
        summary: null
      });
    });
    child.on("close", code => {
      clearTimeout(timer);
      let summary: PublishSummary | null = null;
      try {
        summary = JSON.parse(stdout.trim()) as PublishSummary;
      } catch {
        summary = null;
      }
      resolve({ status: code ?? -1, stdout, stderr, summary });
    });
  });
}

async function startStubRegistry(putStatus = 200) {
  const requests: RegistryRequest[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    let bodySize = 0;
    req.on("data", (chunk: Buffer) => {
      bodySize += chunk.length;
      if (chunks.length < 16) chunks.push(chunk);
    });
    req.on("end", () => {
      const method = req.method ?? "";
      requests.push({
        method,
        url: req.url ?? "",
        authHeader: String(req.headers.authorization ?? ""),
        bodySize,
        body: Buffer.concat(chunks).toString("utf-8")
      });
      if (method === "PUT") {
        res.writeHead(putStatus, { "content-type": "application/json" });
        res.end(
          JSON.stringify(
            putStatus === 200 ? { ok: true } : { error: "Unauthorized" }
          )
        );
        return;
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "not found" }));
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    requests,
    close: () =>
      new Promise<void>(resolve => {
        server.close(() => resolve());
      })
  };
}

const STUB_NPM_SOURCE = `import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, statSync } from "node:fs";

const args = process.argv.slice(2);
if (args[0] === "pack") {
  const files = ${JSON.stringify(REQUIRED_FILES)}.map(filePath => ({
    path: filePath,
    size: 16
  }));
  process.stdout.write(
    JSON.stringify([
      { name: "@xadmin-io/sdk", version: "1.0.0", size: 112, files }
    ])
  );
  process.exit(0);
}
if (args[0] === "publish") {
  const userconfig = process.env.NPM_CONFIG_USERCONFIG ?? "";
  const exists = userconfig ? existsSync(userconfig) : false;
  const content = exists ? readFileSync(userconfig, "utf-8") : "";
  const match = /:_authToken=(\\S+)/.exec(content);
  const token = match ? match[1] : "";
  const registryMatch = /^registry=(.*)$/m.exec(content);
  const record = {
    args,
    cwd: process.cwd(),
    userconfig,
    npmrcExists: exists,
    npmrcMode: exists ? statSync(userconfig).mode & 0o777 : -1,
    npmrcHasRegistry: registryMatch !== null,
    registryLine: registryMatch ? registryMatch[1] : "",
    authTokenHash: token ? createHash("sha256").update(token).digest("hex") : ""
  };
  const logPath = process.env.STUB_NPM_LOG ?? "";
  if (logPath) appendFileSync(logPath, JSON.stringify(record) + "\\n", "utf-8");
  if (process.env.STUB_NPM_FAIL === "1") {
    process.stderr.write("npm ERR! 401 Unauthorized token=" + token + "\\n");
    process.exit(1);
  }
  process.stdout.write("+ @xadmin-io/sdk@1.0.0\\n");
  process.exit(0);
}
process.stderr.write("stub npm: unsupported args " + args.join(" ") + "\\n");
process.exit(2);
`;

/** 写入可执行的桩 npm（置于 PATH 前部），用于确定性覆盖成功 / 失败 / 凭据优先级路径 */
function createStubNpm() {
  const binDir = makeTempDir("xadmin-sdk-stub-bin-");
  const stubScript = path.join(binDir, "stub-npm.mjs");
  writeFileSync(stubScript, STUB_NPM_SOURCE, "utf-8");
  const wrapper = path.join(binDir, "npm");
  writeFileSync(
    wrapper,
    `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(stubScript)} "$@"\n`,
    "utf-8"
  );
  chmodSync(wrapper, 0o755);
  const logPath = path.join(binDir, "publish-calls.jsonl");
  return { binDir, logPath };
}

function readStubRecords(logPath: string): StubNpmRecord[] {
  if (!existsSync(logPath)) return [];
  return readFileSync(logPath, "utf-8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map(line => JSON.parse(line) as StubNpmRecord);
}

function withStubPath(binDir: string) {
  return `${binDir}${path.delimiter}${process.env.PATH ?? ""}`;
}

function tempPublishDirs(tmpBase: string) {
  return readdirSync(tmpBase).filter(name =>
    name.startsWith("xadmin-sdk-publish-")
  );
}

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("@xadmin-io/sdk 发布脚本端到端（离线桩 registry + 真实 npm）", () => {
  it("--publish 向本地桩 registry 发布：认证头带 token、stdout 单个 JSON、临时 npmrc 清理", async () => {
    const client = createIsolatedClient();
    const home = makeTempDir("xadmin-sdk-home-");
    const tmpBase = makeTempDir("xadmin-sdk-tmp-");
    const registry = await startStubRegistry();
    const token = "npm_e2e_stub_token_alpha";
    try {
      const result = await runCli(
        client.root,
        [
          "--publish",
          "--skip-build",
          "--registry",
          registry.url,
          "--tag",
          "next",
          "--access",
          "public",
          "--release-tag",
          "npm-sdk-v1.0.0",
          "--otp",
          "123456",
          "--json"
        ],
        makeEnv(home, tmpBase, { NPM_TOKEN: token })
      );
      expect(result.status, JSON.stringify(result.summary)).toBe(0);
      const summary = result.summary;
      expect(summary).toBeTruthy();
      expect(summary?.ok).toBe(true);
      expect(summary?.action).toBe("publish");
      expect(summary?.dryRun).toBe(false);
      expect(summary?.package).toBe("@xadmin-io/sdk");
      expect(summary?.version).toBe("1.0.0");
      expect(summary?.registry).toBe(registry.url);
      expect(summary?.tag).toBe("next");
      expect(summary?.problems).toEqual([]);
      for (const required of REQUIRED_FILES) {
        expect(summary?.files).toContain(required);
      }
      const trimmed = result.stdout.trim();
      expect(trimmed.startsWith("{")).toBe(true);
      expect(trimmed.endsWith("}")).toBe(true);
      expect(trimmed.includes(token)).toBe(false);

      const put = registry.requests.find(req => req.method === "PUT");
      expect(put).toBeTruthy();
      expect(decodeURIComponent(put?.url ?? "")).toBe("/@xadmin-io/sdk");
      expect((put?.bodySize ?? 0) > 0).toBe(true);
      expect(put?.body.includes("_attachments")).toBe(true);
      // 只断言包含关系，失败信息不打印 token 明文
      expect(put?.authHeader.startsWith("Bearer ")).toBe(true);
      expect(put?.authHeader.includes(token)).toBe(true);
      expect(put?.authHeader.endsWith(token)).toBe(true);

      expect(tempPublishDirs(tmpBase)).toEqual([]);
      expect(existsSync(path.join(home, ".npmrc"))).toBe(false);
    } finally {
      await registry.close();
    }
  }, 60_000);

  it("--publish 遇 registry 拒绝（401）时退出码非 0、摘要脱敏且清理临时 npmrc", async () => {
    const client = createIsolatedClient();
    const home = makeTempDir("xadmin-sdk-home-");
    const tmpBase = makeTempDir("xadmin-sdk-tmp-");
    const registry = await startStubRegistry(401);
    const token = "npm_e2e_stub_token_rejected";
    try {
      const result = await runCli(
        client.root,
        [
          "--publish",
          "--skip-build",
          "--registry",
          registry.url,
          "--release-tag",
          "npm-sdk-v1.0.0",
          "--otp",
          "123456",
          "--json"
        ],
        makeEnv(home, tmpBase, { NPM_TOKEN: token })
      );
      expect(result.status).toBe(1);
      expect(result.summary?.ok).toBe(false);
      expect(result.summary?.action).toBe("publish");
      const problems = (result.summary?.problems ?? []).join("\n");
      expect(problems).toContain("npm publish 失败");
      expect(problems.includes(token)).toBe(false);
      expect(result.stdout.includes(token)).toBe(false);
      expect(result.stderr.includes(token)).toBe(false);
      expect(registry.requests.some(req => req.method === "PUT")).toBe(true);
      expect(tempPublishDirs(tmpBase)).toEqual([]);
    } finally {
      await registry.close();
    }
  }, 60_000);
});

describe("@xadmin-io/sdk 发布脚本端到端（桩 npm 子进程）", () => {
  it("--publish 走完参数解析 → 凭据优先级 → 0600 临时 npmrc → spawn npm → 清理", async () => {
    const client = createIsolatedClient();
    const home = makeTempDir("xadmin-sdk-home-");
    const tmpBase = makeTempDir("xadmin-sdk-tmp-");
    const stub = createStubNpm();
    const npmToken = "npm_primary_token_one";
    const nodeToken = "node_auth_token_two";
    const result = await runCli(
      client.root,
      [
        "--publish",
        "--skip-build",
        "--registry",
        "http://127.0.0.1:4321/npm",
        "--tag",
        "next",
        "--access",
        "public",
        "--release-tag",
        "npm-sdk-v1.0.0",
        "--otp",
        "123456",
        "--json"
      ],
      makeEnv(home, tmpBase, {
        PATH: withStubPath(stub.binDir),
        NPM_TOKEN: npmToken,
        NODE_AUTH_TOKEN: nodeToken,
        STUB_NPM_LOG: stub.logPath
      })
    );
    expect(result.status, JSON.stringify(result.summary)).toBe(0);
    expect(result.summary?.ok).toBe(true);
    expect(result.summary?.action).toBe("publish");
    expect(result.summary?.dryRun).toBe(false);
    // 尾部无斜杠的 registry 被规范化为带斜杠
    expect(result.summary?.registry).toBe("http://127.0.0.1:4321/npm/");
    expect(result.summary?.tag).toBe("next");
    expect(result.summary?.problems).toEqual([]);
    expect(result.stdout.includes(npmToken)).toBe(false);
    expect(result.stdout.includes(nodeToken)).toBe(false);

    const records = readStubRecords(stub.logPath);
    expect(records).toHaveLength(1);
    const record = records[0]!;
    expect(record.args).toEqual([
      "publish",
      "--ignore-scripts",
      "--registry",
      "http://127.0.0.1:4321/npm/",
      "--tag",
      "next",
      "--access",
      "public",
      "--otp",
      "123456"
    ]);
    expect(record.cwd).toBe(client.packageDir);
    expect(record.npmrcExists).toBe(true);
    expect(record.npmrcHasRegistry).toBe(true);
    expect(record.registryLine).toBe("http://127.0.0.1:4321/npm/");
    expect(record.npmrcMode).toBe(0o600);
    // NPM_TOKEN 优先于 NODE_AUTH_TOKEN（只比对哈希，不落明文）
    expect(record.authTokenHash).toBe(sha256(npmToken));
    expect(record.authTokenHash).not.toBe(sha256(nodeToken));
    expect(existsSync(record.userconfig)).toBe(false);
    expect(tempPublishDirs(tmpBase)).toEqual([]);
  });

  it("--publish 失败时脱敏 npm stderr 中的 token 并清理临时 npmrc", async () => {
    const client = createIsolatedClient();
    const home = makeTempDir("xadmin-sdk-home-");
    const tmpBase = makeTempDir("xadmin-sdk-tmp-");
    const stub = createStubNpm();
    const token = "node_only_secret_token_three";
    const result = await runCli(
      client.root,
      [
        "--publish",
        "--skip-build",
        "--registry",
        "http://127.0.0.1:4321/npm/",
        "--release-tag",
        "npm-sdk-v1.0.0",
        "--otp",
        "123456",
        "--json"
      ],
      makeEnv(home, tmpBase, {
        PATH: withStubPath(stub.binDir),
        NODE_AUTH_TOKEN: token,
        STUB_NPM_LOG: stub.logPath,
        STUB_NPM_FAIL: "1"
      })
    );
    expect(result.status).toBe(1);
    expect(result.summary?.ok).toBe(false);
    expect(result.summary?.action).toBe("publish");
    const problems = (result.summary?.problems ?? []).join("\n");
    expect(problems).toContain("npm publish 失败");
    expect(problems).toContain("***");
    expect(problems.includes(token)).toBe(false);
    expect(result.stdout.includes(token)).toBe(false);
    expect(result.stderr.includes(token)).toBe(false);
    const records = readStubRecords(stub.logPath);
    expect(records).toHaveLength(1);
    const record = records[0]!;
    expect(record.authTokenHash).toBe(sha256(token));
    expect(record.npmrcMode).toBe(0o600);
    expect(existsSync(record.userconfig)).toBe(false);
    expect(tempPublishDirs(tmpBase)).toEqual([]);
  });

  it("--publish 缺少凭据时不调用 npm publish 且给出指引", async () => {
    const client = createIsolatedClient();
    const home = makeTempDir("xadmin-sdk-home-");
    const tmpBase = makeTempDir("xadmin-sdk-tmp-");
    const stub = createStubNpm();
    const result = await runCli(
      client.root,
      [
        "--publish",
        "--skip-build",
        "--registry",
        "http://127.0.0.1:4321/npm/",
        "--release-tag",
        "npm-sdk-v1.0.0",
        "--otp",
        "123456",
        "--json"
      ],
      makeEnv(home, tmpBase, {
        PATH: withStubPath(stub.binDir),
        STUB_NPM_LOG: stub.logPath
      })
    );
    expect(result.status).toBe(1);
    expect(result.summary?.ok).toBe(false);
    const problems = (result.summary?.problems ?? []).join("\n");
    expect(problems).toContain("NPM_TOKEN");
    expect(problems).toContain("NODE_AUTH_TOKEN");
    expect(readStubRecords(stub.logPath)).toEqual([]);
    expect(tempPublishDirs(tmpBase)).toEqual([]);
  });

  it("--dry-run 规范化尾部无斜杠的 registry 且不触发 publish", async () => {
    const client = createIsolatedClient();
    const home = makeTempDir("xadmin-sdk-home-");
    const tmpBase = makeTempDir("xadmin-sdk-tmp-");
    const stub = createStubNpm();
    const result = await runCli(
      client.root,
      [
        "--dry-run",
        "--skip-build",
        "--registry",
        "http://127.0.0.1:4321",
        "--json"
      ],
      makeEnv(home, tmpBase, {
        PATH: withStubPath(stub.binDir),
        STUB_NPM_LOG: stub.logPath
      })
    );
    expect(result.status, JSON.stringify(result.summary)).toBe(0);
    expect(result.summary?.ok).toBe(true);
    expect(result.summary?.dryRun).toBe(true);
    expect(result.summary?.registry).toBe("http://127.0.0.1:4321/");
    expect(result.summary?.problems).toEqual([]);
    expect(readStubRecords(stub.logPath)).toEqual([]);
  });

  it("--publish 对宽松平台 tag / 裸版本 / 他包前缀拒绝且不向 registry 上传", async () => {
    const client = createIsolatedClient();
    const home = makeTempDir("xadmin-sdk-home-");
    const tmpBase = makeTempDir("xadmin-sdk-tmp-");
    const registry = await startStubRegistry();
    const token = "npm_e2e_stub_token_loose_tag";
    try {
      for (const releaseTag of ["v1.0.0", "1.0.0", "npm-cli-v1.0.0"]) {
        const result = await runCli(
          client.root,
          [
            "--publish",
            "--skip-build",
            "--registry",
            registry.url,
            "--release-tag",
            releaseTag,
            "--otp",
            "123456",
            "--json"
          ],
          makeEnv(home, tmpBase, { NPM_TOKEN: token })
        );
        expect(result.status, releaseTag).toBe(1);
        expect(result.summary?.ok, releaseTag).toBe(false);
        const problems = (result.summary?.problems ?? []).join("\n");
        expect(problems).toContain("npm-sdk-v1.0.0");
        expect(problems).toMatch(/专属前缀|其他包的前缀/);
      }
      expect(registry.requests.some(req => req.method === "PUT")).toBe(false);
      expect(tempPublishDirs(tmpBase)).toEqual([]);
    } finally {
      await registry.close();
    }
  }, 60_000);
});

describe("@xadmin-io/sdk 发布脚本异常 registry 输入", () => {
  it("缺少协议 / 不支持的协议 / 空值 / 非白名单主机均给出清晰问题且不崩溃", async () => {
    const client = createIsolatedClient();
    const home = makeTempDir("xadmin-sdk-home-");
    const tmpBase = makeTempDir("xadmin-sdk-tmp-");
    const env = makeEnv(home, tmpBase, { NPM_TOKEN: "unused_token" });
    const cases: Array<{ args: string[]; expected: string }> = [
      {
        args: [
          "--publish",
          "--skip-build",
          "--registry",
          "registry.example.test",
          "--json"
        ],
        expected: "无效的 registry 地址"
      },
      {
        args: [
          "--publish",
          "--skip-build",
          "--registry",
          "ftp://registry.example.test/",
          "--json"
        ],
        expected: "仅支持 http:// 或 https://"
      },
      {
        args: ["--publish", "--skip-build", "--registry=", "--json"],
        expected: "registry 不能为空"
      },
      {
        // 协议合法但主机不在白名单：令牌不得写进指向任意外部主机的临时 npmrc
        args: [
          "--publish",
          "--skip-build",
          "--registry",
          "https://registry.example.test/",
          "--json"
        ],
        expected: "白名单"
      }
    ];
    for (const item of cases) {
      const result = await runCli(client.root, item.args, env);
      expect(result.status).toBe(2);
      expect(result.summary?.ok).toBe(false);
      expect((result.summary?.problems ?? []).join("\n")).toContain(
        item.expected
      );
    }
  });
});
