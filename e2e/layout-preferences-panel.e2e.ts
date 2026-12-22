import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  ADMIN,
  type SiteConfigSnapshot,
  captureSiteConfig,
  login,
  openMenuPath,
  openSettingPanel,
  restoreSiteConfig,
  switchSettingTab
} from "./helpers";
import {
  SITE_CONFIG_PATCH_TIMEOUT,
  SITE_CONFIG_URL,
  clearShortcut,
  closePanel,
  ensureLightTheme,
  ensurePanelClosed,
  ensureVerticalLayout,
  middleClick,
  openedSubMenus,
  patchSiteConfig,
  pickCustomColor,
  primaryTriplet,
  recordShortcut,
  rootVar,
  row,
  setBreadcrumbStyle,
  setHeaderMode,
  setNumber,
  setScale,
  setSelect,
  setSwitch,
  setTagsStyle,
  setWidgetPosition,
  setTransitionCard,
  sidebarWidthVar,
  topMenuTitles,
  waitForSiteConfigPatch,
  waitForTagsHit
} from "./layout-preferences-shared";

let siteConfig: SiteConfigSnapshot | null = null;

/**
 * 侧栏开合收敛：点侧栏底部的折叠控件切换，不依赖 Alt+S 快捷键——
 * 快捷键在输入态（el-switch 内部的 checkbox 也算 input）聚焦时不生效，
 * 前序用例也可能改键位或关掉总开关，按键会静默失效（侧栏迟迟不动）。
 * 点击位置落在侧栏内：折叠态悬停展开会把折叠类临时去掉，故切换后把鼠标移开复位。
 */
async function setSidebarFolded(
  page: Page,
  collapsed: Locator,
  folded: boolean
) {
  if ((await collapsed.count()) === (folded ? 1 : 0)) return;
  await page
    .locator(".sidebar-container .left-collapse [role='button']")
    .first()
    .click();
  await page.mouse.move(900, 300);
  await expect
    .poll(() => collapsed.count(), { timeout: 20_000 })
    .toBe(folded ? 1 : 0);
}

test.describe("布局偏好（面板实时生效）· 面板与外观", () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    siteConfig = await captureSiteConfig(page);
    // 布局残留防御：切换菜单布局的用例会把 Layout 落库（站点配置），跨用例 /
    // 跨浏览器批次残留时页面会以横向或混合布局启动，依赖纵向形态的断言随之失败
    await ensureVerticalLayout(page);
  });

  test.afterEach(async ({ page }) => {
    // 偏好入口自愈（用例可能关闭入口或切到悬浮球）：直写站点配置 + 本地存储后重载
    if (
      (await page
        .locator(".set-icon")
        .count()
        .catch(() => 0)) === 0
    ) {
      // 等自动保存（600ms 防抖）落地，避免自愈被在途保存覆盖
      await page.waitForTimeout(800);
      await patchSiteConfig(page, {
        EnablePreferences: true,
        PreferencesPosition: "header"
      }).catch(() => undefined);
      await page
        .evaluate(() => {
          const raw = localStorage.getItem("responsive-configure");
          if (!raw) return;
          const cfg = JSON.parse(raw);
          cfg.enablePreferences = true;
          cfg.preferencesPosition = "header";
          localStorage.setItem("responsive-configure", JSON.stringify(cfg));
        })
        .catch(() => undefined);
      await page.reload().catch(() => undefined);
      await page
        .locator(".set-icon")
        .first()
        .waitFor({ timeout: 15_000 })
        .catch(() => undefined);
    }

    // 侧栏若处于折叠态（快捷键 / 悬停用例可能折叠过），先展开复位
    if (
      (await page
        .locator(".sidebar-container .el-menu--collapse")
        .count()
        .catch(() => 0)) > 0
    ) {
      await page.keyboard.press("Alt+s").catch(() => undefined);
    }

    // 复位：整包快照写回即可收敛全部站点级偏好（逐个控件复位会在每个设置项上
    // 额外等一次 PATCH，50+ 项让本 spec 的 afterEach 拖到分钟级）。先等自动保存
    // 的 600ms 防抖 + 在途请求落地，避免写回被晚到的旧值 PATCH 覆盖。
    await page.waitForTimeout(900);
    // 整包快照写回：Layout/Title/主题等所有站点级偏好回到用例开始前的值，
    // 失败路径也不会把状态留给后续 spec（helpers 内回读校验 + 重试）
    await restoreSiteConfig(page, siteConfig);
    siteConfig = null;
  });

  test("偏好抽屉为四页签结构，紧凑模式实时生效并持久化", async ({ page }) => {
    await openSettingPanel(page);
    const tabs = page.locator(".right-panel .el-tabs__item");
    await expect(tabs).toHaveCount(4);
    await expect(tabs.nth(0)).toHaveText(/外观|Appearance/);
    await expect(tabs.nth(1)).toHaveText(/布局|Layout/);
    await expect(tabs.nth(2)).toHaveText(/通用|General/);
    await expect(tabs.nth(3)).toHaveText(/快捷键|Shortcuts/);

    await switchSettingTab(page, "通用");
    await expect(row(page, "紧凑模式")).toBeVisible();

    // 开启紧凑模式：内容区行高密度档位（24 → 16）并居中限宽
    await setSwitch(page, "紧凑模式", true, "CompactMode");
    const section = page.locator("section.app-main").first();
    await expect(section).toHaveClass(/compact/, { timeout: 10_000 });
    await expect
      .poll(async () =>
        section.evaluate(el =>
          getComputedStyle(el).getPropertyValue("--content-gap").trim()
        )
      )
      .toBe("16px");

    // 刷新后仍生效（站点配置已落库）
    await page.reload();
    await expect(page.locator("section.app-main").first()).toHaveClass(
      /compact/,
      { timeout: 15_000 }
    );

    // 关闭后恢复缺省留白
    await openSettingPanel(page);
    await switchSettingTab(page, "通用");
    await setSwitch(page, "紧凑模式", false, "CompactMode");
    await expect(page.locator("section.app-main").first()).not.toHaveClass(
      /compact/,
      { timeout: 10_000 }
    );
  });

  test("顶栏滚动自动隐藏：下滑隐藏、上滑恢复", async ({ page }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "通用");
    await setSwitch(page, "顶栏自动隐藏", true, "HeaderMode", "auto");

    // 复核开关已落本地存储（hook 读同一来源），避免把点选失败误判成动效失效
    const stored = await page.evaluate(() => {
      const raw = localStorage.getItem("responsive-configure");
      return raw ? JSON.parse(raw).headerMode === "auto" : false;
    });
    expect(stored, "顶栏自动隐藏开关应已开启（存储已更新）").toBe(true);

    await closePanel(page);

    const header = page.locator(".fixed-header").first();
    const scrollWrap = page.locator(".app-main .el-scrollbar__wrap").first();
    await expect(scrollWrap).toBeVisible({ timeout: 10_000 });

    // 向下滚动超过阈值：固定头部整块移出视口
    const hiddenTop = await scrollWrap.evaluate(el => {
      el.scrollTop = 600;
      return el.scrollTop;
    });
    expect(hiddenTop).toBeGreaterThan(96);
    await expect(header).toHaveClass(/header-hidden/, { timeout: 10_000 });
    // 位移判定用 getBoundingClientRect（移出视口后 boundingBox() 返回 null）
    await expect
      .poll(async () => header.evaluate(el => el.getBoundingClientRect().y), {
        timeout: 10_000
      })
      .toBeLessThan(0);

    // 向上滚动：立即恢复
    await scrollWrap.evaluate(el => {
      el.scrollTop = 0;
    });
    await expect(header).not.toHaveClass(/header-hidden/, { timeout: 10_000 });
    await expect
      .poll(async () => header.evaluate(el => el.getBoundingClientRect().y))
      .toBeGreaterThanOrEqual(0);
  });

  test("外观：圆角与字号档位实时缩放设计令牌", async ({ page }) => {
    await openSettingPanel(page);
    // 外观为默认页签
    // 固定测底部操作按钮（面板内其它按钮可能来自各区块，尺寸档不同、圆角口径不同）
    const radiusOf = () =>
      page
        .locator(".right-panel .lay-panel__footer .el-button")
        .first()
        .evaluate(el => getComputedStyle(el).borderRadius);
    // 行标签消费 --font-size-base（外观页签默认可见，避免测量隐藏页签里的元素）
    const labelFontSize = () =>
      row(page, /灰色模式|Grey mode/)
        .locator(".pref-row__text")
        .evaluate(el => parseFloat(getComputedStyle(el).fontSize));

    const defaultRadius = await radiusOf();
    const defaultFont = await labelFontSize();

    // 圆角「特大」：--radius-scale 2 → 按钮圆角相对默认档翻倍。基准值随设计令牌
    // 整改变化（当前按钮圆角取 --radius-md = 6px），**不写死像素**——写死会随令牌
    // 调整静默过期（历史上 8 → 6 就让本断言从 16px 失效成 12px）。
    const defaultRadiusPx = Number.parseFloat(defaultRadius);
    await setScale(page, "圆角", "特大", "Radius", "xlarge");
    await expect(page.locator("html")).toHaveAttribute("data-radius", "xlarge");
    await expect
      .poll(async () => Number.parseFloat(await radiusOf()))
      .toBeCloseTo(defaultRadiusPx * 2, 1);

    // 字号「大」：文字令牌整体放大，行内标签随之变大
    await setScale(page, "字号", "大", "FontScale", "large");
    await expect(page.locator("html")).toHaveAttribute("data-font", "large");
    await expect.poll(labelFontSize).toBeGreaterThan(defaultFont);

    // 复位到默认档：属性撤除、取值回到迁移前基准
    await setScale(page, "圆角", "默认", "Radius", "default");
    await setScale(page, "字号", "默认", "FontScale", "default");
    await expect(page.locator("html")).not.toHaveAttribute("data-radius");
    await expect(page.locator("html")).not.toHaveAttribute("data-font");
    await expect.poll(radiusOf).toBe(defaultRadius);
  });

  test("布局：侧栏手风琴与页签中键关闭开关生效", async ({ page }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");

    // 手风琴关闭：两个一级菜单可同时展开（先关开关再刷新，得到确定的初始态）
    await setSwitch(page, "手风琴展开", false, "SidebarAccordion");
    await closePanel(page);
    await page.reload();
    const titles = topMenuTitles(page);
    await titles.nth(0).waitFor({ timeout: 15_000 });
    await titles.nth(0).click();
    await expect.poll(() => openedSubMenus(page)).toBe(1);
    await titles.nth(1).click();
    await expect.poll(() => openedSubMenus(page)).toBe(2);

    // 手风琴打开：同级只保留一项展开
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "手风琴展开", true, "SidebarAccordion");
    await closePanel(page);
    await page.reload();
    await topMenuTitles(page).nth(0).waitFor({ timeout: 15_000 });
    await topMenuTitles(page).nth(0).click();
    await expect.poll(() => openedSubMenus(page)).toBe(1);
    await topMenuTitles(page).nth(1).click();
    await expect.poll(() => openedSubMenus(page)).toBe(1);

    // 中键关闭开关：关掉后中键点击页签不再关闭
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/menu/index");
    const tabs = page.locator(".tags-view .scroll-item");
    await expect(tabs).toHaveCount(3, { timeout: 15_000 }); // 首页 + 用户管理 + 菜单管理

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    // 用第 2 个页签（首页为固定标签不可关闭；末尾页签在窄视口可能被滚出可视区）
    await setSwitch(page, "中键关闭", false, "TagsMiddleClickClose");
    await closePanel(page);
    await middleClick(page, 1);
    await expect(tabs).toHaveCount(3);

    // 打开后中键点击即关闭
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "中键关闭", true, "TagsMiddleClickClose");
    await closePanel(page);
    await middleClick(page, 1);
    await expect(tabs).toHaveCount(2, { timeout: 10_000 });
  });

  test("通用：动态标题与 ⌘K 快捷键", async ({ page }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "通用");

    // 动态标题关闭：跳转页面后浏览器标题保持不变
    await setSwitch(page, "动态标题", false, "DynamicTitle");
    const titleBefore = await page.title();
    await closePanel(page);
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
    await expect
      .poll(() => page.title(), { timeout: 10_000 })
      .toBe(titleBefore);

    // 打开后：标题随页面更新
    await openSettingPanel(page);
    await switchSettingTab(page, "通用");
    await setSwitch(page, "动态标题", true, "DynamicTitle");
    await closePanel(page);
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/menu/index");
    await expect
      .poll(() => page.title(), { timeout: 10_000 })
      .not.toBe(titleBefore);

    // 全局搜索键位清空：快捷键不再唤起命令面板，顶栏入口仍可用
    await openSettingPanel(page);
    await switchSettingTab(page, /快捷键|Shortcuts/);
    await clearShortcut(page, /全局搜索|Global search/, "ShortcutSearchKeys");
    await closePanel(page);
    const palette = page.getByTestId("command-palette");
    await page.keyboard.press("Control+k");
    await expect(palette).toHaveCount(0);
    await page.locator("#header-search").first().click();
    await expect(palette).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await expect(palette).toBeHidden();

    // 录回默认键位后：⌘K 重新生效（末尾统一验证）
    await openSettingPanel(page);
    await switchSettingTab(page, /快捷键|Shortcuts/);
    await recordShortcut(
      page,
      /全局搜索|Global search/,
      "Control+k",
      "ShortcutSearchKeys",
      "mod+k"
    );

    // 切换动画：预览卡片选「关闭」后落库，再选回默认预设（动画区块在通用页签）
    await switchSettingTab(page, "通用");
    await setTransitionCard(page, "none");
    const storedTransition = await page.evaluate(() => {
      const raw = localStorage.getItem("responsive-configure");
      return raw ? JSON.parse(raw).pageTransition : undefined;
    });
    expect(storedTransition, "切换动画应已落本地存储").toBe("none");
    await setTransitionCard(page, "fade-transform");

    await closePanel(page);
    await page.keyboard.press("Control+k");
    await expect(palette).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");
  });

  test("外观：自定义主色写入主色令牌，可回退预设色", async ({ page }) => {
    await ensureLightTheme(page);
    await openSettingPanel(page);
    // 归一：先点回「亮白」预设色——前序失败用例可能未执行结尾的回退，
    // 残留的自定义主色会让「默认无内联覆写」的初始断言级联失败
    await page.locator(".right-panel .theme-color li").first().click();
    // 外观为默认页签；默认状态下主色无内联覆写
    await expect.poll(() => primaryTriplet(page), { timeout: 10_000 }).toBe("");

    await pickCustomColor(page, "#12b76a");
    // 主色令牌被覆写为取色值的 HSL 三元组，色块进入选中态
    await expect
      .poll(() => primaryTriplet(page), { timeout: 10_000 })
      .not.toBe("");
    await expect(page.locator(".right-panel .theme-color__custom")).toHaveClass(
      /is-custom-active/
    );

    // 落本地存储：themeColor 记 custom，色值在 epThemeColor
    const stored = await page.evaluate(() => {
      const raw = localStorage.getItem("responsive-layout");
      return raw ? JSON.parse(raw) : {};
    });
    expect(stored.themeColor).toBe("custom");
    expect(stored.epThemeColor?.toLowerCase()).toBe("#12b76a");

    // 刷新后仍生效（站点配置已落库）
    await page.reload();
    await expect
      .poll(() => primaryTriplet(page), { timeout: 15_000 })
      .not.toBe("");

    // 回退：点回亮白色块（默认皮肤 + 默认主色，内联覆写撤除）
    await openSettingPanel(page);
    await page.locator(".right-panel .theme-color li").first().click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect.poll(() => primaryTriplet(page), { timeout: 10_000 }).toBe("");
  });

  test("布局：侧栏宽度实时生效并落库", async ({ page }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");

    const sidebarWidth = () =>
      page
        .locator(".sidebar-container")
        .first()
        .evaluate(el => getComputedStyle(el).width);
    // 基准宽度取设计令牌现值：令牌调整（如 224px）不牵动用例
    const baseWidth = await rootVar(page, "--sidebar-width");
    expect(await sidebarWidth()).toBe(baseWidth);

    await setNumber(page, "侧栏宽度", "SidebarWidth", 260);
    await expect
      .poll(() => sidebarWidthVar(page), { timeout: 10_000 })
      .toBe("260px");
    await expect.poll(sidebarWidth, { timeout: 10_000 }).toBe("260px");

    // 刷新后仍生效（站点配置已落库）
    await page.reload();
    await expect
      .poll(() => sidebarWidthVar(page), { timeout: 15_000 })
      .toBe("260px");
    await expect.poll(sidebarWidth, { timeout: 10_000 }).toBe("260px");

    // 复位到基准宽度：撤除内联覆写、回到设计令牌默认值
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setNumber(
      page,
      "侧栏宽度",
      "SidebarWidth",
      Number.parseInt(baseWidth, 10)
    );
    // 复位后：库值等于设计令牌默认时会撤除内联覆写；库值若为历史值则保留内联基准
    await expect
      .poll(
        async () => {
          const value = await sidebarWidthVar(page);
          return value === "" || value === baseWidth;
        },
        { timeout: 10_000 }
      )
      .toBe(true);
    await expect.poll(sidebarWidth, { timeout: 10_000 }).toBe(baseWidth);
  });

  test("布局：固定顶栏、面包屑与顶栏组件显隐", async ({ page }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");

    // 面包屑显隐
    await expect(page.locator(".breadcrumb-container")).toBeVisible();
    await setSwitch(page, "面包屑", false, "BreadcrumbVisible");
    await expect(page.locator(".breadcrumb-container")).toHaveCount(0);
    await setSwitch(page, "面包屑", true, "BreadcrumbVisible");
    await expect(page.locator(".breadcrumb-container")).toBeVisible();

    // 顶栏组件落位（菜单搜索 / 消息通知；打开设置面板的齿轮不受落位影响）
    await setWidgetPosition(page, "菜单搜索", "不显示", "search", "none");
    await expect(page.locator("#header-search")).toHaveCount(0);
    await setWidgetPosition(page, "菜单搜索", "顶栏", "search", "header");
    await expect(page.locator("#header-search")).toBeVisible();
    await setWidgetPosition(page, "消息通知", "不显示", "notice", "none");
    await expect(page.locator("#header-notice")).toHaveCount(0);
    await setWidgetPosition(page, "消息通知", "顶栏", "notice", "header");
    await expect(page.locator("#header-notice")).toBeVisible();

    // 顶栏模式四态：静止档 = 非固定头布局（固定头部整块消失，改由外层滚动）
    await setHeaderMode(page, "static");
    await expect(page.locator("section.app-main-nofixed-header")).toBeVisible({
      timeout: 10_000
    });
    await expect(page.locator(".fixed-header")).toHaveCount(0);

    // 回到固定档恢复固定头布局
    await setHeaderMode(page, "fixed");
    await expect(page.locator("section.app-main")).toBeVisible({
      timeout: 10_000
    });
    await expect(page.locator(".fixed-header")).toHaveCount(1);
  });

  test("布局：顶栏模式四态与会话级自动隐藏可切换", async ({ page }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");

    // 自动档：固定头保留 + 自动隐藏生效（下滑隐藏、上滑恢复由顶栏用例覆盖）
    await setHeaderMode(page, "auto");
    await expect(page.locator(".fixed-header")).toHaveCount(1);
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const raw = localStorage.getItem("responsive-configure");
            return raw ? JSON.parse(raw).headerMode === "auto" : false;
          }),
        { timeout: 10_000 }
      )
      .toBe(true);

    // 复位：回固定档
    await setHeaderMode(page, "fixed");
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const raw = localStorage.getItem("responsive-configure");
            return raw ? JSON.parse(raw).headerMode === "fixed" : false;
          }),
        { timeout: 10_000 }
      )
      .toBe(true);
  });

  /**
   * 水平布局的顶栏在固定档下是覆盖层（`.fixed-header` 脱离文档流），内容区必须按
   * 固定头部总高留出 padding-top。漏让位时页面顶部一整行被顶栏压住——首页顶部统计卡
   * 只见数字不见标题、点阵时钟只露一部分。
   */
  test("布局：水平布局 + 固定顶栏时内容区为顶栏让位", async ({ page }) => {
    /**
     * 本用例要改「菜单布局」本身，故不走 `row()`（含 `:visible` 过滤，布局切到水平后
     * 命中不稳），改用区块级定位——与其它用例的档位选择同口径的 `.pref-block`。
     */
    const setMenuLayout = async (choice: "vertical" | "horizontal") => {
      const target = page
        .locator(".right-panel .pref-block")
        .filter({ hasText: /菜单布局/ })
        .first();
      await expect(target).toBeVisible({ timeout: 10_000 });
      const option = target.locator(
        `.pref-choice__item[data-choice="${choice}"]`
      );
      if ((await option.getAttribute("aria-pressed")) === "true") return;
      await waitForSiteConfigPatch(page, "Layout", choice, async () => {
        await option.click();
      });
    };

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    // 用例可能在任意持久化布局下开跑：先归位垂直（`setHeaderMode` 走 row()，依赖
    // 垂直态的面板行结构），顶栏模式设好后再切水平
    await setMenuLayout("vertical");
    await setHeaderMode(page, "fixed");
    await setMenuLayout("horizontal");
    await closePanel(page);

    await page.goto("/#/welcome");
    await expect(page.locator(".fixed-header")).toBeVisible({
      timeout: 10_000
    });
    // 首页卡片有入场位移（v-motion y: 100 → 0），等动画结束再量几何
    await page.waitForTimeout(1200);

    const geometry = await page.evaluate(() => {
      const chrome = document.querySelector(
        ".fixed-header"
      ) as HTMLElement | null;
      const main = document.querySelector(
        "section.app-main"
      ) as HTMLElement | null;
      const firstCard = document.querySelector(
        ".el-card.app-card"
      ) as HTMLElement | null;
      const chromeRect = chrome?.getBoundingClientRect();
      const cardRect = firstCard?.getBoundingClientRect();
      return {
        chromeBottom: chromeRect ? Math.round(chromeRect.bottom) : 0,
        chromePosition: chrome ? getComputedStyle(chrome).position : null,
        paddingTop: main
          ? Number.parseFloat(getComputedStyle(main).paddingTop)
          : 0,
        cardTop: cardRect ? Math.round(cardRect.top) : 0
      };
    });

    // 固定档下顶栏是覆盖层（不是文档流内占位），让位必须由内容区自己完成
    expect(geometry.chromePosition).toBe("fixed");
    expect(geometry.paddingTop).toBeGreaterThanOrEqual(
      geometry.chromeBottom - 2
    );
    expect(geometry.cardTop).toBeGreaterThanOrEqual(geometry.chromeBottom);

    // 复位：垂直布局 + 固定档（后续用例与视觉基线依赖默认布局）
    await ensurePanelClosed(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setMenuLayout("vertical");
    await closePanel(page);
  });

  test("布局：显示顶栏关闭后顶栏整块不渲染（页签条保留）", async ({ page }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");

    // 「显示顶栏」开关与 HeaderHidden 语义相反：关闭开关 = HeaderHidden 落库 true
    await setSwitch(page, /显示顶栏|Show header/, false, "HeaderHidden", true);
    await expect(page.locator(".navbar")).toHaveCount(0);
    // 页签条保留（还原入口仍在）
    await expect(page.locator(".tags-view")).toBeVisible();

    await setSwitch(page, /显示顶栏|Show header/, true, "HeaderHidden", false);
    await expect(page.locator(".navbar")).toHaveCount(1);
  });

  test("布局：页签最大数量自动关闭最早打开的可关闭页签", async ({ page }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setNumber(page, "最大数量", "MaxTagsCount", 2);
    await closePanel(page);

    // 重载让页签回到固定基线（缓存关闭时不保留历史页签）
    await page.reload();
    const tabs = page.locator(".tags-view .scroll-item");
    await expect(tabs.first()).toBeVisible({ timeout: 15_000 });

    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
    await expect(tabs.filter({ hasText: /用户管理|Users/ })).toHaveCount(1, {
      timeout: 15_000
    });

    // 第二次打开：总数超限，最早打开的用户管理被自动关闭
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/menu/index");
    await expect(tabs.filter({ hasText: /菜单管理|Menus/ })).toHaveCount(1, {
      timeout: 15_000
    });
    await expect(tabs.filter({ hasText: /用户管理|Users/ })).toHaveCount(0);
    await expect(tabs).toHaveCount(2);
  });

  test("通用：面板内切换界面语言并落库", async ({ page }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "通用");

    await setSelect(page, /语言|Language/, /English/, "Locale", "en");
    // 面板文案随语言切换（页签首项变英文）
    await expect(
      page.locator(".right-panel .el-tabs__item").first()
    ).toHaveText(/Appearance/, { timeout: 10_000 });
    const stored = await page.evaluate(() => {
      const raw = localStorage.getItem("responsive-locale");
      return raw ? JSON.parse(raw).locale : undefined;
    });
    expect(stored).toBe("en");

    // 切回中文
    await setSelect(page, /语言|Language/, /简体中文/, "Locale", "zh");
    await expect(
      page.locator(".right-panel .el-tabs__item").first()
    ).toHaveText(/外观/, { timeout: 10_000 });
  });

  test("通用：站点标题实时生效（品牌区 + 标签页）并落库", async ({ page }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "通用");

    const patchBodies: string[] = [];
    page.on("request", req => {
      if (req.url().includes(SITE_CONFIG_URL) && req.method() === "PATCH") {
        patchBodies.push(req.postData() ?? "");
      }
    });

    const input = row(page, /站点标题|Site title/).locator("input");
    await expect(input).toBeVisible();

    const nextTitle = `xAdmin-E2E-${Date.now()}`;
    await input.fill(nextTitle);
    await input.press("Enter");

    // 品牌区（侧栏 Logo 文字）与浏览器标签页即时更新
    await expect(page.locator(".sidebar-title").first()).toHaveText(nextTitle);
    await expect
      .poll(() => page.title(), { timeout: 10_000 })
      .toContain(nextTitle);

    // 回写后端：站点配置整包 PATCH 载荷含 Title（此前 Title 不在清单，改不动）
    await expect
      .poll(
        () => patchBodies.some(body => body.includes(`"Title":"${nextTitle}"`)),
        { timeout: SITE_CONFIG_PATCH_TIMEOUT }
      )
      .toBe(true);

    // 复位（避免污染其它用例与视觉基线）
    await input.fill("xAdmin");
    await input.press("Enter");
    await expect(page.locator(".sidebar-title").first()).toHaveText("xAdmin");
  });

  test("布局：半暗侧栏与字号自定义档实时生效", async ({ page }) => {
    await ensureLightTheme(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");

    // 半暗侧栏：浅色外观下侧栏调色板切到深色档
    const menuBg = () =>
      page
        .locator(".sidebar-container")
        .first()
        .evaluate(el =>
          getComputedStyle(el).getPropertyValue("--pure-theme-menu-bg").trim()
        );
    expect(await menuBg()).not.toBe("#1d2b45");

    await setSwitch(page, "半暗侧栏", true, "SemiDarkSidebar");
    await expect(page.locator("html")).toHaveClass(/semi-dark-sidebar/);
    await expect.poll(menuBg, { timeout: 10_000 }).toBe("#1d2b45");

    // 容器实际底色与菜单文字色必须同步变深/变浅（历史缺陷：`--sidebar` 在 :root
    // 已按浅色主题求值，容器覆盖菜单调色板不会回填 → 白底 + 浅色文字，菜单不可见）
    const containerBg = () =>
      page
        .locator(".sidebar-container")
        .first()
        .evaluate(el => getComputedStyle(el).backgroundColor);
    // 断言普通菜单项（排除激活项）：激活项取 --pure-theme-sub-menu-active-text（#fff）
    // 属设计口径，选 .first() 会命中激活的「首页」而误报
    const itemColor = () =>
      page
        .locator(".sidebar-container .el-menu-item:not(.is-active)")
        .first()
        .evaluate(el => getComputedStyle(el).color);
    await expect.poll(containerBg, { timeout: 10_000 }).toBe("rgb(29, 43, 69)");
    expect(await itemColor()).toMatch(/rgba\(254, 254, 254/);

    await setSwitch(page, "半暗侧栏", false, "SemiDarkSidebar");
    await expect(page.locator("html")).not.toHaveClass(/semi-dark-sidebar/);
    await expect.poll(menuBg, { timeout: 10_000 }).not.toBe("#1d2b45");

    // 字号自定义档：档位切到「自定义」后由滑块写 --font-scale 倍率
    await switchSettingTab(page, "外观");
    expect(
      await page.evaluate(() =>
        document.documentElement.style.getPropertyValue("--font-scale")
      )
    ).toBe("");

    await setScale(page, "字号", "自定义", "FontScale", "custom");
    await expect(page.locator("html")).toHaveAttribute("data-font", "custom");

    const runway = row(page, /基准字号|Base font size/).locator(
      ".el-slider__runway"
    );
    const box = await runway.boundingBox();
    expect(box, "基准字号滑块应可见").not.toBeNull();
    // 跑道仅 6px 高：点击点必须在跑道内（y=3），否则会落在父级 .el-slider 上被判拦截
    await runway.click({ position: { x: (box?.width ?? 0) / 2, y: 3 } });
    // 键盘到最大档（EP 滑块支持 Home/End），避免对点击坐标的像素级依赖
    await page.keyboard.press("End");

    // 20px / 14px 基准 = 1.4286 倍率（usePreferenceAttributes 保留 4 位小数）
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            document.documentElement.style.getPropertyValue("--font-scale")
          ),
        { timeout: 10_000 }
      )
      .toBe("1.4286");

    // 回归：大字档下搜索表单 label 必须跟随字号令牌缩放
    // （EP 表单标签字号按尺寸档写死字面量，曾漏接令牌导致 label 保持 14px）
    await page.goto("/#/system/user/index");
    const searchLabel = page
      .locator(".re-plus-search-card .el-form-item__label")
      .first();
    await expect(searchLabel).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(
        () =>
          searchLabel.evaluate(el => parseFloat(getComputedStyle(el).fontSize)),
        { timeout: 10_000 }
      )
      .toBeGreaterThan(17);

    // 回归：大字档下操作按钮与字段仍同行
    // （曾因操作列固定 232px 宽度预留被放大后的按钮组挤出换行）
    const sameRowDelta = await page.evaluate(() => {
      const rowEl = document.querySelector(
        ".re-plus-search-card .plus-form__row"
      );
      const wrapEl = document.querySelector(
        ".re-plus-search-card .plus-search__button__wrapper"
      );
      if (!rowEl || !wrapEl) return null;
      return Math.abs(
        rowEl.getBoundingClientRect().top - wrapEl.getBoundingClientRect().top
      );
    });
    expect(sameRowDelta, "搜索区字段与按钮组应同行").not.toBeNull();
    expect(sameRowDelta!).toBeLessThan(20);

    // 回归：小尺寸档组件（通讯录「按部门/按岗位」分段）字号同样跟随档位
    // （EP 尺寸档字号为写死字面量，曾漏接令牌导致小档文字不缩放）
    await page.goto("/#/system/directory/index");
    const smallControl = page
      .locator(".directory-mode .el-radio-button__inner")
      .first();
    await expect(smallControl).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(
        () =>
          smallControl.evaluate(el =>
            parseFloat(getComputedStyle(el).fontSize)
          ),
        { timeout: 10_000 }
      )
      .toBeGreaterThan(15);

    // 复位：回到设置面板切回默认档后内联倍率撤除
    await openSettingPanel(page);
    await switchSettingTab(page, "外观");
    await setScale(page, "字号", "默认", "FontScale", "default");
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.documentElement.style.getPropertyValue("--font-scale")
        )
      )
      .toBe("");
  });

  test("通用：检查更新给出「已是最新」与「发现新版本」两种结论", async ({
    page
  }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "通用");

    // dev 态 mock 返回当前版本 → 已是最新
    await page
      .getByRole("button", { name: /检查更新|Check for updates/ })
      .click();
    await expect(
      page
        .locator(".el-message")
        .filter({ hasText: /已是最新版本|latest version/ })
        .first()
    ).toBeVisible({ timeout: 10_000 });

    // 远端版本更高 → 提示新版本号
    await page.route("**/version.json*", route =>
      route.fulfill({ json: { version: "99.0.0" } })
    );
    await page
      .getByRole("button", { name: /检查更新|Check for updates/ })
      .click();
    await expect(
      page
        .locator(".el-message")
        .filter({ hasText: /99\.0\.0/ })
        .first()
    ).toBeVisible({ timeout: 10_000 });
    await page.unroute("**/version.json*");
  });

  test("布局：半暗顶栏与快捷键（Alt+S 折叠侧栏 / Alt+L 锁屏）", async ({
    page
  }) => {
    await ensureLightTheme(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");

    // 半暗顶栏：浅色外观下顶栏底色切到深色调色板（#1d2b45）
    const navbarBg = () =>
      page
        .locator(".navbar")
        .evaluate(el => getComputedStyle(el).backgroundColor);
    expect(await navbarBg()).not.toBe("rgb(29, 43, 69)");

    await setSwitch(page, "半暗顶栏", true, "SemiDarkHeader");
    await expect(page.locator("html")).toHaveClass(/semi-dark-header/);
    await expect.poll(navbarBg, { timeout: 10_000 }).toBe("rgb(29, 43, 69)");

    await setSwitch(page, "半暗顶栏", false, "SemiDarkHeader");
    await expect(page.locator("html")).not.toHaveClass(/semi-dark-header/);
    await expect
      .poll(navbarBg, { timeout: 10_000 })
      .not.toBe("rgb(29, 43, 69)");

    // 面板打开时输入态不响应快捷键，收起面板再验
    await closePanel(page);

    // 鼠标移出侧栏：关闭面板的遮罩点击会把光标留在侧栏区域内，
    // 与「折叠态悬停临时展开」存在竞态（悬停展开期间折叠类不出现）
    await page.mouse.move(700, 300);

    // Alt + S：折叠 / 展开侧栏（与顶栏折叠按钮等效）
    const collapsed = page.locator(".sidebar-container .el-menu--collapse");
    await expect(collapsed).toHaveCount(0);
    await page.keyboard.press("Alt+s");
    await expect(collapsed).toHaveCount(1, { timeout: 10_000 });
    await page.keyboard.press("Alt+s");
    await expect(collapsed).toHaveCount(0, { timeout: 10_000 });

    // Alt + L：锁屏（口令核验走 verify-password）
    await page.keyboard.press("Alt+l");
    await expect(page.locator(".lock-screen")).toBeVisible({ timeout: 10_000 });
    await page.locator("#lock-screen-password").fill(ADMIN.password);
    await page.locator("#lock-screen-password").press("Enter");
    await expect(page.locator(".lock-screen")).toHaveCount(0, {
      timeout: 15_000
    });
  });

  test("布局：页签风格可切到「朴素」（opt-in，不影响既有风格）", async ({
    page
  }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");

    const plain = page.locator(
      ".tags-view .scroll-container.plain-scroll-container"
    );
    await expect(plain).toHaveCount(0);

    await setTagsStyle(page, /朴素风格|^Plain$/, "plain");
    await expect(plain).toHaveCount(1, { timeout: 10_000 });

    // 刷新后仍为朴素风格（站点配置已落库）
    await page.reload();
    await expect(plain).toHaveCount(1, { timeout: 15_000 });

    // 复位到灵动风格（默认口径）
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setTagsStyle(page, /灵动|Smart/, "smart");
    await expect(plain).toHaveCount(0, { timeout: 10_000 });
  });

  test("布局：页签可拖拽排序，首页固定位不参与", async ({ page }) => {
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/menu/index");

    const tabs = page.locator(".tags-view .scroll-item");
    await expect(tabs).toHaveCount(3, { timeout: 15_000 });
    const before = await tabs.allTextContents();
    expect(before.length).toBe(3);
    // 内容区 loading 遮罩淡出期会覆盖页签条，先等坐标真正命中页签再拖拽
    await waitForTagsHit(page, 2);

    // 把最后一个页签拖到最前：首页固定位不动，拖动项落到第二位
    const last = await tabs.nth(2).boundingBox();
    const first = await tabs.nth(0).boundingBox();
    expect(last, "被拖拽页签应可见").not.toBeNull();
    expect(first, "首页页签应可见").not.toBeNull();
    await page.mouse.move(
      (last?.x ?? 0) + (last?.width ?? 0) / 2,
      (last?.y ?? 0) + (last?.height ?? 0) / 2
    );
    await page.mouse.down();
    // webkit 实测：mousedown 与首次 mousemove 需要跨过一帧，否则 sortable 的
    // fallback 拖拽不启动（chromium 不敏感）——固定等待在此有确定的时间域理由
    await page.waitForTimeout(150);
    await page.mouse.move(
      (first?.x ?? 0) + 6,
      (first?.y ?? 0) + (first?.height ?? 0) / 2,
      { steps: 12 }
    );
    await page.waitForTimeout(150);
    await page.mouse.up();

    await expect
      .poll(async () => (await tabs.allTextContents()).join("|"), {
        timeout: 10_000
      })
      .not.toBe(before.join("|"));

    const after = await tabs.allTextContents();
    expect(after[0], "首页固定位不变").toBe(before[0]);
    expect(after[1], "拖拽项落到第二位").toBe(before[2]);
    expect(after[2]).toBe(before[1]);
  });

  test("快捷键：自定义锁屏键位即时生效，旧键位失效", async ({ page }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, /快捷键|Shortcuts/);

    // 锁屏键位录成 Ctrl+Shift+L（录制回显随平台：macOS 用符号串）
    await recordShortcut(
      page,
      /锁屏|Lock screen/,
      "Control+Shift+l",
      "ShortcutLockKeys",
      "mod+shift+l"
    );
    const lockTrigger = row(page, /锁屏|Lock screen/).locator(
      ".shortcut-input__trigger"
    );
    await expect(lockTrigger).toContainText(/Ctrl\+Shift\+L|⌘⇧L/);
    await closePanel(page);

    // 旧键位 Alt+L 不再触发（负断言：给一个确定的时间窗）
    await page.keyboard.press("Alt+l");
    await page.waitForTimeout(300);
    await expect(page.locator(".lock-screen")).toHaveCount(0);

    // 新键位 Ctrl+Shift+L 触发锁屏，口令解锁
    await page.keyboard.press("Control+Shift+l");
    await expect(page.locator(".lock-screen")).toBeVisible({ timeout: 10_000 });
    await page.locator("#lock-screen-password").fill(ADMIN.password);
    await page.locator("#lock-screen-password").press("Enter");
    await expect(page.locator(".lock-screen")).toHaveCount(0, {
      timeout: 15_000
    });
  });

  test("快捷键：总开关关闭后全部失效，顶栏按钮不受影响", async ({ page }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, /快捷键|Shortcuts/);
    await setSwitch(
      page,
      /快捷键开关|Enable shortcuts/,
      false,
      "ShortcutEnable"
    );
    await closePanel(page);

    // 锁屏 / 折叠侧栏 / 命令面板均不响应（负断言：给一个确定的时间窗）
    await page.keyboard.press("Alt+l");
    await page.keyboard.press("Alt+s");
    await page.keyboard.press("Control+k");
    await page.waitForTimeout(300);
    await expect(page.locator(".lock-screen")).toHaveCount(0);
    await expect(
      page.locator(".sidebar-container .el-menu--collapse")
    ).toHaveCount(0);
    await expect(page.getByTestId("command-palette")).toHaveCount(0);

    // 顶栏按钮不受开关影响：仍可一键锁屏并解锁
    await page.locator("#header-lock").click();
    await expect(page.locator(".lock-screen")).toBeVisible({ timeout: 10_000 });
    await page.locator("#lock-screen-password").fill(ADMIN.password);
    await page.locator("#lock-screen-password").press("Enter");
    await expect(page.locator(".lock-screen")).toHaveCount(0, {
      timeout: 15_000
    });

    // 复位：重新打开总开关
    await openSettingPanel(page);
    await switchSettingTab(page, /快捷键|Shortcuts/);
    await setSwitch(
      page,
      /快捷键开关|Enable shortcuts/,
      true,
      "ShortcutEnable"
    );
  });

  test("快捷键：保留键与冲突键被拒绝并提示", async ({ page }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, /快捷键|Shortcuts/);

    const lockTrigger = row(page, /锁屏|Lock screen/).locator(
      ".shortcut-input__trigger"
    );
    await lockTrigger.click();
    await expect(lockTrigger).toHaveClass(/is-recording/);

    // 浏览器保留键 Ctrl+S：拒绝并保持录制态
    await page.keyboard.press("Control+s");
    await expect(
      page
        .locator(".el-message")
        .filter({ hasText: /保留键|Reserved/ })
        .first()
    ).toBeVisible({ timeout: 10_000 });
    await expect(lockTrigger).toHaveClass(/is-recording/);

    // 冲突键 Alt+S（已被折叠侧栏占用）：拒绝并保持录制态
    await page.keyboard.press("Alt+s");
    await expect(
      page
        .locator(".el-message")
        .filter({ hasText: /占用|used/ })
        .first()
    ).toBeVisible({ timeout: 10_000 });
    await expect(lockTrigger).toHaveClass(/is-recording/);

    // Esc 取消：退出录制且原键位不变
    await page.keyboard.press("Escape");
    await expect(lockTrigger).not.toHaveClass(/is-recording/);
    await expect(lockTrigger).toContainText(/Alt\+L|⌥L/);
  });

  test("快捷键：Ctrl+, 唤起项目配置面板", async ({ page }) => {
    const panel = page.locator(".right-panel").first();
    const width = page.viewportSize()?.width ?? 1280;
    // 初始为关闭态：面板整体平移出视口右侧
    expect((await panel.boundingBox())?.x ?? 0).toBeGreaterThanOrEqual(
      width - 20
    );

    await page.keyboard.press("Control+,");
    await expect(panel).toBeVisible({ timeout: 10_000 });
    await expect(panel.locator(".el-tabs__item").first()).toBeVisible();
    await closePanel(page);
  });

  test("布局：页签图标、刷新与更多按钮开关", async ({ page }) => {
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
    const tabs = page.locator(".tags-view .scroll-item");
    await expect(tabs).toHaveCount(2, { timeout: 15_000 }); // 首页 + 用户管理
    const userTab = tabs.filter({ hasText: /用户管理|Users/ }).first();

    // 默认全开：页签图标 / 刷新按钮 / 更多按钮
    await expect(userTab.locator(".tag-icon")).toHaveCount(1);
    await expect(page.locator(".tags-view .tags-refresh")).toBeVisible();
    await expect(page.locator(".tags-view .arrow-down")).toBeVisible();

    // 刷新按钮可用：点击后当前页重建（redirect 中转，表格恢复可见）
    await page.locator(".tags-view .tags-refresh").click();
    await expect(page.locator(".el-table").first()).toBeVisible({
      timeout: 15_000
    });

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "页签图标", false, "TagsShowIcon");
    await expect(userTab.locator(".tag-icon")).toHaveCount(0);
    await setSwitch(page, "刷新按钮", false, "TagsShowRefresh");
    await expect(page.locator(".tags-view .tags-refresh")).toHaveCount(0);
    await setSwitch(page, "更多按钮", false, "TagsShowMore");
    await expect(page.locator(".tags-view .arrow-down")).toHaveCount(0);

    // 复位（面板内操作，afterEach 兜底之外先就地收口）
    await setSwitch(page, "页签图标", true, "TagsShowIcon");
    await setSwitch(page, "刷新按钮", true, "TagsShowRefresh");
    await setSwitch(page, "更多按钮", true, "TagsShowMore");
    await expect(userTab.locator(".tag-icon")).toHaveCount(1);
    await expect(page.locator(".tags-view .tags-refresh")).toBeVisible();
    await expect(page.locator(".tags-view .arrow-down")).toBeVisible();
  });

  test("布局：面包屑图标、首页项、单层隐藏与浅底样式", async ({ page }) => {
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
    // `.breadcrumb-container` 即 el-breadcrumb 根（父级传入的类合并到组件根上）
    const crumb = page.locator(".breadcrumb-container");
    await expect(crumb).toBeVisible({ timeout: 15_000 });
    // 默认：显示图标、无首页项
    await expect(crumb.locator(".breadcrumb-icon").first()).toBeVisible();
    await expect(crumb).not.toContainText(/首页|Home/);

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");

    // 关闭图标：图标节点消失
    await setSwitch(page, "面包屑图标", false, "BreadcrumbShowIcon");
    await expect(crumb.locator(".breadcrumb-icon")).toHaveCount(0);
    // 显示首页：列表最前出现「首页」项
    await setSwitch(page, "显示首页", true, "BreadcrumbShowHome");
    await expect(crumb).toContainText(/首页|Home/);
    // 样式切「浅底」：根元素出现背景类
    await setBreadcrumbStyle(page, "background");
    await expect(crumb).toHaveClass(/breadcrumb--background/);
    // 仅一项时隐藏：单层面包屑（首页）整条不渲染
    await setSwitch(page, "仅一项时隐藏", true, "BreadcrumbHideOnlyOne");

    await closePanel(page);
    await page.goto("/#/welcome");
    await expect(page.locator(".breadcrumb-container")).toHaveCount(0);
    // 深层页面仍显示
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
    await expect(crumb).toBeVisible();

    // 复位
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "面包屑图标", true, "BreadcrumbShowIcon");
    await setSwitch(page, "显示首页", false, "BreadcrumbShowHome");
    await setSwitch(page, "仅一项时隐藏", false, "BreadcrumbHideOnlyOne");
    await setBreadcrumbStyle(page, "normal");
    await expect(crumb).not.toHaveClass(/breadcrumb--background/);
  });

  test("过渡：顶部进度条与内容区 loading 开关", async ({ page }) => {
    /**
     * 采样器：用 MutationObserver 记录进度条透明度与内容区 loading 遮罩。
     *
     * 原实现按 16ms 轮询：并行分片高负载下主线程被路由模块求值占满时，
     * 定时器可能整段错过进度条点亮窗口（webkit 实测连挂 3 次）。
     * 改为 DOM 变更驱动后，opacity/节点插入的那一刻就会被记录，不受调度延迟影响。
     */
    const startSampling = () =>
      page.evaluate(() => {
        const w = window as unknown as {
          __progressSamples: string[];
          __loadingSeen: boolean;
          __observer?: MutationObserver;
        };
        w.__progressSamples = [];
        w.__loadingSeen = false;
        w.__observer?.disconnect();
        const record = () => {
          const el = document.getElementById("app-progress");
          // 取内联 style.opacity（意图值）而非 getComputedStyle：opacity 带 200ms
          // transition，路由命中缓存时 start→done 落在同一任务里，computed 值始终
          // 停在过渡起点 0，会把「已点亮」误判成未点亮（main 快机器实测 3 连挂）
          if (el) w.__progressSamples.push(el.style.opacity || "none");
          // 只认内容区自身的 loading 遮罩（页内表格等组件的 loading 挂在更深处）
          if (
            document.querySelector(
              "section.app-main > .el-loading-mask, section.app-main-nofixed-header > .el-loading-mask"
            )
          ) {
            w.__loadingSeen = true;
          }
        };
        record();
        w.__observer = new MutationObserver(record);
        w.__observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["style", "class"]
        });
      });
    const stopSampling = () =>
      page.evaluate(() => {
        const w = window as unknown as {
          __progressSamples: string[];
          __loadingSeen: boolean;
          __observer?: MutationObserver;
        };
        w.__observer?.disconnect();
        return { progress: w.__progressSamples, loading: w.__loadingSeen };
      });

    // 默认（进度条开 / loading 开）：首次访问某页时进度条被点亮
    await startSampling();
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
    // 覆盖 done 后的淡出窗口（200ms 推进 + 200ms 淡出）
    await page.waitForTimeout(700);
    const first = await stopSampling();
    expect(
      first.progress.some(o => parseFloat(o) > 0),
      "默认应点亮顶部进度条"
    ).toBe(true);
    expect(first.loading, "默认显示内容区 loading").toBe(true);

    // 关进度条 + 开内容区 loading：再访问一个未加载的重页面
    await openSettingPanel(page);
    await switchSettingTab(page, "通用");
    await setSwitch(page, "顶部进度条", false, "TransitionProgress");
    await setSwitch(page, "内容区 loading", true, "TransitionLoading");
    await closePanel(page);

    await startSampling();
    await openMenuPath(page, ["数据分析"], "/analysis/dashboard/index");
    await page.waitForTimeout(700);
    const second = await stopSampling();
    expect(
      second.progress.every(o => o === "0" || o === "none"),
      "关闭后不点亮进度条"
    ).toBe(true);
    expect(second.loading, "开启后显示内容区 loading").toBe(true);

    // 复位
    await openSettingPanel(page);
    await switchSettingTab(page, "通用");
    await setSwitch(page, "顶部进度条", true, "TransitionProgress");
    await setSwitch(page, "内容区 loading", true, "TransitionLoading");
  });

  test("顶栏：刷新、折叠与明暗切换按钮开关与行为", async ({ page }) => {
    await ensureLightTheme(page);
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
    const html = page.locator("html");

    // 默认：刷新可见，折叠与明暗切换隐藏
    await expect(page.locator("#header-refresh")).toBeVisible();
    await expect(page.locator("#header-sidebar-toggle")).toHaveCount(0);
    await expect(page.locator("#header-theme-toggle")).toHaveCount(0);

    // 刷新按钮：点击后当前页重建（表格恢复可见）
    await page.locator("#header-refresh").click();
    await expect(page.locator(".el-table").first()).toBeVisible({
      timeout: 15_000
    });

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setWidgetPosition(
      page,
      "顶栏折叠",
      "顶栏",
      "sidebarToggle",
      "header"
    );
    await setWidgetPosition(
      page,
      "顶栏明暗切换",
      "顶栏",
      "themeToggle",
      "header"
    );
    await closePanel(page);

    // 折叠按钮：与侧栏底部折叠等效
    const collapsed = page.locator(".sidebar-container .el-menu--collapse");
    await page.locator("#header-sidebar-toggle").click();
    await expect(collapsed).toHaveCount(1, { timeout: 10_000 });
    await page.locator("#header-sidebar-toggle").click();
    await expect(collapsed).toHaveCount(0, { timeout: 10_000 });

    // 明暗切换：html.dark 往返
    await expect(html).not.toHaveClass(/dark/);
    await page.locator("#header-theme-toggle").click();
    await expect(html).toHaveClass(/dark/, { timeout: 10_000 });
    await page.locator("#header-theme-toggle").click();
    await expect(html).not.toHaveClass(/dark/, { timeout: 10_000 });

    // 复位
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setWidgetPosition(
      page,
      "顶栏折叠",
      "不显示",
      "sidebarToggle",
      "none"
    );
    await setWidgetPosition(
      page,
      "顶栏明暗切换",
      "不显示",
      "themeToggle",
      "none"
    );
  });

  test("侧栏：折叠态悬停临时展开，关闭开关后不展开", async ({ page }) => {
    const sidebar = page.locator(".sidebar-container");
    const collapsed = page.locator(".sidebar-container .el-menu--collapse");
    // 先等侧栏菜单渲染完成：折叠类与菜单同帧生成，未渲染时读 count 会把
    // 「还没画出来」误判成展开态（随后按键会把折叠按成展开）
    await expect(
      page.locator(".sidebar-container .el-menu").first()
    ).toBeVisible({ timeout: 20_000 });

    // 折叠侧栏：按当前实际状态收敛，上一条用例的侧栏开合状态会残留
    await setSidebarFolded(page, collapsed, true);
    await expect(collapsed).toHaveCount(1, { timeout: 20_000 });

    // 悬停侧栏：临时展开（折叠类消失）
    const box = await sidebar.boundingBox();
    expect(box, "侧栏应可见").not.toBeNull();
    await page.mouse.move((box?.x ?? 0) + 20, (box?.y ?? 0) + 300);
    await expect(collapsed).toHaveCount(0, { timeout: 20_000 });

    // 移开：复位为折叠态
    await page.mouse.move((box?.x ?? 0) + 700, (box?.y ?? 0) + 300);
    await expect(collapsed).toHaveCount(1, { timeout: 20_000 });

    // 关闭开关后悬停不再展开（负断言：给一个确定的时间窗）
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "悬停展开", false, "SidebarExpandOnHover");
    await closePanel(page);

    // 负断言的基线是折叠态：面板交互若因残留把侧栏带成展开，先折叠回来再取基线
    await page.mouse.move(900, 300);
    await setSidebarFolded(page, collapsed, true);
    await expect(collapsed).toHaveCount(1, { timeout: 20_000 });

    const boxAfter = await sidebar.boundingBox();
    await page.mouse.move((boxAfter?.x ?? 0) + 20, (boxAfter?.y ?? 0) + 300);
    await page.waitForTimeout(300);
    await expect(collapsed).toHaveCount(1);

    // 复位：移开鼠标 → 展开侧栏 → 打开开关
    await page.mouse.move((boxAfter?.x ?? 0) + 700, (boxAfter?.y ?? 0) + 300);
    await setSidebarFolded(page, collapsed, false);
    await expect(collapsed).toHaveCount(0, { timeout: 20_000 });
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "悬停展开", true, "SidebarExpandOnHover");
  });
});
