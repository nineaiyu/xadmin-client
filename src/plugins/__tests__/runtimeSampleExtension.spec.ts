import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "@/sdk/plugin/runtimeChecksum";
import { parseRuntimeExtensionManifest } from "@/sdk/plugin/runtimeManifest";
import { RUNTIME_SHARED_SPECIFIERS } from "@/sdk/plugin/runtimeShared";

const SAMPLE_DIR = resolve(
  process.cwd(),
  "..",
  "xadmin-server",
  "extensions",
  "acme-demo",
  "1.0.0"
);
const MANIFEST_PATH = join(SAMPLE_DIR, "xadmin.extension.json");
const hasSample = existsSync(MANIFEST_PATH);

describe.skipIf(!hasSample)("示例 runtime 扩展 acme-demo（跨仓守卫）", () => {
  it("清单通过解析且 files 校验和与文件内容一致", () => {
    const raw: unknown = JSON.parse(readFileSync(MANIFEST_PATH, "utf-8"));
    const manifest = parseRuntimeExtensionManifest(raw);
    expect(manifest.id).toBe("acme-demo");
    expect(manifest.version).toBe("1.0.0");
    expect(manifest.entry).toBe("entry.js");
    expect(manifest.styles).toEqual(["style.css"]);
    expect(manifest.locales).toEqual({
      "zh-CN": "locales/zh-CN.json",
      en: "locales/en.json"
    });
    expect(manifest.signature?.algorithm).toBe("ed25519");
    expect(manifest.signature?.keyId).toBe("acme-demo");
    expect(manifest.signature?.value).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    const files = manifest.files ?? {};
    for (const rel of [
      "entry.js",
      "style.css",
      "locales/zh-CN.json",
      "locales/en.json"
    ]) {
      expect(Object.hasOwn(files, rel)).toBe(true);
    }
    for (const [rel, expected] of Object.entries(files)) {
      const filePath = join(SAMPLE_DIR, rel);
      expect(existsSync(filePath)).toBe(true);
      expect(sha256Hex(readFileSync(filePath))).toBe(expected);
    }
  });

  it("签名 keyId 对应的可信公钥 PEM 随示例提供", () => {
    const trustedKeyPath = join(
      SAMPLE_DIR,
      "..",
      "..",
      "trusted_keys",
      "acme-demo.pub"
    );
    expect(existsSync(trustedKeyPath)).toBe(true);
    const pem = readFileSync(trustedKeyPath, "utf-8");
    expect(pem).toContain("-----BEGIN PUBLIC KEY-----");
    expect(pem).toContain("-----END PUBLIC KEY-----");
  });

  it("入口为纯 ESM、仅经共享运行时裸说明符导入且默认导出与清单一致", () => {
    const entry = readFileSync(join(SAMPLE_DIR, "entry.js"), "utf-8");
    const specifiers = [
      ...entry.matchAll(
        /(?:^|\n)[ \t]*(?:import|export)\s+(?:[^"'`]*?\s+from\s+)?["']([^"']+)["']/g
      )
    ].map(match => match[1]);
    expect(entry).not.toContain("require(");
    expect(entry).toContain("export default");
    expect(entry).toContain('id: "acme-demo"');
    expect(entry).toContain('version: "1.0.0"');
    expect(entry).toContain("shellSlots");
    expect(specifiers.length).toBeGreaterThan(0);
    for (const specifier of specifiers) {
      expect(RUNTIME_SHARED_SPECIFIERS).toContain(specifier);
    }
  });

  it("locales 顶层命名空间为 acmeDemo 且 zh/en 对称", () => {
    const zh: unknown = JSON.parse(
      readFileSync(join(SAMPLE_DIR, "locales/zh-CN.json"), "utf-8")
    );
    const en: unknown = JSON.parse(
      readFileSync(join(SAMPLE_DIR, "locales/en.json"), "utf-8")
    );
    expect(zh).toMatchObject({
      acmeDemo: {
        title: expect.any(String),
        subtitle: expect.any(String)
      }
    });
    expect(en).toMatchObject({
      acmeDemo: {
        title: expect.any(String),
        subtitle: expect.any(String)
      }
    });
  });
});
