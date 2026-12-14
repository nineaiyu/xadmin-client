import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  partialUpdate: vi.fn(),
  invalid: vi.fn(),
  message: vi.fn(),
  normalizeError: vi.fn(),
  getSiteConfig: vi.fn(),
  pickJsonFile: vi.fn(),
  parseAppearancePack: vi.fn()
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => `«${key}»` })
}));

vi.mock("@/hooks/useConfirm", () => ({
  useConfirm: () => vi.fn(async () => true)
}));

vi.mock("@/store/modules/siteConfig", () => ({
  useSiteConfigStoreHook: () => ({ getSiteConfig: mocks.getSiteConfig })
}));

vi.mock("@/utils/appearancePack", () => ({
  appearancePackFileName: () => "appearance.json",
  buildAppearancePack: () => ({}),
  mergeAppearanceConfig: (base: object, next: object) => ({ ...base, ...next }),
  parseAppearancePack: mocks.parseAppearancePack,
  pickJsonFile: mocks.pickJsonFile
}));

vi.mock("@/utils/download", () => ({ downloadBlob: () => true }));

vi.mock("@/utils/message", () => ({ message: mocks.message }));

vi.mock("@/utils/apiError", () => ({ normalizeError: mocks.normalizeError }));

vi.mock("@/api/system/config/system", () => ({
  systemConfigApi: {
    list: mocks.list,
    partialUpdate: mocks.partialUpdate,
    invalid: mocks.invalid
  }
}));

vi.mock("../appearancePackMessages", () => ({
  packErrorMessage: () => "packError"
}));

import { useAppearancePackActions } from "../useAppearancePackActions";

function setup() {
  return useAppearancePackActions({ contentKey: ref(0) });
}

beforeEach(() => {
  mocks.pickJsonFile.mockResolvedValue({ text: () => Promise.resolve("{}") });
  mocks.parseAppearancePack.mockReturnValue({
    ok: true,
    config: { themePreset: "graphite" }
  });
  mocks.normalizeError.mockReturnValue({
    code: -1,
    data: null,
    detail: "无权限访问系统配置"
  });
});

describe("useAppearancePackActions.importAppearancePack", () => {
  it("读取系统配置失败时给出真实错误，不误报「配置行缺失」", async () => {
    mocks.list.mockRejectedValue(new Error("boom"));
    await setup().importAppearancePack();
    expect(mocks.message).toHaveBeenCalledExactlyOnceWith(
      "无权限访问系统配置",
      {
        type: "error"
      }
    );
  });

  it("读取成功但没有 WEB_SITE_CONFIG 行时仍提示配置行缺失", async () => {
    mocks.list.mockResolvedValue({ code: 1000, data: { results: [] } });
    await setup().importAppearancePack();
    expect(mocks.message).toHaveBeenCalledExactlyOnceWith(
      "«layout.appearancePackRowMissing»",
      { type: "error" }
    );
  });
});
