import { describe, expect, it, vi } from "vitest";

// UploadFiles.vue 引用 @/router/utils 的 hasAuth，在 vitest SSR 链路会触发
// router 循环导入崩溃；注册表测试只关心渲染器映射，隔离该叶子组件
vi.mock("../src/components/UploadFiles.vue", () => ({ default: {} }));

import {
  getDetailRenderer,
  getFormRenderer,
  getSearchRenderer,
  listRendererRegistrations,
  registerDetailRenderer,
  registerFormRenderer,
  registerSearchRenderer,
  unregisterRenderersByOwner
} from "../src/utils/registry";
import type {
  PageColumn,
  PlusColumnContext,
  PlusColumnHandler
} from "../src/utils/types";

const makeCtx = (inputType: string): PlusColumnContext => ({
  column: { input_type: inputType } as PlusColumnContext["column"],
  t: key => key,
  te: () => false,
  localeName: "zh",
  apiSearchComponents: {}
});

const makeColumn = (inputType: string): PageColumn =>
  ({ _column: { input_type: inputType } }) as PageColumn;

const taggingHandler: PlusColumnHandler = (item, ctx) => {
  (item as { tagged?: boolean }).tagged = true;
  (item as { from?: string }).from = ctx.column.input_type as string;
};

describe("RePlusPage 列渲染器注册表", () => {
  it("内置渲染器：text 搜索列映射为 input", () => {
    const item = makeColumn("text");
    getSearchRenderer("text")(item, makeCtx("text"));
    expect(item.valueType).toBe("input");
  });

  it("未注册的 input_type 搜索/表单回退到 default 行为且不抛错", () => {
    const item = makeColumn("never-exists");
    expect(() =>
      getSearchRenderer("never-exists")(item, makeCtx("never-exists"))
    ).not.toThrow();
    expect(() =>
      getFormRenderer("never-exists")(item, makeCtx("never-exists"))
    ).not.toThrow();
  });

  it("未注册的 input_type 详情渲染器返回 undefined（与内置行为一致）", () => {
    expect(getDetailRenderer("never-exists")).toBeUndefined();
  });

  it("registerSearchRenderer 注册自定义类型并可覆盖", () => {
    registerSearchRenderer("custom-search", taggingHandler);
    const item = makeColumn("custom-search");
    getSearchRenderer("custom-search")(item, makeCtx("custom-search"));
    expect(item.tagged).toBe(true);
    expect(item.from).toBe("custom-search");

    // 覆盖注册：后注册的处理器生效
    registerSearchRenderer("custom-search", current => {
      (current as { overridden?: boolean }).overridden = true;
    });
    const item2 = makeColumn("custom-search");
    getSearchRenderer("custom-search")(item2, makeCtx("custom-search"));
    expect(item2.overridden).toBe(true);
    expect(item2.tagged).toBeUndefined();
  });

  it("registerFormRenderer 注册表单渲染器", () => {
    registerFormRenderer("custom-form", taggingHandler);
    const item = makeColumn("custom-form");
    getFormRenderer("custom-form")(item, makeCtx("custom-form"));
    expect(item.tagged).toBe(true);
  });

  it("registerDetailRenderer 注册详情渲染器", () => {
    registerDetailRenderer("custom-detail", taggingHandler);
    const item = makeColumn("custom-detail");
    getDetailRenderer("custom-detail")?.(item, makeCtx("custom-detail"));
    expect(item.tagged).toBe(true);
  });

  it("注册新类型不影响其它内置类型", () => {
    registerSearchRenderer("another-one", taggingHandler);
    const textItem = makeColumn("text");
    getSearchRenderer("text")(textItem, makeCtx("text"));
    expect(textItem.valueType).toBe("input");
  });

  it("带 owner 的注册卸载后回落内置渲染器，并写入 owner 与代次", () => {
    const builtin = getSearchRenderer("text");
    const owner = "extension:registry-spec-owner";
    const handler: PlusColumnHandler = () => undefined;
    const generation = registerSearchRenderer("text", handler, { owner });

    expect(generation).toBeGreaterThan(0);
    expect(getSearchRenderer("text")).toBe(handler);
    expect(listRendererRegistrations("search")).toContainEqual(
      expect.objectContaining({
        inputType: "text",
        owner,
        generation,
        handler
      })
    );

    expect(unregisterRenderersByOwner(owner)).toBe(1);
    expect(getSearchRenderer("text")).toBe(builtin);
    expect(
      listRendererRegistrations().some(record => record.owner === owner)
    ).toBe(false);
  });

  it("不同 owner 注册同一 (面, inputType) 显式报冲突且不覆盖已有注册", () => {
    const owner = "extension:registry-spec-conflict";
    const health = registerDetailRenderer("owned-conflict", taggingHandler, {
      owner
    });
    expect(health).toBeGreaterThan(0);

    expect(() =>
      registerDetailRenderer("owned-conflict", () => undefined, {
        owner: "extension:registry-spec-other"
      })
    ).toThrow(/渲染器注册冲突.*extension:registry-spec-conflict/);
    // 不带 owner 的调用同样不能静默覆盖已有归属
    expect(() =>
      registerDetailRenderer("owned-conflict", () => undefined)
    ).toThrow(/渲染器注册冲突/);

    const item = makeColumn("owned-conflict");
    getDetailRenderer("owned-conflict")?.(item, makeCtx("owned-conflict"));
    expect(item.tagged).toBe(true);

    unregisterRenderersByOwner(owner);
    expect(getDetailRenderer("owned-conflict")).toBeUndefined();
  });

  it("同 owner 再次注册是新代次；按代次清理不误删新注册", () => {
    const owner = "extension:registry-spec-generation";
    const first: PlusColumnHandler = () => undefined;
    const second: PlusColumnHandler = () => undefined;
    const firstGeneration = registerSearchRenderer("owned-generation", first, {
      owner
    });
    const secondGeneration = registerSearchRenderer(
      "owned-generation",
      second,
      { owner }
    );

    expect(secondGeneration).toBeGreaterThan(firstGeneration);
    expect(getSearchRenderer("owned-generation")).toBe(second);

    // 旧代次已不存在，按旧代次清理是空操作
    expect(unregisterRenderersByOwner(owner, firstGeneration)).toBe(0);
    expect(getSearchRenderer("owned-generation")).toBe(second);

    expect(unregisterRenderersByOwner(owner)).toBe(1);
    expect(getSearchRenderer("owned-generation")).toBe(
      getSearchRenderer("never-exists")
    );
  });
});
