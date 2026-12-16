import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import {
  getExtensionPointContributions,
  invokeExtensionPoint,
  registerExtension,
  registerExtensionPoint,
  resetExtensions
} from "../extension";

const component = (name: string) =>
  defineComponent({ name, render: () => h("div") });

let warnSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  resetExtensions();
  warnSpy.mockRestore();
});

function warnedText(): string {
  return warnSpy.mock.calls
    .map((call: unknown[]) => String(call[0]))
    .join("\n");
}

describe("扩展点贡献版本兼容与适配器", () => {
  it("同主版本（含 apiVersion / 无版本）通过，不同主版本或无法解析告警跳过且不阻断其它贡献", () => {
    registerExtensionPoint({ id: "toolbar", version: "1.2.0" });
    registerExtension({
      id: "ext-ok",
      contributions: {
        extensionPoints: {
          toolbar: [
            { id: "same-major", handler: () => 1, version: "1.0.0" },
            { id: "api-major", handler: () => 2, apiVersion: "1" },
            { id: "no-version", handler: () => 3 }
          ]
        }
      }
    });
    registerExtension({
      id: "ext-old",
      contributions: {
        extensionPoints: {
          toolbar: [
            { id: "old-major", handler: () => 4, version: "2.0.0" },
            {
              id: "old-api",
              handler: () => 5,
              apiVersion: "2.1.0",
              version: "1.0.0"
            }
          ]
        }
      }
    });
    registerExtension({
      id: "ext-invalid-version",
      contributions: {
        extensionPoints: {
          toolbar: [{ id: "bad-version", handler: () => 6, version: "abc" }]
        }
      }
    });

    const ids = getExtensionPointContributions("toolbar").map(item => item.id);
    expect(ids).toEqual(["same-major", "api-major", "no-version"]);
    const warned = warnedText();
    expect(warned).toContain("old-major");
    expect(warned).toContain("old-api");
    expect(warned).toContain("bad-version");
    expect(warned).toContain("主版本不兼容");
  });

  it("未注册扩展点按默认版本 1 校验贡献", () => {
    registerExtension({
      id: "ext-default-point",
      contributions: {
        extensionPoints: {
          adhoc: [
            { id: "v1", handler: () => 1, version: "1.0.0" },
            { id: "v2", handler: () => 2, version: "2.0.0" }
          ]
        }
      }
    });

    expect(
      getExtensionPointContributions("adhoc").map(item => item.id)
    ).toEqual(["v1"]);
    expect(warnedText()).toContain("主版本不兼容");
  });

  it("主版本不同走适配器转换，上下文与贡献合并正确", () => {
    const adapter = vi.fn(
      (
        contribution: { handler?: (...args: unknown[]) => unknown },
        _context: unknown
      ) => ({
        handler: (value: unknown) => {
          const original = contribution.handler;
          return original ? original(Number(value) * 10) : value;
        }
      })
    );
    registerExtensionPoint({
      id: "legacy",
      version: "2.0.0",
      adapter: adapter as never
    });
    registerExtension({
      id: "ext-legacy",
      contributions: {
        extensionPoints: {
          legacy: [
            {
              id: "old",
              version: "1.0.0",
              handler: (value: unknown) => Number(value) + 1
            }
          ]
        }
      }
    });

    const contributions = getExtensionPointContributions("legacy");
    expect(contributions).toHaveLength(1);
    expect(contributions[0].id).toBe("old");
    expect(contributions[0].extensionId).toBe("ext-legacy");
    expect(adapter).toHaveBeenCalledWith(
      expect.objectContaining({ id: "old", version: "1.0.0" }),
      {
        pointId: "legacy",
        pointVersion: "2.0.0",
        contributionVersion: "1.0.0",
        extensionId: "ext-legacy"
      }
    );

    return invokeExtensionPoint<number>("legacy", 3).then(result => {
      expect(result.ok).toBe(true);
      expect(result.results[0].value).toBe(31);
    });
  });

  it.each([
    ["适配器返回 null", () => null, /适配结果为空/],
    [
      "适配器抛错",
      () => {
        throw new Error("adapter boom");
      },
      /适配失败.*adapter boom/
    ]
  ])("%s 时告警跳过该贡献，其它贡献仍生效", (_label, adapterImpl, pattern) => {
    registerExtensionPoint({
      id: "legacy-drop",
      version: "2.0.0",
      adapter: adapterImpl as never
    });
    registerExtension({
      id: "ext-mixed",
      contributions: {
        extensionPoints: {
          "legacy-drop": [
            { id: "broken", handler: () => "broken", version: "1.0.0" },
            { id: "current", handler: () => "current", version: "2.0.0" }
          ]
        }
      }
    });

    const ids = getExtensionPointContributions("legacy-drop").map(
      item => item.id
    );
    expect(ids).toEqual(["current"]);
    expect(warnedText()).toMatch(pattern);
  });
});

describe("invokeExtensionPoint 异常隔离", () => {
  it("按优先级依次执行（同步 / 异步）并跳过仅组件贡献", async () => {
    registerExtensionPoint({ id: "calc" });
    registerExtension({
      id: "ext-calc",
      contributions: {
        extensionPoints: {
          calc: [
            {
              id: "low",
              priority: 0,
              handler: (value: unknown) => Number(value) + 1
            },
            {
              id: "high",
              priority: 10,
              handler: async (value: unknown) => {
                await Promise.resolve();
                return Number(value) * 2;
              }
            },
            { id: "ui-only", priority: 5, component: component("CalcPanel") }
          ]
        }
      }
    });

    const result = await invokeExtensionPoint<number>("calc", 3);

    expect(result.pointId).toBe("calc");
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.results).toEqual([
      { contributionId: "high", extensionId: "ext-calc", value: 6 },
      { contributionId: "low", extensionId: "ext-calc", value: 4 }
    ]);
  });

  it("单个贡献同步 / 异步抛错不影响其它贡献并汇总错误", async () => {
    registerExtensionPoint({ id: "pipeline" });
    registerExtension({
      id: "ext-error",
      contributions: {
        extensionPoints: {
          pipeline: [
            { id: "ok-first", priority: 3, handler: () => "first" },
            {
              id: "sync-boom",
              priority: 2,
              handler: () => {
                throw new Error("sync boom");
              }
            },
            {
              id: "async-boom",
              priority: 1,
              handler: async () => {
                await Promise.resolve();
                throw new Error("async boom");
              }
            },
            { id: "ok-last", priority: 0, handler: () => "last" }
          ]
        }
      }
    });

    const result = await invokeExtensionPoint<string>("pipeline");

    expect(result.ok).toBe(false);
    expect(result.results.map(item => item.contributionId)).toEqual([
      "ok-first",
      "ok-last"
    ]);
    expect(result.results.map(item => item.value)).toEqual(["first", "last"]);
    expect(result.errors).toEqual([
      {
        pointId: "pipeline",
        contributionId: "sync-boom",
        extensionId: "ext-error",
        error: "sync boom"
      },
      {
        pointId: "pipeline",
        contributionId: "async-boom",
        extensionId: "ext-error",
        error: "async boom"
      }
    ]);
    const warned = warnedText();
    expect(warned).toContain("sync boom");
    expect(warned).toContain("async boom");
    expect(warned).toContain("ext-error");
  });

  it("无贡献或空扩展点 id 时返回空结果且 ok 为 true", async () => {
    expect(await invokeExtensionPoint("missing")).toEqual({
      pointId: "missing",
      ok: true,
      results: [],
      errors: []
    });
    expect(await invokeExtensionPoint("")).toEqual({
      pointId: "",
      ok: true,
      results: [],
      errors: []
    });
  });
});
