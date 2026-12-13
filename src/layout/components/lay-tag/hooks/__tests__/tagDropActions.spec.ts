import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computed, defineComponent, ref } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import ExitFullscreen from "~icons/ri/fullscreen-exit-fill";
import Fullscreen from "~icons/ri/fullscreen-fill";
import type { RouteConfigs } from "../../../../types";

const mocks = vi.hoisted(() => ({
  refreshCurrentRoute: vi.fn(),
  handleAliveRoute: vi.fn(),
  tagStore: {
    isPinnedTag: vi.fn((_path: string) => false),
    handleTags: vi.fn(),
    togglePinnedTag: vi.fn()
  }
}));

vi.mock("@/plugins/i18n", () => ({ $t: (key: string) => key }));
vi.mock("@/router/utils", () => ({ handleAliveRoute: mocks.handleAliveRoute }));
vi.mock("@/utils/routeRefresh", () => ({
  refreshCurrentRoute: mocks.refreshCurrentRoute
}));
vi.mock("@/store/modules/multiTags", () => ({
  useMultiTagsStoreHook: () => mocks.tagStore
}));

import { setConfig } from "@/config";
import { useSettingStoreHook } from "@/store/modules/settings";
import { createTagsViews } from "@/layout/hooks/tagViewsConfig";
import { createTagDropActions } from "../tagDropActions";

// 测试态没有 getPlatformConfig 注入，用 setConfig 预置平台配置
setConfig({
  Title: "xadmin",
  FixedHeader: false,
  HiddenSideBar: false,
  SidebarStatus: true,
  Layout: "vertical",
  Theme: "light",
  EpThemeColor: "#409eff",
  MaxTagsLevel: 20,
  ResponsiveStorageNameSpace: "responsive-"
} as never);

const Blank = defineComponent({ render: () => null });

/** 建一条真实路由（当前页 /current?tab=2）并装配下拉命令 */
async function setup({
  open = ["/home", "/a", "/b"],
  fixedTags = [],
  topPath
}: {
  open?: string[];
  fixedTags?: { path?: string }[];
  topPath?: string;
} = {}) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/current", name: "current", component: Blank }]
  });
  // 先真实导航到当前页，再替换 push（命令内的跳转不应真的改变当前路由）
  await router.push({ path: "/current", query: { tab: "2" } });
  const push = vi.spyOn(router, "push").mockResolvedValue(undefined);
  const tags = ref<RouteConfigs[]>(open.map(path => ({ path, name: path })));
  const tagsViews = createTagsViews(9);
  const deps = {
    deleteMenu: vi.fn(),
    showMenuModel: vi.fn(),
    onContentFullScreen: vi.fn()
  };
  const { onClickDrop } = createTagDropActions({
    ctx: {
      route: router.currentRoute.value,
      router,
      multiTags: computed(() => tags.value),
      tagsViews,
      contentMaximized: computed(() => useSettingStoreHook().hiddenSideBar),
      onContentFullScreen: deps.onContentFullScreen
    },
    topPath,
    fixedTags,
    deleteMenu: deps.deleteMenu,
    showMenuModel: deps.showMenuModel
  });
  return {
    router,
    tags,
    push,
    onClickDrop,
    tagsViews,
    ...deps
  };
}

describe("标签下拉命令", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    mocks.tagStore.isPinnedTag.mockReset().mockReturnValue(false);
    useSettingStoreHook().hiddenSideBar = false;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("禁用项不执行任何命令，也不重算菜单", async () => {
    const { onClickDrop, deleteMenu, showMenuModel } = await setup();

    onClickDrop(1, { disabled: true });
    vi.runAllTimers();

    expect(deleteMenu).not.toHaveBeenCalled();
    expect(showMenuModel).not.toHaveBeenCalled();
  });

  it("0 刷新：按当前路由重刷", async () => {
    const { router, onClickDrop, showMenuModel } = await setup();

    onClickDrop(0, { disabled: false });

    expect(mocks.refreshCurrentRoute).toHaveBeenCalledWith(
      router,
      router.currentRoute.value
    );
    vi.runAllTimers();
    expect(showMenuModel).toHaveBeenCalledWith(
      "/current?tab=2",
      { tab: "2" },
      {}
    );
  });

  it.each([
    [1, undefined],
    [2, "left"],
    [3, "right"],
    [4, "other"]
  ] as const)("%i 关闭标签：以当前页为目标（模式 %s）", async (key, mode) => {
    const { router, onClickDrop, deleteMenu, showMenuModel } = await setup();

    onClickDrop(key, { disabled: false });

    // 关闭当前不带模式参数，按侧 / 其他带模式字符串
    const target = {
      path: "/current",
      value: undefined,
      meta: router.currentRoute.value.meta
    };
    expect(deleteMenu.mock.calls).toEqual([
      mode === undefined ? [target] : [target, mode]
    ]);
    vi.runAllTimers();
    expect(showMenuModel).toHaveBeenCalledTimes(1);
  });

  it("带右键选中项时以其路径 / 名称 / 查询 / 参数 / 元信息为目标", async () => {
    const { onClickDrop, deleteMenu } = await setup();
    const selectRoute = {
      path: "/system/user",
      name: "SystemUser",
      query: { page: 2 },
      params: { id: 7 },
      meta: { title: "用户" }
    };

    onClickDrop(1, { disabled: false }, selectRoute);

    expect(deleteMenu.mock.calls).toEqual([
      [
        {
          path: "/system/user",
          value: undefined,
          meta: { title: "用户" },
          name: "SystemUser",
          query: { page: 2 },
          params: { id: 7 }
        }
      ]
    ]);
  });

  it("5 关闭全部：保留路由级固定标签与已固定的标签，跳首页并清路由缓存", async () => {
    mocks.tagStore.isPinnedTag.mockImplementation(path => path === "/b");
    const { router, tags, push, onClickDrop } = await setup({
      open: ["/home", "/a", "/b", "/c"],
      fixedTags: [{ path: "/home" }, { path: "/not-open" }],
      topPath: "/welcome"
    });
    const kept = tags.value.filter(
      tag => tag.path !== "/a" && tag.path !== "/c"
    );

    onClickDrop(5, { disabled: false });

    expect(mocks.tagStore.handleTags).toHaveBeenCalledWith("equal", kept);
    expect(mocks.tagStore.isPinnedTag).toHaveBeenCalledWith("/home");
    expect(push).toHaveBeenCalledWith("/welcome");
    expect(mocks.handleAliveRoute).toHaveBeenCalledWith(
      router.currentRoute.value
    );
  });

  it("5 关闭全部：未配置首页路径时回到根路径", async () => {
    const { push, onClickDrop } = await setup();

    onClickDrop(5, { disabled: false });

    expect(push).toHaveBeenCalledWith("/");
  });

  it("6 内容区最大化：菜单项延迟切到「还原」；菜单显隐重算不被延迟阻塞", async () => {
    const { onClickDrop, tagsViews, onContentFullScreen, showMenuModel } =
      await setup();
    onContentFullScreen.mockImplementation(() => {
      useSettingStoreHook().hiddenSideBar = true;
    });
    expect(tagsViews[6].icon).toBe(Fullscreen);
    expect(tagsViews[6].text).toBe("buttons.maximize");

    onClickDrop(6, { disabled: false });

    expect(onContentFullScreen).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(0);
    expect(showMenuModel).toHaveBeenCalledTimes(1);
    expect(tagsViews[6].icon).toBe(Fullscreen);
    vi.advanceTimersByTime(100);
    expect(tagsViews[6].icon).toBe(ExitFullscreen);
    expect(tagsViews[6].text).toBe("buttons.restoreMaximize");
  });

  it("6 还原：侧栏重新显示后菜单项回到「最大化」", async () => {
    const { onClickDrop, tagsViews } = await setup();
    tagsViews[6].icon = ExitFullscreen;
    tagsViews[6].text = "buttons.restoreMaximize";

    onClickDrop(6, { disabled: false });
    vi.advanceTimersByTime(100);

    expect(tagsViews[6].icon).toBe(Fullscreen);
    expect(tagsViews[6].text).toBe("buttons.maximize");
  });

  it("7 固定：切换该标签的固定态", async () => {
    const { onClickDrop } = await setup();

    onClickDrop(7, { disabled: false }, { path: "/a", meta: {} });

    expect(mocks.tagStore.togglePinnedTag).toHaveBeenCalledWith("/a");
  });

  it("7 固定：路由级固定标签忽略（不写入本地固定清单）", async () => {
    const { onClickDrop } = await setup();

    onClickDrop(
      7,
      { disabled: false },
      { path: "/home", meta: { fixedTag: true } }
    );

    expect(mocks.tagStore.togglePinnedTag).not.toHaveBeenCalled();
  });

  it("8 新窗口打开：hash 路由拼接查询串", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const { onClickDrop } = await setup();

    onClickDrop(
      8,
      { disabled: false },
      { path: "/system/user", query: { page: 2, kw: "a b" } }
    );

    expect(open).toHaveBeenCalledWith(
      `${window.location.origin}${window.location.pathname}#/system/user?page=2&kw=a+b`,
      "_blank",
      "noopener"
    );
  });

  it("8 新窗口打开：无查询串时不带 ?", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const { onClickDrop } = await setup();

    onClickDrop(8, { disabled: false }, { path: "/system/user", query: {} });

    expect(open).toHaveBeenCalledWith(
      `${window.location.origin}${window.location.pathname}#/system/user`,
      "_blank",
      "noopener"
    );
  });

  it("未知命令只重算菜单显隐", async () => {
    const { push, onClickDrop, deleteMenu, showMenuModel } = await setup();

    onClickDrop(99, { disabled: false });
    vi.runAllTimers();

    expect(deleteMenu).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(mocks.refreshCurrentRoute).not.toHaveBeenCalled();
    expect(showMenuModel).toHaveBeenCalledTimes(1);
  });
});
