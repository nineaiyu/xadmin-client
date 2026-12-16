import { beforeEach, describe, expect, it, vi } from "vitest";

type StorageLike = {
  configure?: Record<string, unknown>;
  locale?: Record<string, unknown>;
  layout?: Record<string, unknown>;
};

const mocks = vi.hoisted(() => ({
  storage: {} as StorageLike,
  storageConfigureChange: vi.fn(),
  buildPreferenceDiff: vi.fn(
    (current: Record<string, unknown>, baseline: Record<string, unknown>) => ({
      current,
      baseline
    })
  ),
  hasPreferenceDiff: vi.fn(() => true),
  store: { preferenceBaseline: { layout: { theme: "light" } } }
}));

vi.mock("@pureadmin/utils", () => ({
  useGlobal: () => ({ $storage: mocks.storage })
}));

vi.mock("@/layout/components/lay-setting/hooks/useConfigureStorage", () => ({
  useConfigureStorage: () => ({
    storageConfigureChange: mocks.storageConfigureChange
  })
}));

vi.mock("@/utils/preferenceDiff", () => ({
  buildPreferenceDiff: mocks.buildPreferenceDiff,
  hasPreferenceDiff: mocks.hasPreferenceDiff
}));

vi.mock("@/store/modules/siteConfig", () => ({
  useSiteConfigStoreHook: () => mocks.store
}));

import { usePanelPreferenceState } from "../usePanelPreferenceState";

beforeEach(() => {
  mocks.storage = { configure: {}, locale: {}, layout: {} };
  mocks.storageConfigureChange.mockReset();
  mocks.buildPreferenceDiff.mockClear();
  mocks.hasPreferenceDiff.mockClear();
});

describe("usePanelPreferenceState", () => {
  it("页签吸顶默认开启，取值来自存储", () => {
    expect(usePanelPreferenceState().stickyNav.value).toBe(true);
    mocks.storage = { configure: { preferencesStickyNav: false } };
    expect(usePanelPreferenceState().stickyNav.value).toBe(false);
  });

  it("切换吸顶走统一的偏好落库出口", () => {
    const { stickyNav } = usePanelPreferenceState();
    stickyNav.value = false;
    expect(mocks.storageConfigureChange).toHaveBeenCalledExactlyOnceWith(
      "preferencesStickyNav",
      false
    );
  });

  it("「复制偏好」按钮默认显示，可按存储关闭", () => {
    expect(usePanelPreferenceState().copyPreferencesEnabled.value).toBe(true);
    mocks.storage = { configure: { enableCopyPreferences: false } };
    expect(usePanelPreferenceState().copyPreferencesEnabled.value).toBe(false);
  });

  it("脏标记按「当前三命名空间 vs 同步基线」比对结果判定", () => {
    mocks.storage = {
      configure: { themeColor: "#409eff" },
      locale: { locale: "zh" },
      layout: { layout: "vertical" }
    };
    const { preferenceDirty } = usePanelPreferenceState();

    expect(preferenceDirty.value).toBe(true);
    expect(mocks.buildPreferenceDiff).toHaveBeenCalledExactlyOnceWith(
      {
        locale: mocks.storage.locale,
        layout: mocks.storage.layout,
        configure: mocks.storage.configure
      },
      mocks.store.preferenceBaseline
    );

    mocks.hasPreferenceDiff.mockReturnValueOnce(false);
    const next = usePanelPreferenceState();
    expect(next.preferenceDirty.value).toBe(false);
  });
});
