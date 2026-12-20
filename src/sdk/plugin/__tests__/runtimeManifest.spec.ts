import { describe, expect, it } from "vitest";
import {
  DEFAULT_RUNTIME_EXTENSION_BASE_URL,
  RUNTIME_EXTENSION_ERROR_CODES,
  RuntimeExtensionError,
  findUnhashedRuntimeExtensionAssets,
  isSafeRuntimeExtensionPath,
  normalizeRuntimeExtensionBaseUrl,
  parseRuntimeExtensionManifest,
  resolveRuntimeExtensionAssetUrl,
  withRuntimeExtensionContentHash
} from "../runtimeManifest";

const DIGEST = "a".repeat(64);

function rawManifest(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    id: "acme-crm",
    name: "Acme CRM",
    version: "1.0.0",
    host: "^5.1",
    sdk: "^1",
    entry: "entry.js",
    styles: ["style.css"],
    locales: { "zh-CN": "locales/zh-CN.json", en: "locales/en.json" },
    files: { "entry.js": DIGEST },
    ...overrides
  };
}

function catchError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("期望抛出 RuntimeExtensionError，但未抛出");
}

function expectRuntimeError(
  fn: () => unknown,
  code: string,
  pattern?: RegExp
): void {
  const error = catchError(fn);
  expect(error).toBeInstanceOf(RuntimeExtensionError);
  const runtimeError = error as RuntimeExtensionError;
  expect(runtimeError.code).toBe(code);
  if (pattern) expect(runtimeError.message).toMatch(pattern);
}

describe("parseRuntimeExtensionManifest", () => {
  it("合法清单返回深度冻结副本（含可选字段）", () => {
    const input = rawManifest();
    const manifest = parseRuntimeExtensionManifest(input);
    expect(manifest).toEqual(input);
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.entry).toBe("entry.js");
    expect(Object.isFrozen(manifest)).toBe(true);
    expect(Object.isFrozen(manifest.styles)).toBe(true);
    expect(Object.isFrozen(manifest.locales)).toBe(true);
    expect(Object.isFrozen(manifest.files)).toBe(true);
    // 原始入参后续变更不影响冻结副本
    input.id = "changed";
    input.styles.push("late.css");
    expect(manifest.id).toBe("acme-crm");
    expect(manifest.styles).toEqual(["style.css"]);
  });

  it("最小清单（仅必填字段）合法且省略可选字段", () => {
    const manifest = parseRuntimeExtensionManifest({
      schemaVersion: 1,
      id: "minimal",
      name: "Minimal",
      version: "0.1.0-beta.1",
      entry: "dist/entry.js"
    });
    expect(manifest.host).toBeUndefined();
    expect(manifest.styles).toBeUndefined();
    expect(manifest.locales).toBeUndefined();
    expect(manifest.files).toBeUndefined();
    expect(Object.isFrozen(manifest)).toBe(true);
  });

  it("files 的 sha256 大小写接受并规范化为小写", () => {
    const manifest = parseRuntimeExtensionManifest(
      rawManifest({ files: { "entry.js": "A".repeat(64) } })
    );
    expect(manifest.files?.["entry.js"]).toBe("a".repeat(64));
  });

  it("合法 signature 保留并深度冻结（可选对象）", () => {
    const inputSignature = {
      algorithm: "ed25519",
      keyId: "acme-demo",
      value: `${"A".repeat(86)}==`
    };
    const manifest = parseRuntimeExtensionManifest(
      rawManifest({ signature: inputSignature })
    );
    expect(manifest.signature).toEqual(inputSignature);
    expect(manifest.signature?.algorithm).toBe("ed25519");
    expect(manifest.signature?.keyId).toBe("acme-demo");
    expect(Object.isFrozen(manifest.signature)).toBe(true);
    inputSignature.keyId = "changed";
    expect(manifest.signature?.keyId).toBe("acme-demo");
    // 未声明 signature 时字段省略
    expect(
      parseRuntimeExtensionManifest(rawManifest()).signature
    ).toBeUndefined();
  });

  it.each([
    ["非对象（null）", null],
    ["非对象（数组）", []],
    ["非对象（字符串）", "ed25519"],
    ["未知字段", { algorithm: "ed25519", keyId: "k", value: "Zm9v", extra: 1 }],
    ["缺 algorithm", { keyId: "k", value: "Zm9v" }],
    ["algorithm 非 ed25519", { algorithm: "rsa", keyId: "k", value: "Zm9v" }],
    ["缺 keyId", { algorithm: "ed25519", value: "Zm9v" }],
    ["keyId 空串", { algorithm: "ed25519", keyId: "", value: "Zm9v" }],
    ["keyId 空白", { algorithm: "ed25519", keyId: "   ", value: "Zm9v" }],
    ["keyId 非字符串", { algorithm: "ed25519", keyId: 1, value: "Zm9v" }],
    ["缺 value", { algorithm: "ed25519", keyId: "k" }],
    ["value 空串", { algorithm: "ed25519", keyId: "k", value: "" }],
    ["value 非法字符", { algorithm: "ed25519", keyId: "k", value: "!!!!" }],
    ["value 长度非 4 倍数", { algorithm: "ed25519", keyId: "k", value: "abc" }],
    ["value 填充非法", { algorithm: "ed25519", keyId: "k", value: "ab=c" }],
    ["value 非字符串", { algorithm: "ed25519", keyId: "k", value: 1 }]
  ])("signature 非法 %s（001）", (_label, signature) => {
    expectRuntimeError(
      () => parseRuntimeExtensionManifest(rawManifest({ signature })),
      RUNTIME_EXTENSION_ERROR_CODES.invalidManifest
    );
  });

  it.each([
    ["非对象", null],
    ["数组", []],
    ["字符串", "x"]
  ])("清单 %s 拒绝（001）", (_label, raw) => {
    expectRuntimeError(
      () => parseRuntimeExtensionManifest(raw),
      RUNTIME_EXTENSION_ERROR_CODES.invalidManifest
    );
  });

  it("拒绝未知字段（001）", () => {
    expectRuntimeError(
      () => parseRuntimeExtensionManifest(rawManifest({ extra: true })),
      RUNTIME_EXTENSION_ERROR_CODES.invalidManifest,
      /未知字段 extra/
    );
  });

  it.each([
    ["schemaVersion=2", { schemaVersion: 2 }],
    ["schemaVersion 字符串", { schemaVersion: "1" }],
    ["id 缺失", { id: undefined }],
    ["id 大写", { id: "Acme" }],
    ["id 数字开头", { id: "1acme" }],
    ["id 含空格", { id: "acme crm" }],
    ["name 空串", { name: "" }],
    ["name 空白", { name: "   " }],
    ["name 非字符串", { name: 1 }],
    ["version 缺段", { version: "1.0" }],
    ["version 带 v", { version: "v1.0.0" }],
    ["version 非字符串", { version: 1 }],
    ["host 非字符串", { host: 1 }],
    ["sdk 非字符串", { sdk: [] }],
    ["entry 缺失", { entry: undefined }],
    ["entry 空串", { entry: "" }],
    ["entry 非字符串", { entry: 1 }],
    ["styles 非数组", { styles: "style.css" }],
    ["styles 项非字符串", { styles: [1] }],
    ["locales 非对象", { locales: [] }],
    ["locales 值为空", { locales: { en: "" } }],
    ["files 非对象", { files: [] }],
    ["files 摘要非 64 位", { files: { "entry.js": "abc" } }],
    ["files 摘要非 hex", { files: { "entry.js": "z".repeat(64) } }]
  ])("字段非法 %s（001）", (_label, patch) => {
    expectRuntimeError(
      () => parseRuntimeExtensionManifest(rawManifest(patch)),
      RUNTIME_EXTENSION_ERROR_CODES.invalidManifest
    );
  });

  it.each([
    ["绝对路径", "entry", "/entry.js"],
    ["父目录穿越", "entry", "../entry.js"],
    ["中间穿越", "entry", "dist/../../entry.js"],
    ["URL scheme", "entry", "https://evil.example/entry.js"],
    ["协议相对", "entry", "//evil.example/entry.js"],
    ["反斜杠", "entry", "dist\\entry.js"],
    ["空路径段", "entry", "dist//entry.js"],
    ["当前目录段", "entry", "./entry.js"],
    ["查询串", "entry", "entry.js?v=1"],
    ["片段", "entry", "entry.js#hash"]
  ])("路径越界 %s（002）", (_label, field, value) => {
    expectRuntimeError(
      () => parseRuntimeExtensionManifest(rawManifest({ [field]: value })),
      RUNTIME_EXTENSION_ERROR_CODES.invalidPath,
      /路径/
    );
  });

  it("styles / locales / files 路径同样校验越界（002）", () => {
    expectRuntimeError(
      () =>
        parseRuntimeExtensionManifest(rawManifest({ styles: ["../x.css"] })),
      RUNTIME_EXTENSION_ERROR_CODES.invalidPath
    );
    expectRuntimeError(
      () =>
        parseRuntimeExtensionManifest(
          rawManifest({ locales: { zh: "/abs.json" } })
        ),
      RUNTIME_EXTENSION_ERROR_CODES.invalidPath
    );
    expectRuntimeError(
      () =>
        parseRuntimeExtensionManifest(
          rawManifest({ files: { "../entry.js": DIGEST } })
        ),
      RUNTIME_EXTENSION_ERROR_CODES.invalidPath
    );
  });

  it("isSafeRuntimeExtensionPath 覆盖常见安全相对路径", () => {
    expect(isSafeRuntimeExtensionPath("dist/entry.js")).toBe(true);
    expect(isSafeRuntimeExtensionPath("./entry.js")).toBe(false);
    expect(isSafeRuntimeExtensionPath("")).toBe(false);
    expect(isSafeRuntimeExtensionPath(" entry.js")).toBe(false);
    expect(isSafeRuntimeExtensionPath(undefined)).toBe(false);
  });
});

describe("findUnhashedRuntimeExtensionAssets", () => {
  it("files 覆盖 entry / styles / locales 时返回空数组", () => {
    const manifest = parseRuntimeExtensionManifest(
      rawManifest({
        files: {
          "entry.js": DIGEST,
          "style.css": DIGEST,
          "locales/zh-CN.json": DIGEST,
          "locales/en.json": DIGEST
        }
      })
    );
    expect(findUnhashedRuntimeExtensionAssets(manifest)).toEqual([]);
  });

  it("缺 files 时列出全部会被加载的资产", () => {
    const manifest = parseRuntimeExtensionManifest(
      rawManifest({ files: undefined })
    );
    expect(findUnhashedRuntimeExtensionAssets(manifest)).toEqual([
      "entry.js",
      "style.css",
      "locales/zh-CN.json",
      "locales/en.json"
    ]);
  });

  it("只返回未覆盖的资产，忽略多余哈希", () => {
    const manifest = parseRuntimeExtensionManifest(
      rawManifest({
        files: { "entry.js": DIGEST, "extra/file.txt": DIGEST }
      })
    );
    expect(findUnhashedRuntimeExtensionAssets(manifest)).toEqual([
      "style.css",
      "locales/zh-CN.json",
      "locales/en.json"
    ]);
  });
});

describe("runtime 扩展资源 URL 解析", () => {
  it("默认前缀拼装并规范化 baseUrl 尾部斜杠", () => {
    expect(normalizeRuntimeExtensionBaseUrl()).toBe(
      DEFAULT_RUNTIME_EXTENSION_BASE_URL
    );
    expect(normalizeRuntimeExtensionBaseUrl("/api/xadmin/extensions/")).toBe(
      "/api/xadmin/extensions"
    );
    expect(
      resolveRuntimeExtensionAssetUrl(
        DEFAULT_RUNTIME_EXTENSION_BASE_URL,
        "acme-crm",
        "1.0.0",
        "entry.js"
      )
    ).toBe("/api/xadmin/extensions/acme-crm/1.0.0/entry.js");
    expect(
      resolveRuntimeExtensionAssetUrl(
        "/api/xadmin/extensions/",
        "acme-crm",
        "1.0.0",
        "dist/entry.js"
      )
    ).toBe("/api/xadmin/extensions/acme-crm/1.0.0/dist/entry.js");
  });

  it("支持绝对 http(s) baseUrl；根路径 baseUrl 正常拼装", () => {
    expect(
      resolveRuntimeExtensionAssetUrl(
        "https://cdn.example.com/ext/",
        "acme-crm",
        "1.0.0",
        "entry.js"
      )
    ).toBe("https://cdn.example.com/ext/acme-crm/1.0.0/entry.js");
    expect(
      resolveRuntimeExtensionAssetUrl("/", "acme-crm", "1.0.0", "entry.js")
    ).toBe("/acme-crm/1.0.0/entry.js");
  });

  it.each([
    ["父目录", "../evil.js"],
    ["子目录中穿越", "dist/../../evil.js"],
    ["绝对路径", "/evil.js"],
    ["跨域绝对 URL", "https://evil.example/entry.js"],
    ["协议相对", "//evil.example/entry.js"],
    ["scheme", "data:text/javascript,alert(1)"],
    ["百分号编码穿越", "%2e%2e/%2e%2e/evil.js"]
  ])("资源路径 %s 被拦截（002）", (_label, relativePath) => {
    expectRuntimeError(
      () =>
        resolveRuntimeExtensionAssetUrl(
          DEFAULT_RUNTIME_EXTENSION_BASE_URL,
          "acme-crm",
          "1.0.0",
          relativePath
        ),
      RUNTIME_EXTENSION_ERROR_CODES.invalidPath
    );
  });

  it("非法 id / version / baseUrl 被拦截（002）", () => {
    expectRuntimeError(
      () =>
        resolveRuntimeExtensionAssetUrl(
          DEFAULT_RUNTIME_EXTENSION_BASE_URL,
          "Bad Id",
          "1.0.0",
          "entry.js"
        ),
      RUNTIME_EXTENSION_ERROR_CODES.invalidPath
    );
    expectRuntimeError(
      () =>
        resolveRuntimeExtensionAssetUrl(
          DEFAULT_RUNTIME_EXTENSION_BASE_URL,
          "acme-crm",
          "1.0",
          "entry.js"
        ),
      RUNTIME_EXTENSION_ERROR_CODES.invalidPath
    );
    for (const badBase of [
      "",
      "//evil.example/ext",
      "https://cdn.example.com/ext?x=1",
      "https://cdn.example.com/ext#hash",
      "javascript:alert(1)",
      "/api/../ext",
      "https://cdn.example.com/../ext"
    ]) {
      expectRuntimeError(
        () => normalizeRuntimeExtensionBaseUrl(badBase),
        RUNTIME_EXTENSION_ERROR_CODES.invalidPath
      );
    }
  });
});

describe("withRuntimeExtensionContentHash", () => {
  const ENTRY = "/api/xadmin/extensions/acme-crm/1.0.0/entry.js";
  const digest = "0123456789abcdefFEDCBA9876543210".repeat(2);

  it("清单提供文件哈希时追加 ?v=<sha256 前 16 位>（小写）", () => {
    expect(withRuntimeExtensionContentHash(ENTRY, digest)).toBe(
      `${ENTRY}?v=0123456789abcdef`
    );
  });

  it("内容哈希不同则 URL 不同；哈希不变则 URL 不变", () => {
    const first = withRuntimeExtensionContentHash(ENTRY, digest);
    const same = withRuntimeExtensionContentHash(ENTRY, digest);
    const changed = withRuntimeExtensionContentHash(
      ENTRY,
      `f${digest.slice(1)}`
    );
    expect(same).toBe(first);
    expect(changed).not.toBe(first);
    expect(changed).toBe(`${ENTRY}?v=f123456789abcdef`);
  });

  it("未提供哈希或哈希形态非法时不追加查询串（URL 保持原样）", () => {
    for (const missing of [
      undefined,
      "",
      "   ",
      "not-a-sha256",
      "g".repeat(64)
    ]) {
      expect(withRuntimeExtensionContentHash(ENTRY, missing)).toBe(ENTRY);
    }
  });
});
