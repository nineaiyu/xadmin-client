import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DashboardItem } from "@/extensions/dataset/api/dataset/datasets";
import { useDashboardView } from "../useDashboardView";

/**
 * 仪表盘展示态 hook 特征测试：钉住返回面键顺序、清单加载/分享定位/错误态、
 * 切换守卫时序、分享链接复制与数据集名回退。
 */

const state = vi.hoisted(() => ({
  fetchList: vi.fn(),
  fetchDatasets: vi.fn(),
  syncQuery: vi.fn(),
  copyText: vi.fn(),
  message: vi.fn()
}));

vi.mock("../dashboardViewState", async importOriginal => {
  const actual = await importOriginal<typeof import("../dashboardViewState")>();
  return {
    ...actual,
    fetchDashboardList: (...args: never[]) => state.fetchList(...args),
    fetchDashboardDatasets: (...args: never[]) => state.fetchDatasets(...args),
    syncDashboardQuery: (...args: never[]) => state.syncQuery(...args)
  };
});
vi.mock("@/utils/clipboard", () => ({ copyText: state.copyText }));
vi.mock("@/utils/message", () => ({ message: state.message }));

const t = (key: string) => key;

function dashboard(pk: string, name = pk): DashboardItem {
  return { pk, name } as never;
}

function setup(sharedPk?: string) {
  state.syncQuery.mockReset();
  const route = {
    path: "/dashboard",
    query: sharedPk ? { pk: sharedPk } : {}
  } as never;
  const router = {
    replace: vi.fn(),
    resolve: vi.fn(() => ({ href: "/dashboard?pk=b" }))
  } as never;
  const view = useDashboardView({ t, route, router });
  return { view, route, router };
}

beforeEach(() => {
  state.fetchList.mockReset();
  state.fetchDatasets.mockReset();
  state.copyText.mockReset();
  state.message.mockReset();
});

describe("useDashboardView 返回面", () => {
  it("键集与顺序固定", () => {
    const { view } = setup();
    expect(Object.keys(view)).toEqual([
      "current",
      "dashboards",
      "datasetName",
      "datasets",
      "loadDashboards",
      "loadDatasets",
      "loading",
      "loadFailed",
      "loadError",
      "refreshCards",
      "refreshKey",
      "refreshSilent",
      "selectDashboard",
      "setSwitchGuard",
      "shareDashboard",
      "syncDashboardQuery"
    ]);
  });
});

describe("loadDashboards", () => {
  it("全量清单 + ?pk= 分享定位并回写地址栏", async () => {
    state.fetchList.mockResolvedValue([dashboard("a"), dashboard("b")]);
    const { view } = setup("b");

    expect(view.loading.value).toBe(false);
    const pending = view.loadDashboards();
    expect(view.loading.value).toBe(true);
    await pending;

    expect(view.dashboards.value.map(item => item.pk)).toEqual(["a", "b"]);
    expect(view.current.value?.pk).toBe("b");
    expect(view.loading.value).toBe(false);
    expect(view.loadFailed.value).toBe(false);
    expect(state.syncQuery).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      "b"
    );
  });

  it("?pk= 未命中回落首个；空清单不选中不回写", async () => {
    state.fetchList.mockResolvedValue([dashboard("a")]);
    const first = setup("missing");
    await first.view.loadDashboards();
    expect(first.view.current.value?.pk).toBe("a");

    state.fetchList.mockResolvedValue([]);
    state.syncQuery.mockReset();
    const empty = setup("a");
    await empty.view.loadDashboards();
    expect(empty.view.current.value).toBeNull();
    expect(state.syncQuery).not.toHaveBeenCalled();
  });

  it("已有选中盘时重载不改变当前盘", async () => {
    state.fetchList.mockResolvedValue([dashboard("a"), dashboard("b")]);
    const { view } = setup("a");
    await view.loadDashboards();
    expect(view.current.value?.pk).toBe("a");

    state.syncQuery.mockReset();
    state.fetchList.mockResolvedValue([dashboard("c")]);
    await view.loadDashboards();
    expect(view.current.value?.pk).toBe("a");
    expect(state.syncQuery).not.toHaveBeenCalled();
  });

  it("清单失败进入错误态并给出重试文案", async () => {
    state.fetchList.mockRejectedValue(new Error("network"));
    const { view } = setup();
    await view.loadDashboards();

    expect(view.loadFailed.value).toBe(true);
    expect(view.loadError.value).toBe("dashboard.loadFailed");
    expect(view.loading.value).toBe(false);
    expect(view.dashboards.value).toEqual([]);
  });
});

describe("loadDatasets", () => {
  it("失败返回 null 时警告提示且保留原目录", async () => {
    state.fetchDatasets.mockResolvedValue(null);
    const { view } = setup();
    await view.loadDatasets();
    expect(state.message).toHaveBeenCalledWith("dashboard.datasetsLoadFailed", {
      type: "warning"
    });
    expect(view.datasets.value).toEqual([]);
  });

  it("成功写入数据集目录", async () => {
    const rows = [{ pk: "d1", name: "订单" }] as never;
    state.fetchDatasets.mockResolvedValue(rows);
    const { view } = setup();
    await view.loadDatasets();
    expect(view.datasets.value).toEqual(rows);
  });
});

describe("selectDashboard / 切换守卫", () => {
  it("守卫返回 false 时保持当前盘", async () => {
    state.fetchList.mockResolvedValue([dashboard("a"), dashboard("b")]);
    const { view } = setup("a");
    await view.loadDashboards();
    state.syncQuery.mockReset();

    const guard = vi.fn(() => false);
    view.setSwitchGuard(guard);
    await view.selectDashboard("b");

    expect(guard).toHaveBeenCalledTimes(1);
    expect(view.current.value?.pk).toBe("a");
    expect(state.syncQuery).not.toHaveBeenCalled();
  });

  it("守卫放行后切换并回写；未命中的 pk 置空", async () => {
    state.fetchList.mockResolvedValue([dashboard("a"), dashboard("b")]);
    const { view } = setup("a");
    await view.loadDashboards();
    view.setSwitchGuard(() => undefined);
    state.syncQuery.mockReset();

    await view.selectDashboard("b");
    expect(view.current.value?.pk).toBe("b");
    expect(state.syncQuery).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      "b"
    );

    await view.selectDashboard("missing");
    expect(view.current.value).toBeNull();
    expect(state.syncQuery).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      undefined
    );
  });
});

describe("shareDashboard", () => {
  it("无选中盘不复制；有选中盘时复制绝对链接并回写 pk", async () => {
    state.fetchList.mockResolvedValue([dashboard("b")]);
    const { view } = setup("b");
    await view.loadDashboards();

    await view.shareDashboard();
    expect(state.copyText).toHaveBeenCalledWith(
      expect.stringContaining("/dashboard?pk=b"),
      { failureFallbackText: expect.stringContaining("/dashboard?pk=b") }
    );
    expect(state.syncQuery).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      "b"
    );
  });

  it("current 为空时直接返回", async () => {
    const { view } = setup();
    await view.shareDashboard();
    expect(state.copyText).not.toHaveBeenCalled();
  });
});

describe("datasetName / refreshCards / syncDashboardQuery", () => {
  it("数据集名按 pk 查目录，缺失回退 pk", async () => {
    const { view } = setup();
    view.datasets.value = [
      { pk: "d1", name: "订单" },
      { pk: "d2", name: "客户" }
    ] as never;
    expect(view.datasetName("d1")).toBe("订单");
    expect(view.datasetName("missing")).toBe("missing");
  });

  it("refreshCards 自增刷新令牌", () => {
    const { view } = setup();
    expect(view.refreshKey.value).toBe(0);
    view.refreshCards();
    expect(view.refreshKey.value).toBe(1);
    view.refreshCards();
    expect(view.refreshKey.value).toBe(2);
  });

  it("静默标记随令牌下发：自动刷新不下骨架，手动刷新复位骨架", () => {
    const { view } = setup();
    // 缺省（工具栏手动刷新）保留加载反馈
    view.refreshCards();
    expect(view.refreshSilent.value).toBe(false);

    view.refreshCards({ silent: true });
    expect(view.refreshSilent.value).toBe(true);
    expect(view.refreshKey.value).toBe(2);
  });

  it("syncDashboardQuery 以当前选中盘回写", async () => {
    state.fetchList.mockResolvedValue([dashboard("b")]);
    const { view } = setup("b");
    await view.loadDashboards();
    state.syncQuery.mockReset();
    view.syncDashboardQuery();
    expect(state.syncQuery).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      "b"
    );
  });
});
