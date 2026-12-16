import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

/**
 * 递归拍平语言包为 "a.b.c" 形式的叶子 key 集合。
 *
 * 数组与标量都视为叶子（数组元素不拆分为下标 key），与 vue-i18n 的取值路径一致。
 */
function flattenKeys(
  value: unknown,
  prefix = "",
  result: string[] = []
): string[] {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    Object.entries(value as Record<string, unknown>).forEach(([key, child]) => {
      const next = prefix ? `${prefix}.${key}` : key;
      if (child && typeof child === "object" && !Array.isArray(child)) {
        flattenKeys(child, next, result);
      } else {
        result.push(next);
      }
    });
  }
  return result;
}

/** 直接读原始 YAML 文本解析：绕开 Vite i18n 插件对 locales 的编译（编译产物非原始结构） */
function loadLocaleKeys(relativePath: string): string[] {
  const filePath = new URL(relativePath, import.meta.url);
  return flattenKeys(parse(readFileSync(filePath, "utf-8")));
}

describe("i18n 语言包 key 一致性", () => {
  const enKeys = loadLocaleKeys("../../locales/en.yaml");
  const zhKeys = loadLocaleKeys("../../locales/zh-CN.yaml");

  it("zh-CN 未缺失 en 的 key", () => {
    const missing = enKeys.filter(key => !zhKeys.includes(key)).sort();
    expect(missing).toEqual([]);
  });

  it("en 未缺失 zh-CN 的 key", () => {
    const missing = zhKeys.filter(key => !enKeys.includes(key)).sort();
    expect(missing).toEqual([]);
  });

  it("每个模块与扩展语言包的 zh-CN / en key 对称", () => {
    const srcRoot = join(process.cwd(), "src");
    const scopes = [
      ["modules", join(srcRoot, "modules")],
      ["extensions", join(srcRoot, "extensions")]
    ] as const;
    const violations: string[] = [];
    for (const [scope, dir] of scopes) {
      if (!existsSync(dir)) continue;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
        const localeDir = join(dir, entry.name, "locales");
        const zhFile = join(localeDir, "zh-CN.yaml");
        const enFile = join(localeDir, "en.yaml");
        if (!existsSync(zhFile) && !existsSync(enFile)) continue;
        if (!existsSync(zhFile) || !existsSync(enFile)) {
          violations.push(
            `${scope}/${entry.name}: zh-CN.yaml 与 en.yaml 必须成对存在`
          );
          continue;
        }
        const zh = flattenKeys(parse(readFileSync(zhFile, "utf-8")));
        const en = flattenKeys(parse(readFileSync(enFile, "utf-8")));
        const onlyZh = zh.filter(key => !en.includes(key));
        const onlyEn = en.filter(key => !zh.includes(key));
        if (onlyZh.length > 0 || onlyEn.length > 0) {
          violations.push(
            `${scope}/${entry.name}: 仅 zh [${onlyZh.join(", ")}] / 仅 en [${onlyEn.join(", ")}]`
          );
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
