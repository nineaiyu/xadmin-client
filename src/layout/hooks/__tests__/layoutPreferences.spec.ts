import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildConfigureDefaults } from "../layoutPreferences";

/**
 * 界面偏好缺省值表的口径：键集与顺序、每个字段取自哪个平台配置键、空值回落、
 * 可变缺省每次调用都是新对象。新增偏好时在 KEYS_IN_ORDER 末尾登记。
 */

const pascal = (camel: string) => camel[0].toUpperCase() + camel.slice(1);

/** 缺省值表的键顺序（与登记顺序一致） */
const KEYS_IN_ORDER = [
  "authPageLayout",
  "grey",
  "weak",
  "hideTabs",
  "hideFooter",
  "footerFixed",
  "footerHeight",
  "showLogo",
  "logoSource",
  "logoShowText",
  "logoFit",
  "logoMode",
  "fullLogoHeight",
  "logoSourceDark",
  "timezone",
  "tagsStyle",
  "multiTagsCache",
  "stretch",
  "headerAutoHide",
  "compactMode",
  "uiSize",
  "radius",
  "fontScale",
  "fontScaleCustom",
  "themePreset",
  "navigationStyle",
  "navigationSplit",
  "sidebarAccordion",
  "sidebarCollapseButton",
  "semiDarkSidebar",
  "semiDarkHeader",
  "semiDarkSidebarSub",
  "successColor",
  "warningColor",
  "dangerColor",
  "sidebarWidth",
  "sidebarExpandOnHover",
  "sidebarDraggable",
  "sidebarCollapsedShowTitle",
  "sidebarAutoActivateChild",
  "headerFixed",
  "headerMode",
  "headerHidden",
  "breadcrumbVisible",
  "breadcrumbShowIcon",
  "breadcrumbShowHome",
  "breadcrumbHideOnlyOne",
  "breadcrumbStyle",
  "maxTagsCount",
  "navbarSearch",
  "navbarLanguage",
  "navbarFullscreen",
  "navbarLock",
  "navbarNotice",
  "navbarRefresh",
  "navbarSidebarToggle",
  "navbarThemeToggle",
  "navbarTimezone",
  "navbarOrder",
  "navbarMoreWidgets",
  "widgetPositions",
  "headerMenuAlign",
  "sidebarCollapseWidth",
  "sidebarMixedWidth",
  "sidebarHidden",
  "sidebarFixedButton",
  "sidebarExtraCollapse",
  "tagsMiddleClickClose",
  "tagsWheelSwitch",
  "tagsShowIcon",
  "tagsShowRefresh",
  "tagsShowMore",
  "tagsShowMaximize",
  "tagsHeight",
  "tagsKeepAlive",
  "tagsVisitHistory",
  "dynamicTitle",
  "enablePreferences",
  "preferencesPosition",
  "preferencesStickyNav",
  "enableCopyPreferences",
  "pageTransition",
  "transitionProgress",
  "transitionLoading",
  "shortcutSearch",
  "shortcutLock",
  "shortcutSidebar",
  "shortcutEnable",
  "shortcutLockKeys",
  "shortcutSidebarKeys",
  "shortcutSearchKeys",
  "shortcutPreferencesKeys",
  "shortcutLogoutKeys"
];

/** 把缺省值变成与缺省不同的「标记值」：布尔取反、数值加 1000、字符串加后缀、数组 / 对象换新 */
function sentinelOf(key: string, value: unknown): unknown {
  if (typeof value === "boolean") return !value;
  if (typeof value === "number") return value + 1000;
  if (typeof value === "string") return `${key}-x`;
  if (Array.isArray(value)) return [key];
  return { [key]: 1 };
}

/** 按服务端 Pascal 名组织的平台配置（允许放入类型外的历史取值） */
function platformConfigOf(values: Record<string, unknown>): PlatformConfigs {
  return Object.entries(values).reduce<PlatformConfigs>(
    (config, [key, value]) => Object.assign(config, { [key]: value }),
    {}
  );
}

const buildSentinelConfig = (defaults: Record<string, unknown>) =>
  Object.entries(defaults).reduce<PlatformConfigs>(
    (config, [key, value]) =>
      Object.assign(config, { [pascal(key)]: sentinelOf(key, value) }),
    {}
  );

describe("界面偏好缺省值表", () => {
  it("空配置给出全部 93 个字段的缺省值，键顺序与登记一致", () => {
    const defaults: Record<string, unknown> = buildConfigureDefaults({});

    expect(Object.keys(defaults)).toEqual(KEYS_IN_ORDER);
    expect(Object.values(defaults).every(value => value !== undefined)).toBe(
      true
    );
    expect(defaults).toMatchObject({
      grey: false,
      radius: "default",
      sidebarWidth: 224,
      tagsHeight: 38,
      navbarOrder: [],
      widgetPositions: {},
      shortcutLockKeys: "alt+l"
    });
    // 站点标题由品牌区自行回落 platform-config 的 Title，不在缺省值表内
    expect("title" in defaults).toBe(false);
  });

  it("每个字段取自对应的平台配置键", () => {
    const defaults: Record<string, unknown> = buildConfigureDefaults({});
    const result: Record<string, unknown> = buildConfigureDefaults(
      buildSentinelConfig(defaults)
    );

    for (const key of KEYS_IN_ORDER) {
      expect(result[key], key).toEqual(sentinelOf(key, defaults[key]));
    }
  });

  it("源码中每个字段都取自同名的平台配置键", () => {
    // 布尔字段的标记值只能取反：两个同缺省的布尔字段之间写错取值源，靠取值查不出来
    const source = readFileSync(
      resolve(__dirname, "../layoutPreferences.ts"),
      "utf-8"
    );
    const pairs = Array.from(
      source.matchAll(/^\s+(\w+): config\??\.(\w+) \?\?/gm),
      match => [match[1], match[2]] as const
    );
    const registered = new Set(KEYS_IN_ORDER);
    const configurePairs = pairs.filter(([key]) => registered.has(key));
    const titlePair = pairs.find(([key]) => key === "title");

    expect(configurePairs).toHaveLength(KEYS_IN_ORDER.length);
    for (const [key, sourceKey] of configurePairs) {
      expect(sourceKey, key).toBe(pascal(key));
    }
    // 站点标题只由注入链路取用（配置键同名）
    expect(titlePair?.[1]).toBe("Title");
  });

  it("includeTitle 时在登记位置补上站点标题，其他键与顺序不变", () => {
    const full: Record<string, unknown> = buildConfigureDefaults(
      {},
      { includeTitle: true }
    );
    const withoutTitle: Record<string, unknown> = buildConfigureDefaults({});

    expect(Object.keys(full)).toEqual([
      ...KEYS_IN_ORDER.slice(0, 7),
      "title",
      ...KEYS_IN_ORDER.slice(7)
    ]);
    expect(full.title).toBe("");
    expect(withoutTitle).toEqual(
      Object.fromEntries(
        Object.entries(full).filter(([key]) => key !== "title")
      )
    );
    expect("title" in withoutTitle).toBe(false);
  });

  it("平台配置里的空值（null / undefined）回落缺省", () => {
    const defaults: Record<string, unknown> = buildConfigureDefaults(
      platformConfigOf({ Grey: null, Radius: undefined, NavbarOrder: null })
    );

    expect(defaults.grey).toBe(false);
    expect(defaults.radius).toBe("default");
    expect(defaults.navbarOrder).toEqual([]);
  });

  it("可变缺省（数组 / 对象）每次调用都是新对象", () => {
    const first: Record<string, unknown> = buildConfigureDefaults({});
    const second: Record<string, unknown> = buildConfigureDefaults({});

    expect(first.navbarOrder).not.toBe(second.navbarOrder);
    expect(first.navbarMoreWidgets).not.toBe(second.navbarMoreWidgets);
    expect(first.widgetPositions).not.toBe(second.widgetPositions);
  });
});
