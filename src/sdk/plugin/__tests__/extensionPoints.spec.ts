import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import {
  defineExtension,
  defineExtensionPoint,
  getExtension,
  getExtensionPointContributions,
  listExtensions,
  registerExtension,
  registerExtensionPoint,
  resetExtensions,
  unregisterExtension,
  unregisterExtensionPoint
} from "../extension";
import { unregisterExtensionPointsByOwner } from "../extensionPoints";
import type {
  ExtensionDefinition,
  ExtensionPointDefinition
} from "../extension";
import { getSearchRenderer } from "@/components/RePlusPage";
import type { PlusColumnHandler } from "@/components/RePlusPage";

const defineRaw = (def: unknown) => defineExtension(def as ExtensionDefinition);
const definePointRaw = (def: unknown) =>
  defineExtensionPoint(def as ExtensionPointDefinition);
const registerRaw = (def: unknown) =>
  registerExtension(def as ExtensionDefinition);

/** 扩展点定义是否仍注册：已注册时重复注册会 fail-fast；探针注册的点随即注销，不留副作用 */
function assertPointExists(id: string, exists: boolean): void {
  let present = false;
  try {
    registerExtensionPoint({ id });
  } catch {
    present = true;
  }
  if (!present) unregisterExtensionPoint(id);
  expect(present, id).toBe(exists);
}

const component = (name: string) =>
  defineComponent({ name, render: () => h("div") });

const noopHandler = (() => undefined) as PlusColumnHandler;

let inputSeq = 0;
const uniqueInputType = (label: string) =>
  `ext_point_${label}_${Date.now()}_${++inputSeq}`;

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

describe("defineExtensionPoint / registerExtensionPoint", () => {
  it("合法定义返回冻结副本，缺省字段不下发", () => {
    const adapter = vi.fn(() => null);
    const def = defineExtensionPoint({
      id: "editor.toolbar:v1",
      version: "1.2.0",
      description: "编辑器工具栏",
      adapter
    });

    expect(def.id).toBe("editor.toolbar:v1");
    expect(def.version).toBe("1.2.0");
    expect(def.description).toBe("编辑器工具栏");
    expect(def.adapter).toBe(adapter);
    expect(Object.isFrozen(def)).toBe(true);
    expect(defineExtensionPoint({ id: "minimal-point" })).toEqual({
      id: "minimal-point"
    });
  });

  it.each(["", "Upper", "1point", "bad point", "point/slash"])(
    "非法扩展点 id %j 抛错",
    id => {
      expect(() => definePointRaw({ id })).toThrow(/扩展点 id 不合法/);
    }
  );

  it.each([
    ["非对象", null],
    ["数组", []],
    ["version 为空", { id: "point-a", version: "" }],
    ["version 非字符串", { id: "point-a", version: 1 }],
    ["description 非字符串", { id: "point-a", description: 1 }],
    ["adapter 非函数", { id: "point-a", adapter: "x" }]
  ])("非法扩展点定义（%s）抛错", (_label, def) => {
    expect(() => definePointRaw(def)).toThrow(/扩展点/);
  });

  it("注册重复扩展点 fail-fast，注销幂等且可重新注册", () => {
    registerExtensionPoint({ id: "toolbar", version: "1" });
    expect(() => registerExtensionPoint({ id: "toolbar" })).toThrow(
      /扩展点已注册：toolbar/
    );

    unregisterExtensionPoint("toolbar");
    expect(() => unregisterExtensionPoint("toolbar")).not.toThrow();
    expect(() => unregisterExtensionPoint("missing")).not.toThrow();
    expect(() => registerExtensionPoint({ id: "toolbar" })).not.toThrow();
  });

  it("注册可记录归属：按归属注销只移除该扩展的扩展点，返回可恢复的定义快照且幂等", () => {
    registerExtensionPoint({ id: "owned.a", version: "1" }, { owner: "ext-a" });
    registerExtensionPoint({ id: "owned.b" }, { owner: "ext-a" });
    registerExtensionPoint({ id: "host.point" });
    registerExtensionPoint({ id: "owned.c" }, { owner: "ext-c" });

    const removed = unregisterExtensionPointsByOwner("ext-a");
    expect(removed.map(def => def.id).sort()).toEqual(["owned.a", "owned.b"]);
    expect(removed.every(def => Object.isFrozen(def))).toBe(true);
    expect(removed.find(def => def.id === "owned.a")?.version).toBe("1");

    assertPointExists("owned.a", false);
    assertPointExists("owned.b", false);
    // 其它归属与未声明归属的扩展点不受影响
    assertPointExists("host.point", true);
    assertPointExists("owned.c", true);

    expect(unregisterExtensionPointsByOwner("ext-a")).toEqual([]);
    expect(unregisterExtensionPointsByOwner("missing")).toEqual([]);
    assertPointExists("host.point", true);
  });

  it("显式 unregisterExtensionPoint 同样清除归属记录，之后按归属注销不误删重新注册的点", () => {
    registerExtensionPoint({ id: "owned.recycle" }, { owner: "ext-a" });
    unregisterExtensionPoint("owned.recycle");
    registerExtensionPoint({ id: "owned.recycle" });
    expect(unregisterExtensionPointsByOwner("ext-a")).toEqual([]);
    assertPointExists("owned.recycle", true);
  });
});

describe("extensionPoints 贡献项校验", () => {
  it("合法贡献项冻结且与既有 contributions 共存", () => {
    const handler = () => "ok";
    const def = defineExtension({
      id: "ext-points",
      contributions: {
        inputRenderers: [{ inputType: "spec-points", search: noopHandler }],
        shellSlots: [{ slot: "topbar", component: component("PointsSlot") }],
        extensionPoints: {
          toolbar: [{ id: "btn-a", handler, priority: 2, version: "1.0.0" }],
          panel: [{ id: "panel-a", component: component("Panel") }]
        }
      }
    });

    const points = def.contributions?.extensionPoints;
    expect(points?.toolbar[0].id).toBe("btn-a");
    expect(points?.panel[0].id).toBe("panel-a");
    expect(Object.isFrozen(points)).toBe(true);
    expect(Object.isFrozen(points?.toolbar)).toBe(true);
    expect(Object.isFrozen(points?.toolbar[0])).toBe(true);
  });

  it.each([
    ["非对象", "x", /extensionPoints 必须是对象/],
    ["扩展点 id 非法", { "Bad Point": [] }, /扩展点 id 不合法/],
    ["贡献列表非数组", { toolbar: "x" }, /必须是数组/],
    ["贡献项非对象", { toolbar: [null] }, /必须是对象/],
    ["贡献项 id 缺失", { toolbar: [{}] }, /id 不能为空/],
    ["贡献项 id 空白", { toolbar: [{ id: "  " }] }, /id 不能为空/],
    [
      "同一扩展点贡献 id 重复",
      {
        toolbar: [
          { id: "dup", handler: (): number => 1 },
          { id: "dup", handler: (): number => 2 }
        ]
      },
      /贡献 id 重复/
    ],
    [
      "缺少 handler 与 component",
      { toolbar: [{ id: "empty" }] },
      /handler 或 component/
    ],
    [
      "handler 非函数",
      { toolbar: [{ id: "h", handler: 1 }] },
      /handler 必须是函数/
    ],
    [
      "component 为 null",
      { toolbar: [{ id: "c", component: null }] },
      /component 不存在或类型非法/
    ],
    [
      "priority 为 NaN",
      { toolbar: [{ id: "p", handler: (): number => 1, priority: NaN }] },
      /priority 必须是有限数字/
    ],
    [
      "priority 非数字",
      { toolbar: [{ id: "p", handler: (): number => 1, priority: "1" }] },
      /priority 必须是有限数字/
    ],
    [
      "version 为空串",
      { toolbar: [{ id: "v", handler: (): number => 1, version: "" }] },
      /version 必须是非空字符串/
    ],
    [
      "apiVersion 非字符串",
      { toolbar: [{ id: "v", handler: (): number => 1, apiVersion: 1 }] },
      /apiVersion 必须是非空字符串/
    ]
  ])(
    "非法 contributions.extensionPoints（%s）抛错",
    (_label, points, pattern) => {
      expect(() =>
        defineRaw({
          id: "ext-bad-points",
          contributions: { extensionPoints: points }
        })
      ).toThrow(pattern);
    }
  );

  it("同一扩展不同扩展点可使用相同贡献 id，同扩展点跨扩展冲突 fail-fast 且不留半注册", () => {
    const inputType = uniqueInputType("conflict");
    registerExtension({
      id: "ext-first",
      contributions: {
        extensionPoints: {
          toolbar: [{ id: "shared", handler: () => 1 }]
        }
      }
    });

    expect(() =>
      registerExtension({
        id: "ext-second",
        contributions: {
          extensionPoints: {
            toolbar: [{ id: "shared", handler: () => 2 }]
          }
        }
      })
    ).toThrow(/扩展点贡献 id 冲突：toolbar#shared/);
    expect(getExtension("ext-second")).toBeUndefined();
    expect(listExtensions().map(item => item.id)).toEqual(["ext-first"]);

    expect(() =>
      registerRaw({
        id: "ext-other-points",
        contributions: {
          extensionPoints: {
            toolbar: [{ id: "cross", handler: () => 1 }],
            panel: [{ id: "cross", handler: () => 2 }]
          }
        }
      })
    ).not.toThrow();

    expect(() =>
      registerExtension({
        id: "ext-with-renderer",
        contributions: {
          inputRenderers: [{ inputType, search: noopHandler }],
          extensionPoints: {
            toolbar: [{ id: "cross", handler: () => 3 }]
          }
        }
      })
    ).toThrow(/贡献 id 冲突/);
    expect(getSearchRenderer(inputType)).not.toBe(noopHandler);
  });
});

describe("getExtensionPointContributions", () => {
  it("按 priority 降序（缺省 0）且同优先级保持注册顺序，返回副本", () => {
    registerExtension({
      id: "ext-a",
      contributions: {
        extensionPoints: {
          toolbar: [
            { id: "a-default", handler: () => "a-default" },
            { id: "a-high", handler: () => "a-high", priority: 5 }
          ],
          panel: [{ id: "a-panel", component: component("APanel") }]
        }
      }
    });
    registerExtension({
      id: "ext-b",
      contributions: {
        extensionPoints: {
          toolbar: [
            { id: "b-default", handler: () => "b-default" },
            { id: "b-low", handler: () => "b-low", priority: -1 }
          ]
        }
      }
    });

    const toolbar = getExtensionPointContributions("toolbar");
    expect(toolbar.map(item => item.id)).toEqual([
      "a-high",
      "a-default",
      "b-default",
      "b-low"
    ]);
    expect(toolbar.map(item => item.extensionId)).toEqual([
      "ext-a",
      "ext-a",
      "ext-b",
      "ext-b"
    ]);
    expect(
      getExtensionPointContributions("panel").map(item => item.id)
    ).toEqual(["a-panel"]);
    expect(getExtensionPointContributions("missing")).toEqual([]);
    expect(getExtensionPointContributions("")).toEqual([]);

    toolbar.push({
      id: "mutated",
      extensionId: "mutated",
      handler: () => "mutated"
    });
    toolbar[0].id = "mutated";
    toolbar[0].handler = () => "mutated";
    const again = getExtensionPointContributions("toolbar");
    expect(again).toHaveLength(4);
    expect(again[0].id).toBe("a-high");
    expect(again[0].extensionId).toBe("ext-a");
  });

  it("注销扩展时清理其全部扩展点贡献，注销后可复用贡献 id", () => {
    registerExtension({
      id: "ext-drop",
      contributions: {
        extensionPoints: {
          toolbar: [{ id: "a1", handler: () => 1 }],
          footer: [{ id: "a2", handler: () => 2 }]
        }
      }
    });
    registerExtension({
      id: "ext-keep",
      contributions: {
        extensionPoints: {
          toolbar: [{ id: "b1", handler: () => 3 }]
        }
      }
    });

    unregisterExtension("ext-drop");

    expect(
      getExtensionPointContributions("toolbar").map(item => item.id)
    ).toEqual(["b1"]);
    expect(getExtensionPointContributions("footer")).toEqual([]);
    expect(() =>
      registerExtension({
        id: "ext-again",
        contributions: {
          extensionPoints: {
            toolbar: [{ id: "a1", handler: () => 1 }],
            footer: [{ id: "a2", handler: () => 2 }]
          }
        }
      })
    ).not.toThrow();
  });

  it("resetExtensions 同时清空扩展点定义（重新注册后版本约束恢复）", () => {
    registerExtensionPoint({ id: "toolbar", version: "2.0.0" });
    registerExtension({
      id: "ext-v2",
      contributions: {
        extensionPoints: {
          toolbar: [{ id: "v2", handler: () => 1, version: "2.0.0" }]
        }
      }
    });
    expect(getExtensionPointContributions("toolbar")).toHaveLength(1);

    resetExtensions();
    expect(getExtensionPointContributions("toolbar")).toEqual([]);

    registerExtension({
      id: "ext-v2",
      contributions: {
        extensionPoints: {
          toolbar: [{ id: "v2", handler: () => 1, version: "2.0.0" }]
        }
      }
    });
    // 扩展点定义已清空，按默认版本 1 校验，主版本 2 贡献被跳过
    expect(getExtensionPointContributions("toolbar")).toEqual([]);
    expect(warnedText()).toContain("主版本不兼容");

    expect(() =>
      registerExtensionPoint({ id: "toolbar", version: "2.0.0" })
    ).not.toThrow();
    expect(getExtensionPointContributions("toolbar")).toHaveLength(1);
  });
});
