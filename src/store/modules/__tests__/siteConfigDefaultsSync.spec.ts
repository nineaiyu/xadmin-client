import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PREFERENCE_FIELDS } from "../siteConfigFields";

/**
 * 偏好缺省值三处一致：注册表（代码单一来源）、`public/platform-config.json`
 * （构建期默认值）、服务端 `WEB_SITE_CONFIG` 种子（存量库初始值）。
 *
 * Title 是站点级覆盖值（platform-config / 种子写实际站点名），允许与注册表不同。
 * 单仓检出（无 `../xadmin-server`）时跳过种子一段，其余断言仍生效。
 */

const ROOT = resolve(__dirname, "../../../..");
const SERVER_ROOT = resolve(ROOT, "../xadmin-server");

const platformConfig = JSON.parse(
  readFileSync(join(ROOT, "public/platform-config.json"), "utf-8")
) as Record<string, unknown>;

function seedSiteConfig(): Record<string, unknown> | null {
  if (!existsSync(SERVER_ROOT)) return null;
  const path = join(SERVER_ROOT, "settings/seeds/systemconfig.json");
  if (!existsSync(path)) return null;
  const rows = JSON.parse(readFileSync(path, "utf-8")) as Array<{
    fields: { key: string; value: unknown };
  }>;
  const row = rows.find(item => item.fields.key === "WEB_SITE_CONFIG");
  return (row?.fields.value as Record<string, unknown>) ?? null;
}

/** 十六进制颜色大小写不敏感（注册表常量小写，种子/平台配置按历史口径大写）。 */
const normalize = (value: unknown) =>
  typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)
    ? value.toLowerCase()
    : value;

/** 原始值 / 数组 / 对象按内容比较（注册表缺省可能是可变字面量）。 */
const equivalent = (left: unknown, right: unknown) =>
  JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));

const staticFields = PREFERENCE_FIELDS.filter(
  field =>
    field.serverKey !== "Title" && typeof field.defaultValue !== "function"
);

describe("偏好缺省值与平台配置 / 服务端种子一致", () => {
  const seed = seedSiteConfig();

  it("platform-config.json 覆盖注册表全部键", () => {
    const missing = PREFERENCE_FIELDS.filter(
      field => !(field.serverKey in platformConfig)
    ).map(field => field.serverKey);
    expect(missing).toEqual([]);
  });

  it("platform-config.json 的缺省值与注册表一致", () => {
    const drifted = staticFields
      .filter(
        field =>
          !equivalent(platformConfig[field.serverKey], field.defaultValue)
      )
      .map(field => field.serverKey);
    expect(drifted).toEqual([]);
  });

  it.skipIf(!seed)("服务端 WEB_SITE_CONFIG 种子与注册表同步", () => {
    // 单仓检出（无 ../xadmin-server）时上面已 skip，此处 seed 必然存在
    const seedConfig = seed as Record<string, unknown>;
    const missing = PREFERENCE_FIELDS.filter(
      field => !(field.serverKey in seedConfig)
    ).map(field => field.serverKey);
    expect(missing).toEqual([]);
    const drifted = staticFields
      .filter(
        field => !equivalent(seedConfig[field.serverKey], field.defaultValue)
      )
      .map(field => field.serverKey);
    expect(drifted).toEqual([]);
  });
});
