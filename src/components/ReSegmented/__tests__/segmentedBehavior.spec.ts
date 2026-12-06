import { h } from "vue";
import { afterEach, describe, expect, it } from "vitest";

import { Z_INDEX } from "@/utils/zIndex";
import {
  OPTIONS,
  mountSegmented,
  settle,
  unmountAll,
  type SegmentedFixture
} from "./segmentedHarness";

/** 滑块的内联样式 */
const thumbStyle = (pane: SegmentedFixture) =>
  pane.thumb().attributes("style") ?? "";

describe("ReSegmented 选中滑块", () => {
  afterEach(unmountAll);

  it("挂载后按选中项的宽度与偏移定位并显示", async () => {
    const pane = mountSegmented({ modelValue: 1 });
    // 首帧先隐藏，等量到选中项的几何再出现
    expect(thumbStyle(pane)).toContain("display: none");

    pane.layout(1, { width: 72, left: 60 });
    await settle();

    expect(thumbStyle(pane)).toContain("width: 72px");
    expect(thumbStyle(pane)).toContain("transform: translateX(60px)");
    expect(thumbStyle(pane)).toContain("display: block");
  });

  it("选中项变化后滑块移到新位置", async () => {
    const pane = mountSegmented({ modelValue: 0 });
    pane.layout(0, { width: 60, left: 0 });
    pane.layout(1, { width: 72, left: 60 });
    await settle();
    expect(thumbStyle(pane)).toContain("width: 60px");
    expect(thumbStyle(pane)).toContain("transform: translateX(0px)");

    await pane.radios()[1].setValue();
    await settle();

    expect(thumbStyle(pane)).toContain("width: 72px");
    expect(thumbStyle(pane)).toContain("transform: translateX(60px)");
  });

  it("容器尺寸变化后按当前选中项重新定位", async () => {
    const pane = mountSegmented({ modelValue: 0 });
    pane.layout(0, { width: 60, left: 0 });
    await settle();
    expect(thumbStyle(pane)).toContain("width: 60px");

    // 容器变宽：选中项随之变宽
    pane.layout(0, { width: 120, left: 0 });
    await pane.resize();

    expect(thumbStyle(pane)).toContain("width: 120px");
  });
});

describe("ReSegmented 选中形态", () => {
  afterEach(unmountAll);

  it("非受控形态（modelValue 非数字）：点击只发 change、不回写，滑块不随点击移动", async () => {
    const pane = mountSegmented({ defaultValue: 1 }, OPTIONS.slice(0, 2));
    pane.layout(1, { width: 72, left: 60 });
    await settle();
    expect(thumbStyle(pane)).toContain("transform: translateX(60px)");

    await pane.radios()[0].setValue();
    await settle();

    expect(pane.wrapper.emitted("change")).toHaveLength(1);
    expect(pane.wrapper.emitted("update:modelValue")).toBeUndefined();
    // 原生 radio 的勾选由浏览器移到被点项；组件的选中滑块仍停在 defaultValue
    expect(pane.radios()[0].element.checked).toBe(true);
    expect(thumbStyle(pane)).toContain("transform: translateX(60px)");
  });

  it("受控更新后 radio 的选中态跟随", async () => {
    const pane = mountSegmented({ modelValue: 0 });

    await pane.radios()[1].setValue();

    expect(pane.radios().map(radio => radio.element.checked)).toEqual([
      false,
      true,
      false
    ]);
  });
});

describe("ReSegmented 悬停态", () => {
  afterEach(unmountAll);

  /** label 的内联样式 */
  const styleOf = (pane: SegmentedFixture, index: number) =>
    pane.labels()[index].attributes("style") ?? "";

  it("悬停未选中的可用项：浮起底色并提亮文字", async () => {
    const pane = mountSegmented({ modelValue: 1 });
    expect(styleOf(pane, 0)).not.toContain("background");

    await pane.labels()[0].trigger("mouseenter");

    expect(styleOf(pane, 0)).toContain("background: hsl(var(--fg) / 6%)");
    expect(styleOf(pane, 0)).toContain("color: hsl(var(--fg) / 88%)");
  });

  it("悬停当前选中项：只提亮文字，不浮起底色", async () => {
    const pane = mountSegmented({ modelValue: 1 });

    await pane.labels()[1].trigger("mouseenter");

    expect(styleOf(pane, 1)).not.toContain("background");
    expect(styleOf(pane, 1)).toContain("color: hsl(var(--fg) / 88%)");
  });

  it("悬停禁用项：底色与文字都不变", async () => {
    const pane = mountSegmented({ modelValue: 0 });

    await pane.labels()[2].trigger("mouseenter");

    expect(styleOf(pane, 2)).not.toContain("background");
    expect(styleOf(pane, 2)).not.toContain("color");
  });

  it("组件整体禁用：悬停没有任何反应", async () => {
    const pane = mountSegmented({ modelValue: 0, disabled: true });

    await pane.labels()[0].trigger("mouseenter");

    expect(styleOf(pane, 0)).not.toContain("background");
    expect(styleOf(pane, 0)).not.toContain("color");
  });

  it("移开后还原：未选中项回到默认，选中项保持提亮", async () => {
    const pane = mountSegmented({ modelValue: 1 });
    await pane.labels()[0].trigger("mouseenter");
    expect(styleOf(pane, 0)).toContain("background");

    await pane.labels()[0].trigger("mouseleave");

    expect(styleOf(pane, 0)).not.toContain("background");
    expect(styleOf(pane, 0)).not.toContain("color");
    expect(styleOf(pane, 1)).toContain("color: hsl(var(--fg) / 88%)");
  });
});

describe("ReSegmented 渲染", () => {
  afterEach(unmountAll);

  it("根节点类名：块级铺满与尺寸档位", () => {
    const plain = mountSegmented();
    expect(plain.wrapper.classes()).toEqual(["pure-segmented"]);

    const block = mountSegmented({ block: true, size: "large" });
    expect(block.wrapper.classes()).toEqual([
      "pure-segmented",
      "pure-segmented-block",
      "pure-segmented--large"
    ]);

    expect(mountSegmented({ size: "small" }).wrapper.classes()).toContain(
      "pure-segmented--small"
    );
  });

  it("禁用项带禁用类；组件整体禁用时所有项都带", () => {
    const pane = mountSegmented({ modelValue: 0 });
    expect(
      pane
        .labels()
        .map(label => label.classes())
        .map(classes => classes.includes("pure-segmented-item-disabled"))
    ).toEqual([false, false, true]);

    const all = mountSegmented({ modelValue: 0, disabled: true });
    expect(
      all
        .labels()
        .every(label =>
          label.classes().includes("pure-segmented-item-disabled")
        )
    ).toBe(true);
  });

  it("文案与图标：图标带属性、与文案同排时留间距，仅图标时间距为 0", () => {
    const pane = mountSegmented({ modelValue: 0 }, [
      { label: "首页", icon: "ep:home-filled", iconAttrs: { width: 16 } },
      { icon: "ep:set-up" }
    ]);
    /** 选项的文案区（图标与文案都在其中） */
    const content = (index: number) =>
      pane.labels()[index].find(".pure-segmented-item-label");

    // 图标 + 文案：图标带属性，与文案同排时留间距
    expect(content(0).text()).toBe("首页");
    expect(
      content(0)
        .find(".pure-segmented-item-icon [data-icon='ep:home-filled']")
        .exists()
    ).toBe(true);
    expect(
      content(0)
        .find(".pure-segmented-item-icon i")
        .attributes("data-icon-attrs")
    ).toBe('{"width":16}');
    expect(
      content(0).find(".pure-segmented-item-icon").attributes("style")
    ).toContain("margin-right: 6px");
    // 仅图标：没有文案，间距为 0
    expect(content(1).text()).toBe("");
    expect(
      content(1).find(".pure-segmented-item-icon").attributes("style")
    ).toContain("margin-right: 0px");
  });

  it("文案为函数时渲染其返回的节点，且不输出 aria-label", () => {
    const pane = mountSegmented({ modelValue: 0 }, [
      { label: () => h("b", { class: "fn-label" }, "动态文案") }
    ]);

    expect(pane.wrapper.find(".fn-label").text()).toBe("动态文案");
    expect(pane.radios()[0].attributes("aria-label")).toBeUndefined();
  });

  it("提示文案经 v-tippy 下发，层级取统一的浮层层级", () => {
    const pane = mountSegmented({ modelValue: 0 }, [
      { label: "列表", tip: "切换为列表视图" }
    ]);

    expect(
      pane.wrapper.find(".pure-segmented-item-label").attributes("data-tip")
    ).toBe(
      JSON.stringify({ content: "切换为列表视图", zIndex: Z_INDEX.tippy })
    );
  });
});
