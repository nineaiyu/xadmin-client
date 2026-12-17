import { describe, expect, it } from "vitest";

import { moduleTrimState, normalizeMenuRow } from "./normalize";

describe("normalizeMenuRow module 字段", () => {
  it("接口 snake_case 形态归一为 camelCase 模块信息", () => {
    const row = normalizeMenuRow({
      pk: 1,
      name: "AiAssistant",
      meta: {},
      module: {
        id: "ai",
        label: "AI 助手与知识库",
        enabled: false,
        desired_enabled: true
      }
    });
    expect(row.module).toEqual({
      id: "ai",
      label: "AI 助手与知识库",
      enabled: false,
      desiredEnabled: true
    });
  });

  it("缺省 desired_enabled 时沿用 enabled；缺失/非法形态归一为 null", () => {
    const fallback = normalizeMenuRow({
      pk: 1,
      name: "AiAssistant",
      meta: {},
      module: { id: "ai", label: "AI", enabled: true }
    });
    expect(fallback.module?.desiredEnabled).toBe(true);
    expect(normalizeMenuRow({ pk: 2, name: "x", meta: {} }).module).toBeNull();
    expect(
      normalizeMenuRow({ pk: 3, name: "x", meta: {}, module: "bad" }).module
    ).toBeNull();
    expect(
      normalizeMenuRow({ pk: 4, name: "x", meta: {}, module: { id: "" } })
        .module
    ).toBeNull();
  });
});

describe("moduleTrimState", () => {
  it("区分正常 / 已停用 / 待重启停用 / 待重启启用", () => {
    expect(moduleTrimState(null)).toBe("enabled");
    expect(
      moduleTrimState({
        id: "a",
        label: "A",
        enabled: true,
        desiredEnabled: true
      })
    ).toBe("enabled");
    expect(
      moduleTrimState({
        id: "a",
        label: "A",
        enabled: false,
        desiredEnabled: false
      })
    ).toBe("disabled");
    expect(
      moduleTrimState({
        id: "a",
        label: "A",
        enabled: true,
        desiredEnabled: false
      })
    ).toBe("pending-disable");
    expect(
      moduleTrimState({
        id: "a",
        label: "A",
        enabled: false,
        desiredEnabled: true
      })
    ).toBe("pending-enable");
  });
});
