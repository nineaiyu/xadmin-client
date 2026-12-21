import { describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";

import type {
  DashboardCard,
  DashboardItem,
  DatasetItem
} from "@/extensions/dataset/api/dataset/datasets";
import { useDashboardCardActions } from "../useDashboardCardActions";

/**
 * 卡片浏览态交互：点维度值同时开下钻与联动，联动变化才整盘刷新；
 * 清除 / 进编辑态 / 切盘三条复位路径必须连带重拉或复位，不留错位现场。
 */

function makeDataset(pk: string, columns: string[]): DatasetItem {
  return {
    pk,
    name: pk,
    description: "",
    bound_model: "",
    columns,
    filters: [],
    ordering: "",
    row_limit: 1000,
    config: {},
    visibility: "shared"
  };
}

const SOURCE: DashboardCard = {
  id: "card-1",
  dataset: "ds-a",
  title: "分布",
  chart_type: "bar",
  group_by: "category"
};

const OTHER: DashboardCard = {
  id: "card-2",
  dataset: "ds-a",
  title: "同集卡",
  chart_type: "pie",
  group_by: "category"
};

function setup() {
  const datasets = ref<DatasetItem[]>([makeDataset("ds-a", ["category"])]);
  const current = ref<DashboardItem | null>({
    pk: "d1",
    name: "看板",
    visibility: "shared",
    layout: [SOURCE, OTHER]
  });
  const editing = ref(false);
  const refreshCards = vi.fn();
  const actions = useDashboardCardActions({
    view: { datasets, current, refreshCards },
    edit: { editing }
  });
  return { actions, current, editing, refreshCards };
}

describe("点击维度值", () => {
  it("带 raw 的点击：开下钻抽屉 + 联动生效 + 整盘刷新一次", () => {
    const { actions, refreshCards } = setup();

    actions.onCardPoint(SOURCE, { name: "小说", raw: 0 });

    expect(actions.drillVisible.value).toBe(true);
    expect(actions.drillCard.value).toEqual(SOURCE);
    expect(actions.drillFilter.value).toEqual({
      field: "category",
      label: "小说",
      value: 0
    });
    expect(actions.linkage.value?.sourceTitle).toBe("分布");
    expect(actions.payloadFor(OTHER)).toEqual({ field: "category", value: 0 });
    expect(refreshCards).toHaveBeenCalledTimes(1);
  });

  it("同一维度值重复点击不再刷新，但下钻仍打开", () => {
    const { actions, refreshCards } = setup();
    actions.onCardPoint(SOURCE, { name: "小说", raw: 0 });
    refreshCards.mockClear();
    actions.drillVisible.value = false;

    actions.onCardPoint(SOURCE, { name: "小说", raw: 0 });
    expect(refreshCards).not.toHaveBeenCalled();
    expect(actions.drillVisible.value).toBe(true);
    expect(actions.drillCard.value).toEqual(SOURCE);
  });

  it("趋势序列（无 raw）只下钻不联动、不刷新", () => {
    const { actions, refreshCards } = setup();

    actions.onCardPoint(SOURCE, { name: "2026-10" });

    expect(actions.drillFilter.value).toBeNull();
    expect(actions.linkage.value).toBeNull();
    expect(refreshCards).not.toHaveBeenCalled();
  });
});

describe("联动复位", () => {
  it("清除联动并复位到全量视图（连带重拉）", () => {
    const { actions, refreshCards } = setup();
    actions.onCardPoint(SOURCE, { name: "小说", raw: 0 });
    refreshCards.mockClear();

    actions.onClearLinkage();

    expect(actions.linkage.value).toBeNull();
    expect(actions.payloadFor(OTHER)).toBeNull();
    expect(refreshCards).toHaveBeenCalledTimes(1);
  });

  it("进入编辑态清联动并重拉；无联动时进入编辑态不重拉", async () => {
    const { actions, editing, refreshCards } = setup();

    editing.value = true;
    await nextTick();
    expect(refreshCards).not.toHaveBeenCalled();

    editing.value = false;
    await nextTick();
    actions.onCardPoint(SOURCE, { name: "小说", raw: 0 });
    refreshCards.mockClear();

    editing.value = true;
    await nextTick();
    expect(actions.linkage.value).toBeNull();
    expect(refreshCards).toHaveBeenCalledTimes(1);
  });

  it("切换仪表盘只复位联动，不额外重拉（切盘本身会重取）", async () => {
    const { actions, current, refreshCards } = setup();
    actions.onCardPoint(SOURCE, { name: "小说", raw: 0 });
    refreshCards.mockClear();

    current.value = {
      pk: "d2",
      name: "看板二",
      visibility: "shared",
      layout: []
    };
    await nextTick();

    expect(actions.linkage.value).toBeNull();
    expect(refreshCards).not.toHaveBeenCalled();
  });
});
