import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("vue-i18n", async importOriginal => {
  const actual = await importOriginal<typeof import("vue-i18n")>();
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key })
  };
});

import type { ScreenLayoutPane } from "@/extensions/dataset/api/dataset/analysis";
import type { DashboardCard } from "@/extensions/dataset/api/dataset/datasets";
import ScreenPane from "../ScreenPane.vue";

/**
 * 窗格内容按类型分派后的对外契约：`data-testid` / `data-pane-type` 与
 * 内容文案不变（投屏与设计器共用这些选择器）。
 */

const pane = (over: Partial<ScreenLayoutPane> = {}) =>
  ({
    pk: "p1",
    type: "text",
    x: 0,
    y: 0,
    w: 3,
    h: 2,
    ...over
  }) as ScreenLayoutPane;

/** 单测环境不注册 Element Plus：设计态操作件（el-button）用空壳替代 */
const mountPane = (props: {
  pane: ScreenLayoutPane;
  cards?: DashboardCard[];
  clock?: string;
  dashboardName?: string;
}) =>
  mount(ScreenPane, {
    props,
    global: { stubs: { ElButton: true } }
  });

describe("ScreenPane 内容分派", () => {
  it("文本窗格：内容由文本子组件渲染，id 与文本不变", () => {
    const wrapper = mountPane({ pane: pane({ text: "画布标题" }) });

    expect(wrapper.attributes("data-pane-type")).toBe("text");
    expect(wrapper.get('[data-testid="pane-text"]').text()).toBe("画布标题");
  });

  it("时钟窗格：父级下发的时钟文本原样渲染", () => {
    const wrapper = mountPane({
      pane: pane({ type: "clock" }),
      clock: "08:30:00"
    });

    expect(wrapper.attributes("data-pane-type")).toBe("clock");
    expect(wrapper.get('[data-testid="pane-clock"]').text()).toBe("08:30:00");
  });

  it("时钟窗格：时钟未就绪时给占位", () => {
    const wrapper = mountPane({ pane: pane({ type: "clock" }) });

    expect(wrapper.get('[data-testid="pane-clock"]').text()).toBe("--:--:--");
  });

  it("仪表盘窗格无可见卡片：渲染空态提示", () => {
    const wrapper = mountPane({
      pane: pane({ type: "dashboard", dashboard: "d1" }),
      cards: []
    });

    expect(wrapper.get('[data-testid="pane-empty"]').text()).toBe(
      "dataScreen.paneNoCard"
    );
  });

  it("窗格标题：优先取载荷标题，缺省回落到仪表盘名", () => {
    const wrapper = mountPane({
      pane: pane({ type: "dashboard", dashboard: "d1" }),
      dashboardName: "看板一"
    });

    expect(wrapper.get(".screen-pane__title").text()).toBe("看板一");
  });
});
