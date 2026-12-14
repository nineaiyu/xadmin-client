// 必须位于首行：先登记环境替身，再加载二维码组件
import "./qrcodeMocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  flushPromises,
  mountQrcode,
  unmountAll,
  type QrcodeFixture
} from "./qrcodeHarness";
import { setupQrcodeEnv, qrcodeEnv } from "./qrcodeMocks";

/** 等渲染链路跑完（nextTick + 二维码库的异步渲染） */
const rendered = () => flushPromises();

/** 正式渲染那次 toCanvas 的选项（第一次是量原始宽度） */
const finalOptions = (pane: QrcodeFixture) => {
  const options = pane.canvasCalls().at(-1)?.[2];
  if (!options) throw new Error("未发生正式渲染");
  return options;
};

describe("ReQrcode 画布渲染", () => {
  beforeEach(setupQrcodeEnv);
  afterEach(() => {
    unmountAll();
    vi.unstubAllGlobals();
  });

  it("先量原始宽度，再按目标宽度缩放渲染到模板画布", async () => {
    const pane = mountQrcode({ text: "abc", width: 200 });
    await rendered();

    const [measure, render] = pane.canvasCalls();
    expect(pane.canvasCalls()).toHaveLength(2);
    // 量宽用临时画布（25 模块 × 默认缩放 4 = 100），不碰模板画布
    expect(measure?.[0]).not.toBe(pane.target());
    expect(measure?.[0].width).toBe(100);
    // 缩放 = 目标宽 / 原始宽 × 4 → 画布恰为目标宽
    expect(render?.[0]).toBe(pane.target());
    expect(render?.[1]).toBe("abc");
    expect(render?.[2]).toMatchObject({ scale: 8 });
    expect(pane.target().width).toBe(200);
    // 未指定 logo：不进入合成流程
    expect(pane.logoImages()).toEqual([]);
  });

  it.each([
    ["短内容（≤16 字符）用高容错率", "abc", "H"],
    ["中等内容（17–36 字符）用中高容错率", "a".repeat(17), "Q"],
    ["长内容（>36 字符）用中容错率", "a".repeat(37), "M"]
  ])("容错率按内容长度选：%s", async (_case, text, level) => {
    const pane = mountQrcode({ text });
    await rendered();

    expect(finalOptions(pane)).toMatchObject({ errorCorrectionLevel: level });
  });

  it("调用方显式指定的容错率不被改写", async () => {
    const pane = mountQrcode({ options: { errorCorrectionLevel: "L" } });
    await rendered();

    for (const call of pane.canvasCalls()) {
      expect(call[2]).toMatchObject({ errorCorrectionLevel: "L" });
    }
  });

  it("宽度为 0 时不设缩放（由二维码库按默认缩放渲染）", async () => {
    const pane = mountQrcode({ width: 0 });
    await rendered();

    const options = finalOptions(pane);
    expect(Object.keys(options)).toContain("scale");
    expect(options.scale).toBeUndefined();
    expect(pane.target().width).toBe(100);
  });

  it("渲染选项在副本上加工，不改动调用方传入的对象", async () => {
    const options = { margin: 2 };
    const pane = mountQrcode({ options });
    await rendered();

    expect(options).toEqual({ margin: 2 });
    expect(finalOptions(pane)).toMatchObject({
      margin: 2,
      errorCorrectionLevel: "H",
      scale: 8
    });
  });

  it("渲染完成前保持加载态；完成后发出 done（画布导出的 data URL）并结束加载态", async () => {
    const pane = mountQrcode();
    expect(pane.loading()).toBe("true");
    expect(pane.done()).toEqual([]);

    await rendered();

    expect(pane.done()).toEqual([[pane.recordOf(pane.target())?.dataUrl]]);
    expect(pane.loading()).toBe("false");
  });

  it("空文本不渲染，文本变化后重新渲染", async () => {
    const pane = mountQrcode({ text: "" });
    await rendered();
    expect(pane.canvasCalls()).toEqual([]);
    expect(pane.done()).toEqual([]);
    expect(pane.loading()).toBe("true");

    await pane.wrapper.setProps({ text: "first" });
    await rendered();
    expect(pane.canvasCalls()).toHaveLength(2);
    expect(pane.done()).toHaveLength(1);

    await pane.wrapper.setProps({ text: "second" });
    await rendered();
    expect(pane.canvasCalls()).toHaveLength(4);
    expect(pane.done()).toHaveLength(2);
  });

  it("渲染失败时不发 done，且不留下永久加载遮罩", async () => {
    // 内容超出二维码容量时二维码库会 reject：失败也要收口加载态
    qrcodeEnv().toCanvas.mockRejectedValue(new Error("too big"));
    const pane = mountQrcode();
    await rendered();

    expect(pane.done()).toEqual([]);
    expect(pane.loading()).toBe("false");
  });
});

describe("ReQrcode 图片渲染（tag=img）", () => {
  beforeEach(setupQrcodeEnv);
  afterEach(() => {
    unmountAll();
    vi.unstubAllGlobals();
  });

  it("走 toDataURL：默认高容错率、按宽度出图，结果写进 src", async () => {
    const pane = mountQrcode({ tag: "img", width: 160 });
    await rendered();

    const url = "data:image/png;base64,abc@160";
    expect(pane.canvasCalls()).toEqual([]);
    expect(pane.dataUrlCalls()).toEqual([
      ["abc", { errorCorrectionLevel: "H", width: 160 }]
    ]);
    expect(pane.wrapper.find("img").attributes("src")).toBe(url);
    expect(pane.wrapper.find("canvas").exists()).toBe(false);
    expect(pane.done()).toEqual([[url]]);
    expect(pane.loading()).toBe("false");
  });

  it("容错率可被调用方覆盖；img 不支持嵌入 logo", async () => {
    const pane = mountQrcode({
      tag: "img",
      options: { errorCorrectionLevel: "L", margin: 1 },
      logo: "logo.png"
    });
    await rendered();

    expect(pane.dataUrlCalls()).toEqual([
      ["abc", { errorCorrectionLevel: "L", width: 200, margin: 1 }]
    ]);
    expect(pane.logoImages()).toEqual([]);
  });
});

describe("ReQrcode 外观与交互", () => {
  beforeEach(setupQrcodeEnv);
  afterEach(() => {
    unmountAll();
    vi.unstubAllGlobals();
  });

  it("容器为跟随 width 的正方形，画布点击发出 click", async () => {
    const pane = mountQrcode({ width: 160 });
    await rendered();

    const root = pane.wrapper.find(".qrcode");
    expect(root.attributes("style")).toContain("width: 160px");
    expect(root.attributes("style")).toContain("height: 160px");
    expect(root.classes()).toContain("inline-block");
    expect(root.attributes("data-loading")).toBe("false");

    await pane.wrapper.find("canvas").trigger("click");
    expect(pane.wrapper.emitted("click")).toEqual([[]]);
    expect(pane.wrapper.emitted("disabled-click")).toBeUndefined();
  });

  it("未过期时不渲染遮罩", () => {
    const pane = mountQrcode();

    expect(pane.wrapper.find(".qrcode--disabled").exists()).toBe(false);
  });

  it("过期时覆盖遮罩：显示提示文案与刷新图标，点击发出 disabled-click", async () => {
    const pane = mountQrcode({ disabled: true, disabledText: "二维码已过期" });

    const mask = pane.wrapper.find(".qrcode--disabled");
    expect(mask.exists()).toBe(true);
    expect(mask.text()).toBe("二维码已过期");

    const icon = mask.find("[data-icon='refresh']");
    expect(icon.attributes("data-width")).toBe("30");
    expect(icon.attributes("data-color")).toBe("var(--el-color-primary)");

    await mask.trigger("click");
    expect(pane.wrapper.emitted("disabled-click")).toEqual([[]]);
  });
});
