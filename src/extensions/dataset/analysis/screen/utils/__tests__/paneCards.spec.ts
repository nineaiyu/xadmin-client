import { computed } from "vue";
import { describe, expect, it, vi } from "vitest";
import type { ScreenLayoutPane } from "@/extensions/dataset/api/dataset/analysis";
import type { DashboardCard } from "@/extensions/dataset/api/dataset/datasets";
import { usePaneCards } from "../paneCards";

/**
 * 画布窗格的卡片数据动作：句柄收集 / 刷新口径 / 指标卡合成。
 *
 * 核心回归：窗格卡片列表变化或窗格卸载时，模板 ref 以 null 回调——句柄必须删除；
 * 定时刷新走静默口径（不闪骨架），设计器手动刷新保留加载反馈；指标卡合成卡要把
 * 窗格保存的分组 / 时间桶透传给 ChartCard（HTTP 重拉与 WS 推送帧同口径）。
 */

const PANE: ScreenLayoutPane = {
  pk: "p1",
  type: "metric",
  x: 0,
  y: 0,
  w: 6,
  h: 4,
  dataset: "ds-1",
  metric: "sum",
  value_field: "amount"
};

/** 仪表盘窗格：卡片来自所属仪表盘（逐卡刷新的口径） */
const DASH_PANE: ScreenLayoutPane = {
  pk: "p2",
  type: "dashboard",
  dashboard: "d1",
  x: 0,
  y: 0,
  w: 12,
  h: 6
};

const CARD: DashboardCard = {
  id: "c1",
  dataset: "ds-1",
  title: "A",
  chart_type: "bar",
  group_by: "gender"
};

const setup = (pane: ScreenLayoutPane = PANE, cards?: DashboardCard[]) =>
  usePaneCards({
    pane: computed(() => pane),
    cards: computed(() => cards),
    paneTitle: computed(() => "窗格")
  });

describe("usePaneCards 句柄与刷新口径", () => {
  it("ref 回调为 null（卡列表变化 / 卸载）时删除失效句柄", () => {
    const { setCardRef, refresh } = setup(DASH_PANE, [CARD]);
    const setRef = setCardRef("c1");
    const loadData = vi.fn();

    setRef({ loadData });
    setRef(null);
    refresh();
    expect(loadData).not.toHaveBeenCalled();
  });

  it("设计器手动刷新：缺省口径保留骨架", () => {
    const { setCardRef, refresh } = setup(DASH_PANE, [CARD]);
    const loadData = vi.fn();
    setCardRef("c1")({ loadData });

    refresh();

    expect(loadData).toHaveBeenCalledWith(undefined);
  });

  it("定时 / 远程刷新：静默重拉", () => {
    const { setCardRef, refresh } = setup(DASH_PANE, [CARD]);
    const loadData = vi.fn();
    setCardRef("c1")({ loadData });

    refresh(true);

    expect(loadData).toHaveBeenCalledWith({ silent: true });
  });
});

describe("usePaneCards 指标卡合成", () => {
  it("合成卡携带窗格 id 与聚合配置", () => {
    const { innerCards } = setup();
    expect(innerCards.value).toHaveLength(1);
    expect(innerCards.value[0]).toMatchObject({
      id: "p1",
      dataset: "ds-1",
      chart_type: "metric",
      metric: "sum",
      value_field: "amount",
      title: "窗格"
    });
  });

  it("窗格保存的分组 / 时间桶原样透传（未配置时为空）", () => {
    const grouped = setup({
      ...PANE,
      ...{ group_by: "created_at", date_trunc: "month" }
    } as ScreenLayoutPane);
    expect(grouped.innerCards.value[0].group_by).toBe("created_at");
    expect(grouped.innerCards.value[0].date_trunc).toBe("month");

    const plain = setup();
    expect(plain.innerCards.value[0].group_by).toBeUndefined();
    expect(plain.innerCards.value[0].date_trunc).toBeUndefined();
  });

  it("非本窗格卡片的数据帧不应用", () => {
    const { applyCardData } = setup();
    expect(applyCardData("other", { kind: "aggregate" })).toBe(false);
    expect(applyCardData("p1", { kind: "aggregate", data: {} })).toBe(true);
  });
});
