import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

import type {
  DashboardCard,
  DashboardItem
} from "@/extensions/dataset/api/dataset/datasets";
import { useDashboardEditSession } from "../useDashboardEditSession";

/**
 * 仪表盘编辑会话：进出编辑态的 dirty 守卫、草稿增删、保存提交与切盘收口。
 * 页面行为不变前提下，钩子把「取消不丢草稿」「切盘前确认」两条守卫口径统一。
 */

const state = vi.hoisted(() => ({
  confirmLeave: vi.fn(),
  partialUpdate: vi.fn(),
  message: vi.fn()
}));

vi.mock("@/hooks/useDesignerGuard", () => ({
  useDesignerGuard: () => ({ confirmLeave: state.confirmLeave })
}));
vi.mock("@/utils/message", () => ({ message: state.message }));
vi.mock("@/extensions/dataset/api/dataset/datasets", () => ({
  dashboardApi: { partialUpdate: state.partialUpdate }
}));
vi.mock("../dashboardActions", async importOriginal => {
  const actual = await importOriginal<typeof import("../dashboardActions")>();
  return {
    ...actual,
    createDraftSortable: () => ({ init: vi.fn(), destroy: vi.fn() })
  };
});

const t = (key: string) => key;

function card(id: string): DashboardCard {
  return { id, dataset: "ds-a", title: id, chart_type: "bar" };
}

function makeView(cards: DashboardCard[] = [card("c1"), card("c2")]) {
  const dashboards = ref<DashboardItem[]>([
    { pk: "d1", name: "看板", visibility: "shared", layout: cards }
  ]);
  const current = ref<DashboardItem | null>(dashboards.value[0]);
  const setSwitchGuard = vi.fn();
  return {
    dashboards,
    current,
    setSwitchGuard,
    view: { current, dashboards, setSwitchGuard }
  };
}

beforeEach(() => {
  state.confirmLeave.mockReset();
  state.partialUpdate.mockReset();
  state.message.mockReset();
});

describe("进出编辑态", () => {
  it("无改动退出不弹确认，直接回到浏览态", async () => {
    const { view, setSwitchGuard } = makeView();
    const edit = useDashboardEditSession({ t, view });

    await edit.onToggleEdit();
    expect(edit.editing.value).toBe(true);
    expect(edit.layout.value.map(item => item.id)).toEqual(["c1", "c2"]);

    await edit.onToggleEdit();
    expect(edit.editing.value).toBe(false);
    expect(state.confirmLeave).not.toHaveBeenCalled();
    // 切盘收口钩子由编辑态注册（展示态在切换前调用）
    expect(setSwitchGuard).toHaveBeenCalledTimes(1);
  });

  it("草稿有改动时退出编辑需确认：取消保持编辑态，确认才退出", async () => {
    const { view } = makeView();
    const edit = useDashboardEditSession({ t, view });
    await edit.onToggleEdit();
    edit.removeCard("c1");
    expect(edit.dirty.value).toBe(true);

    state.confirmLeave.mockResolvedValueOnce(false);
    await edit.onToggleEdit();
    expect(edit.editing.value).toBe(true);

    state.confirmLeave.mockResolvedValueOnce(true);
    await edit.onToggleEdit();
    expect(edit.editing.value).toBe(false);
  });
});

describe("切盘收口守卫", () => {
  it("草稿有改动且用户取消时返回 false（保持当前盘）", async () => {
    const { view, setSwitchGuard } = makeView();
    const edit = useDashboardEditSession({ t, view });
    await edit.onToggleEdit();
    edit.removeCard("c2");

    const guard = setSwitchGuard.mock.calls[0][0] as () => Promise<
      boolean | void
    >;
    state.confirmLeave.mockResolvedValueOnce(false);
    expect(await guard()).toBe(false);
    expect(edit.editing.value).toBe(true);

    state.confirmLeave.mockResolvedValueOnce(true);
    expect(await guard()).not.toBe(false);
    expect(edit.editing.value).toBe(false);
  });
});

describe("保存与卡片增删", () => {
  it("保存成功后回写清单并退出编辑；失败保留编辑态并提示", async () => {
    const { view, current, dashboards } = makeView();
    const edit = useDashboardEditSession({ t, view });
    await edit.onToggleEdit();
    edit.removeCard("c1");

    const saved: DashboardItem = {
      pk: "d1",
      name: "看板",
      visibility: "shared",
      layout: [card("c2")],
      is_owner: true
    };
    state.partialUpdate.mockResolvedValueOnce({ code: 1000, data: saved });
    await edit.saveLayout();

    expect(state.partialUpdate).toHaveBeenCalledWith("d1", {
      layout: [card("c2")]
    });
    expect(dashboards.value[0]).toEqual(saved);
    expect(current.value).toEqual(saved);
    expect(edit.editing.value).toBe(false);
    expect(state.message).toHaveBeenCalledWith("dashboard.saveOk", {
      type: "success"
    });

    await edit.onToggleEdit();
    state.partialUpdate.mockResolvedValueOnce({ code: 1003, detail: "no" });
    edit.removeCard("c2");
    await edit.saveLayout();
    expect(edit.editing.value).toBe(true);
    expect(state.message).toHaveBeenLastCalledWith("no", { type: "error" });
  });

  it("卡片上限按当前布局长度判定（达到后禁用添加卡片）", () => {
    const few = useDashboardEditSession({ t, view: makeView().view });
    expect(few.cardLimitReached.value).toBe(false);

    const full = useDashboardEditSession({
      t,
      view: makeView(
        Array.from({ length: 24 }, (_unused, index) => card(`c${index}`))
      ).view
    });
    expect(full.cardLimitReached.value).toBe(true);
  });
});
