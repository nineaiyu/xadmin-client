import { expect, test, type Page } from "@playwright/test";
import {
  login,
  openMenuPath,
  openSettingPanel,
  switchSettingTab
} from "./helpers";
import { closePanel, ensureVerticalLayout } from "./layout-preferences-shared";

test.describe("布局：内容区回顶", () => {
  // 矮视口：保证可滚动距离显著超过回顶按钮的出现阈值（200px）
  test.use({ viewport: { width: 1280, height: 600 } });

  test("滚动后出现回顶按钮，点击回到顶部并隐藏", async ({ page }) => {
    await login(page);
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");

    const wrap = page.locator(".app-main .el-scrollbar__wrap").first();
    await wrap.waitFor({ state: "visible", timeout: 15_000 });

    const backtop = page.locator(".re-backtop");
    await expect(backtop).toBeHidden();

    await wrap.evaluate(el => (el as HTMLElement).scrollTo({ top: 9999 }));
    await expect(backtop).toBeVisible({ timeout: 5_000 });
    const start = await wrap.evaluate(el => (el as HTMLElement).scrollTop);
    expect(start).toBeGreaterThan(200);

    // 平滑回顶守护：同时监听 scroll 事件、rAF 与定时采样，必须出现中间位置
    // （瞬跳直接落 0 不经过中间值）。WebKit 高负载下主线程定时器可能被延迟/合并，
    // 仅靠 setInterval 会漏采原生平滑滚动的中间帧。
    const samples = await wrap.evaluate(async el => {
      const node = el as HTMLElement;
      const seen: number[] = [];
      const record = () => {
        const value = node.scrollTop;
        if (!seen.includes(value)) seen.push(value);
      };
      const onScroll = () => record();
      node.addEventListener("scroll", onScroll, { passive: true });
      const timer = setInterval(record, 16);
      let raf = 0;
      const tick = () => {
        record();
        if (node.scrollTop > 0) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      document.querySelector<HTMLElement>(".re-backtop")?.click();
      await new Promise(resolve => setTimeout(resolve, 1800));
      clearInterval(timer);
      cancelAnimationFrame(raf);
      node.removeEventListener("scroll", onScroll);
      return { seen, top: node.scrollTop };
    });
    expect(samples.top).toBeLessThan(10);
    expect(samples.seen.some(value => value > 10 && value < start)).toBe(true);
    await expect(backtop).toBeHidden({ timeout: 5_000 });
  });
});

test.describe("布局：侧栏菜单装饰与激活联动", () => {
  /**
   * 「E2E菜单演示」目录（E2E 种子，rank 靠后位于侧栏底部）：
   * 徽标 / 红点 / 分组标题 / 查询参数 / 高亮路径（activePath）的渲染素材。
   */
  const demoGroups = (page: Page) =>
    page.locator(".sidebar-container .sidebar-menu-group");

  test("侧栏装饰：徽标与分组标题渲染，带查询参数菜单点击后 URL 携带参数", async ({
    page
  }) => {
    await login(page);
    await openMenuPath(page, ["E2E菜单演示"], "/e2e-menu-demo/badge");

    // 分组标题：两个组按 groupRank 升序（基础功能 → 高级功能）
    const groups = demoGroups(page);
    await expect(groups).toHaveCount(2, { timeout: 10_000 });
    await expect(
      groups.nth(0).locator(".el-menu-item-group__title")
    ).toHaveText("基础功能");
    await expect(
      groups.nth(1).locator(".el-menu-item-group__title")
    ).toHaveText("高级功能");

    // 组内聚合：基础功能组含徽标项与红点项，高级功能组仅查询项
    await expect(groups.nth(0).locator(".el-menu-item")).toHaveCount(2);
    await expect(groups.nth(1).locator(".el-menu-item")).toHaveCount(1);

    // 文本徽标（12 不截断）
    await expect(
      groups
        .nth(0)
        .locator(".el-menu-item")
        .filter({ hasText: "E2E徽标菜单" })
        .locator(".sidebar-menu-badge")
    ).toHaveText("12");

    // 红点徽标：无文本 + is-dot
    const dot = groups
      .nth(0)
      .locator(".el-menu-item")
      .filter({ hasText: "E2E红点菜单" })
      .locator(".sidebar-menu-badge");
    await expect(dot).toHaveClass(/is-dot/);
    await expect(dot).toHaveText("");

    // 查询参数：点击后路由携带 meta.query（tab=e2e）
    await page.locator('a[href^="#/e2e-menu-demo/query"]').first().click();
    await expect(page).toHaveURL(/\/e2e-menu-demo\/query\?tab=e2e/, {
      timeout: 10_000
    });
  });

  test("侧栏装饰：菜单外页面进入时高亮 activePath 指定菜单", async ({
    page
  }) => {
    await login(page);
    // 「E2E详情页」菜单不可见（showLink=false），只能经 URL 进入
    await page.goto("/#/e2e-menu-demo/detail");
    await expect(page.locator('a[href="#/e2e-menu-demo/detail"]')).toHaveCount(
      0
    );

    // 目录自动展开（EP 展开包含激活项的子菜单），activePath 指定的「E2E徽标菜单」高亮
    await expect(
      page.locator('a[href="#/e2e-menu-demo/badge"] .el-menu-item')
    ).toHaveClass(/is-active/, { timeout: 10_000 });
  });

  test("侧栏装饰：进入侧栏底部路由后激活项自动滚入可视区", async ({ page }) => {
    await login(page);
    const wrap = page.locator(".sidebar-container .el-scrollbar__wrap").first();
    await wrap.waitFor({ state: "visible", timeout: 15_000 });
    expect(
      await wrap.evaluate(el => el.scrollTop),
      "首页时侧栏滚动位置在顶部"
    ).toBeLessThan(5);

    // 整页进入底部路由（不产生人工滚动），激活项应被自动滚入可视区
    await page.goto("/#/e2e-menu-demo/query");
    const active = page.locator(
      'a[href^="#/e2e-menu-demo/query"] .el-menu-item'
    );
    await expect(active).toBeVisible({ timeout: 10_000 });
    await expect
      .poll(() => wrap.evaluate(el => el.scrollTop), { timeout: 5_000 })
      .toBeGreaterThan(0);

    // 展开动画期间位置会变化：轮询等待校正收敛（激活项完整落入滚动容器可视区）
    await expect
      .poll(
        async () => {
          const wrapBox = await wrap.boundingBox();
          const itemBox = await active.boundingBox();
          if (!wrapBox || !itemBox) return "hidden";
          const fits =
            itemBox.y >= wrapBox.y - 2 &&
            itemBox.y + itemBox.height <= wrapBox.y + wrapBox.height + 2;
          return fits
            ? "visible"
            : `overflow:${Math.round(itemBox.y + itemBox.height - (wrapBox.y + wrapBox.height))}`;
        },
        { timeout: 5_000 }
      )
      .toBe("visible");
  });

  test("侧栏装饰：手风琴收起激活项所在目录时不产生阶梯滚动", async ({
    page
  }) => {
    await login(page);
    await openMenuPath(
      page,
      ["系统管理", "组织与权限", "权限管理"],
      "/system/permission/index"
    );

    const wrap = page.locator(".sidebar-container .el-scrollbar__wrap").first();
    await wrap.waitFor({ state: "visible", timeout: 15_000 });

    // 等进入页面后的自动滚动与展开动画收敛，再构造「用户已向下浏览」的起点
    let lastTop = -1;
    for (let i = 0; i < 20; i++) {
      const top = Math.round(await wrap.evaluate(el => el.scrollTop));
      if (top === lastTop) break;
      lastTop = top;
      await page.waitForTimeout(120);
    }
    expect(
      await wrap.evaluate(el => el.scrollHeight - el.clientHeight),
      "侧栏内容需足以滚动"
    ).toBeGreaterThan(300);

    await wrap.evaluate(el => {
      // 模拟真实用户滚动：wheel 命中 useMenuScrollActive 的「用户接管」监听，
      // 取消进入页面时尚未完成的自动滚动，避免随后 300 起点被延迟回调覆盖。
      el.parentElement?.dispatchEvent(
        new WheelEvent("wheel", { bubbles: true })
      );
      (el as HTMLElement).scrollTop = 300;
    });
    const before = Math.round(await wrap.evaluate(el => el.scrollTop));
    expect(before).toBe(300);

    // 展开同级另一个二级目录：手风琴收起「组织与权限」，激活项「数据权限」随之隐藏。
    // 隐藏元素 rect 全 0，旧实现会把它当成「在视口上方」并按 50px/200ms
    // 连续纠偏；新实现没有可见目标，滚动位置必须保持不动。
    await page
      .locator(".sidebar-container .el-sub-menu__title", {
        hasText: "平台配置"
      })
      .first()
      .click();

    await page.waitForTimeout(250);
    const baseline = Math.round(await wrap.evaluate(el => el.scrollTop));
    const tops: number[] = [];
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(100);
      tops.push(Math.round(await wrap.evaluate(el => el.scrollTop)));
    }
    expect(tops.every(top => Math.abs(top - baseline) <= 1)).toBe(true);
    expect(Math.abs(baseline - before)).toBeLessThanOrEqual(1);
  });

  test("侧栏装饰：悬停菜单项出现浅背景与图标放大", async ({ page }) => {
    await login(page);
    await page.mouse.move(700, 300);

    // 取首个一级叶子菜单项（`.submenu-title-noDropdown` 标记）：与语言/文案解耦；
    // 排除激活项——落在首页时首个叶子就是激活路由，自带高亮背景，
    // 「默认无悬停背景」这条断言会读到高亮色而非「未悬停」状态
    const item = page
      .locator(
        ".sidebar-container .el-menu-item.submenu-title-noDropdown:not(.is-active)"
      )
      .first();
    await expect(item).toBeVisible({ timeout: 10_000 });
    expect(
      await item.evaluate(el => getComputedStyle(el).backgroundColor),
      "默认无悬停背景"
    ).toBe("rgba(0, 0, 0, 0)");

    await item.hover();
    await expect
      .poll(() => item.evaluate(el => getComputedStyle(el).backgroundColor), {
        timeout: 5_000
      })
      .not.toBe("rgba(0, 0, 0, 0)");
    await expect
      .poll(
        async () => {
          const transform = await item
            .locator(".sub-menu-icon > *")
            .first()
            .evaluate(el => getComputedStyle(el).transform);
          const scale = /matrix\(([\d.]+),/.exec(transform);
          return scale ? Number.parseFloat(scale[1]) : 0;
        },
        { timeout: 5_000 }
      )
      /* 悬停缩放：图标微放大（当前口径 scale(1.08)，与侧栏/顶栏同一节拍）。不写死倍率——
         设计令牌整改调整倍率时断言仍成立，只校验「相对默认态确实放大」。 */
      .toBeGreaterThan(1);
  });

  test("侧栏装饰：折叠态目录徽标以角标显示", async ({ page }) => {
    await login(page);
    await page.mouse.move(700, 300);
    await page.keyboard.press("Alt+s");
    const collapsed = page.locator(".sidebar-container .el-menu--collapse");
    await expect(collapsed).toHaveCount(1, { timeout: 10_000 });

    await expect(
      page
        .locator(".sidebar-container .el-menu--collapse .sidebar-menu-badge")
        .first()
    ).toBeVisible();

    // 复位展开
    await page.mouse.move(700, 300);
    await page.keyboard.press("Alt+s");
    await expect(collapsed).toHaveCount(0, { timeout: 10_000 });
  });
});

test.describe("布局：顶栏水平菜单溢出", () => {
  test.afterEach(async ({ page }) => {
    // 复位布局偏好：本组用例会切到水平布局并落库（站点配置），本地存储与后端值
    // 都要复位——只改本地存储时下一个用例、甚至下一个浏览器批次仍会读回横向布局
    await ensureVerticalLayout(page).catch(() => undefined);
    await page
      .evaluate(() => {
        const raw = localStorage.getItem("responsive-layout");
        if (!raw) return;
        const cfg = JSON.parse(raw);
        cfg.layout = "vertical";
        localStorage.setItem("responsive-layout", JSON.stringify(cfg));
      })
      .catch(() => undefined);
  });

  test("窄视口下放不下的一级菜单收纳进「更多」下拉", async ({ page }) => {
    // 窄视口保证一级菜单超出顶栏可用宽度
    await page.setViewportSize({ width: 900, height: 720 });
    await login(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "布局");
    await page
      .locator('.right-panel .pref-choice__item[data-choice="horizontal"]')
      .first()
      .click();
    await expect(page.locator("body[layout='horizontal']")).toHaveCount(1, {
      timeout: 10_000
    });
    await closePanel(page);

    const headerMenu = page.locator(".horizontal-header-menu").first();
    await expect(headerMenu).toBeVisible({ timeout: 10_000 });

    // 溢出收纳：放不下的项折叠进带 More 图标的子菜单（图标标记 el-sub-menu__icon-more）
    const more = headerMenu
      .locator(".el-sub-menu:has(.el-sub-menu__icon-more)")
      .first();
    await expect(more).toBeVisible({ timeout: 10_000 });

    // 被收纳的一级菜单可从「更多」下拉进入（悬停展开弹层；
    // 页面存在多个常驻隐藏弹层，按可见性筛选，避免命中隐藏副本）
    await more.locator(".el-sub-menu__title").hover();
    const popup = page.locator(".el-menu--popup:visible").first();
    await expect(popup).toBeVisible({ timeout: 10_000 });
    await expect(
      popup.locator(".el-sub-menu__title, .el-menu-item").first()
    ).toBeVisible();
  });
});

test.describe("通用：自动检查更新开关", () => {
  test("默认开启，切换写入本地偏好并复位", async ({ page }) => {
    await login(page);
    await openSettingPanel(page);
    await switchSettingTab(page, "通用");

    const target = page
      .locator(".right-panel .pref-row")
      .filter({ hasText: "自动检查更新" })
      .first();
    await expect(target).toBeVisible({ timeout: 10_000 });
    const toggle = target.locator('.el-switch input[type="checkbox"]');
    const stored = () =>
      page.evaluate(() =>
        localStorage.getItem("responsive-check-updates-enabled")
      );

    // 默认开启（无存储 = 与历史行为一致）
    await expect(toggle).toBeChecked();

    await target.locator(".el-switch").click();
    await expect.poll(stored).toBe("false");
    await expect(toggle).not.toBeChecked();

    // 复位：重新开启，避免污染同批后续用例
    await target.locator(".el-switch").click();
    await expect.poll(stored).toBe("true");
    await expect(toggle).toBeChecked();
  });
});
