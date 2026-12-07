import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import Storage from "responsive-storage";
import { setConfig } from "@/config";
import { buildConfigureDefaults } from "@/layout/hooks/layoutPreferences";
import { routerArrays } from "@/layout/types";
import { DEFAULT_EP_THEME_COLOR } from "@/utils/themeConstants";
import { injectResponsiveStorage } from "../responsive";

/**
 * 响应式存储注入的口径：注入骨架（语言 / 布局 / 界面偏好 / 页签缓存）、界面偏好
 * 缺省值表的键集与顺序、每个字段取自哪个平台配置键、空值回落、可变缺省每次调用
 * 都是新对象。新增偏好时在 KEYS_IN_ORDER 的对应位置登记。
 */

/** 本地存储命名空间（经平台配置读取） */
const NAME_SPACE = "responsive-defaults-spec-";

setConfig({ ResponsiveStorageNameSpace: NAME_SPACE } as never);

/** `configure` 缺省值表的键顺序（与登记顺序一致） */
const KEYS_IN_ORDER = [
  "authPageLayout",
  "grey",
  "weak",
  "hideTabs",
  "hideFooter",
  "footerFixed",
  "footerHeight",
  "title",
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

const pascal = (camel: string) => camel[0].toUpperCase() + camel.slice(1);

type Memory = {
  locale: { locale: string };
  layout: Record<string, unknown>;
  configure: Record<string, unknown>;
  tags?: unknown[];
};

/** 注入存储并截获 `app.use(Storage, options)` 的入参 */
function inject(values: Record<string, unknown> = {}) {
  const use = vi.fn();
  // 平台配置按服务端 Pascal 名组织（允许放入类型外的历史取值）
  const config = Object.entries(values).reduce<PlatformConfigs>(
    (acc, [key, value]) => Object.assign(acc, { [key]: value }),
    {}
  );
  injectResponsiveStorage({ use } as never, config);
  const [plugin, options] = use.mock.calls[0] as [
    unknown,
    { nameSpace: string; memory: Memory }
  ];
  return { use, plugin, options, memory: options.memory };
}

const configureOf = (values: Record<string, unknown> = {}) =>
  inject(values).memory.configure;

/** 把缺省值变成与缺省不同的「标记值」：布尔取反、数值加 1000、字符串加后缀、数组 / 对象换新 */
function sentinelOf(key: string, value: unknown): unknown {
  if (typeof value === "boolean") return !value;
  if (typeof value === "number") return value + 1000;
  if (typeof value === "string") return `${key}-x`;
  if (Array.isArray(value)) return [key];
  return { [key]: "header" };
}

const buildSentinelConfig = (defaults: Record<string, unknown>) =>
  Object.entries(defaults).reduce<Record<string, unknown>>(
    (config, [key, value]) =>
      Object.assign(config, { [pascal(key)]: sentinelOf(key, value) }),
    {}
  );

afterEach(() => {
  window.localStorage.clear();
});

describe("响应式存储注入：存储骨架", () => {
  it("只挂载一次 Storage 插件，命名空间取自平台配置", () => {
    const { use, plugin, options } = inject();

    expect(use).toHaveBeenCalledTimes(1);
    expect(plugin).toBe(Storage);
    expect(options.nameSpace).toBe(NAME_SPACE);
    expect(Object.keys(options.memory)).toEqual([
      "locale",
      "layout",
      "configure"
    ]);
  });

  it("页签缓存关闭时不带 tags 键", () => {
    const { memory } = inject({ MultiTagsCache: false });

    expect("tags" in memory).toBe(false);
  });

  it("页签缓存开启且本地无缓存：用顶级菜单数组（同一引用）", () => {
    const { memory } = inject({ MultiTagsCache: true });

    expect(Object.keys(memory)).toEqual([
      "locale",
      "layout",
      "configure",
      "tags"
    ]);
    expect(memory.tags).toBe(routerArrays);
  });

  it("页签缓存开启且本地有缓存：恢复缓存的页签", () => {
    const cached = [{ path: "/cached", meta: { title: "缓存页" } }];
    window.localStorage.setItem(`${NAME_SPACE}tags`, JSON.stringify(cached));

    const { memory } = inject({ MultiTagsCache: true });

    expect(memory.tags).toEqual(cached);
    expect(memory.tags).not.toBe(routerArrays);
  });

  it("本地页签缓存损坏时注入直接抛错", () => {
    window.localStorage.setItem(`${NAME_SPACE}tags`, "{not json");

    expect(() => inject({ MultiTagsCache: true })).toThrow(SyntaxError);
  });
});

describe("响应式存储注入：语言与布局缺省", () => {
  it("缺省中文、纵向布局、浅色皮肤", () => {
    const { memory } = inject();

    expect(memory.locale).toEqual({ locale: "zh" });
    expect(memory.layout).toEqual({
      layout: "vertical",
      theme: "light",
      darkMode: false,
      sidebarStatus: true,
      epThemeColor: DEFAULT_EP_THEME_COLOR,
      themeColor: "light",
      themeMode: "light"
    });
  });

  it("平台配置可覆盖语言与布局", () => {
    const { memory } = inject({
      Locale: "en",
      Layout: "horizontal",
      Theme: "dark",
      DarkMode: true,
      SidebarStatus: false,
      EpThemeColor: "#123456",
      ThemeColor: "#409eff",
      ThemeMode: "system"
    });

    expect(memory.locale).toEqual({ locale: "en" });
    expect(memory.layout).toEqual({
      layout: "horizontal",
      theme: "dark",
      darkMode: true,
      sidebarStatus: false,
      epThemeColor: "#123456",
      themeColor: "#409eff",
      themeMode: "system"
    });
  });

  it("主题色未配置或为 null 时回落导航皮肤名", () => {
    expect(inject({ Theme: "dark" }).memory.layout.themeColor).toBe("dark");
    expect(
      inject({ Theme: "dark", ThemeColor: null }).memory.layout.themeColor
    ).toBe("dark");
  });
});

describe("响应式存储注入：界面偏好缺省值表", () => {
  it("空配置给出全部 94 个字段的缺省值，键顺序与登记一致", () => {
    const configure = configureOf();

    expect(Object.keys(configure)).toEqual(KEYS_IN_ORDER);
    expect(Object.values(configure).every(value => value !== undefined)).toBe(
      true
    );
    // 站点标题排在页脚之后、品牌区之前
    expect(KEYS_IN_ORDER[7]).toBe("title");
    expect(configure).toMatchObject({
      title: "",
      authPageLayout: "panel-left",
      grey: false,
      radius: "default",
      sidebarWidth: 224,
      tagsHeight: 38,
      navbarOrder: [],
      widgetPositions: {},
      shortcutLockKeys: "alt+l"
    });
  });

  it("每个字段取自对应的平台配置键", () => {
    const defaults: Record<string, unknown> = configureOf();
    const result: Record<string, unknown> = configureOf(
      buildSentinelConfig(defaults)
    );

    for (const key of KEYS_IN_ORDER) {
      expect(result[key], key).toEqual(sentinelOf(key, defaults[key]));
    }
  });

  it("源码中每个字段都取自同名的平台配置键", () => {
    // 布尔字段的标记值只能取反：两个同缺省的布尔字段之间写错取值源，靠取值查不出来。
    // 缺省值表已收敛到 layoutPreferences.ts（注入链路复用同一张表）。
    const defaultsSource = readFileSync(
      resolve(__dirname, "../../layout/hooks/layoutPreferences.ts"),
      "utf-8"
    );
    const pairs = Array.from(
      defaultsSource.matchAll(/^\s+(\w+): config\??\.(\w+) \?\?/gm),
      match => [match[1], match[2]] as const
    );
    const registered = new Set(KEYS_IN_ORDER);

    const configurePairs = pairs.filter(([key]) => registered.has(key));
    expect(configurePairs).toHaveLength(KEYS_IN_ORDER.length);
    for (const [key, sourceKey] of configurePairs) {
      expect(sourceKey, key).toBe(pascal(key));
    }
    // 语言与布局命名空间的取值源仍在注入文件内
    const responsiveSource = readFileSync(
      resolve(__dirname, "../responsive.ts"),
      "utf-8"
    );
    const namespacePairs = Array.from(
      responsiveSource.matchAll(/^\s+(\w+): config\.(\w+) \?\?/gm),
      match => [match[1], match[2]] as const
    );
    expect(namespacePairs).toContainEqual(["locale", "Locale"]);
    expect(namespacePairs).toContainEqual(["themeColor", "ThemeColor"]);
    expect(namespacePairs).toContainEqual(["themeMode", "ThemeMode"]);
  });

  it("与布局初始化的缺省值表取值与顺序一致（站点标题只在注入表内）", () => {
    const injected: Record<string, unknown> = configureOf();
    const layout: Record<string, unknown> = buildConfigureDefaults({});
    const shared = KEYS_IN_ORDER.filter(key => key !== "title");

    expect(Object.keys(layout)).toEqual(shared);
    for (const key of shared) {
      expect(injected[key], key).toEqual(layout[key]);
    }
    expect("title" in layout).toBe(false);
  });

  it("平台配置里的空值（null / undefined）回落缺省，已定义的假值原样保留", () => {
    const configure = configureOf({
      Grey: null,
      Radius: undefined,
      NavbarOrder: null,
      TagsHeight: 0,
      ThemePreset: "",
      LogoShowText: false
    });

    expect(configure.grey).toBe(false);
    expect(configure.radius).toBe("default");
    expect(configure.navbarOrder).toEqual([]);
    expect(configure.tagsHeight).toBe(0);
    expect(configure.themePreset).toBe("");
    expect(configure.logoShowText).toBe(false);
  });

  it("可变缺省（数组 / 对象）每次调用都是新对象，同一次调用内互不共享", () => {
    const first: Record<string, unknown> = configureOf();
    const second: Record<string, unknown> = configureOf();

    expect(first.navbarOrder).not.toBe(second.navbarOrder);
    expect(first.navbarMoreWidgets).not.toBe(second.navbarMoreWidgets);
    expect(first.widgetPositions).not.toBe(second.widgetPositions);
    expect(first.navbarOrder).not.toBe(first.navbarMoreWidgets);
  });
});
