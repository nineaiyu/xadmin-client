// App 外壳界面偏好的特征测试：钉住从 setup 抽出的语言包 / 尺寸映射口径。
// 语言包为 element-plus 与 plus-pro-components 合并；尺寸只有显式 small 才切换。
import { reactive } from "vue";
import { describe, expect, it } from "vitest";
import {
  resolveElementLocale,
  resolveGlobalUiSize,
  useAppPreferences
} from "@/app/appPreferences";

describe("resolveElementLocale", () => {
  it("zh 返回中文语言包并合并 plus-pro 词条", () => {
    const locale = resolveElementLocale("zh");
    expect(locale.el.pagination.goto).toBe("前往");
    expect(locale.plus.dialog).toBeTruthy();
    expect(locale.name).toBe("zh-cn");
  });

  it("en / 未设置 / 未知语言一律回落英文语言包", () => {
    for (const code of ["en", undefined, "ja"]) {
      const locale = resolveElementLocale(code);
      expect(locale.el.pagination.goto).toBe("Go to");
      expect(locale.plus.dialog).toBeTruthy();
      expect(locale.name).toBe("en");
    }
  });

  it("en 不保留中文词条（合并结果只来自英文包）", () => {
    const locale = resolveElementLocale("en");
    expect(locale.el.pagination.goto).not.toBe("前往");
  });
});

describe("resolveGlobalUiSize", () => {
  it("显式 small 切换为 small", () => {
    expect(resolveGlobalUiSize("small")).toBe("small");
  });

  it("default / 未设置 / 其它值都保持 default", () => {
    for (const value of ["default", undefined, "large", ""]) {
      expect(resolveGlobalUiSize(value)).toBe("default");
    }
  });
});

describe("useAppPreferences", () => {
  it("computed 实时跟随 storage 的语言与尺寸变化", () => {
    const storage = reactive({
      locale: { locale: "zh" },
      configure: { uiSize: "small" }
    });
    const { currentLocale, globalUiSize } = useAppPreferences(storage);
    expect(currentLocale.value.el.pagination.goto).toBe("前往");
    expect(globalUiSize.value).toBe("small");

    storage.locale.locale = "en";
    storage.configure.uiSize = "default";
    expect(currentLocale.value.el.pagination.goto).toBe("Go to");
    expect(globalUiSize.value).toBe("default");
  });

  it("storage 缺失命名空间时回落英文 + default", () => {
    const { currentLocale, globalUiSize } = useAppPreferences({});
    expect(currentLocale.value.name).toBe("en");
    expect(globalUiSize.value).toBe("default");
  });
});
