import { isDeepStrictEqual } from "node:util";

import { expect, type Page } from "@playwright/test";

import { HIGH_LOAD, openSettingPanel, switchSettingTab } from "./helpers";

/**
 * 布局偏好（项目设置面板）：内容区紧凑模式、顶栏滚动自动隐藏（通用页签）、
 * 圆角 / 字号档位（外观页签）、侧边栏手风琴与页签行为（布局页签）、
 * 动态标题与 ⌘K 快捷键开关（通用页签）。
 *
 * 所有偏好都实时落库（站点配置自动保存 PATCH），且会改变后续页面观感 ——
 * 用例结束必须复位，否则污染其它用例与视觉基线（与 theme-dark 同口径）。
 */

export const SITE_CONFIG_URL = "/api/system/configs/WEB_SITE_CONFIG";

/**
 * 站点配置 PATCH 等待上限：正常保存 = 600ms 防抖 + 单次请求（本地 <300ms）。
 * 收紧上限让「操作未触发保存」的场景尽快暴露（15s 档一遇空等即整批变慢）；
 * 高负载档放宽，避免把机器忙记成回归（与 helpers 的负载档口径一致）。
 */
export const SITE_CONFIG_PATCH_TIMEOUT = HIGH_LOAD ? 15_000 : 5_000;

export type BooleanPreferenceField =
  | "CompactMode"
  | "HeaderAutoHide"
  | "SidebarAccordion"
  | "SidebarExpandOnHover"
  | "SidebarDraggable"
  | "SidebarCollapsedShowTitle"
  | "SidebarAutoActivateChild"
  | "TagsMiddleClickClose"
  | "TagsShowIcon"
  | "TagsShowRefresh"
  | "TagsShowMore"
  | "DynamicTitle"
  | "EnablePreferences"
  | "PreferencesStickyNav"
  | "EnableCopyPreferences"
  | "ShortcutSearch"
  | "ShortcutEnable"
  | "HeaderFixed"
  | "BreadcrumbVisible"
  | "BreadcrumbShowIcon"
  | "BreadcrumbShowHome"
  | "BreadcrumbHideOnlyOne"
  | "TransitionProgress"
  | "TransitionLoading"
  | "NavbarSearch"
  | "NavbarLanguage"
  | "NavbarFullscreen"
  | "NavbarNotice"
  | "NavbarLock"
  | "NavbarRefresh"
  | "NavbarSidebarToggle"
  | "NavbarThemeToggle"
  | "SemiDarkSidebar"
  | "SemiDarkSidebarSub"
  | "SemiDarkHeader"
  | "HideFooter"
  | "TagsKeepAlive"
  | "TagsVisitHistory"
  | "FooterFixed"
  | "ShowLogo"
  | "LogoShowText"
  | "SidebarHidden"
  | "SidebarFixedButton"
  | "SidebarExtraCollapse"
  | "HeaderHidden"
  | "NavigationSplit";

export type PreferenceField =
  | BooleanPreferenceField
  | "TagsStyle"
  | "Radius"
  | "FontScale"
  | "FontScaleCustom"
  | "PageTransition"
  | "SidebarWidth"
  | "MaxTagsCount"
  | "BreadcrumbStyle"
  | "PreferencesPosition"
  | "PreferencesStickyNav"
  | "EnableCopyPreferences"
  | "Timezone"
  | "Locale"
  | "EpThemeColor"
  | "ShortcutLockKeys"
  | "ShortcutSidebarKeys"
  | "ShortcutSearchKeys"
  | "ShortcutPreferencesKeys"
  | "ShortcutLogoutKeys"
  | "ThemePreset"
  | "NavigationStyle"
  | "TagsHeight"
  | "FooterHeight"
  | "LogoSource"
  | "LogoFit"
  | "HeaderMenuAlign"
  | "SidebarCollapseWidth"
  | "SidebarMixedWidth"
  | "SuccessColor"
  | "WarningColor"
  | "DangerColor"
  | "NavbarMoreWidgets"
  | "WidgetPositions"
  | "HeaderMode"
  | "Layout";

/**
 * 等待面板触发的站点配置 PATCH 落库（自动保存防抖 600ms）。
 *
 * 只认「目标字段值」的那一次保存：切换前后可能各有一次在途的旧配置保存，
 * 只等第一个 PATCH 会等到旧值、随后的刷新断言落空。
 * 保存响应即服务端权威值：同时断言 HTTP 成功与目标字段已落库，
 * 避免「没发请求 / 请求被拒」时后续 DOM 断言变成空断言。
 */
export async function waitForSiteConfigPatch(
  page: Page,
  field: PreferenceField,
  value: unknown,
  action: () => Promise<void>,
  /** 同一 PATCH 内其它字段的附加校验（如 widgetPositions 与镜像旧键） */
  verify?: (config: Record<string, unknown>) => void
) {
  const saved = page.waitForResponse(
    resp => {
      if (
        resp.request().method() !== "PATCH" ||
        !resp.url().includes(SITE_CONFIG_URL)
      ) {
        return false;
      }
      try {
        const payload = JSON.parse(resp.request().postData() ?? "{}");
        return isDeepStrictEqual(payload?.[field], value);
      } catch {
        return false;
      }
    },
    { timeout: SITE_CONFIG_PATCH_TIMEOUT }
  );
  await action();
  const response = await saved;
  expect(
    response.ok(),
    `站点配置保存失败（${response.status()}）：${field}=${JSON.stringify(value)}`
  ).toBeTruthy();
  const body = (await response.json()) as {
    code?: number;
    config?: Record<string, unknown>;
  };
  expect(
    body.code,
    `站点配置保存业务码异常：${field}=${JSON.stringify(value)}`
  ).toBe(1000);
  expect(
    body.config?.[field],
    `站点配置未落库：${field}=${JSON.stringify(value)}`
  ).toEqual(value);
  verify?.(body.config ?? {});
}

/** 键位字段（Pascal）→ 本地存储键（camel） */
export const camelField = (field: string) =>
  field[0].toLowerCase() + field.slice(1);

/**
 * 本地存储里的偏好现值：与页面 hydrate/落库同一来源。
 * Locale 存独立命名空间（responsive-locale），其余偏好存 configure 命名空间。
 * 读不到（尚未 hydrate）时返回 undefined，调用方按「值不等」继续操作（安全兜底）。
 */
export async function storedPreferenceValue(
  page: Page,
  field: PreferenceField
) {
  return page.evaluate(
    ([name, key]) => {
      const namespace =
        name === "Locale" ? "responsive-locale" : "responsive-configure";
      const raw = localStorage.getItem(namespace);
      if (!raw) return undefined;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return name === "Locale" ? parsed.locale : parsed[key];
    },
    [field, camelField(field)] as const
  );
}

/** 面板行（`.setting li` 契约：区块内的行组件）；
 *  `:visible` 过滤掉非活动页签里的同名行（el-tabs 只隐藏不卸载） */
export function row(page: Page, label: string | RegExp) {
  return page
    .locator(".right-panel .setting li:visible")
    .filter({ hasText: label })
    .first();
}

/** 切换行内开关（el-switch 根元素无 aria-checked，用内部 checkbox 判定） */
export async function setSwitch(
  page: Page,
  label: string | RegExp,
  value: boolean,
  field: BooleanPreferenceField,
  /** 落库字段期望值：控件方向与字段语义相反时指定（如「显示顶栏」↔ HeaderHidden） */
  fieldValue: boolean = value
) {
  const target = row(page, label);
  await expect(target).toBeVisible({ timeout: 10_000 });
  const input = target.locator("input[type=checkbox]").first();
  if ((await input.isChecked()) !== value) {
    await waitForSiteConfigPatch(page, field, fieldValue, async () => {
      await target.locator(".el-switch").click();
    });
  }
}

/** 切换区块内的档位按钮组（圆角 / 字号：块内 el-radio-button） */
export async function setScale(
  page: Page,
  blockTitle: string | RegExp,
  optionLabel: string | RegExp,
  field: PreferenceField,
  value: string
) {
  const block = page
    .locator(".right-panel .pref-block")
    .filter({ hasText: blockTitle })
    .first();
  const option = block.locator(".el-radio-button").filter({
    hasText: optionLabel
  });
  if ((await option.getAttribute("class"))?.includes("is-active")) return;
  await waitForSiteConfigPatch(page, field, value, async () => {
    await option.first().click();
  });
}

/** 卡片组（PrefChoice）：按 data-choice 精确定位目标卡片，与档位选择同口径 */
export async function setChoice(
  page: Page,
  label: string | RegExp,
  choice: string,
  field: PreferenceField,
  value: string
) {
  const target = row(page, label);
  await expect(target).toBeVisible({ timeout: 10_000 });
  const option = target.locator(`.pref-choice__item[data-choice="${choice}"]`);
  if ((await option.getAttribute("aria-pressed")) === "true") return;
  await waitForSiteConfigPatch(page, field, value, async () => {
    await option.click();
  });
}

/** 顶栏模式四态：静止 = 非固定头布局（旧「固定顶栏」关闭的等价档） */
export async function setHeaderMode(page: Page, mode: string) {
  await setChoice(page, /顶栏模式|Header mode/, mode, "HeaderMode", mode);
}

/** 下拉选择（切换动画）：下拉挂到 body，按 combobox 的 aria-controls 精确定位 */
export async function setSelect(
  page: Page,
  label: string | RegExp,
  optionLabel: string | RegExp,
  field: PreferenceField,
  value: string
) {
  const target = row(page, label);
  await expect(target).toBeVisible({ timeout: 10_000 });
  // 现值已等于目标值时跳过：点击已选中项不触发保存，
  // 等 PATCH 会空等满整个超时（复位场景下几乎每个用例都会命中一次）
  if ((await storedPreferenceValue(page, field)) === value) return;
  await waitForSiteConfigPatch(page, field, value, async () => {
    await target.locator(".el-select").click();
    const listId = await target
      .locator("[aria-controls]")
      .first()
      .getAttribute("aria-controls");
    const option = listId
      ? page.locator(`#${listId} .el-select-dropdown__item`)
      : page.locator(".el-select-dropdown__item");
    await option.filter({ hasText: optionLabel }).first().click();
  });
}

/** 数字输入行（侧栏宽度 / 页签最大数量）：填值后失焦提交（el-input-number 在 change 时落库） */
export async function setNumber(
  page: Page,
  label: string | RegExp,
  field: PreferenceField,
  value: number
) {
  const target = row(page, label);
  await expect(target).toBeVisible({ timeout: 10_000 });
  const input = target.locator("input").first();
  if ((await input.inputValue()) === String(value)) return;
  await waitForSiteConfigPatch(page, field, value, async () => {
    await input.fill(String(value));
    await input.blur();
  });
}

/** 切换动画卡片（通用页签的预览网格，按 data-transition 精确定位） */
/** 切换页签风格（面板「布局」→「标签风格」卡片组） */
export async function setTagsStyle(page: Page, label: RegExp, value: string) {
  const block = page
    .locator(".right-panel .pref-block")
    .filter({ hasText: /标签风格|Tag style/ })
    .first();
  await expect(block).toBeVisible({ timeout: 10_000 });
  await waitForSiteConfigPatch(page, "TagsStyle", value, async () => {
    await block.getByText(label).first().click();
  });
}

export async function setTransitionCard(page: Page, value: string) {
  const card = page.locator(
    `.right-panel .anim-card[data-transition="${value}"]`
  );
  await expect(card).toBeVisible({ timeout: 10_000 });
  if ((await card.getAttribute("class"))?.includes("is-active")) return;
  await waitForSiteConfigPatch(page, "PageTransition", value, async () => {
    await card.click();
  });
}

/** 自定义主色取色（原生 input[type=color] 跨浏览器用脚本填值 + 派发 input） */
export async function pickCustomColor(page: Page, color: string) {
  const picker = page.locator(".right-panel .theme-color__picker");
  await expect(picker).toBeAttached({ timeout: 10_000 });
  await waitForSiteConfigPatch(page, "EpThemeColor", color, async () => {
    await picker.evaluate((el, value) => {
      const input = el as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, color);
  });
}

/** 主色令牌（--primary 内联覆写，默认主色时为空白） */
export const primaryTriplet = (page: Page) =>
  page.evaluate(() =>
    document.documentElement.style.getPropertyValue("--primary").trim()
  );

/** 侧栏宽度变量（--sidebar-width 内联覆写，默认档为空白） */
export const sidebarWidthVar = (page: Page) =>
  page.evaluate(() =>
    document.documentElement.style.getPropertyValue("--sidebar-width").trim()
  );

/** 主题预设属性（默认 / 自定义档不写属性） */
export const presetAttr = (page: Page) =>
  page.evaluate(() =>
    document.documentElement.getAttribute("data-theme-preset")
  );

/** 根元素内联 CSS 变量值（语义色 / 页签高度 / 侧栏宽度等的运行时覆写） */
export const inlineVar = (page: Page, name: string) =>
  page.evaluate(
    key => document.documentElement.style.getPropertyValue(key).trim(),
    name
  );

/** 令牌 → 实际颜色的解析结果（探针元素读 computed 值，验证派生链路） */
export const resolvedColor = (page: Page, expression: string) =>
  page.evaluate(value => {
    const probe = document.createElement("span");
    probe.style.background = value;
    document.body.appendChild(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  }, expression);

/** 根元素上某令牌的 computed 取值（用于档位型令牌断言） */
export const rootVar = (page: Page, name: string) =>
  page.evaluate(
    key =>
      getComputedStyle(document.documentElement).getPropertyValue(key).trim(),
    name
  );

/**
 * 命中悬浮球的 `.set-icon:hover` 规则选择器（判定 = 去掉 `:hover` 后仍匹配该元素）。
 *
 * 悬浮球自带主色底 + 白色图标，一旦被顶栏动作项的浅色 hover 规则命中，
 * 悬停时就会出现「白球消失」——返回空数组才是正确形态。
 */
export const fabHoverRuleSelectors = (page: Page) =>
  page.evaluate(() => {
    const fab = document.querySelector(".setting-fab");
    if (!fab) return ["missing-fab"];
    const hits: string[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRule[];
      try {
        rules = Array.from(sheet.cssRules) as CSSRule[];
      } catch {
        // 跨域样式表读不到规则，跳过
        continue;
      }
      for (const rule of rules) {
        const selector = (rule as CSSStyleRule).selectorText;
        if (!selector?.includes(".set-icon") || !selector.includes(":hover")) {
          continue;
        }
        const matched = selector
          .split(",")
          .map(part => part.replace(/:hover/g, "").trim())
          .some(part => part.length > 0 && fab.matches(part));
        if (matched) hits.push(selector);
      }
    }
    return hits;
  });

/** 主题预设色卡（title 为预设名称，key 为偏好取值） */
export async function pickThemePreset(page: Page, label: string, key: string) {
  const item = page.locator(
    `.right-panel .theme-preset__item[title="${label}"]`
  );
  await expect(item).toBeVisible({ timeout: 10_000 });
  await waitForSiteConfigPatch(page, "ThemePreset", key, async () => {
    await item.click();
  });
}

/** 功能色取色（原生 input[type=color] 跨浏览器用脚本填值 + 派发 input） */
export async function pickSemanticColor(
  page: Page,
  label: string | RegExp,
  color: string,
  field: PreferenceField
) {
  const target = row(page, label);
  await expect(target).toBeVisible({ timeout: 10_000 });
  const picker = target.locator(".semantic-color__picker");
  await waitForSiteConfigPatch(page, field, color, async () => {
    await picker.evaluate((el, value) => {
      const input = el as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, color);
  });
}

/** 功能色恢复默认（panel 行内的恢复按钮，写入空串） */
export async function resetSemanticColor(
  page: Page,
  label: string | RegExp,
  field: PreferenceField
) {
  const target = row(page, label);
  const button = target.locator(".semantic-color__reset");
  if (!(await button.count())) return;
  await waitForSiteConfigPatch(page, field, "", async () => {
    await button.click();
  });
}

/** 文本偏好行填值（失焦提交，如 Logo 图片地址） */
export async function setText(
  page: Page,
  label: string | RegExp,
  field: PreferenceField,
  value: string
) {
  const target = row(page, label);
  await expect(target).toBeVisible({ timeout: 10_000 });
  const input = target.locator("input").first();
  if ((await input.inputValue()) === value) return;
  await waitForSiteConfigPatch(page, field, value, async () => {
    await input.fill(value);
    await input.blur();
  });
}

/**
 * 确保导航模式为「垂直」：侧栏 / 顶栏齿轮 / 侧栏 Logo 等断言只在垂直布局成立，
 * 而布局模式随站点配置持久化——上个用例（或上一次跑批）留下的水平 / 混合布局
 * 会让后续用例找不到入口（`.set-icon` 不在水平顶栏里）。
 */
export async function ensureVerticalLayout(page: Page) {
  await ensurePanelClosed(page);
  await openSettingPanel(page);
  await switchSettingTab(page, "布局");
  const block = page
    .locator(".right-panel .pref-block")
    .filter({ hasText: /菜单布局/ })
    .first();
  const vertical = block.locator('.pref-choice__item[data-choice="vertical"]');
  await expect(vertical).toBeVisible({ timeout: 10_000 });
  if ((await vertical.getAttribute("aria-pressed")) !== "true") {
    await waitForSiteConfigPatch(page, "Layout", "vertical", async () => {
      await vertical.click();
    });
  }
  await closePanel(page);
}

/** 确保设置面板处于关闭态：抽屉遮罩会盖住顶栏图标，跨用例残留会让入口不可见 */
export async function ensurePanelClosed(page: Page) {
  const panel = page.locator(".right-panel");
  if (await panel.isVisible().catch(() => false)) {
    await closePanel(page);
  }
}

/** 顶栏组件落位选择（组件列表不是 `PrefRow`，用列表项自身的选择器定位） */
export async function setWidgetPosition(
  page: Page,
  label: string | RegExp,
  optionLabel: string | RegExp,
  widgetKey: string,
  position: "header" | "more" | "user-dropdown"
) {
  const item = page
    .locator(".right-panel .navbar-widgets__item")
    .filter({ hasText: label })
    .first();
  await expect(item).toBeVisible({ timeout: 10_000 });
  // 最小化 PATCH 只提交实际变更键：以本地现有落位为基线构造期望对象，
  // 不再等兼容镜像 NavbarMoreWidgets（未变化时不会进入载荷）。
  const current =
    (await page.evaluate(() => {
      const raw = localStorage.getItem("responsive-configure");
      return raw
        ? (JSON.parse(raw).widgetPositions as
            Record<string, unknown> | undefined)
        : undefined;
    })) ?? {};
  const expectedPositions = { ...current, [widgetKey]: position };
  await waitForSiteConfigPatch(
    page,
    "WidgetPositions",
    expectedPositions,
    async () => {
      await item.locator(".el-select").click();
      const listId = await item
        .locator("[aria-controls]")
        .first()
        .getAttribute("aria-controls");
      const option = listId
        ? page.locator(`#${listId} .el-select-dropdown__item`)
        : page.locator(".el-select-dropdown__item");
      await option.filter({ hasText: optionLabel }).first().click();
    },
    config => {
      const positions = config.WidgetPositions as
        Record<string, unknown> | undefined;
      expect(positions?.[widgetKey], `落位未生效：${widgetKey}`).toBe(position);
      const more = (config.NavbarMoreWidgets as unknown[] | undefined) ?? [];
      if (position === "more") expect(more).toContain(widgetKey);
      else expect(more).not.toContain(widgetKey);
    }
  );
}

/** 等坐标真正命中目标页签：EP loading 遮罩淡出期仍会拦截 pointer events（见 README 陷阱表）。 */
export async function waitForTagsHit(page: Page, index: number) {
  const tag = page.locator(".tags-view .scroll-item").nth(index);
  await expect
    .poll(
      async () => {
        const box = await tag.boundingBox();
        if (!box) return false;
        return page.evaluate(
          ({ x, y }) =>
            Boolean(
              document
                .elementFromPoint(x, y)
                ?.closest(".tags-view .scroll-item")
            ),
          { x: box.x + box.width / 2, y: box.y + box.height / 2 }
        );
      },
      { timeout: 10_000 }
    )
    .toBe(true);
}

/** 按坐标中键点击（页签条带过渡动画，webkit 下 click 会卡在稳定性等待） */
export async function middleClick(page: Page, index: number) {
  await waitForTagsHit(page, index);
  const box = await page
    .locator(".tags-view .scroll-item")
    .nth(index)
    .boundingBox();
  if (!box) throw new Error(`第 ${index} 个页签不可见`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, {
    button: "middle"
  });
}

/** 侧栏当前展开的一级菜单数（手风琴判定用；`.outer-most` 为顶层菜单标记） */
export const openedSubMenus = (page: Page) =>
  page.locator(".sidebar-container .el-sub-menu.outer-most.is-opened").count();

/** 一级菜单标题（手风琴用例点击用） */
export const topMenuTitles = (page: Page) =>
  page.locator(
    ".sidebar-container .el-sub-menu.outer-most > .el-sub-menu__title"
  );

/** 关闭面板：点遮罩（遮罩铺满视口但层级低于面板，点它即「点面板外」） */
export async function closePanel(page: Page) {
  const width = page.viewportSize()?.width ?? 1280;
  await page
    .locator(".right-panel-background")
    .click({ position: { x: 120, y: 300 }, force: true });
  await expect
    .poll(
      async () =>
        (await page.locator(".right-panel").first().boundingBox())?.x ?? 0,
      { timeout: 10_000 }
    )
    .toBeGreaterThan(width - 20);
}

/** 读取本地存储 configure 命名空间里的字段值 */
export async function storedConfigureValue(page: Page, key: string) {
  return page.evaluate(k => {
    const raw = localStorage.getItem("responsive-configure");
    return raw ? (JSON.parse(raw)[k] as unknown) : undefined;
  }, key);
}

/**
 * 外观归一：部分用例假设浅色外观（「半暗侧栏 / 半暗顶栏」的 `:not(.dark)` 选择器、
 * 「顶栏明暗切换」的初始 `not.toHaveClass(/dark/)` 断言）——跑批前环境若被手动切成
 * 深色会整条失败。用例内先经面板把主题模式切回「浅色」（实现与 e2e/theme-dark.e2e.ts
 * 的 switchTheme 同口径：走面板控件，不直接写 localStorage）。
 */
export async function ensureLightTheme(page: Page) {
  const dark = await page.evaluate(() =>
    document.documentElement.classList.contains("dark")
  );
  if (!dark) return;
  await openSettingPanel(page);
  await page
    .locator(".right-panel")
    .locator(".pure-segmented")
    .first()
    .locator(".pure-segmented-item", { hasText: /浅色|Light/ })
    .click();
  await page.waitForFunction(
    () => !document.documentElement.classList.contains("dark")
  );
  await closePanel(page);
}

/**
 * 键位录制：点击键位控件进入录制态 → 按键 → 等待落库。
 * 当前值已等于目标值时跳过（避免等一次不会发生的 PATCH）。
 */
export async function recordShortcut(
  page: Page,
  label: string | RegExp,
  keys: string,
  field: PreferenceField,
  expected: string
) {
  if ((await storedConfigureValue(page, camelField(field))) === expected)
    return;
  const target = row(page, label);
  await expect(target).toBeVisible({ timeout: 10_000 });
  const trigger = target.locator(".shortcut-input__trigger");
  await waitForSiteConfigPatch(page, field, expected, async () => {
    await trigger.click();
    await expect(trigger).toHaveClass(/is-recording/);
    await page.keyboard.press(keys);
  });
  await expect(trigger).not.toHaveClass(/is-recording/, { timeout: 10_000 });
}

/** 清除键位（空串 = 不启用该动作） */
export async function clearShortcut(
  page: Page,
  label: string | RegExp,
  field: PreferenceField
) {
  if ((await storedConfigureValue(page, camelField(field))) === "") return;
  const target = row(page, label);
  await expect(target).toBeVisible({ timeout: 10_000 });
  await waitForSiteConfigPatch(page, field, "", async () => {
    await target.locator(".shortcut-input__clear").click();
  });
}

/** PrefChoice 卡片组（面包屑样式 / 偏好入口位置等）：按 data-choice 定位并等待落库。
 * 可选 `label` 把定位收进目标行——不同区块可能出现同值档位（如顶栏模式的「固定」
 * 与偏好入口的「悬浮球」同为 `fixed`），不收窄会命中多个卡片（strict mode 冲突）。 */
export async function setPrefChoice(
  page: Page,
  value: string,
  field: PreferenceField,
  label?: string | RegExp
) {
  const scope = label ? row(page, label) : page.locator(".right-panel");
  const choice = scope.locator(`.pref-choice__item[data-choice="${value}"]`);
  await expect(choice).toBeVisible({ timeout: 10_000 });
  if ((await choice.getAttribute("aria-pressed")) === "true") return;
  await waitForSiteConfigPatch(page, field, value, async () => {
    await choice.click();
  });
}

/** 面包屑样式（普通 / 浅底） */
export function setBreadcrumbStyle(page: Page, value: "normal" | "background") {
  return setPrefChoice(page, value, "BreadcrumbStyle");
}

/** 读取前端站点配置（聚合端点，与页面 getSiteConfig 同源） */
export async function readSiteConfig(page: Page) {
  const resp = await page.request.get("/api/system/configs/WEB_SITE_CONFIG");
  return ((await resp.json())?.config ?? {}) as Record<string, unknown>;
}

/**
 * 站点配置直写（跨用例共享状态的自愈/还原用）：与页面 saveSiteConfig 走同一
 * 聚合端点——通用 CRUD 端点（`/api/system/config/system`）写库不刷新该端点的
 * 读缓存，直写后页面刷新仍见旧值。写入后回读确认：在途自动保存可能晚到覆盖。
 */
export async function patchSiteConfig(
  page: Page,
  patch: Record<string, unknown>
) {
  let after: Record<string, unknown> = {};
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await readSiteConfig(page);
    await page.request.patch("/api/system/configs/WEB_SITE_CONFIG", {
      data: { ...current, ...patch }
    });
    after = await readSiteConfig(page);
    const ok = Object.entries(patch).every(
      ([key, expected]) => after[key] === expected
    );
    if (ok) return;
    await page.waitForTimeout(400);
  }
  throw new Error(
    `站点配置写回失败（3 次重试后仍不一致）：${JSON.stringify(patch)} → ${JSON.stringify(
      Object.fromEntries(Object.keys(patch).map(key => [key, after[key]]))
    )}`
  );
}
