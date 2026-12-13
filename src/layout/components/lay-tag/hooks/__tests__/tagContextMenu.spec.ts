import { computed, ref } from "vue";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/plugins/i18n", () => ({ $t: (key: string) => key }));

import { createTagsViews } from "@/layout/hooks/tagViewsConfig";
import { useTagMenuState } from "../useTagMenuState";
import { syncMoreMenuForRoute } from "../tagContextMenu";
import type { RouteConfigs } from "../../../../types";

/** 四个页签：首页固定在最左，/c 为最后一个 */
function setup() {
  const tags = ref<RouteConfigs[]>(
    ["/home", "/a", "/b", "/c"].map(path => ({ path, name: path }))
  );
  const tagsViews = createTagsViews(tags.value.length);
  const state = useTagMenuState({
    tagsViews,
    multiTags: computed(() => tags.value),
    topPath: "/home"
  });
  return { tags, tagsViews, state };
}

describe("标签「更多」下拉的菜单态重算", () => {
  it("右键非当前页签后，下拉的关闭类显隐指向被右键项（缺陷现场）", () => {
    const { tagsViews, state } = setup();

    // 右键 /a（第 2 项）：左侧是首页故隐藏「关闭左侧」，右侧仍有页签
    state.showMenuModel("/a");

    expect(tagsViews[2].show).toBe(false);
    expect(tagsViews[3].show).toBe(true);
    expect(tagsViews[3].disabled).toBe(false);
  });

  it("下拉打开时以当前路由 /c 重算：右侧无页签，关闭右侧隐藏且禁用", () => {
    const { tagsViews, state } = setup();
    state.showMenuModel("/a");

    syncMoreMenuForRoute(state.showMenuModel, {
      fullPath: "/c",
      query: {},
      params: {}
    });

    expect(tagsViews[2].show).toBe(true);
    expect(tagsViews[2].disabled).toBe(false);
    expect(tagsViews[3].show).toBe(false);
    expect(tagsViews[3].disabled).toBe(true);
  });

  it("重算使用当前路由的路径 / 查询 / 参数", () => {
    const showMenuModel = vi.fn();

    syncMoreMenuForRoute(showMenuModel, {
      fullPath: "/b?page=2",
      query: { page: "2" },
      params: { id: "7" }
    });

    expect(showMenuModel).toHaveBeenCalledWith(
      "/b?page=2",
      { page: "2" },
      { id: "7" }
    );
  });
});
