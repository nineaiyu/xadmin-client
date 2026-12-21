import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

import type {
  DashboardCard,
  DashboardItem
} from "@/extensions/dataset/api/dataset/datasets";
import { useDashboardToolbarActions } from "../useDashboardToolbarActions";

/**
 * 工具栏动作：数据集目录跳转按权限门控（无 list:DataDataset 直接不跳），
 * 弹窗 / 删除动作原样透传给各自 composable（页面不再重复接线）。
 */

const state = vi.hoisted(() => ({
  hasAuth: vi.fn(),
  push: vi.fn(),
  openCardSettings: vi.fn(),
  openCardDialog: vi.fn(),
  openCreateDashboard: vi.fn(),
  openDashboardSettings: vi.fn(),
  removeDashboard: vi.fn(),
  useCardDialog: vi.fn(),
  useDashboardDialogs: vi.fn(),
  useDashboardDelete: vi.fn()
}));

vi.mock("@/router/utils", () => ({ hasAuth: state.hasAuth }));
vi.mock("../useCardDialog", () => ({
  useCardDialog: (options: unknown) => {
    state.useCardDialog(options);
    return {
      openCardSettings: state.openCardSettings,
      openCardDialog: state.openCardDialog
    };
  }
}));
vi.mock("../useDashboardDialogs", () => ({
  useDashboardDialogs: (options: unknown) => {
    state.useDashboardDialogs(options);
    return {
      openCreateDashboard: state.openCreateDashboard,
      openDashboardSettings: state.openDashboardSettings
    };
  }
}));
vi.mock("../useDashboardDelete", () => ({
  useDashboardDelete: (options: unknown) => {
    state.useDashboardDelete(options);
    return { removeDashboard: state.removeDashboard };
  }
}));

const t = (key: string) => key;

const updateDraft = (updater: (layout: DashboardCard[]) => DashboardCard[]) =>
  updater([]);

function setup() {
  const current = ref<DashboardItem | null>({
    pk: "d1",
    name: "看板",
    visibility: "shared",
    layout: []
  });
  const dashboards = ref<DashboardItem[]>(current.value ? [current.value] : []);
  const loadDashboards = vi.fn(async () => undefined);
  const syncDashboardQuery = vi.fn();
  const router = { push: state.push } as never;
  const view = {
    current,
    dashboards,
    datasets: ref([]),
    loadDashboards,
    syncDashboardQuery
  };
  const actions = useDashboardToolbarActions({
    t,
    router,
    view,
    edit: { updateDraft }
  });
  return { actions, view, loadDashboards, syncDashboardQuery };
}

beforeEach(() => {
  Object.values(state).forEach(item => item.mockReset());
});

describe("goDatasetPage 权限门控", () => {
  it("有 list:DataDataset 权限时跳到数据集列表页（URL 命名空间映射不变）", () => {
    state.hasAuth.mockReturnValue(true);
    const { actions } = setup();

    expect(actions.canManageDatasets.value).toBe(true);
    actions.goDatasetPage();
    expect(state.hasAuth).toHaveBeenCalledWith("list:DataDataset");
    expect(state.push).toHaveBeenCalledWith("/analysis/dataset/index");
  });

  it("无权限时不跳转", () => {
    state.hasAuth.mockReturnValue(false);
    const { actions } = setup();

    expect(actions.canManageDatasets.value).toBe(false);
    actions.goDatasetPage();
    expect(state.push).not.toHaveBeenCalled();
  });
});

describe("动作透传", () => {
  it("卡片弹窗、仪表盘新建/设置/删除均指向对应 composable", () => {
    state.hasAuth.mockReturnValue(true);
    const { actions, view, loadDashboards, syncDashboardQuery } = setup();

    expect(actions.openCardSettings).toBe(state.openCardSettings);
    expect(actions.openCardDialog).toBe(state.openCardDialog);
    expect(actions.openCreateDashboard).toBe(state.openCreateDashboard);
    expect(actions.openDashboardSettings).toBe(state.openDashboardSettings);
    expect(actions.removeDashboard).toBe(state.removeDashboard);

    // 弹窗拿到的是页面同一份引用（草稿更新 / 清单重载 / 地址栏回写）
    const cardDialogOptions = state.useCardDialog.mock.calls[0][0] as {
      datasets: unknown;
      updateDraft: unknown;
    };
    expect(cardDialogOptions.datasets).toBe(view.datasets);
    expect(cardDialogOptions.updateDraft).toBe(updateDraft);
    const dialogOptions = state.useDashboardDialogs.mock.calls[0][0] as {
      reload: unknown;
      syncQuery: unknown;
    };
    expect(dialogOptions.reload).toBe(loadDashboards);
    expect(dialogOptions.syncQuery).toBe(syncDashboardQuery);
  });
});
