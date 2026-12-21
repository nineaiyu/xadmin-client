import { computed } from "vue";
import { describe, expect, it, vi } from "vitest";
import type {
  DashboardCard,
  DashboardItem
} from "@/extensions/dataset/api/dataset/datasets";
import type { ScreenDataPayload } from "@/utils/websocket/protocol";
import { useScreenCards } from "../useScreenCards";

/**
 * 投屏页的卡片 / 窗格句柄收集与数据帧应用。
 *
 * 核心回归：模板 ref 卸载 / 轮播切页时以 null 回调，句柄必须随之删除（只写不删会
 * 让旧看板的失效句柄一直留在表里，定时刷新与帧注入打到已卸载的组件上）；定时刷新
 * 走静默口径（不闪骨架），手动刷新保留加载反馈。
 */

const CARD: DashboardCard = {
  id: "c1",
  dataset: "ds-1",
  title: "卡片",
  chart_type: "bar",
  group_by: "gender"
};

const DASHBOARD: DashboardItem = {
  pk: "d1",
  name: "看板",
  visibility: "shared",
  layout: [CARD]
};

const setup = (isStage = false) =>
  useScreenCards({
    isStage: computed(() => isStage),
    currentCards: computed(() => [CARD]),
    currentDashboard: computed(() => DASHBOARD)
  });

describe("useScreenCards 句柄收集", () => {
  it("ref 回调为 null（卸载 / 切页）时删除失效句柄", () => {
    const { cardRefs, setCardRef } = setup();
    const setRef = setCardRef("c1");

    setRef({ loadData: vi.fn() });
    expect(cardRefs.value.c1).toBeTruthy();

    setRef(null);
    expect(cardRefs.value).not.toHaveProperty("c1");
  });

  it("轮播刷新：卡片按静默口径重拉（不闪骨架）", () => {
    const { setCardRef, refreshVisible } = setup();
    const loadData = vi.fn();
    setCardRef("c1")({ loadData });

    refreshVisible();

    expect(loadData).toHaveBeenCalledWith({ silent: true });
  });

  it("画布刷新：窗格句柄同样走静默口径", () => {
    const { setPaneRef, refreshVisible } = setup(true);
    const refresh = vi.fn();
    setPaneRef("p1")({ refresh });

    refreshVisible();

    expect(refresh).toHaveBeenCalledWith(true);
  });
});

describe("useScreenCards 数据帧注入", () => {
  const frame = (overrides: Partial<ScreenDataPayload>): ScreenDataPayload => ({
    screen: "s1",
    dashboard: "d1",
    rev: 1,
    cards: [],
    errors: [],
    ts: 0,
    ...overrides
  });

  it("按 card id 分发推送帧（句柄删除后不再命中）", () => {
    const { setCardRef, applyScreenData } = setup();
    const applyData = vi.fn();
    setCardRef("c1")({ applyData });

    applyScreenData(
      frame({
        cards: [{ card: "c1", kind: "aggregate", data: { series: [] } }],
        errors: [{ card: "c1", detail: "无权限" }]
      })
    );

    expect(applyData).toHaveBeenCalledTimes(2);
    expect(applyData).toHaveBeenLastCalledWith({
      card: "c1",
      detail: "无权限"
    });

    setCardRef("c1")(null);
    applyScreenData(
      frame({ cards: [{ card: "c1", kind: "aggregate", data: {} }] })
    );
    expect(applyData).toHaveBeenCalledTimes(2);
  });

  it("帧属其他看板时轮播态不应用", () => {
    const { setCardRef, applyScreenData } = setup();
    const applyData = vi.fn();
    setCardRef("c1")({ applyData });

    applyScreenData(
      frame({
        dashboard: "other",
        cards: [{ card: "c1", kind: "aggregate", data: {} }]
      })
    );

    expect(applyData).not.toHaveBeenCalled();
  });
});
