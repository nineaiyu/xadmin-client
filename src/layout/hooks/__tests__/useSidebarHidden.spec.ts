import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";

/** 全局存储桩：面板开关读写 configure.sidebarHidden */
const storage = reactive<{ configure: Record<string, unknown> }>({
  configure: { sidebarHidden: false }
});

vi.mock("@pureadmin/utils", async importOriginal => {
  const actual = await importOriginal<typeof import("@pureadmin/utils")>();
  return { ...actual, useGlobal: () => ({ $storage: storage }) };
});

import { useSidebarHidden } from "../useSidebarHidden";
import { useSettingStoreHook } from "@/store/modules/settings";

describe("useSidebarHidden 面板开关与内容最大化的统一状态", () => {
  beforeEach(() => {
    storage.configure = { sidebarHidden: false };
    useSettingStoreHook().hiddenSideBar = false;
  });

  it("内容最大化进行中：面板开关显示为开", () => {
    useSettingStoreHook().hiddenSideBar = true;

    const { sidebarHidden } = useSidebarHidden();

    expect(sidebarHidden.value).toBe(true);
  });

  it("面板「隐藏侧栏」为开：开关同样显示为开（取并集）", () => {
    storage.configure = { sidebarHidden: true };

    const { sidebarHidden } = useSidebarHidden();

    expect(sidebarHidden.value).toBe(true);
  });

  it("面板切到关：一并复位最大化态，侧栏真正恢复", () => {
    storage.configure = { sidebarHidden: true };
    useSettingStoreHook().hiddenSideBar = true;
    const { sidebarHidden } = useSidebarHidden();

    sidebarHidden.value = false;

    expect(storage.configure.sidebarHidden).toBe(false);
    expect(useSettingStoreHook().hiddenSideBar).toBe(false);
    expect(sidebarHidden.value).toBe(false);
  });

  it("面板切到开：只隐藏侧栏，不进入最大化（顶栏仍渲染）", () => {
    const { sidebarHidden } = useSidebarHidden();

    sidebarHidden.value = true;

    expect(storage.configure.sidebarHidden).toBe(true);
    expect(useSettingStoreHook().hiddenSideBar).toBe(false);
    expect(sidebarHidden.value).toBe(true);
  });

  it("内容最大化 / 还原：两处状态同时确定，还原后开关不再为开", () => {
    const { sidebarHidden, toggleMaximize } = useSidebarHidden();

    toggleMaximize();
    expect(useSettingStoreHook().hiddenSideBar).toBe(true);
    expect(storage.configure.sidebarHidden).toBe(false);
    expect(sidebarHidden.value).toBe(true);

    toggleMaximize();
    expect(useSettingStoreHook().hiddenSideBar).toBe(false);
    expect(storage.configure.sidebarHidden).toBe(false);
    expect(sidebarHidden.value).toBe(false);
  });

  it("面板已隐藏时点「还原」：持久化开关一并清掉，不会点不动", () => {
    storage.configure = { sidebarHidden: true };
    const { sidebarHidden, toggleMaximize } = useSidebarHidden();

    toggleMaximize();

    expect(storage.configure.sidebarHidden).toBe(false);
    expect(sidebarHidden.value).toBe(false);
  });
});
