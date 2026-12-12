import { expect, test } from "@playwright/test";
import {
  type SiteConfigSnapshot,
  captureSiteConfig,
  login,
  openMenuPath,
  openSettingPanel,
  restoreSiteConfig,
  switchSettingTab
} from "./helpers";
import {
  closePanel,
  ensurePanelClosed,
  ensureVerticalLayout,
  fabHoverRuleSelectors,
  inlineVar,
  middleClick,
  patchSiteConfig,
  pickSemanticColor,
  pickThemePreset,
  presetAttr,
  resetSemanticColor,
  resolvedColor,
  rootVar,
  row,
  setNumber,
  setPrefChoice,
  setSwitch,
  setText,
  setWidgetPosition,
  sidebarWidthVar,
  storedConfigureValue,
  storedPreferenceValue,
  waitForSiteConfigPatch
} from "./layout-preferences-shared";

let siteConfig: SiteConfigSnapshot | null = null;

test.describe("布局偏好（面板实时生效）· 布局与交互", () => {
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

  test("侧栏：拖拽把手调宽并落库", async ({ page }) => {
    // 基准宽度：当前有效值（内联覆写优先、默认档回落设计令牌），
    // 拖拽断言基于该值推导，不依赖前序用例留下的宽度状态
    const baseWidth = await page.evaluate(() => {
      const inline =
        document.documentElement.style.getPropertyValue("--sidebar-width");
      const raw =
        inline ||
        getComputedStyle(document.documentElement).getPropertyValue(
          "--sidebar-width"
        );
      return Number.parseInt(raw, 10);
    });
    const expectedWidth = Math.min(320, Math.max(160, baseWidth + 60));

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "拖拽调宽", true, "SidebarDraggable");
    await closePanel(page);

    const resizer = page.locator(".sidebar-resizer");
    await expect(resizer).toBeVisible({ timeout: 10_000 });
    const box = await resizer.boundingBox();
    expect(box, "拖拽把手应可见").not.toBeNull();

    // 拖 +60px：拖拽中只改 CSS 变量，松开才落库；等落库 PATCH 落在服务端
    // 再复位，否则防抖窗口内「拖拽 + 复位」合并成一次无差异保存而被跳过。
    await waitForSiteConfigPatch(
      page,
      "SidebarWidth",
      expectedWidth,
      async () => {
        await page.mouse.move((box?.x ?? 0) + 2, (box?.y ?? 0) + 200);
        await page.mouse.down();
        await page.mouse.move((box?.x ?? 0) + 62, (box?.y ?? 0) + 200, {
          steps: 10
        });
        await page.mouse.up();
      }
    );

    // 基准 + 60px 落库到站点配置（宽度可调范围 160-320，拖拽量在范围内）
    await expect
      .poll(() => sidebarWidthVar(page), { timeout: 10_000 })
      .toBe(`${expectedWidth}px`);
    expect(await storedConfigureValue(page, "sidebarWidth")).toBe(
      expectedWidth
    );

    // 复位：宽度设回基准值、关闭拖拽开关（面板内数字输入档仍可精确设置）；
    // 基准等于设计令牌默认时撤除内联覆写，容量内的历史基准则保留为内联值
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setNumber(page, "侧栏宽度", "SidebarWidth", baseWidth);
    await setSwitch(page, "拖拽调宽", false, "SidebarDraggable");
    await expect
      .poll(
        async () => {
          const value = await sidebarWidthVar(page);
          return value === "" || value === `${baseWidth}px`;
        },
        { timeout: 10_000 }
      )
      .toBe(true);
  });

  test("偏好入口：位置切悬浮球；总开关关闭后仍可从头像菜单与快捷键找回", async ({
    page
  }) => {
    const headerGear = page.locator(".navbar .set-icon");
    const floating = page.locator(".setting-fab");

    // 默认：顶栏齿轮可见，无悬浮球
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
    await expect(headerGear).toBeVisible();
    await expect(floating).toHaveCount(0);

    // 位置切「悬浮球」：齿轮消失、悬浮球出现且可打开面板
    await openSettingPanel(page);
    await switchSettingTab(page, "通用");
    await setPrefChoice(
      page,
      "fixed",
      "PreferencesPosition",
      /入口位置|Entry position/
    );
    await closePanel(page);
    await expect(headerGear).toHaveCount(0);
    await expect(floating).toBeVisible({ timeout: 10_000 });
    await floating.click();
    await expect(page.locator(".right-panel")).toBeVisible({
      timeout: 10_000
    });

    // 切回「顶栏」：齿轮恢复、悬浮球消失
    await switchSettingTab(page, "通用");
    await setPrefChoice(
      page,
      "header",
      "PreferencesPosition",
      /入口位置|Entry position/
    );
    await closePanel(page);
    await expect(headerGear).toBeVisible({ timeout: 10_000 });
    await expect(floating).toHaveCount(0);

    // 总开关关闭：二次确认（提示文案给出兜底入口）
    await openSettingPanel(page);
    await switchSettingTab(page, "通用");
    const toggle = row(page, /设置入口|Settings entry/).locator(".el-switch");
    await waitForSiteConfigPatch(page, "EnablePreferences", false, async () => {
      await toggle.click();
      await page
        .locator(".el-message-box")
        .getByRole("button", { name: /确定|OK|Confirm/ })
        .first()
        .click();
    });
    await expect(toggle.locator("input[type=checkbox]")).not.toBeChecked();

    // 关闭后：显眼入口（顶栏齿轮 / 悬浮球）都不渲染
    await closePanel(page);
    await expect(headerGear).toHaveCount(0);
    await expect(floating).toHaveCount(0);

    // 兜底通道一：快捷键仍能唤出面板——入口全关不能把用户锁在门外
    // （「打开项目配置」是恢复入口的唯一可见通道，不随入口设置失效）
    await page.keyboard.press("Control+,");
    await expect(page.locator(".right-panel").first()).toBeVisible({
      timeout: 10_000
    });

    // 面板内就地恢复总开关（无需清本地存储）
    await switchSettingTab(page, "通用");
    await setSwitch(page, /设置入口|Settings entry/, true, "EnablePreferences");
    await closePanel(page);
    await expect(headerGear).toBeVisible({ timeout: 10_000 });
  });

  test("偏好入口：不显示档仍可从头像菜单找回面板", async ({ page }) => {
    const headerGear = page.locator(".navbar .set-icon");
    const floating = page.locator(".setting-fab");

    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
    await openSettingPanel(page);
    await switchSettingTab(page, "通用");
    await setPrefChoice(
      page,
      "none",
      "PreferencesPosition",
      /入口位置|Entry position/
    );
    await closePanel(page);
    await expect(headerGear).toHaveCount(0);
    await expect(floating).toHaveCount(0);

    // 兜底通道二：头像菜单保留「打开项目配置」项
    await page
      .locator(
        ".navbar .el-dropdown-link, .horizontal-header-right .el-dropdown-link"
      )
      .first()
      .click();
    const entryItem = page
      .locator(".el-dropdown-menu:visible")
      .getByText(/打开项目配置|Open ProjectConfig/)
      .first();
    await expect(entryItem).toBeVisible({ timeout: 10_000 });
    await entryItem.click();
    await expect(page.locator(".right-panel").first()).toBeVisible({
      timeout: 10_000
    });

    // 复位：位置回顶栏
    await switchSettingTab(page, "通用");
    await setPrefChoice(
      page,
      "header",
      "PreferencesPosition",
      /入口位置|Entry position/
    );
    await closePanel(page);
    await expect(headerGear).toBeVisible({ timeout: 10_000 });
  });

  test("悬浮球：可拖到任意位置、记忆位置且不误触面板", async ({ page }) => {
    const floating = page.locator(".setting-fab");

    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
    await openSettingPanel(page);
    await switchSettingTab(page, "通用");
    await setPrefChoice(
      page,
      "fixed",
      "PreferencesPosition",
      /入口位置|Entry position/
    );
    await closePanel(page);
    await expect(floating).toBeVisible({ timeout: 10_000 });

    // 悬停不落浅底（回归守卫）：悬浮球沿用 `.set-icon` 类做定位契约，
    // 侧栏折叠时 `.app-wrapper.hideSidebar` 里的顶栏动作项浅色 hover 规则
    // 会经后代选择器命中它——白图标压在浅底上等于「球消失」。
    // 判据不采样 hover 态（dev 下样式注入顺序会让采样抖动），改为断言
    // 「没有任何 `.set-icon:hover` 规则能匹配这颗球」，即该缺陷形态本身。
    const collapsed = page.locator(".app-wrapper.hideSidebar");
    // 先归一为展开态（残留状态不定），再折叠复现触发条件
    if ((await collapsed.count()) === 1) await page.keyboard.press("Alt+s");
    await expect(collapsed).toHaveCount(0, { timeout: 10_000 });
    await page.keyboard.press("Alt+s");
    await expect(collapsed).toHaveCount(1, { timeout: 10_000 });
    const fabHoverRules = await fabHoverRuleSelectors(page);
    expect(fabHoverRules).toEqual([]);
    // 展开恢复（侧栏收起会影响到后续用例的菜单定位）
    await page.keyboard.press("Alt+s");
    await expect(collapsed).toHaveCount(0, { timeout: 10_000 });
    await page.mouse.move(600, 400);

    const before = await floating.boundingBox();
    if (!before) throw new Error("悬浮球不可见");
    const from = {
      x: before.x + before.width / 2,
      y: before.y + before.height / 2
    };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 320, from.y - 220, { steps: 10 });
    await page.mouse.up();

    // 拖动生效：球左上角跟着指针移动，位置写入本地偏好
    const after = await floating.boundingBox();
    if (!after) throw new Error("拖动后悬浮球消失");
    expect(after.x).toBeLessThan(before.x - 200);
    expect(after.y).toBeLessThan(before.y - 100);
    const saved = await page.evaluate(() =>
      JSON.parse(
        localStorage.getItem("responsive-preferences-fab-position") ?? "null"
      )
    );
    expect(saved?.x).toBeCloseTo(after.x, 0);

    // 拖拽松手不触发点击：设置面板保持关闭（面板收起 = 移出视口右侧）
    const width = page.viewportSize()?.width ?? 1280;
    expect(
      (await page.locator(".right-panel").first().boundingBox())?.x ?? 0
    ).toBeGreaterThanOrEqual(width - 20);

    // 位置记忆：重载后仍落在拖动后的位置
    await page.reload();
    await expect(floating).toBeVisible({ timeout: 15_000 });
    const afterReload = await floating.boundingBox();
    expect(Math.abs((afterReload?.x ?? 0) - after.x)).toBeLessThanOrEqual(1);

    // 复位：位置回顶栏 + 清掉位置记录（避免污染后续批次）
    await floating.click();
    await expect(page.locator(".right-panel").first()).toBeVisible({
      timeout: 10_000
    });
    await switchSettingTab(page, "通用");
    await setPrefChoice(
      page,
      "header",
      "PreferencesPosition",
      /入口位置|Entry position/
    );
    await closePanel(page);
    await page.evaluate(() =>
      localStorage.removeItem("responsive-preferences-fab-position")
    );
    await expect(page.locator(".navbar .set-icon")).toBeVisible({
      timeout: 10_000
    });
  });

  test("侧栏：折叠态默认只显示图标，悬停临时展开恢复标题", async ({ page }) => {
    const collapsedMenu = page.locator(".sidebar-container .el-menu--collapse");
    const railTitles = page.locator(
      ".sidebar-container .el-sub-menu.outer-most > .el-sub-menu__title > span"
    );

    // 确保「折叠态显示标题」关闭（幂等：失败残留时先归位）
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "折叠态显示标题", false, "SidebarCollapsedShowTitle");
    await closePanel(page);

    // 鼠标移出侧栏后折叠（折叠态悬停会临时展开，避免干扰本次断言）
    await page.mouse.move(700, 300);
    await page.keyboard.press("Alt+s");
    await expect(collapsedMenu).toHaveCount(1, { timeout: 10_000 });

    // 一级带图标项：标题不渲染，只留图标（叶子项标题同样只在悬浮提示里）
    await expect(railTitles).toHaveCount(0);
    await expect(
      page
        .locator(".sidebar-container .el-sub-menu.outer-most .sub-menu-icon")
        .first()
    ).toBeVisible();
    await expect(
      page
        .locator(
          ".sidebar-container .el-menu-item.submenu-title-noDropdown svg"
        )
        .first()
    ).toBeVisible();
    await expect(
      page.locator(".sidebar-container .collapse-show-title-text")
    ).toHaveCount(0);

    // 悬停临时展开：侧栏恢复完整形态，标题随之恢复渲染
    const box = await page.locator(".sidebar-container").boundingBox();
    expect(box, "侧栏应可见").not.toBeNull();
    await page.mouse.move((box?.x ?? 0) + 20, (box?.y ?? 0) + 300);
    await expect(collapsedMenu).toHaveCount(0, { timeout: 10_000 });
    await expect(railTitles.first()).toBeVisible({ timeout: 10_000 });

    // 复位：移开鼠标 → 展开侧栏（折叠态判定复位）
    await page.mouse.move(700, 300);
    await page.keyboard.press("Alt+s");
    await expect(collapsedMenu).toHaveCount(0, { timeout: 10_000 });
  });

  test("侧栏：折叠态显示标题——折叠时一级菜单在图标下方显示标题", async ({
    page
  }) => {
    const collapsedMenu = page.locator(".sidebar-container .el-menu--collapse");
    const showTitleMenu = page.locator(
      ".sidebar-container .el-menu--collapse.sidebar-collapse-show-title"
    );

    // 开启开关（幂等：失败残留时先归位）
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "折叠态显示标题", true, "SidebarCollapsedShowTitle");
    await closePanel(page);

    // 鼠标移出侧栏后折叠（折叠态悬停会临时展开，避免干扰本次断言）
    await page.mouse.move(700, 300);
    await page.keyboard.press("Alt+s");
    await expect(collapsedMenu).toHaveCount(1, { timeout: 10_000 });
    await expect(showTitleMenu).toHaveCount(1);

    // 一级有图标项：标题可见且在图标下方（图标在上、标题在下）
    const item = page
      .locator(".sidebar-container .el-sub-menu.outer-most.collapse-show-title")
      .first();
    await expect(item).toBeVisible();
    const title = item.locator(".el-sub-menu__title > span").first();
    await expect(title).toBeVisible();
    const iconBox = await item.locator(".sub-menu-icon").first().boundingBox();
    const titleBox = await title.boundingBox();
    if (!iconBox || !titleBox) {
      throw new Error("折叠态的一级菜单图标与标题都应可见");
    }
    expect(titleBox.y).toBeGreaterThanOrEqual(iconBox.y + iconBox.height - 1);

    // 叶子项（无子级的一级菜单）同样在图标下方显示标题
    await expect(
      page
        .locator(".sidebar-container .el-menu-item .collapse-show-title-text")
        .first()
    ).toBeVisible();

    // 关闭开关：折叠标题形态与文本均不再渲染
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "折叠态显示标题", false, "SidebarCollapsedShowTitle");
    await closePanel(page);
    await page.mouse.move(700, 300);
    await expect(showTitleMenu).toHaveCount(0);
    await expect(
      page.locator(
        ".sidebar-container .el-sub-menu.outer-most.collapse-show-title"
      )
    ).toHaveCount(0);
    await expect(
      page.locator(".sidebar-container .collapse-show-title-text")
    ).toHaveCount(0);

    // 复位：展开侧栏
    await page.keyboard.press("Alt+s");
    await expect(collapsedMenu).toHaveCount(0, { timeout: 10_000 });
  });

  test("侧栏：自动激活子菜单——点击顶层父级展开时跳转第一个子菜单", async ({
    page
  }) => {
    /** hash 路由的路径（`new URL().pathname` 不含 hash，统一取 hash 段） */
    const hashPath = (url: string) => new URL(url).hash.replace(/^#/, "");

    // 开启开关（幂等：失败残留时先归位）
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "自动激活子菜单", true, "SidebarAutoActivateChild");
    await closePanel(page);

    // 先离开「系统管理」分支：其默认展开时点击为收起动作，不触发自动激活
    await page.goto("/#/welcome");
    expect(hashPath(page.url())).toBe("/welcome");

    // 点击父级展开：自动跳转到该分支下第一个子菜单（/system/**）
    const parentTitle = page
      .locator(
        ".sidebar-container .el-sub-menu.outer-most > .el-sub-menu__title"
      )
      .filter({ hasText: "系统管理" })
      .first();
    await parentTitle.click();
    await expect
      .poll(() => hashPath(page.url()), { timeout: 10_000 })
      .toMatch(/^\/system\//);
    await expect(
      page.locator(".sidebar-container .el-menu-item.is-active").first()
    ).toBeVisible();

    // 复位：关闭开关
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "自动激活子菜单", false, "SidebarAutoActivateChild");
  });

  test("外观：主题预设切换表面色系并应用配套主色，回默认复位", async ({
    page
  }) => {
    await ensurePanelClosed(page);
    const bgPage = () => rootVar(page, "--bg-page");
    const defaultBg = await bgPage();
    expect(defaultBg).not.toBe("");
    expect(await presetAttr(page)).toBeNull();

    await openSettingPanel(page);
    await switchSettingTab(page, "外观");
    await pickThemePreset(page, "紫罗兰", "violet");

    expect(await presetAttr(page)).toBe("violet");
    // 表面色系：背景令牌换到预设色相（内置值 220 系 → 紫罗兰 245 系）
    expect(await bgPage()).toContain("245");
    // 配套主色：内联三元组写入，且色阶随主色派生
    // 配套主色经 hex 往返写入（通道值有 ±0.1 的换算误差），解析后与预设色一致
    expect(await inlineVar(page, "--primary")).toMatch(/^24[45](\.\d)?\s/);
    expect(await resolvedColor(page, "hsl(var(--primary))")).toBe(
      "rgb(113, 102, 240)"
    );

    // 回默认：属性撤除、表面与主色复位
    await pickThemePreset(page, "默认", "default");
    expect(await presetAttr(page)).toBeNull();
    expect(await bgPage()).toBe(defaultBg);
    expect(await inlineVar(page, "--primary")).toBe("");
    await closePanel(page);
  });

  test("外观：功能色自定义生效并可恢复默认", async ({ page }) => {
    await ensurePanelClosed(page);
    expect(await resolvedColor(page, "hsl(var(--success))")).toBe(
      "rgb(87, 209, 136)"
    );

    await openSettingPanel(page);
    await switchSettingTab(page, "外观");
    await pickSemanticColor(page, "成功色", "#123456", "SuccessColor");
    expect(await inlineVar(page, "--success")).not.toBe("");
    expect(await resolvedColor(page, "hsl(var(--success))")).toBe(
      "rgb(18, 52, 86)"
    );

    await resetSemanticColor(page, "成功色", "SuccessColor");
    expect(await inlineVar(page, "--success")).toBe("");
    expect(await resolvedColor(page, "hsl(var(--success))")).toBe(
      "rgb(87, 209, 136)"
    );
    await closePanel(page);
  });

  test("布局：页签高度调整后令牌与实际页签高度同步", async ({ page }) => {
    await ensurePanelClosed(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setNumber(page, "页签高度", "TagsHeight", 42);
    await closePanel(page);

    expect(await inlineVar(page, "--layout-tags-item-h")).toBe("42px");
    const box = await page
      .locator(".tags-view .scroll-item")
      .first()
      .boundingBox();
    expect(Math.round(box?.height ?? 0)).toBe(42);

    // 设回设计令牌默认档（38）：内联覆写撤除、回到令牌基准值
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setNumber(page, "页签高度", "TagsHeight", 38);
    expect(await inlineVar(page, "--layout-tags-item-h")).toBe("");
    await closePanel(page);
  });

  test("布局：页签缓存与访问历史开关（关闭后关签回落不落空）", async ({
    page
  }) => {
    await ensurePanelClosed(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "页签缓存", false, "TagsKeepAlive");
    expect(await storedPreferenceValue(page, "TagsKeepAlive")).toBe(false);
    await setSwitch(page, "页签访问历史", false, "TagsVisitHistory");
    expect(await storedPreferenceValue(page, "TagsVisitHistory")).toBe(false);
    await closePanel(page);

    // 关闭历史后：关闭当前页签仍回落相邻页签（回落路径不回归）
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/menu/index");
    const tags = page.locator(".tags-view .scroll-item");
    const total = await tags.count();
    expect(total).toBeGreaterThan(1);
    await middleClick(page, total - 1);
    await expect.poll(() => tags.count(), { timeout: 10_000 }).toBe(total - 1);
    expect(new URL(page.url()).hash).toMatch(/^#\/system\//);

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "页签缓存", true, "TagsKeepAlive");
    await setSwitch(page, "页签访问历史", true, "TagsVisitHistory");
    await closePanel(page);
  });

  test("布局：页脚固定与高度生效", async ({ page }) => {
    await ensurePanelClosed(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    // 前置：页脚需可见（「隐藏页脚」可能在其它用例被改过）
    await setSwitch(page, "隐藏页脚", false, "HideFooter");
    await setSwitch(page, "固定页脚", true, "FooterFixed");
    await setNumber(page, "页脚高度", "FooterHeight", 40);
    await closePanel(page);

    const footer = page.locator(".layout-footer").first();
    await expect(footer).toBeVisible();
    const style = await footer.evaluate(el => {
      const computed = getComputedStyle(el);
      return { height: computed.height, position: computed.position };
    });
    expect(style.height).toBe("40px");
    expect(style.position).toBe("sticky");

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setNumber(page, "页脚高度", "FooterHeight", 0);
    await setSwitch(page, "固定页脚", false, "FooterFixed");
    await closePanel(page);
  });

  test("布局：Logo 图片地址与文字开关生效", async ({ page }) => {
    await ensureVerticalLayout(page);
    // 内置 logo 的 src 按环境取值（dev 下可能是内联 data URI），复位时与它比对
    const builtinSrc = await page
      .locator(".sidebar-logo-container img")
      .first()
      .getAttribute("src");
    expect(builtinSrc).toBeTruthy();

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setText(page, "Logo 图片", "LogoSource", "/favicon.ico");
    await setSwitch(page, "Logo 文字", false, "LogoShowText");
    await closePanel(page);

    const logo = page.locator(".sidebar-logo-container img").first();
    await expect(logo).toHaveAttribute("src", /favicon\.ico/);
    await expect(
      page.locator(".sidebar-logo-container .sidebar-title")
    ).toHaveCount(0);

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setText(page, "Logo 图片", "LogoSource", "");
    await setSwitch(page, "Logo 文字", true, "LogoShowText");
    await closePanel(page);
    await expect(
      page.locator(".sidebar-logo-container img").first()
    ).toHaveAttribute("src", builtinSrc as string);
    await expect(
      page.locator(".sidebar-logo-container .sidebar-title").first()
    ).toBeVisible();
  });

  test("布局：「侧边栏Logo」与「Logo 文字」两开关正交（只关图片时文字保留）", async ({
    page
  }) => {
    await ensureVerticalLayout(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");

    // 关「侧边栏Logo」：只隐藏 Logo 图片，标题文字保留（品牌位仍占位 has-logo）
    await setSwitch(page, /侧边栏Logo|Sidebar Logo/, false, "ShowLogo");
    await closePanel(page);
    await expect(page.locator(".sidebar-logo-container img")).toHaveCount(0);
    await expect(
      page.locator(".sidebar-logo-container .sidebar-title")
    ).not.toBeEmpty();
    await expect(page.locator(".sidebar-container")).toHaveClass(/has-logo/);

    // 再关「Logo 文字」：品牌位整块收起（no-logo，菜单滚动区上移）
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, /Logo 文字|Logo text/, false, "LogoShowText");
    await closePanel(page);
    await expect(page.locator(".sidebar-logo-container")).toHaveCount(0);
    await expect(page.locator(".sidebar-container")).toHaveClass(/no-logo/);

    // 复位
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, /Logo 文字|Logo text/, true, "LogoShowText");
    await setSwitch(page, /侧边栏Logo|Sidebar Logo/, true, "ShowLogo");
    await closePanel(page);
    await expect(page.locator(".sidebar-logo-container img")).toHaveCount(1);
    await expect(page.locator(".sidebar-container")).toHaveClass(/has-logo/);
  });

  test("布局：导航风格切朴素后菜单激活块去圆角", async ({ page }) => {
    await ensurePanelClosed(page);
    // 圆角基准取设计令牌现值：只校验「plain 归零 / rounded 恢复」
    const baseRadius = await rootVar(page, "--nav-item-radius");
    expect(baseRadius).not.toBe("0px");

    const navStyleBlock = () =>
      page
        .locator(".right-panel .pref-block")
        .filter({ hasText: /导航风格/ })
        .first();

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await waitForSiteConfigPatch(page, "NavigationStyle", "plain", async () => {
      await navStyleBlock()
        .locator('.pref-choice__item[data-choice="plain"]')
        .click();
    });
    await closePanel(page);

    expect(await rootVar(page, "--nav-item-radius")).toBe("0px");
    expect(await rootVar(page, "--nav-item-inset")).toBe("0px");

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await waitForSiteConfigPatch(
      page,
      "NavigationStyle",
      "rounded",
      async () => {
        await navStyleBlock()
          .locator('.pref-choice__item[data-choice="rounded"]')
          .click();
      }
    );
    expect(await rootVar(page, "--nav-item-radius")).toBe(baseRadius);
    await closePanel(page);
  });

  test("布局：折叠宽度、隐藏侧栏与钉住按钮生效", async ({ page }) => {
    await ensureVerticalLayout(page);
    await page.keyboard.press("Alt+S");
    await page.mouse.move(700, 300);
    const container = page.locator(".sidebar-container").first();
    const containerWidth = () =>
      container.evaluate(el => getComputedStyle(el).width);
    const baseCollapseWidth = await rootVar(page, "--sidebar-collapse-width");
    await expect
      .poll(containerWidth, { timeout: 10_000 })
      .toBe(baseCollapseWidth);

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setNumber(page, "折叠宽度", "SidebarCollapseWidth", 72);
    expect(await inlineVar(page, "--sidebar-collapse-width")).toBe("72px");
    await setSwitch(page, "钉住按钮", true, "SidebarFixedButton");
    await closePanel(page);

    await page.mouse.move(700, 300);
    await expect.poll(containerWidth, { timeout: 10_000 }).toBe("72px");

    // 钉住：常驻展开（取消悬停展开形态）
    const pin = page.locator(".sidebar-fixed-button");
    await expect(pin).toBeVisible();
    await pin.click();
    await expect(page.locator(".app-wrapper").first()).not.toHaveClass(
      /hideSidebar/
    );
    // 再点一次：取消钉住并收起
    await pin.click();
    await expect(page.locator(".app-wrapper").first()).toHaveClass(
      /hideSidebar/
    );

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "隐藏侧栏", true, "SidebarHidden");
    await closePanel(page);
    await expect(container).toBeHidden();
    // 侧栏不可见时顶栏折叠入口同步隐藏（点击不会有任何反馈，属死交互）
    await expect(page.locator(".navbar .hamburger-container")).toHaveCount(0);
    // 持久化「隐藏侧栏」只隐藏侧栏，顶栏仍然渲染：内容区必须按「顶栏 + 页签」
    // 让位（不能按页签最大化的「仅页签高度」处理，否则页面顶部被顶栏压住）
    const hiddenSidebarGeometry = await page.evaluate(() => {
      const header = document.querySelector(".fixed-header");
      const main = document.querySelector("section.app-main");
      return {
        headerBottom: header?.getBoundingClientRect().bottom ?? 0,
        paddingTop: main
          ? Number.parseFloat(getComputedStyle(main).paddingTop)
          : 0
      };
    });
    expect(hiddenSidebarGeometry.paddingTop).toBeGreaterThanOrEqual(
      hiddenSidebarGeometry.headerBottom - 2
    );

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "隐藏侧栏", false, "SidebarHidden");
    await setSwitch(page, "钉住按钮", false, "SidebarFixedButton");
    await setNumber(
      page,
      "折叠宽度",
      "SidebarCollapseWidth",
      Number.parseInt(baseCollapseWidth, 10)
    );
    await closePanel(page);
    // 复位展开态（与用例开始前一致）
    await page.mouse.move(700, 300);
    await page.keyboard.press("Alt+S");
    await expect.poll(containerWidth, { timeout: 10_000 }).not.toBe("72px");
  });

  test("布局：顶栏组件可移入「更多」下拉并复位", async ({ page }) => {
    await ensureVerticalLayout(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setWidgetPosition(page, "顶栏刷新", "更多下拉", "refresh", "more");
    await closePanel(page);

    await expect(page.locator("#header-more")).toBeVisible();
    // 移出顶栏：直挂顶栏的刷新按钮消失；组件出现在「更多」下拉里
    await expect(
      page.locator(".vertical-header-right > #header-refresh")
    ).toHaveCount(0);
    await expect(
      page.locator(".more-widgets #header-refresh").first()
    ).toBeAttached();
    await page.locator("#header-more").click();
    await expect(
      page.locator(".more-widgets #header-refresh").first()
    ).toBeVisible();
    await page.keyboard.press("Escape");

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setWidgetPosition(page, "顶栏刷新", "顶栏", "refresh", "header");
    await closePanel(page);
    await expect(page.locator("#header-refresh")).toBeVisible();
    await expect(page.locator("#header-more")).toHaveCount(0);
  });

  test("布局：顶栏组件可移入头像菜单并复位", async ({ page }) => {
    await ensureVerticalLayout(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");

    // 刷新按钮落位改「头像菜单」：顶栏不再直挂，头像下拉内出现
    await setWidgetPosition(
      page,
      "顶栏刷新",
      /头像菜单|User menu/,
      "refresh",
      "user-dropdown"
    );
    await closePanel(page);
    await expect(
      page.locator(".vertical-header-right > #header-refresh")
    ).toHaveCount(0);
    await page.locator(".navbar .el-dropdown-link").first().click();
    await expect(page.locator("#header-refresh")).toBeVisible();

    // 复位：顶栏（同时把 widgetPositions 与镜像旧键都归位）
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setWidgetPosition(
      page,
      "顶栏刷新",
      /顶栏|Header/,
      "refresh",
      "header"
    );
    await closePanel(page);
    await expect(page.locator("#header-refresh")).toBeVisible();
  });

  test("布局：落位「更多下拉」的顶栏组件按菜单项形态展示（图标 + 名称）", async ({
    page
  }) => {
    await ensureVerticalLayout(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");

    // 刷新按钮落位改「更多下拉」：顶栏不再直挂，「更多」入口出现
    await setWidgetPosition(
      page,
      "顶栏刷新",
      /更多下拉|More/,
      "refresh",
      "more"
    );
    await closePanel(page);
    await expect(
      page.locator(".vertical-header-right > #header-refresh")
    ).toHaveCount(0);

    await page.locator("#header-more").click();
    const moreItem = page
      .locator(".more-widgets:visible .el-dropdown-menu__item")
      .first();
    // 菜单项为「图标 + 名称」内联形态——组件本体带顶栏热区（navbar-action），
    // 在下拉里必须收敛为 16px 图标，否则会显示为 36px 孤立方块（历史缺陷）
    await expect(moreItem).toContainText(/刷新|Refresh/);
    const iconSize = await moreItem
      .locator(".navbar-action svg")
      .first()
      .evaluate(el => Math.round(el.getBoundingClientRect().width));
    expect(iconSize).toBe(16);
    await page.keyboard.press("Escape");

    // 复位：顶栏（同时把 widgetPositions 与镜像旧键都归位）
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setWidgetPosition(
      page,
      "顶栏刷新",
      /顶栏|Header/,
      "refresh",
      "header"
    );
    await closePanel(page);
    await expect(
      page.locator(".vertical-header-right > #header-refresh")
    ).toBeVisible();
  });

  test("布局：双列菜单 / 侧边导航 / 混合双列三种模式可切换并复位", async ({
    page
  }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    const block = page
      .locator(".right-panel .pref-block")
      .filter({ hasText: /菜单布局/ })
      .first();

    // 双列菜单：一级窄列 + 二级列，顶栏与首列同排（无通栏）
    await waitForSiteConfigPatch(
      page,
      "Layout",
      "sidebar-mixed-nav",
      async () => {
        await block
          .locator('.pref-choice__item[data-choice="sidebar-mixed-nav"]')
          .click();
      }
    );
    await closePanel(page);
    await expect(page.locator("body[layout='sidebar-mixed-nav']")).toHaveCount(
      1
    );
    await expect(
      page.locator(".sidebar-container.is-two-column")
    ).toBeVisible();
    await expect(page.locator(".sidebar-mixed-narrow")).toBeVisible();
    // 二级列要有多项可展示才展开（首页目录下只有一个首页页，会收为窄列）：
    // 先进入含多项子菜单的一级，再断言次级列内容
    await page.goto("/#/system/user/index");
    await expect(
      page.locator(".sidebar-container .sidebar-main")
    ).toBeVisible();

    // 左上角品牌不重复：站点 Logo 只在一级窄列顶部出现一次（图标形态）；
    // 次级列顶部是「当前一级菜单」的分区标题，
    // 不得再渲染一次品牌 Logo
    await expect(
      page.locator(".sidebar-container .sidebar-logo-link")
    ).toHaveCount(1);
    await expect(
      page.locator(".sidebar-container .sidebar-mixed-narrow__logo")
    ).toHaveCount(1);
    await expect(
      page.locator(".sidebar-container .sidebar-mixed-brand")
    ).toBeVisible();
    await expect(
      page.locator(".sidebar-container .sidebar-mixed-brand .sidebar-logo-link")
    ).toHaveCount(0);

    // 窄列品牌位：站点标题与图标竖排居中展示（曾因父级 scoped
    // 覆盖失效导致图标偏左 14px，且标题被 hideTitle 隐藏）
    await expect(
      page.locator(".sidebar-mixed-narrow__logo .sidebar-title")
    ).not.toBeEmpty();
    const brandOffset = await page
      .locator(".sidebar-mixed-narrow__logo .sidebar-logo-link img")
      .evaluate(el => {
        const img = el.getBoundingClientRect();
        const narrow = el
          .closest(".sidebar-mixed-narrow")!
          .getBoundingClientRect();
        return Math.abs(img.x + img.width / 2 - (narrow.x + narrow.width / 2));
      });
    expect(brandOffset).toBeLessThanOrEqual(1);

    // 侧边导航：顶栏通栏（宽度 100%、只有面包屑与动作区）、侧栏排在顶栏下方并显示完整菜单
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await waitForSiteConfigPatch(
      page,
      "Layout",
      "header-sidebar-nav",
      async () => {
        await block
          .locator('.pref-choice__item[data-choice="header-sidebar-nav"]')
          .click();
      }
    );
    await closePanel(page);
    await expect(page.locator("body[layout='header-sidebar-nav']")).toHaveCount(
      1
    );
    const fullWidthHeader = await page
      .locator(".fixed-header")
      .evaluate(el => el.getBoundingClientRect().width);
    const viewportWidth = await page.evaluate(() => window.innerWidth);
    expect(Math.abs(fullWidthHeader - viewportWidth)).toBeLessThan(2);
    // 顶栏不承载一级菜单条，改由面包屑指示当前位置
    await expect(page.locator(".fixed-header .horizontal-header")).toHaveCount(
      0
    );
    await expect(
      page.locator(".fixed-header .breadcrumb-container")
    ).toBeVisible();

    // 混合双列：双列侧栏全高，顶栏在侧栏右侧（承载一级菜单）
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await waitForSiteConfigPatch(
      page,
      "Layout",
      "header-mixed-nav",
      async () => {
        await block
          .locator('.pref-choice__item[data-choice="header-mixed-nav"]')
          .click();
      }
    );
    await closePanel(page);
    await expect(page.locator("body[layout='header-mixed-nav']")).toHaveCount(
      1
    );
    await expect(
      page.locator(".sidebar-container.is-two-column")
    ).toBeVisible();
    // 顶栏让位侧栏宽度（左边界落在侧栏右缘），且承载一级菜单条
    await expect(page.locator(".fixed-header .horizontal-header")).toHaveCount(
      1
    );
    const mixedHeader = await page
      .locator(".fixed-header")
      .evaluate(el => el.getBoundingClientRect());
    const mixedSidebarWidth = await page
      .locator(".sidebar-container")
      .evaluate(el => el.getBoundingClientRect().width);
    expect(Math.abs(mixedHeader.x - mixedSidebarWidth)).toBeLessThan(2);

    // 复位竖排
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await waitForSiteConfigPatch(page, "Layout", "vertical", async () => {
      await block.locator('.pref-choice__item[data-choice="vertical"]').click();
    });
    await closePanel(page);
    await expect(page.locator("body[layout='vertical']")).toHaveCount(1);
  });

  test("布局：双列菜单下当前一级只有一项时第二列不渲染", async ({ page }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    const block = page
      .locator(".right-panel .pref-block")
      .filter({ hasText: /菜单布局/ })
      .first();
    await waitForSiteConfigPatch(
      page,
      "Layout",
      "sidebar-mixed-nav",
      async () => {
        await block
          .locator('.pref-choice__item[data-choice="sidebar-mixed-nav"]')
          .click();
      }
    );
    await closePanel(page);

    // 「首页」目录下只有一个首页页：二级列没有可展示内容（与一级窄列重复），
    // 整列不渲染、侧栏收为窄列宽度，内容区随之占满
    await page.goto("/#/welcome");
    const container = page.locator(".sidebar-container").first();
    await expect(container).toHaveClass(/is-narrow-only/);
    await expect(page.locator(".sidebar-container .sidebar-main")).toHaveCount(
      0
    );
    const widths = await page.evaluate(() => {
      const box = document.querySelector<HTMLElement>(".sidebar-container");
      const narrow = document.querySelector<HTMLElement>(
        ".sidebar-mixed-narrow"
      );
      return {
        container: box?.getBoundingClientRect().width ?? -1,
        narrow: narrow?.getBoundingClientRect().width ?? -1
      };
    });
    expect(widths.narrow).toBeGreaterThan(0);
    expect(Math.abs(widths.container - widths.narrow)).toBeLessThan(2);

    // 进入含多项子菜单的一级：二级列恢复展示
    await page.goto("/#/system/user/index");
    await expect(container).not.toHaveClass(/is-narrow-only/);
    await expect(
      page.locator(".sidebar-container .sidebar-main")
    ).toBeVisible();

    // 复位竖排
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await waitForSiteConfigPatch(page, "Layout", "vertical", async () => {
      await block.locator('.pref-choice__item[data-choice="vertical"]').click();
    });
    await closePanel(page);
    await expect(page.locator("body[layout='vertical']")).toHaveCount(1);
  });

  test("布局：移动端回落竖排且不渲染顶栏菜单，恢复宽度后回到所选布局", async ({
    page
  }) => {
    await ensureVerticalLayout(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    const block = page
      .locator(".right-panel .pref-block")
      .filter({ hasText: /菜单布局/ })
      .first();
    await waitForSiteConfigPatch(page, "Layout", "mix", async () => {
      await block.locator('.pref-choice__item[data-choice="mix"]').click();
    });
    await closePanel(page);
    await expect(page.locator("body[layout='mix']")).toHaveCount(1);
    await expect(page.locator(".fixed-header .horizontal-header")).toHaveCount(
      1
    );

    // 窄屏：外壳回落竖排（不渲染顶栏菜单条、不进入双列形态）
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator(".app-wrapper.mobile")).toHaveCount(1);
    await expect(page.locator("body[layout='vertical']")).toHaveCount(1);
    await expect(page.locator(".fixed-header .horizontal-header")).toHaveCount(
      0
    );
    await expect(page.locator(".sidebar-container.is-two-column")).toHaveCount(
      0
    );

    // 恢复桌面宽度：回到用户选择的混合布局（持久化偏好未被窄屏覆盖）
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(page.locator(".app-wrapper.mobile")).toHaveCount(0);
    await expect(page.locator("body[layout='mix']")).toHaveCount(1);
    await expect(page.locator(".fixed-header .horizontal-header")).toHaveCount(
      1
    );

    // 复位竖排
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await waitForSiteConfigPatch(page, "Layout", "vertical", async () => {
      await block.locator('.pref-choice__item[data-choice="vertical"]').click();
    });
    await closePanel(page);
    await expect(page.locator("body[layout='vertical']")).toHaveCount(1);
  });

  test("布局：隐藏侧栏时双列窄列不再让位，内容区占满整宽", async ({ page }) => {
    await ensureVerticalLayout(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    const block = page
      .locator(".right-panel .pref-block")
      .filter({ hasText: /菜单布局/ })
      .first();
    await waitForSiteConfigPatch(
      page,
      "Layout",
      "sidebar-mixed-nav",
      async () => {
        await block
          .locator('.pref-choice__item[data-choice="sidebar-mixed-nav"]')
          .click();
      }
    );
    await closePanel(page);
    // 首页一级仅一项：二级列不渲染，侧栏进入窄列独显
    await page.goto("/#/welcome");
    const container = page.locator(".sidebar-container").first();
    await expect(container).toHaveClass(/is-narrow-only/);

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "隐藏侧栏", true, "SidebarHidden");
    await closePanel(page);
    await expect(container).toBeHidden();
    const geometry = await page.evaluate(() => {
      const main = document.querySelector(".main-container");
      const header = document.querySelector(".fixed-header");
      return {
        marginLeft: main
          ? Number.parseFloat(getComputedStyle(main).marginLeft)
          : -1,
        headerWidth: header?.getBoundingClientRect().width ?? -1,
        viewport: window.innerWidth
      };
    });
    // 侧栏已隐藏：内容区与顶栏不得再按 80px 窄列宽度留边（左侧空白）
    expect(geometry.marginLeft).toBe(0);
    expect(Math.abs(geometry.headerWidth - geometry.viewport)).toBeLessThan(2);

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, "隐藏侧栏", false, "SidebarHidden");
    await waitForSiteConfigPatch(page, "Layout", "vertical", async () => {
      await block.locator('.pref-choice__item[data-choice="vertical"]').click();
    });
    await closePanel(page);
    await expect(page.locator("body[layout='vertical']")).toHaveCount(1);
  });

  test("布局：隐藏顶栏后混合布局侧栏回落到完整菜单树", async ({ page }) => {
    await ensureVerticalLayout(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    const block = page
      .locator(".right-panel .pref-block")
      .filter({ hasText: /菜单布局/ })
      .first();
    await waitForSiteConfigPatch(page, "Layout", "mix", async () => {
      await block.locator('.pref-choice__item[data-choice="mix"]').click();
    });
    await closePanel(page);
    await page.goto("/#/welcome");

    // 导航切割开启：侧栏只显示当前一级的子菜单（首页下仅一项）
    const entries = page.locator(
      ".sidebar-container .sidebar-main .el-menu.outer-most " +
        "> .el-sub-menu, .sidebar-container .sidebar-main .el-menu.outer-most > a[role=menuitem]"
    );
    await expect(entries.first()).toBeVisible();
    const splitCount = await entries.count();

    // 顶栏（一级菜单条）被隐藏后，侧栏必须回到完整菜单树，否则无法切换一级模块
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, /显示顶栏|Show header/, false, "HeaderHidden", true);
    await closePanel(page);
    await expect(page.locator(".navbar")).toHaveCount(0);
    await expect
      .poll(() => entries.count(), { timeout: 10_000 })
      .toBeGreaterThan(splitCount);

    // 还原顶栏与竖排布局
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, /显示顶栏|Show header/, true, "HeaderHidden", false);
    await waitForSiteConfigPatch(page, "Layout", "vertical", async () => {
      await block.locator('.pref-choice__item[data-choice="vertical"]').click();
    });
    await closePanel(page);
    await expect(page.locator("body[layout='vertical']")).toHaveCount(1);
  });

  test("布局：混合双列点击二级叶子页后第二列保持展开（目录路径非 URL 前缀）", async ({
    page
  }) => {
    await ensureVerticalLayout(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    const block = page
      .locator(".right-panel .pref-block")
      .filter({ hasText: /菜单布局/ })
      .first();
    await waitForSiteConfigPatch(
      page,
      "Layout",
      "header-mixed-nav",
      async () => {
        await block
          .locator('.pref-choice__item[data-choice="header-mixed-nav"]')
          .click();
      }
    );
    await closePanel(page);

    // 日志管理目录（/system/logs）下挂着不同前缀的叶子页：在线用户 / 账号安全
    await page.goto("/#/system/logs/operation/index");
    const container = page.locator(".sidebar-container").first();
    const mainColumn = page.locator(".sidebar-container .sidebar-main");
    await expect(mainColumn).toBeVisible();
    await expect(container).not.toHaveClass(/is-narrow-only/);

    const clickLeaf = async (title: string, target: string) => {
      await page
        .locator(".sidebar-main .el-menu-item")
        .filter({ hasText: title })
        .first()
        .click();
      await expect(page).toHaveURL(new RegExp(target));
      // 关键回归：URL 前缀与目录不一致时，第二列不得被当成空列收起
      await expect(container).not.toHaveClass(/is-narrow-only/);
      await expect(mainColumn).toBeVisible();
      // 三级菜单后窄列是二级目录（安全与运维），「日志管理」在右侧主列内展开
      await expect(
        page
          .locator(".sidebar-mixed-menu .el-menu-item.is-active")
          .filter({ hasText: "安全与运维" })
      ).toBeVisible();
      await expect(
        page
          .locator(".sidebar-main .el-sub-menu")
          .filter({ hasText: "日志管理" })
          .first()
      ).toBeVisible();
    };

    await clickLeaf("在线用户", "/system/online/index");
    await clickLeaf("账号安全", "/system/account-risk/index");

    // 复位竖排
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await waitForSiteConfigPatch(page, "Layout", "vertical", async () => {
      await block.locator('.pref-choice__item[data-choice="vertical"]').click();
    });
    await closePanel(page);
    await expect(page.locator("body[layout='vertical']")).toHaveCount(1);
  });

  test("布局：导航切割关闭后混合模式顶栏与侧栏都显示完整菜单", async ({
    page
  }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    const block = page
      .locator(".right-panel .pref-block")
      .filter({ hasText: /菜单布局/ })
      .first();
    await waitForSiteConfigPatch(page, "Layout", "mix", async () => {
      await block.locator('.pref-choice__item[data-choice="mix"]').click();
    });
    // 侧栏一级项（分支项为 el-sub-menu，叶子项为外层 router-link）
    const sidebarEntries = page.locator(
      ".sidebar-container .sidebar-main .el-menu.outer-most " +
        "> .el-sub-menu, .sidebar-container .sidebar-main .el-menu.outer-most > a[role=menuitem]"
    );
    // 切割开（默认）：侧栏只显示当前一级的子菜单
    const splitCount = await sidebarEntries.count();

    await setSwitch(
      page,
      /导航切割|Navigation split/,
      false,
      "NavigationSplit"
    );
    await closePanel(page);
    await expect(page.locator("body[layout='mix']")).toHaveCount(1);
    // 形态：Logo 归顶栏并与一级菜单条并排（顶栏为 flex 行，不堆叠），侧栏不再渲染品牌区
    const brand = await page
      .locator(".fixed-header .navbar-logo")
      .evaluate(el => el.getBoundingClientRect());
    const navHeader = await page
      .locator(".fixed-header .horizontal-header")
      .evaluate(el => el.getBoundingClientRect());
    expect(navHeader.x).toBeGreaterThanOrEqual(brand.x + brand.width - 1);
    await expect(
      page.locator(".sidebar-container .sidebar-logo-container")
    ).toHaveCount(0);
    // 未切割：侧栏回到完整菜单树（一级项全部铺开，项数必然多于子菜单）
    await expect
      .poll(() => sidebarEntries.count(), { timeout: 10_000 })
      .toBeGreaterThan(splitCount);

    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await setSwitch(page, /导航切割|Navigation split/, true, "NavigationSplit");
    await waitForSiteConfigPatch(page, "Layout", "vertical", async () => {
      await block.locator('.pref-choice__item[data-choice="vertical"]').click();
    });
    await closePanel(page);
    await expect(page.locator("body[layout='vertical']")).toHaveCount(1);
  });

  test("布局：内容全屏模式不渲染外壳，设置入口回落悬浮球并可切回", async ({
    page
  }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    const block = page
      .locator(".right-panel .pref-block")
      .filter({ hasText: /菜单布局/ })
      .first();
    await waitForSiteConfigPatch(page, "Layout", "full-content", async () => {
      await block
        .locator('.pref-choice__item[data-choice="full-content"]')
        .click();
    });
    await closePanel(page);

    // 外壳整块不渲染：顶栏（含页签条）与侧栏都不可见，仅内容主体
    await expect(page.locator("body[layout='full-content']")).toHaveCount(1);
    await expect(page.locator(".fixed-header")).toHaveCount(0);
    await expect(page.locator(".tags-view")).toHaveCount(0);
    await expect(page.locator(".sidebar-container")).toBeHidden();
    await expect(page.locator("#main-content")).toBeVisible();

    // 全屏内容没有顶栏齿轮，设置入口回落到悬浮球（保证有切回其它布局的入口）
    await expect(page.locator(".setting-fab")).toBeVisible();

    // 悬浮球打开面板 → 切回竖排 → 外壳恢复
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await waitForSiteConfigPatch(page, "Layout", "vertical", async () => {
      await block.locator('.pref-choice__item[data-choice="vertical"]').click();
    });
    await closePanel(page);
    await expect(page.locator("body[layout='vertical']")).toHaveCount(1);
    await expect(page.locator(".fixed-header")).toHaveCount(1);
  });

  test("偏好：面板吸顶导航、复制偏好按钮与组件快捷键提示", async ({ page }) => {
    await openSettingPanel(page);
    const panel = page.locator(".right-panel").first();
    const tabsRoot = panel.locator(".setting-tabs");

    // 默认吸顶开启：页签头 sticky 类在、头部 Pin 按钮按下
    await expect(tabsRoot).toHaveClass(/setting-tabs--sticky/);
    const pin = panel.locator(".lay-panel__header button[aria-pressed]");
    await expect(pin).toHaveAttribute("aria-pressed", "true");

    // 顶栏组件行快捷键提示（kbd）：菜单搜索显示 ⌘/Ctrl+K（符号随平台）
    await switchSettingTab(page, "布局");
    const searchWidgetRow = panel
      .locator(".navbar-widgets__item")
      .filter({ hasText: /菜单搜索|Menu search/ })
      .first();
    await expect(searchWidgetRow.locator("kbd")).toHaveText(/⌘K|Ctrl\+K/);

    // 关闭吸顶：sticky 类移除并落库
    await waitForSiteConfigPatch(
      page,
      "PreferencesStickyNav",
      false,
      async () => {
        await pin.click();
      }
    );
    await expect(tabsRoot).not.toHaveClass(/setting-tabs--sticky/);
    await expect(pin).toHaveAttribute("aria-pressed", "false");

    // 关闭「显示复制偏好按钮」：页脚「更多」菜单里的复制项消失
    await switchSettingTab(page, "通用");
    const moreTrigger = panel.locator(".lay-panel__footer-more");
    const moreMenu = page.locator(".el-dropdown-menu:visible");
    const copyItem = () =>
      moreMenu
        .locator(".el-dropdown-menu__item")
        .filter({ hasText: /复制偏好|Copy preferences/ });
    // 开合收敛为确定性步骤：菜单不残留开启态，后续断言才不会被「点一下反而关掉」干扰
    const openMore = async () => {
      await moreTrigger.click();
      await expect(moreMenu).toHaveCount(1, { timeout: 10_000 });
    };
    // 收起菜单：点面板头部（面板内、弹层外）——Escape 在 EP 下拉上不生效；
    // 不能点遮罩（会连带关掉整个面板），头部标题区为纯展示元素，最稳
    const closeMore = async () => {
      await panel.locator(".lay-panel__title").click();
      await expect(moreMenu).toHaveCount(0, { timeout: 10_000 });
    };

    await openMore();
    await expect(copyItem()).toHaveCount(1);
    await closeMore();
    await setSwitch(
      page,
      /显示复制偏好按钮|Show copy-preferences button/,
      false,
      "EnableCopyPreferences"
    );
    await openMore();
    await expect(copyItem()).toHaveCount(0);
    await closeMore();

    // 复位：复制按钮开关恢复，吸顶重新开启
    await setSwitch(
      page,
      /显示复制偏好按钮|Show copy-preferences button/,
      true,
      "EnableCopyPreferences"
    );
    await openMore();
    await expect(copyItem()).toHaveCount(1);
    await closeMore();
    await waitForSiteConfigPatch(
      page,
      "PreferencesStickyNav",
      true,
      async () => {
        await pin.click();
      }
    );
    await expect(tabsRoot).toHaveClass(/setting-tabs--sticky/);
  });

  test("偏好：撤销本次调整按钮脏标记随偏好差异联动", async ({ page }) => {
    await openSettingPanel(page);
    const footer = page.locator(".right-panel .lay-panel__footer");
    const undoButton = footer
      .locator(".el-button")
      .filter({ hasText: /撤销本次调整|Undo session changes/ })
      .first();
    const defaultsButton = footer
      .locator(".el-button")
      .filter({ hasText: /恢复默认|Restore defaults/ })
      .first();
    const dirtyDot = page.locator(".right-panel .lay-panel__dirty-dot");

    // 以初始态为基准（跑批环境可能有其它未复位差异，不做绝对「干净」假设）
    const initiallyDisabled = await undoButton.isDisabled();
    const initialDotCount = await dirtyDot.count();
    // 「恢复默认」与本次会话改动无关：任何时刻都可用（确认框后清除个人偏好）
    await expect(defaultsButton).toBeEnabled();

    // 产生差异：切换紧凑模式 → 标记出现、撤销按钮可用
    await switchSettingTab(page, "通用");
    const baseline = await storedPreferenceValue(page, "CompactMode");
    await setSwitch(
      page,
      /紧凑模式|Compact mode/,
      baseline !== true,
      "CompactMode"
    );
    await expect(dirtyDot).toBeVisible({ timeout: 10_000 });
    await expect(undoButton).toBeEnabled();

    // 撤销本次调整：回填到打开面板时的基线（本地即时生效 + 立即整包落库）
    await waitForSiteConfigPatch(
      page,
      "CompactMode",
      baseline as boolean,
      async () => {
        await undoButton.click();
      }
    );
    expect(await storedPreferenceValue(page, "CompactMode")).toBe(baseline);
    // 面板控件（本地快照型组件已重挂载）同步显示回退后的值
    await expect(
      row(page, /紧凑模式|Compact mode/)
        .locator("input[type=checkbox]")
        .first()
    ).toBeChecked({ checked: baseline === true });
    if (initialDotCount === 0) {
      await expect(dirtyDot).toHaveCount(0, { timeout: 10_000 });
    }
    if (initiallyDisabled) {
      await expect(undoButton).toBeDisabled({ timeout: 10_000 });
    }
  });

  test("通用：时区选择落库并持久化", async ({ page }) => {
    await openSettingPanel(page);
    await switchSettingTab(page, "通用");
    const timezoneRow = row(page, /^时区|^Timezone/);
    await expect(timezoneRow).toBeVisible({ timeout: 10_000 });

    const pickTimezone = async (
      typed: string,
      optionLabel: string | RegExp,
      patchText?: string
    ) => {
      const action = async () => {
        await timezoneRow.locator(".el-select").click();
        if (typed) await page.keyboard.type(typed);
        const listId = await timezoneRow
          .locator("[aria-controls]")
          .first()
          .getAttribute("aria-controls");
        const option = listId
          ? page.locator(`#${listId} .el-select-dropdown__item`)
          : page.locator(".el-select-dropdown__item");
        await option.filter({ hasText: optionLabel }).first().click();
      };
      if (patchText === undefined) {
        await action();
        return;
      }
      await waitForSiteConfigPatch(page, "Timezone", patchText, action);
    };

    // 选择 Asia/Tokyo（filterable 下拉：键入过滤后点选）
    if ((await storedPreferenceValue(page, "Timezone")) !== "Asia/Tokyo") {
      await pickTimezone("Tokyo", "Asia/Tokyo", "Asia/Tokyo");
    }
    expect(await storedPreferenceValue(page, "Timezone")).toBe("Asia/Tokyo");

    // 复位：跟随浏览器（空串）
    if ((await storedPreferenceValue(page, "Timezone")) !== "") {
      await pickTimezone("", /跟随浏览器时区|Follow browser timezone/, "");
    }
    expect(await storedPreferenceValue(page, "Timezone")).toBe("");
  });
});
