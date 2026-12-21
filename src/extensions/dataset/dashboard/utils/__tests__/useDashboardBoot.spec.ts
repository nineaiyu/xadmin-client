import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

import { useDashboardBoot } from "../useDashboardBoot";

/**
 * 首屏引导：挂载即并行拉清单与数据集目录，渲染后给两个下拉补可访问名
 * （EP el-select 无 props 入口，缺名会被 a11y 用例判 serious）。
 */

const state = vi.hoisted(() => ({
  syncSelect: vi.fn()
}));

vi.mock("@/utils/tableA11y", () => ({
  syncSelectInputsA11y: state.syncSelect
}));

const t = (key: string) => key;

describe("useDashboardBoot", () => {
  it("并行加载清单与数据集目录，并为两个下拉补可访问名", async () => {
    const loadDashboards = vi.fn(async () => undefined);
    const loadDatasets = vi.fn(async () => undefined);

    const Demo = defineComponent({
      setup() {
        useDashboardBoot({ t, loadDashboards, loadDatasets });
        return () => h("div");
      }
    });
    mount(Demo);
    await vi.waitFor(() => expect(state.syncSelect).toHaveBeenCalledTimes(2));

    expect(loadDashboards).toHaveBeenCalledTimes(1);
    expect(loadDatasets).toHaveBeenCalledTimes(1);
    expect(state.syncSelect).toHaveBeenCalledWith(
      document.querySelector('[data-testid="dashboard-picker"]'),
      "dashboard.pickDashboard"
    );
    expect(state.syncSelect).toHaveBeenCalledWith(
      document.querySelector('[data-testid="dashboard-auto-refresh"]'),
      "dashboard.autoRefresh"
    );
  });
});
