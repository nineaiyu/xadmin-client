import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const mocks = vi.hoisted(() => ({
  copyText: vi.fn(),
  snapshot: { Title: "xadmin", Version: "1.0.0" },
  storage: { layout: {}, configure: {}, locale: {} } as Record<string, unknown>,
  store: {
    config: {},
    preferenceBaseline: {},
    persistPreferences: vi.fn(),
    resetSiteConfig: vi.fn(),
    getSiteConfig: vi.fn(),
    captureSyncedSnapshot: vi.fn(),
    capturePreferenceBaseline: vi.fn()
  }
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string) => `«${key}»`,
    locale: ref("zh")
  })
}));

vi.mock("@pureadmin/utils", () => ({
  useGlobal: () => ({ $storage: mocks.storage })
}));

vi.mock("@/utils/clipboard", () => ({ copyText: mocks.copyText }));

vi.mock("@/utils/preferenceDiff", () => ({
  buildPlatformConfigSnapshot: () => mocks.snapshot
}));

vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn() }));

vi.mock("@/plugins/i18n", () => ({
  ensureLocale: () => Promise.resolve()
}));

vi.mock("@/store/modules/siteConfig", () => ({
  useSiteConfigStoreHook: () => mocks.store
}));

vi.mock("../useAppearancePackActions", () => ({
  useAppearancePackActions: () => ({
    exportAppearancePack: vi.fn(),
    importAppearancePack: vi.fn()
  })
}));

import { usePanelActions } from "../usePanelActions";

/** 面板动作只在 setup 内取一次依赖，直接调用（无需组件实例） */
function setup() {
  return usePanelActions({ contentKey: ref(0), onClearCache: vi.fn() });
}

beforeEach(() => {
  mocks.copyText.mockReset();
});

describe("usePanelActions.copyPreferences", () => {
  it("走统一剪贴板出口：整包平台配置快照 + 面板自有成功文案", async () => {
    mocks.copyText.mockResolvedValue(true);
    await setup().copyPreferences();
    expect(mocks.copyText).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify(mocks.snapshot, null, 2),
      { successText: "«layout.copyPreferencesSuccess»" }
    );
  });

  it("写入失败时把 false 交回调用方，由统一出口给失败提示（不伪报成功）", async () => {
    mocks.copyText.mockResolvedValue(false);
    await expect(setup().copyPreferences()).resolves.toBe(false);
  });
});
