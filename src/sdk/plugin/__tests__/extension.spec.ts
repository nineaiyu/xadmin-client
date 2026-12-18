import { afterEach, describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";
import {
  PLUGIN_SDK_VERSION,
  defineExtension,
  getExtension,
  getShellSlotContributions,
  listExtensions,
  registerExtension,
  resetExtensions,
  unregisterExtension
} from "../extension";
import type {
  ExtensionDefinition,
  InputRendererContribution,
  ShellSlotContribution
} from "../extension";
import {
  getDetailRenderer,
  getFormRenderer,
  getSearchRenderer
} from "@/components/RePlusPage";
import type { PlusColumnHandler } from "@/components/RePlusPage";

/** 用未知入参构造非法定义，避免为测运行时校验而污染类型面 */
const defineRaw = (def: unknown) => defineExtension(def as ExtensionDefinition);
const registerRaw = (def: unknown) =>
  registerExtension(def as ExtensionDefinition);

const slotComponent = (name: string) =>
  defineComponent({ name, render: () => h("div") });

const noopHandler: PlusColumnHandler = () => undefined;

let inputSeq = 0;

/** 每次取唯一 inputType，避免全局渲染器注册表在用例间互相影响 */
const uniqueInputType = (label: string) =>
  `ext_spec_${label}_${Date.now()}_${++inputSeq}`;

afterEach(() => {
  resetExtensions();
});

describe("PLUGIN_SDK_VERSION", () => {
  it("与协议版本对齐", () => {
    expect(PLUGIN_SDK_VERSION).toBe("1");
  });
});

describe("defineExtension", () => {
  it("合法定义返回冻结副本（含贡献项与数组）", () => {
    const search: PlusColumnHandler = noopHandler;
    const inputRenderers: InputRendererContribution[] = [
      { inputType: "spec-input", search }
    ];
    const shellSlots: ShellSlotContribution[] = [
      { slot: "topbar", component: slotComponent("SpecSlot"), order: 1 }
    ];
    const def = defineExtension({
      id: "demo-ext_1",
      name: "示例",
      version: "1.0.0",
      contributions: { inputRenderers, shellSlots }
    });

    expect(def.id).toBe("demo-ext_1");
    expect(Object.isFrozen(def)).toBe(true);
    expect(Object.isFrozen(def.contributions)).toBe(true);
    expect(Object.isFrozen(def.contributions?.inputRenderers)).toBe(true);
    expect(Object.isFrozen(def.contributions?.shellSlots)).toBe(true);
    expect(Object.isFrozen(def.contributions?.inputRenderers?.[0])).toBe(true);
    expect(Object.isFrozen(def.contributions?.shellSlots?.[0])).toBe(true);

    // 原始入参后续变更不影响冻结副本
    inputRenderers.push({ inputType: "late" });
    expect(def.contributions?.inputRenderers).toHaveLength(1);
    expect(def.contributions?.shellSlots?.[0].order).toBe(1);
  });

  it("最小定义（仅 id）合法", () => {
    expect(defineExtension({ id: "minimal" }).id).toBe("minimal");
  });

  it.each(["", "Demo", "1demo", "demo ext", "-demo", "demo.ext"])(
    "非法 id %j 抛错且消息含 extension",
    id => {
      expect(() => defineRaw({ id })).toThrow(/extension/);
      expect(() => defineRaw({ id })).toThrow(/extension id 不合法/);
    }
  );

  it("contributions 必须是对象且各列表必须是数组", () => {
    expect(() => defineRaw({ id: "bad-c1", contributions: "x" })).toThrow(
      /extension/
    );
    expect(() =>
      defineRaw({ id: "bad-c2", contributions: { inputRenderers: {} } })
    ).toThrow(/extension 贡献项不合法/);
    expect(() =>
      defineRaw({ id: "bad-c3", contributions: { shellSlots: "x" } })
    ).toThrow(/extension 贡献项不合法/);
  });

  it.each([
    ["缺失", {}],
    ["空串", { inputType: "" }],
    ["空白", { inputType: "   " }],
    ["非字符串", { inputType: 1 }]
  ])("inputRenderers inputType %s 抛错", (_label, item) => {
    expect(() =>
      defineRaw({ id: "bad-input", contributions: { inputRenderers: [item] } })
    ).toThrow(/extension 贡献项不合法/);
  });

  it.each([
    ["slot 空串", { slot: "", component: slotComponent("A") }],
    ["slot 缺失", { component: slotComponent("B") }],
    ["component 缺失", { slot: "topbar" }],
    ["component 为 null", { slot: "topbar", component: null }],
    [
      "order 为 NaN",
      { slot: "topbar", component: slotComponent("C"), order: NaN }
    ],
    [
      "order 为 Infinity",
      { slot: "topbar", component: slotComponent("D"), order: Infinity }
    ],
    [
      "order 非数字",
      { slot: "topbar", component: slotComponent("E"), order: "1" }
    ]
  ])("shellSlots %s 抛错", (_label, item) => {
    expect(() =>
      defineRaw({ id: "bad-slot", contributions: { shellSlots: [item] } })
    ).toThrow(/extension 贡献项不合法/);
  });
});

describe("registerExtension", () => {
  it("注册成功并把 inputRenderers 应用到 RePlusPage 渲染器表", () => {
    const inputType = uniqueInputType("ok");
    const search: PlusColumnHandler = noopHandler;
    const form: PlusColumnHandler = noopHandler;
    const detail: PlusColumnHandler = noopHandler;

    registerExtension({
      id: "ext-ok",
      contributions: { inputRenderers: [{ inputType, search, form, detail }] }
    });

    expect(getSearchRenderer(inputType)).toBe(search);
    expect(getFormRenderer(inputType)).toBe(form);
    expect(getDetailRenderer(inputType)).toBe(detail);
    expect(getExtension("ext-ok")?.id).toBe("ext-ok");
  });

  it("重复注册抛错且不污染注册表与渲染器表", () => {
    const firstType = uniqueInputType("dup-first");
    const secondType = uniqueInputType("dup-second");
    const first: PlusColumnHandler = noopHandler;
    const second: PlusColumnHandler = noopHandler;
    registerExtension({
      id: "ext-dup",
      contributions: {
        inputRenderers: [{ inputType: firstType, search: first }]
      }
    });

    expect(() =>
      registerExtension({
        id: "ext-dup",
        contributions: {
          inputRenderers: [{ inputType: secondType, search: second }]
        }
      })
    ).toThrow(/extension 已注册：ext-dup/);

    expect(getSearchRenderer(firstType)).toBe(first);
    expect(getSearchRenderer(secondType)).not.toBe(second);
    expect(listExtensions()).toHaveLength(1);
  });

  it("校验失败不留半注册状态（注册表与渲染器均不写入）", () => {
    const inputType = uniqueInputType("atomic");
    const search: PlusColumnHandler = noopHandler;

    expect(() =>
      registerRaw({
        id: "ext-atomic",
        contributions: {
          inputRenderers: [{ inputType, search }],
          shellSlots: [{ slot: "", component: slotComponent("Bad") }]
        }
      })
    ).toThrow(/extension 贡献项不合法/);

    expect(getExtension("ext-atomic")).toBeUndefined();
    expect(listExtensions()).toHaveLength(0);
    expect(getSearchRenderer(inputType)).not.toBe(search);
  });

  it("非法 id 注册不写入且不重复占用 id", () => {
    expect(() => registerRaw({ id: "BadId" })).toThrow(/extension id 不合法/);
    expect(listExtensions()).toHaveLength(0);
    expect(() => registerExtension({ id: "goodid" })).not.toThrow();
  });

  it("跨扩展占用同一渲染器显式报冲突，冲突扩展整体回滚不留下半注册", () => {
    const sharedType = uniqueInputType("conflict-shared");
    const rolledBackType = uniqueInputType("conflict-rollback");
    const first: PlusColumnHandler = noopHandler;
    const second: PlusColumnHandler = noopHandler;
    const third: PlusColumnHandler = noopHandler;
    registerExtension({
      id: "ext-conflict-a",
      contributions: {
        inputRenderers: [{ inputType: sharedType, search: first }]
      }
    });

    expect(() =>
      registerExtension({
        id: "ext-conflict-b",
        contributions: {
          inputRenderers: [
            { inputType: rolledBackType, detail: second },
            { inputType: sharedType, search: third }
          ]
        }
      })
    ).toThrow(/渲染器注册冲突.*extension:ext-conflict-a/);

    // 先写入的 rolledBackType 也被回滚，原注册保持生效
    expect(getDetailRenderer(rolledBackType)).toBeUndefined();
    expect(getSearchRenderer(sharedType)).toBe(first);
    expect(getExtension("ext-conflict-b")).toBeUndefined();
    expect(listExtensions().map(item => item.id)).toEqual(["ext-conflict-a"]);
  });

  it("同一扩展重复声明同一 (面, inputType) 的渲染器时拒绝", () => {
    const inputType = uniqueInputType("dup-decl");
    expect(() =>
      defineRaw({
        id: "ext-dup-decl",
        contributions: {
          inputRenderers: [
            { inputType, search: noopHandler },
            { inputType, search: noopHandler }
          ]
        }
      })
    ).toThrow(/inputRenderers 重复声明 search 渲染器/);
  });
});

describe("getExtension / listExtensions", () => {
  it("按 id 查询与返回副本数组", () => {
    registerExtension({ id: "ext-a" });
    registerExtension({ id: "ext-b", name: "B" });

    expect(getExtension("missing")).toBeUndefined();
    expect(getExtension("ext-b")?.name).toBe("B");

    const listed = listExtensions();
    expect(listed.map(item => item.id)).toEqual(["ext-a", "ext-b"]);
    listed.pop();
    expect(listExtensions()).toHaveLength(2);
    expect(listExtensions()).not.toBe(listed);
  });
});

describe("getShellSlotContributions", () => {
  it("按 order 升序（缺省 0）且同 order 保持注册顺序", () => {
    const c1 = slotComponent("OrderTwo");
    const c2 = slotComponent("DefaultFirst");
    const c3 = slotComponent("OrderMinus");
    const c4 = slotComponent("DefaultSecond");
    const cOther = slotComponent("OtherSlot");

    registerExtension({
      id: "slot-two",
      contributions: {
        shellSlots: [{ slot: "topbar", component: c1, order: 2 }]
      }
    });
    registerExtension({
      id: "slot-default-1",
      contributions: { shellSlots: [{ slot: "topbar", component: c2 }] }
    });
    registerExtension({
      id: "slot-minus",
      contributions: {
        shellSlots: [{ slot: "topbar", component: c3, order: -1 }]
      }
    });
    registerExtension({
      id: "slot-default-2",
      contributions: {
        shellSlots: [
          { slot: "topbar", component: c4, order: 0 },
          { slot: "sidebar", component: cOther }
        ]
      }
    });

    const topbar = getShellSlotContributions("topbar");
    expect(topbar.map(item => item.component)).toEqual([c3, c2, c4, c1]);
    expect(getShellSlotContributions("sidebar")).toHaveLength(1);
    expect(getShellSlotContributions("missing")).toEqual([]);
  });

  it("返回副本，外部修改不影响注册表", () => {
    const component = slotComponent("CopySlot");
    registerExtension({
      id: "slot-copy",
      contributions: { shellSlots: [{ slot: "content", component, order: 1 }] }
    });

    const first = getShellSlotContributions("content");
    first.push({ slot: "content", component, order: 9 });
    first[0].slot = "mutated";

    const second = getShellSlotContributions("content");
    expect(second).toHaveLength(1);
    expect(second[0].slot).toBe("content");
    expect(second).not.toBe(first);
  });
});

describe("unregisterExtension", () => {
  it("移除指定扩展：查询、槽位贡献与渲染器不再命中，重复调用幂等", () => {
    const inputType = uniqueInputType("unregister");
    const search: PlusColumnHandler = noopHandler;
    const component = slotComponent("UnregisterSlot");
    registerExtension({
      id: "ext-keep",
      contributions: { shellSlots: [{ slot: "topbar", component }] }
    });
    registerExtension({
      id: "ext-drop",
      contributions: {
        inputRenderers: [{ inputType, search }],
        shellSlots: [{ slot: "topbar", component }]
      }
    });

    unregisterExtension("ext-drop");

    expect(getExtension("ext-drop")).toBeUndefined();
    expect(getExtension("ext-keep")?.id).toBe("ext-keep");
    expect(listExtensions().map(item => item.id)).toEqual(["ext-keep"]);
    expect(getShellSlotContributions("topbar")).toHaveLength(1);
    // 卸载按 owner 撤销 inputRenderers，旧 renderer 不残留
    expect(getSearchRenderer(inputType)).not.toBe(search);

    expect(() => unregisterExtension("ext-drop")).not.toThrow();
    expect(() => unregisterExtension("missing")).not.toThrow();
    expect(listExtensions().map(item => item.id)).toEqual(["ext-keep"]);
  });

  it("卸载后回落到内置渲染器，重新注册的扩展重新生效", () => {
    const builtin = getSearchRenderer("text");
    const replacement: PlusColumnHandler = noopHandler;
    const contribution = { inputType: "text", search: replacement };
    registerExtension({
      id: "ext-replace",
      contributions: { inputRenderers: [contribution] }
    });
    expect(getSearchRenderer("text")).toBe(replacement);

    unregisterExtension("ext-replace");
    expect(getSearchRenderer("text")).toBe(builtin);

    registerExtension({
      id: "ext-replace",
      contributions: { inputRenderers: [contribution] }
    });
    expect(getSearchRenderer("text")).toBe(replacement);
  });
});

describe("resetExtensions", () => {
  it("清空扩展注册表、扩展点与扩展归属的渲染器", () => {
    const inputType = uniqueInputType("reset");
    const search: PlusColumnHandler = noopHandler;
    registerExtension({
      id: "ext-reset",
      contributions: {
        inputRenderers: [{ inputType, search }],
        shellSlots: [{ slot: "topbar", component: slotComponent("ResetSlot") }]
      }
    });

    resetExtensions();

    expect(getExtension("ext-reset")).toBeUndefined();
    expect(listExtensions()).toEqual([]);
    expect(getShellSlotContributions("topbar")).toEqual([]);
    expect(getSearchRenderer(inputType)).not.toBe(search);
  });
});
