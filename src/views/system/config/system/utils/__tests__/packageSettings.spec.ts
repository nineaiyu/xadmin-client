import { describe, expect, it } from "vitest";
import type { PackageSettingEntry } from "@/api/system/config/system";
import {
  createPackageDraft,
  formatPackageDefault,
  isSecretConfigured,
  packageControlKind,
  packageEntryLabel,
  serializePackageDraft
} from "../packageSettings";

const makeEntry = (
  patch: Partial<PackageSettingEntry> = {}
): PackageSettingEntry => ({
  key: "TEST_KEY",
  storage_key: "TEST_KEY",
  type: "string",
  title: "",
  description: "",
  module: "",
  secret: false,
  requires_restart: false,
  has_default: true,
  default: "",
  enum: [],
  value: "",
  ...patch
});

describe("packageControlKind 类型到控件", () => {
  it("按 Schema 类型与属性选择控件", () => {
    expect(packageControlKind(makeEntry({ type: "boolean" }))).toBe("switch");
    expect(packageControlKind(makeEntry({ type: "integer" }))).toBe("number");
    expect(packageControlKind(makeEntry({ type: "number" }))).toBe("number");
    expect(packageControlKind(makeEntry({ type: "string" }))).toBe("text");
    expect(
      packageControlKind(makeEntry({ type: "string", enum: ["a", "b"] }))
    ).toBe("select");
    expect(
      packageControlKind(makeEntry({ type: "string", secret: true }))
    ).toBe("secret");
    expect(packageControlKind(makeEntry({ type: "array" }))).toBe("json");
    expect(packageControlKind(makeEntry({ type: "object" }))).toBe("json");
  });

  it("密钥数组仍走 JSON 文本域（掩码字段回传由服务端还原）", () => {
    expect(
      packageControlKind(
        makeEntry({
          type: "array",
          secret: true,
          value: [{ client_secret: "••••••" }]
        })
      )
    ).toBe("json");
  });
});

describe("createPackageDraft 初始草稿", () => {
  it("密钥输入框留空，非密钥取当前生效值", () => {
    expect(
      createPackageDraft(makeEntry({ secret: true, value: "••••••" }))
    ).toBe("");
    expect(
      createPackageDraft(makeEntry({ type: "boolean", value: true }))
    ).toBe(true);
    expect(createPackageDraft(makeEntry({ type: "integer", value: 30 }))).toBe(
      30
    );
    expect(createPackageDraft(makeEntry({ value: "report-only" }))).toBe(
      "report-only"
    );
  });

  it("数组/对象格式化为 JSON 文本，缺席时回退类型空值", () => {
    expect(
      createPackageDraft(makeEntry({ type: "array", value: ["DELETE"] }))
    ).toBe('[\n  "DELETE"\n]');
    expect(
      createPackageDraft(
        makeEntry({
          type: "object",
          value: undefined,
          default: { Grey: false }
        })
      )
    ).toBe('{\n  "Grey": false\n}');
    expect(
      createPackageDraft(
        makeEntry({ type: "array", value: undefined, has_default: false })
      )
    ).toBe("[]");
  });

  it("数值非法/缺失时草稿为 undefined（交给控件占位）", () => {
    expect(
      createPackageDraft(
        makeEntry({ type: "integer", value: undefined, has_default: false })
      )
    ).toBeUndefined();
  });
});

describe("serializePackageDraft 保存前校验", () => {
  it("JSON 文本域：合法数组/对象通过，非法 JSON 与形态不符给出错误码", () => {
    const arrayEntry = makeEntry({ type: "array", value: [] });
    const objectEntry = makeEntry({ type: "object", value: {} });

    expect(serializePackageDraft(arrayEntry, '["a", 1]')).toEqual({
      ok: true,
      value: ["a", 1]
    });
    expect(serializePackageDraft(objectEntry, '{"n": 1}')).toEqual({
      ok: true,
      value: { n: 1 }
    });
    expect(serializePackageDraft(arrayEntry, "{bad")).toEqual({
      ok: false,
      error: "invalidJson"
    });
    expect(serializePackageDraft(arrayEntry, '{"n": 1}')).toEqual({
      ok: false,
      error: "jsonArrayRequired"
    });
    expect(serializePackageDraft(objectEntry, "[1]")).toEqual({
      ok: false,
      error: "jsonObjectRequired"
    });
  });

  it("整数/数字校验：非数字与小数整数分别报错", () => {
    const intEntry = makeEntry({ type: "integer", value: 30 });
    const numberEntry = makeEntry({ type: "number", value: 1.5 });

    expect(serializePackageDraft(intEntry, 20)).toEqual({
      ok: true,
      value: 20
    });
    expect(serializePackageDraft(intEntry, undefined)).toEqual({
      ok: false,
      error: "numberRequired"
    });
    expect(serializePackageDraft(intEntry, 1.5)).toEqual({
      ok: false,
      error: "integerRequired"
    });
    expect(serializePackageDraft(numberEntry, 0.5)).toEqual({
      ok: true,
      value: 0.5
    });
  });

  it("密钥留空回传服务端掩码（不修改），填写则提交新值", () => {
    const secretEntry = makeEntry({ secret: true, value: "••••••" });

    expect(serializePackageDraft(secretEntry, "")).toEqual({
      ok: true,
      value: "••••••"
    });
    expect(serializePackageDraft(secretEntry, "new-token")).toEqual({
      ok: true,
      value: "new-token"
    });
    expect(
      serializePackageDraft(makeEntry({ secret: true, value: "" }), "")
    ).toEqual({ ok: true, value: "" });
  });

  it("布尔/枚举/字符串原样收敛", () => {
    expect(
      serializePackageDraft(makeEntry({ type: "boolean", value: false }), true)
    ).toEqual({ ok: true, value: true });
    expect(
      serializePackageDraft(
        makeEntry({ enum: ["disabled", "enforce"], value: "enforce" }),
        "enforce"
      )
    ).toEqual({ ok: true, value: "enforce" });
    expect(serializePackageDraft(makeEntry({ value: "" }), undefined)).toEqual({
      ok: true,
      value: ""
    });
  });
});

describe("展示辅助", () => {
  it("isSecretConfigured 仅密钥且非空视为已配置", () => {
    expect(
      isSecretConfigured(makeEntry({ secret: true, value: "••••••" }))
    ).toBe(true);
    expect(isSecretConfigured(makeEntry({ secret: true, value: "" }))).toBe(
      false
    );
    expect(isSecretConfigured(makeEntry({ value: "plain" }))).toBe(false);
  });

  it("formatPackageDefault 格式化标量/空串/对象", () => {
    expect(formatPackageDefault(makeEntry({ default: "report-only" }))).toBe(
      "report-only"
    );
    expect(formatPackageDefault(makeEntry({ default: "" }))).toBe('""');
    expect(formatPackageDefault(makeEntry({ default: 30 }))).toBe("30");
    expect(formatPackageDefault(makeEntry({ default: false }))).toBe("false");
    expect(formatPackageDefault(makeEntry({ default: { a: 1 } }))).toBe(
      '{"a":1}'
    );
    expect(
      formatPackageDefault(makeEntry({ has_default: false, default: null }))
    ).toBe("");
  });

  it("packageEntryLabel 优先 title，缺省回退 key", () => {
    expect(packageEntryLabel(makeEntry({ key: "K", title: "标题" }))).toBe(
      "标题"
    );
    expect(packageEntryLabel(makeEntry({ key: "K", title: " " }))).toBe("K");
  });
});
