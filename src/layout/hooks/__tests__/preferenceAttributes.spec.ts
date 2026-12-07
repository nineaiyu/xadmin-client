import { afterEach, describe, expect, it } from "vitest";
import { hexToHslTriplet } from "@/utils/color";
import { SEMANTIC_COLOR_FIELDS } from "@/utils/themeConstants";
import {
  DEFAULT_SIDEBAR_COLLAPSE_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
  DEFAULT_TAGS_HEIGHT,
  FONT_BASE_PX,
  applyPreferenceAttributes
} from "../preferenceAttributes";

/**
 * 偏好 → `<html>` 全部落点的口径（档位属性 / 自定义字号倍率 / 数值令牌 / 主题与导航
 * 属性 / 语义色 / 效果类）。侧栏宽度与半暗类的基础用例见 usePreferenceAttributes.spec.ts。
 */

const root = () => document.documentElement;

const ATTRIBUTES = [
  "data-radius",
  "data-font",
  "data-theme-preset",
  "data-nav-style",
  "data-menu-align"
];

const SIZE_VARS = [
  "--font-scale",
  "--sidebar-width",
  "--sidebar-collapse-width",
  "--sidebar-mixed-narrow-width",
  "--layout-tags-item-h"
];

const EFFECT_CLASSES = [
  "html-grey",
  "html-weakness",
  "semi-dark-sidebar",
  "semi-dark-header",
  "semi-dark-sidebar-sub"
];

/** 偏好值里包含历史脏数据 / 越界值等类型外取值，按运行时形态传入 */
const apply = (values: Record<string, unknown>) =>
  applyPreferenceAttributes(values as ResponsiveStorage["configure"]);

const attr = (name: string) => root().getAttribute(name);
const cssVar = (name: string) => root().style.getPropertyValue(name);

afterEach(() => {
  ATTRIBUTES.forEach(name => root().removeAttribute(name));
  SIZE_VARS.forEach(name => root().style.removeProperty(name));
  SEMANTIC_COLOR_FIELDS.forEach(({ cssVar: name }) =>
    root().style.removeProperty(name)
  );
  root().classList.remove(...EFFECT_CLASSES);
});

describe("偏好落点：档位属性", () => {
  it("缺省档不写属性；空串同样视为缺省", () => {
    apply({ radius: "large", fontScale: "small" });

    apply({ radius: "", fontScale: "default" });

    expect(attr("data-radius")).toBeNull();
    expect(attr("data-font")).toBeNull();
  });
});

describe("偏好落点：自定义字号倍率", () => {
  it("自定义档按「基准字号 / 14」写倍率，保留 4 位小数", () => {
    apply({ fontScale: "custom", fontScaleCustom: FONT_BASE_PX + 4 });
    expect(cssVar("--font-scale")).toBe("1.2857");

    apply({ fontScale: "custom", fontScaleCustom: 15 });
    expect(cssVar("--font-scale")).toBe("1.0714");
  });

  it("越界字号先钳制再算倍率", () => {
    apply({ fontScale: "custom", fontScaleCustom: 30 });

    expect(cssVar("--font-scale")).toBe("1.4286");
  });

  it("非自定义档撤除倍率（即使配置了自定义字号）", () => {
    apply({ fontScale: "custom", fontScaleCustom: 18 });

    apply({ fontScale: "large", fontScaleCustom: 18 });

    expect(cssVar("--font-scale")).toBe("");
  });
});

describe("偏好落点：数值令牌", () => {
  it.each([
    [
      "侧栏宽度（基准值）",
      "sidebarWidth",
      "--sidebar-width",
      DEFAULT_SIDEBAR_WIDTH,
      ""
    ],
    ["侧栏宽度（缺省）", "sidebarWidth", "--sidebar-width", undefined, ""],
    [
      "侧栏宽度（越界回落区间下限）",
      "sidebarWidth",
      "--sidebar-width",
      100,
      "160px"
    ],
    [
      "侧栏折叠宽度（缺省）",
      "sidebarCollapseWidth",
      "--sidebar-collapse-width",
      undefined,
      ""
    ],
    [
      "侧栏折叠宽度",
      "sidebarCollapseWidth",
      "--sidebar-collapse-width",
      72,
      "72px"
    ],
    [
      "侧栏折叠宽度（越界回落区间上限）",
      "sidebarCollapseWidth",
      "--sidebar-collapse-width",
      1000,
      "96px"
    ],
    [
      "页签高度（基准值）",
      "tagsHeight",
      "--layout-tags-item-h",
      DEFAULT_TAGS_HEIGHT,
      ""
    ],
    ["页签高度", "tagsHeight", "--layout-tags-item-h", 44, "44px"],
    ["页签高度（小数取整）", "tagsHeight", "--layout-tags-item-h", 40.6, "41px"]
  ] as const)("%s：%j → %j", (_label, key, cssVarName, value, expected) => {
    apply({ [key]: value });

    expect(cssVar(cssVarName)).toBe(expected);
  });

  it("侧栏宽度按原值判默认档：null 与小数基准值仍会写出内联基准值", () => {
    apply({ sidebarWidth: null });
    expect(cssVar("--sidebar-width")).toBe(`${DEFAULT_SIDEBAR_WIDTH}px`);

    apply({ sidebarWidth: DEFAULT_SIDEBAR_WIDTH + 0.4 });
    expect(cssVar("--sidebar-width")).toBe(`${DEFAULT_SIDEBAR_WIDTH}px`);
  });

  it("侧栏折叠宽度按钳制后的值判默认档", () => {
    apply({ sidebarCollapseWidth: DEFAULT_SIDEBAR_COLLAPSE_WIDTH + 0.4 });
    expect(cssVar("--sidebar-collapse-width")).toBe("");

    apply({ sidebarCollapseWidth: null });
    expect(cssVar("--sidebar-collapse-width")).toBe("");
  });

  it("双列侧栏窄列宽度：0 与非法值不写，越界回落上限", () => {
    apply({ sidebarMixedWidth: 90 });
    expect(cssVar("--sidebar-mixed-narrow-width")).toBe("90px");

    apply({ sidebarMixedWidth: 500 });
    expect(cssVar("--sidebar-mixed-narrow-width")).toBe("160px");

    apply({ sidebarMixedWidth: -5 });
    expect(cssVar("--sidebar-mixed-narrow-width")).toBe("");
  });
});

describe("偏好落点：主题预设与导航类属性", () => {
  it("主题预设：默认档与自定义档不写属性，其余档原样写入", () => {
    apply({ themePreset: "default" });
    expect(attr("data-theme-preset")).toBeNull();

    apply({ themePreset: "custom" });
    expect(attr("data-theme-preset")).toBeNull();

    apply({ themePreset: "forest" });
    expect(attr("data-theme-preset")).toBe("forest");
  });

  it("导航风格：圆角为默认档不写；朴素档写入", () => {
    apply({ navigationStyle: "rounded" });
    expect(attr("data-nav-style")).toBeNull();

    apply({ navigationStyle: "plain" });
    expect(attr("data-nav-style")).toBe("plain");
  });

  it("导航风格：空串不是默认档，会写出空值属性", () => {
    apply({ navigationStyle: "" });

    expect(attr("data-nav-style")).toBe("");
  });

  it("顶栏菜单对齐：左对齐为默认档不写；其余写入", () => {
    apply({ headerMenuAlign: "start" });
    expect(attr("data-menu-align")).toBeNull();

    apply({ headerMenuAlign: "center" });
    expect(attr("data-menu-align")).toBe("center");
  });
});

describe("偏好落点：语义色与整站效果", () => {
  it("语义色按 HSL 三元组覆写基础令牌；空值撤除", () => {
    apply({
      successColor: "#67c23a",
      warningColor: "#e6a23c",
      dangerColor: ""
    });

    const varOf = (key: string) =>
      SEMANTIC_COLOR_FIELDS.find(field => field.key === key)?.cssVar ?? "";
    expect(cssVar(varOf("successColor"))).toMatch(
      /^\d+(\.\d+)? \d+(\.\d+)?% \d+(\.\d+)?%$/
    );
    expect(cssVar(varOf("successColor"))).toBe(hexToHslTriplet("#67c23a"));
    expect(cssVar(varOf("warningColor"))).toBe(hexToHslTriplet("#e6a23c"));
    expect(cssVar(varOf("dangerColor"))).toBe("");
  });

  it("无法解析的颜色不写令牌", () => {
    apply({ successColor: "not-a-color" });

    expect(cssVar("--success")).toBe("");
  });

  it("灰度 / 色弱 / 半暗侧栏子级按开关切换全局类", () => {
    apply({ grey: true, weak: true, semiDarkSidebarSub: true });
    expect(root().classList.contains("html-grey")).toBe(true);
    expect(root().classList.contains("html-weakness")).toBe(true);
    expect(root().classList.contains("semi-dark-sidebar-sub")).toBe(true);

    apply({ grey: false, weak: false, semiDarkSidebarSub: false });
    expect(root().classList.contains("html-grey")).toBe(false);
    expect(root().classList.contains("html-weakness")).toBe(false);
    expect(root().classList.contains("semi-dark-sidebar-sub")).toBe(false);
  });

  it("配置整体缺省时撤除全部落点", () => {
    apply({
      radius: "large",
      fontScale: "custom",
      fontScaleCustom: 18,
      sidebarWidth: 260,
      themePreset: "forest",
      navigationStyle: "plain",
      headerMenuAlign: "center",
      sidebarCollapseWidth: 72,
      sidebarMixedWidth: 90,
      tagsHeight: 44,
      successColor: "#67c23a",
      grey: true,
      semiDarkHeader: true
    });

    applyPreferenceAttributes(undefined);

    ATTRIBUTES.forEach(name => expect(root().hasAttribute(name)).toBe(false));
    SIZE_VARS.forEach(name => expect(cssVar(name)).toBe(""));
    SEMANTIC_COLOR_FIELDS.forEach(({ cssVar: name }) =>
      expect(cssVar(name)).toBe("")
    );
    EFFECT_CLASSES.forEach(name =>
      expect(root().classList.contains(name)).toBe(false)
    );
  });
});
