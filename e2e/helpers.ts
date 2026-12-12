import {
  expect,
  type Locator,
  type Page,
  type Response
} from "@playwright/test";
import { isDeepStrictEqual } from "node:util";

/**
 * E2E 公共助手：凭据与登录/登出/菜单导航。
 * 凭据与 xadmin-server/scripts/e2e_seed.py 的种子数据保持一致。
 */

/** 后端直连地址（page.request 越权断言用）；与 playwright.config.ts 的 E2E_API_PORT 对齐 */
export const BACKEND_URL =
  process.env.E2E_API_URL ??
  `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8896"}`;

/**
 * 前端同源地址（携带浏览器 Cookie 的 API 断言必须走同源）。
 * 跨域直连 BACKEND_URL 不会带 Cookie，无 Authorization 头的请求一律 401，
 * 越权断言另见 BACKEND_URL（显式带 Bearer token）。
 */
export const FRONT_URL =
  process.env.E2E_BASE_URL ??
  `http://localhost:${process.env.E2E_FRONT_PORT ?? "8848"}`;

/** 应用 WebSocket 路径（vite dev 的 HMR 也会建 ws，断言前需按此前缀过滤） */
const APP_WS_PATTERN = /\/ws\/message\//;

/**
 * E2E 统一 User-Agent：后端限流与临时 Token 的 request ident 均含 UA，
 * 同一链路内必须保持一致，否则会被判为不同客户端。
 */
export const E2E_USER_AGENT = "e2e-test";

export const ADMIN = { username: "xadmin", password: "E2E-Admin-2026!" };
/** 审批人（第二超管）：申请人不能自审，审批中心用例以其身份通过审批单 */
export const APPROVER = {
  username: "e2e_approver",
  password: "E2E-Approver-2026!"
};
export const PLAIN_USER = {
  username: "e2e_user",
  /** 显示名快照断言用（轨迹/审批人列等按昵称展示，见 e2e_seed 种子） */
  nickname: "E2E普通用户",
  password: "E2E-User-2026!"
};
export const SCOPED_USER = {
  username: "e2e_scoped",
  password: "E2E-Scoped-2026!"
};
/** 数据权限场景：用户列表仅可见本人（种子 DataPermission「E2E-仅本人用户数据」） */
export const DP_USER = { username: "e2e_dp", password: "E2E-DataPerm-2026!" };
/** 部门主管场景：用户列表可见本人 + 主管部门成员（种子 DataPermission「E2E-主管部门成员」） */
export const LEADER_USER = {
  username: "e2e_leader",
  password: "E2E-Leader-2026!"
};
/** e2e_leader 主管测试部门的成员（列表可见性断言对象） */
export const LEADER_MEMBER_USERNAME = "e2e_member";
/** 字段权限场景：用户列表隐藏邮件列（种子 FieldPermission，角色 e2e_fp） */
export const FP_USER = { username: "e2e_fp", password: "E2E-FieldPer-2026!" };
/** 登录锁定场景专用账号（用例内会连续输错密码） */
export const LOCK_USER = { username: "e2e_lock", password: "E2E-Lock-2026!" };
/**
 * 页面级拒绝态账号：有「岗位管理」页面菜单但无任何接口权限点
 * （种子只挂页面与父目录菜单），列表页应渲染 plus-page-state 拒绝态
 * （岗位页为 RePlusPage 薄壳；用户管理页有自有兜底不走框架分支）。
 */
export const DENIED_USER = {
  username: "e2e_denied",
  password: "E2E-Denied-2026!"
};
/**
 * 只读账号：有用户管理读接口（GET：list/retrieve/导出）但无任何写权限点，
 * 操作列编辑/删除按钮与工具栏新增按钮应隐藏，写接口直调应 403。
 */
export const RO_USER = {
  username: "e2e_ro",
  password: "E2E-Readonly-2026!"
};

export type Credentials = { username: string; password: string };

/**
 * 高负载档：CI（`CI=1`）或并行分片跑批（`E2E_PARALLEL>1`）。
 *
 * 这两档下登录、导出下载等链路会显著变慢，历史上有「仅 webkit 失败、retries 内重跑即过」
 * 的负载型瞬态记录（见 e2e/README.md「历史教训速查」）。本地串行跑批不启用本档，
 * 保持严格上限，让真回归第一时间暴露。
 */
export const HIGH_LOAD = Boolean(process.env.CI || process.env.E2E_PARALLEL);

/** 下载事件（导出 xlsx/CSV）等待上限：高负载档放宽，避免把「机器忙」记成回归。 */
export const DOWNLOAD_TIMEOUT = HIGH_LOAD ? 90_000 : 30_000;

/**
 * 抽屉/面板内交互的「可见且稳定」等待上限：面板内容异步渲染（权限分区、试算结果）
 * 期间元素持续位移，默认 10s 会被高负载档打穿（2026-09-25 全量并行 preview 实测：
 * 点击 `.el-select` 稳定等待超时、隔离复跑通过）。
 */
export const PANEL_ACTION_TIMEOUT = HIGH_LOAD ? 30_000 : 10_000;

/** 站点配置列表接口：语言（Locale）等跨用例共享状态的自愈/还原用 */
const SITE_CONFIG_LIST_API = `${FRONT_URL}/api/system/config/system`;

/**
 * 语言自愈：站点配置的 Locale 是跨用例共享状态，locale 用例一旦失败（还原链路
 * 被 token/防抖时序打断）可能把英文留给后续 spec，后续中文定位器（菜单/按钮/
 * placeholder）会成批失配（曾被误判为 webkit flaky）。登录后统一校正为中文：
 * 仅在检测到非中文时写回并 reload，让当前页面按中文重新挂载。失败静默不阻塞用例。
 */
async function healSharedLocale(page: Page) {
  try {
    const resp = await page.request.get(
      `${SITE_CONFIG_LIST_API}?key=WEB_SITE_CONFIG`
    );
    const rows = (await resp.json())?.data?.results ?? [];
    const row = Array.isArray(rows)
      ? rows.find(item => item.key === "WEB_SITE_CONFIG")
      : undefined;
    if (!row) return;
    const value =
      typeof row.value === "string" ? JSON.parse(row.value) : row.value;
    if (!value || value.Locale === "zh") return;
    await page.request.patch(`${SITE_CONFIG_LIST_API}/${row.pk}`, {
      data: { value: { ...value, Locale: "zh" } }
    });
    // 写回后当前页面仍是旧语言渲染，reload 让 ensureLocale 以中文重新挂载
    await page.reload();
    await expect(page.locator("#header-translation")).toBeVisible({
      timeout: 15_000
    });
  } catch {
    // 自愈失败不阻塞用例（真实问题由用例断言暴露）
  }
}

/**
 * 会话复用（跑批提速）：以 API 取号 + 注入凭据 Cookie 代替每个用例的表单登录。
 *
 * 背景：全量档 648 条结果、每条都要走「表单填写 → 登录 POST → 跳转 → 拉路由」约
 * 1.6~3.2s（CI 高负载下更久），累计占跑批时长的三成以上；而且登录链路本身是负载
 * 抖动的高发点（历史 flaky 多数卡在「登录后未离开 #/login」）。
 *
 * 实现：
 * - `POST /api/identity/login/basic` 直接取 token（E2E 档关加密与验证码，
 *   真实登录接口、真实会话登记）；
 * - 注入 `X-Token` / `X-Refresh-Token` / `multiple-tabs` 三枚 Cookie（与
 *   `src/utils/auth.ts::setToken` 同口径，缺少 multiple-tabs 路由守卫不会认已登录）；
 * - token 在进程内缓存复用（access 1h / refresh 15 天），超过 45 分钟重新取号，
 *   避免「每个用例一次登录请求」撞登录限流；
 * - 任何一步失败（接口异常 / 会话被逐出 / 页面没进应用壳）都回落到真实表单登录，
 *   保证用例语义不变；`E2E_SESSION_REUSE=0` 可整体关闭以便隔离排查登录链路。
 */
const SESSION_REUSE_ENABLED = process.env.E2E_SESSION_REUSE !== "0";
/** 取号缓存有效期：access token 1h，留足余量（refresh 15 天照常兜底续期） */
const SESSION_CACHE_MS = 45 * 60 * 1000;
type CachedAdminAuth = {
  access: string;
  refresh: string;
  accessLifetime: number;
  refreshLifetime: number;
  /** access JWT 里的 user_id（识别 context 已有会话是否属于目标账号） */
  userId?: number;
  at: number;
};
/**
 * 取号缓存按浏览器上下文隔离。
 *
 * 进程级共享 refresh token 时，同一 shard 内任一 context 触发刷新都会轮换并
 * 拉黑旧 refresh token，其他 context 随后拿着旧 token 续期，日志里表现为成批
 * 「令牌已被加入黑名单」+ 跳登录页（全量并行下的登录类 flaky）。按 context
 * 缓存后每个用例拿到独立会话；同一 context 内重复 login() 仍复用，不增加
 * 登录请求数量级。
 */
/**
 * 取号缓存在 worker 进程内按账号共享。
 *
 * 历史实现按 context 缓存（WeakMap），而每个用例都是新 context —— 等于每个用例
 * 仍要付「临时令牌 + 登录」两次请求，且非管理员账号完全没走复用（每次真实表单
 * 登录 1.6~3.2s）。改为进程级按账号缓存后：整片只取号一次，45 分钟或 access
 * 将过期时重新取号，其余用例零登录开销。
 *
 * refresh token 轮换黑名单：进程级共享时任一会话触发刷新会轮换并拉黑旧 refresh，
 * 但其余 context 注入的是仍有效的 access（单片时长 < access 1h），只有各自
 * access 过期才会用到 refresh；matrix 分片每片独立 runner/库，风险窗口更窄。
 */
const authCache = new Map<string, CachedAdminAuth>();

/** 解码 JWT payload 的 user_id：用于识别 context 里已有会话是否属于目标账号 */
function jwtUserId(token: string): number | undefined {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf-8")
    ) as { user_id?: unknown };
    return typeof payload.user_id === "number" ? payload.user_id : undefined;
  } catch {
    return undefined;
  }
}

async function acquireAuth(page: Page, creds: Credentials) {
  const now = Date.now();
  const cached = authCache.get(creds.username);
  if (
    cached &&
    now - cached.at < SESSION_CACHE_MS &&
    // access 临近过期（余量 <2 分钟）时重新取号，避免注入一枚立刻失效的 token
    cached.at + cached.accessLifetime * 1000 - now > 120_000
  ) {
    return cached;
  }
  // 临时令牌与登录两步的客户端指纹必须完全一致（UA + Accept + IP 参与 ident 计算），
  // 因此两请求显式带同一组头；临时令牌一次性消费，每次取号都要重新申请
  const headers = { "User-Agent": E2E_USER_AGENT, Accept: "application/json" };
  const tempResp = await page.request.get(
    `${FRONT_URL}/api/identity/auth/token`,
    { headers }
  );
  const tempBody = (await tempResp.json().catch(() => ({}))) as {
    token?: string;
    data?: { token?: string };
  };
  const tempToken = tempBody?.token ?? tempBody?.data?.token ?? "";
  if (!tempResp.ok() || !tempToken) {
    throw new Error(
      `临时令牌获取失败：HTTP ${tempResp.status()} ${JSON.stringify(tempBody).slice(0, 200)}`
    );
  }
  const resp = await page.request.post(
    `${FRONT_URL}/api/identity/login/basic`,
    {
      headers,
      data: {
        username: creds.username,
        password: creds.password,
        token: tempToken
      }
    }
  );
  const body = (await resp.json().catch(() => ({}))) as {
    data?: {
      access?: string;
      refresh?: string;
      access_token_lifetime?: number;
      refresh_token_lifetime?: number;
    };
  };
  const data = body?.data ?? {};
  if (!resp.ok() || !data.access || !data.refresh) {
    throw new Error(
      `会话取号失败：HTTP ${resp.status()} ${JSON.stringify(body).slice(0, 200)}`
    );
  }
  const auth: CachedAdminAuth = {
    access: data.access,
    refresh: data.refresh,
    accessLifetime: data.access_token_lifetime ?? 3600,
    refreshLifetime: data.refresh_token_lifetime ?? 15 * 24 * 3600,
    userId: jwtUserId(data.access),
    at: Date.now()
  };
  authCache.set(creds.username, auth);
  return auth;
}

/** 注入登录 Cookie 并引导至应用壳；会话不可用返回 false（由调用方回落表单登录） */
async function trySessionLogin(
  page: Page,
  creds: Credentials
): Promise<boolean> {
  try {
    const cookies = await page.context().cookies();
    const accessCookie = cookies.find(cookie => cookie.name === "X-Token");
    const hasAccess = Boolean(accessCookie);
    const hasRefresh = cookies.some(
      cookie => cookie.name === "X-Refresh-Token"
    );
    // context 里已有会话时必须确认属于目标账号：同一用例内切换身份（admin →
    // 普通用户）不能沿用旧会话，身份不符先清 cookie 再注入目标账号。
    const auth = await acquireAuth(page, creds);
    const currentId = accessCookie ? jwtUserId(accessCookie.value) : undefined;
    const identityMismatch =
      hasAccess && hasRefresh && currentId !== auth.userId;
    if (!hasAccess || !hasRefresh || identityMismatch) {
      if (identityMismatch) await page.context().clearCookies();
      const now = Math.floor(Date.now() / 1000);
      await page.context().addCookies([
        {
          name: "X-Token",
          value: auth.access,
          url: FRONT_URL,
          expires: now + Math.max(auth.accessLifetime - 10, 60),
          sameSite: "Lax"
        },
        {
          name: "X-Refresh-Token",
          value: auth.refresh,
          url: FRONT_URL,
          expires: now + Math.max(auth.refreshLifetime - 10, 3600),
          sameSite: "Lax"
        },
        // 路由守卫以该 Cookie 判定「已登录」（见 src/router/index.ts）
        { name: "multiple-tabs", value: "true", url: FRONT_URL }
      ]);
    } else if (
      !cookies.some(
        cookie => cookie.name === "multiple-tabs" && cookie.value === "true"
      )
    ) {
      // 应用可能在用例内轮换过 token：只补路由守卫标记，不覆盖已轮换的凭据
      await page
        .context()
        .addCookies([{ name: "multiple-tabs", value: "true", url: FRONT_URL }]);
    }
    await page.goto("/");
    // 已登录证据用布局级锚点（#main-content），不要用顶栏组件（如
    // #header-translation 语言图标）：移动端顶栏收敛会把 language/fullscreen
    // 收进「更多」或不渲染，组件级锚点在移动端永远不出现，会话复用会误判
    // 「未登录」并回落表单登录（实测已注入有效会话后回落路径反而卡死）
    const shell = page.locator("#main-content");
    const loginForm = page.getByPlaceholder("账号");
    await expect(shell.or(loginForm).first()).toBeVisible({ timeout: 30_000 });
    if (!(await shell.isVisible())) return false;
    await healSharedLocale(page);
    return true;
  } catch (error) {
    console.warn(
      `[e2e] 会话复用登录失败，回落表单登录：${String(error).slice(0, 200)}`
    );
    return false;
  }
}

/** 真实表单登录（登录链路本身的用例应直调本函数，避免被会话复用绕过） */
export async function loginWithForm(page: Page, creds: Credentials = ADMIN) {
  // 复用态残留会让路由守卫把 /#/login 重定向回首页，先清凭据再走表单
  await page.context().clearCookies();
  const accountInput = page.getByPlaceholder("账号");
  await page.goto("/#/login");
  // hash 导航不会重建 SPA：clearCookies 后旧页面的内存用户态 / 竞价中的 WS 与旧请
  // 求会与新登录流程竞争（并行高负载下 webkit 实测「登录已成功但路由卡在登录页」）。
  // 强制一次硬刷新，保证登录页从干净的应用实例开始。
  await page.reload();
  // 登录表单依赖站点配置：配置请求失败/被拖慢时登录页会落到「当前服务器不允许登录」
  // 分支（等价于 config 为空），此时重载一次重新拉取即可恢复——属已知瞬态，
  // 不在用例里硬等或多点一次（全量跑 + 一个页面内二次登录时概率升高）
  for (let attempt = 0; attempt < 2; attempt++) {
    const ready = await accountInput
      .waitFor({ state: "visible", timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    if (ready) break;
    await page.reload();
  }
  const passwordInput = page.getByPlaceholder("密码");
  const submitButton = page.getByRole("button", { name: "登录", exact: true });

  const fillAndSubmit = async () => {
    await accountInput.fill(creds.username);
    await passwordInput.fill(creds.password);
    await submitButton.click();
  };

  // 登录接口的非 2xx 是「未建立会话」的真实原因（账号锁定 / 验证码 / 限流），
  // 失败时附进错误信息，避免只看得到 45s 超时断言
  let lastLoginError = "";
  const onLoginResponse = (response: Response) => {
    if (!response.url().includes("/api/identity/login/basic")) return;
    if (response.ok()) return;
    void response
      .text()
      .then(text => {
        lastLoginError = `HTTP ${response.status()} ${text.slice(0, 200)}`;
      })
      .catch(() => {
        lastLoginError = `HTTP ${response.status()}`;
      });
  };
  page.on("response", onLoginResponse);

  await fillAndSubmit();
  // hash 路由：登录成功后离开 #/login。上限给足 60s：并行分片（e2e-parallel）
  // 高负载下登录 POST + 路由拉取可能超过 15s（auto-retry 断言的上界，非盲等）。
  //
  // 登录页可能在「填表」与「提交」之间被整页重载（站点配置/路由快照版本校验、
  // 并行高负载下的慢请求），表现为输入被清空、提交后只剩「请输入账号/密码」。
  // 输入被清空或出现校验错误都重新填表提交；真实口令错误会再次失败并由最终断言暴露。
  const loginSettled = await expect(async () => {
    const accountValue = await accountInput.inputValue().catch(() => "");
    const passwordValue = await passwordInput.inputValue().catch(() => "");
    const formReset = await page
      .locator(".el-form-item__error")
      .first()
      .isVisible()
      .catch(() => false);
    if (!accountValue || !passwordValue || formReset) await fillAndSubmit();
    await expect(page).not.toHaveURL(/#\/login/, { timeout: 3_000 });
  })
    .toPass({ timeout: 60_000 })
    .then(
      () => true,
      () => false
    );

  page.off("response", onLoginResponse);

  if (!loginSettled) {
    // 会话已建立但路由仍卡在登录页（webkit 并行高负载下的路由挂起）：
    // 硬跳应用壳兜底一次；无会话（登录请求失败）则保留原失败由用例暴露
    const cookies = await page.context().cookies();
    const hasSession = cookies.some(
      cookie => cookie.name === "X-Token" || cookie.name === "multiple-tabs"
    );
    if (!hasSession)
      throw new Error(
        `登录失败：表单提交后未建立会话${lastLoginError ? `（登录接口 ${lastLoginError}）` : ""}`
      );
    await page.goto("/");
    await expect(page).not.toHaveURL(/#\/login/, { timeout: 15_000 });
  }
  await healSharedLocale(page);
}

/**
 * 真实 UI 登录后进入应用壳（表单 / 验证码等自提交路径的用例共用）。
 *
 * webkit 在并行高负载下偶发「登录已成功但 SPA 路由卡在登录页」：登录 POST 已 200、
 * 会话 Cookie 已建立，路由 push 迟迟不落地（表现为登录页表单还在、后端无 4xx）。
 * 与 loginWithForm 的兜底同口径——会话已建立时硬跳应用壳一次再断言菜单；
 * 会话不存在则保持原状，由最终断言把真实登录失败暴露出来。
 */
export async function waitForAppShell(page: Page, timeout = 30_000) {
  const leftLogin = await expect(page)
    .not.toHaveURL(/#\/login/, { timeout: 10_000 })
    .then(
      () => true,
      () => false
    );
  if (!leftLogin) {
    // Cookie 可能晚于跳转落地：短暂轮询会话标记，避免把「已登录」误判成失败
    const hasSession = await expect
      .poll(
        async () => {
          const cookies = await page.context().cookies();
          return cookies.some(
            cookie =>
              cookie.name === "X-Token" || cookie.name === "multiple-tabs"
          );
        },
        { timeout: 5_000 }
      )
      .toBe(true)
      .then(
        () => true,
        () => false
      );
    if (hasSession) await page.goto("/");
  }
  await expect(page.locator(".el-menu").first()).toBeVisible({ timeout });
}

/**
 * 登录入口：默认走会话复用快路径（覆盖全部身份，进程内按账号缓存 token），
 * 失败时回落表单登录。用例语义不变（调用后即为已登录且处于应用壳）；
 * 登录链路自身的用例请直调 loginWithForm，需要真实表单登录的场景传 fresh。
 */
export async function login(
  page: Page,
  creds: Credentials = ADMIN,
  options?: { fresh?: boolean }
) {
  if (
    !options?.fresh &&
    SESSION_REUSE_ENABLED &&
    (await trySessionLogin(page, creds))
  ) {
    return;
  }
  await loginWithForm(page, creds);
}

/**
 * 等待可见的 el-loading 遮罩退场。
 *
 * 框架的表/树在刷新期间挂 el-loading-mask，遮罩会拦截点击（高负载档下刷新更慢，
 * Playwright 的点击重试窗口被吃满就表现为「click timeout」。等待上限取
 * PANEL_ACTION_TIMEOUT；遮罩本就缺席或已退场时立即返回，不引入固定延时。
 */
export async function waitForLoadingMaskGone(page: Page) {
  await page
    .locator(".el-loading-mask:visible")
    .first()
    .waitFor({ state: "hidden", timeout: PANEL_ACTION_TIMEOUT })
    .catch(() => undefined);
}

export async function openMenu(page: Page, parent: string, child: string) {
  await page.getByRole("menuitem", { name: parent }).first().click();
  const item = page.getByRole("menuitem", { name: child }).first();
  await item.waitFor({ state: "visible" });
  await item.click();
}

export async function logout(page: Page) {
  await page.locator(".el-dropdown-link").first().click();
  await page.getByText("退出系统").first().click();
  const confirm = page
    .locator(".el-popconfirm, .el-popper, .el-message-box")
    .getByRole("button", { name: "确定" })
    .first();
  if (await confirm.isVisible().catch(() => false)) {
    await confirm.click();
  }
  await expect(page).toHaveURL(/#\/login/, { timeout: 15_000 });
  // 登出会拉黑本轮 token：进程级取号缓存必须失效，否则同片后续用例注入已失效会话
  authCache.clear();
}

/**
 * 菜单导航：先逐级展开目录（el-sub-menu 标题），再点击目标页面链接。
 *
 * 用链接 href 精确定位而非菜单名文本，原因有二：一是父级 menuitem 的
 * accessible name 会拼接全部子项文本，按名字子串匹配极易命中父级；二是
 * 受限角色仅授权单个页面时，pure-admin 会把该页面提升为顶级菜单（无目录可展开），
 * 此时 dirs 传空数组即可命中。
 */
export async function openMenuPath(page: Page, dirs: string[], path: string) {
  const link = page.locator(`a[href="#${path}"]`).first();
  const dirTitle = (dir: string) =>
    page.locator(".el-sub-menu__title", { hasText: dir }).first();
  /** 标题所属的 el-sub-menu 根节点（展开态 class 挂在它上面） */
  const dirItem = (title: Locator) =>
    title.locator("xpath=ancestor::li[contains(@class,'el-sub-menu')][1]");
  const isOpened = async (title: Locator) =>
    (
      await dirItem(title)
        .getAttribute("class")
        .catch(() => "")
    )?.includes("is-opened") ?? false;

  /**
   * 逐级展开目录，并等待每级真正展开后再进下一级。
   *
   * 展开态必须看父级 li 的 `is-opened`，不能用「子级可见」判断：手风琴切换时
   * `is-opened` 立即翻转，但子级仍在折叠动画中保持可见；此时若判定「已展开」
   * 而跳过点击，随后的链接点击会落在正在消失的节点上（全量并行 webkit 实测：
   * click 报 element is not visible / 被相邻菜单项拦截）。`aria-expanded` 不可用
   * （el-menu 读到的一直是 null）。
   */
  const openDirs = async () => {
    for (let i = 0; i < dirs.length; i++) {
      const title = dirTitle(dirs[i]);
      await title.scrollIntoViewIfNeeded().catch(() => undefined);
      // 上一级尚未展开时本级标题不可见：等其出现，超时交给外层重试兜底
      await title
        .waitFor({ state: "visible", timeout: 3_000 })
        .catch(() => undefined);
      if (!(await title.isVisible().catch(() => false))) continue;
      if (!(await isOpened(title))) {
        // 动画/重渲染期间点击可能落空，外层重试会再次展开
        await title.click({ timeout: 8_000 }).catch(() => undefined);
      }
      // 等本级展开动画结束（下一级标题或目标链接可见）再进入下一级
      const next = i + 1 < dirs.length ? dirTitle(dirs[i + 1]) : link;
      await next
        .waitFor({ state: "visible", timeout: 5_000 })
        .catch(() => undefined);
    }
  };

  // 点击后必须确认路由真的切走了：偶发情况下点击落在菜单重渲染前的旧节点上
  // （登录后权限/菜单数据仍在异步刷新），hash 不变、页面停在 welcome，
  // 后续 `expect(table)` 才报「element(s) not found」——历史上被当成时序 flaky。
  //
  // 顶层单页路由由后端 format_menu_data 套 `/default` 前缀（href 是
  // `#/default/chat/index`），但子路由是绝对路径 `/chat/index`，Vue Router 落地后
  // hash 不含 `/default`——只按传入 path 匹配会把「已到达」误判为失败。
  const routePath = path.replace(/^\/default(?=\/)/, "");
  const reached = () =>
    page.url().includes(path) || page.url().includes(routePath);
  const arrived = () =>
    reached() ||
    page
      .waitForURL(
        url => url.hash.includes(path) || url.hash.includes(routePath),
        { timeout: 5_000 }
      )
      .then(() => true)
      .catch(() => false);

  for (let attempt = 0; attempt < 3; attempt++) {
    if (reached()) return;
    await openDirs();
    await link.scrollIntoViewIfNeeded().catch(() => undefined);
    const clicked = await link
      .click({ timeout: 8_000 })
      .then(() => true)
      .catch(() => false);
    if (clicked && (await arrived())) return;
    // 点击落空或路由未切换：重开目录再点一次（点击成功但路由慢时也复用该重试）
  }
  if (reached()) return;
  throw new Error(`openMenuPath 无法打开菜单：${dirs.join(" / ")} → ${path}`);
}

/**
 * 进入列表页（hash 路由）；传入 `filter` 时在搜索区填入条件并点「搜索」。
 *
 * **为什么断言具体行前必须过滤**：列表固定发 `ordering=-created_time`，默认
 * `pageSize=15`（RePlusPage 默认），E2E 一轮里靠前的用例会持续创建带时间戳的账号，
 * 早期种子账号（`xadmin` / `e2e_user` 等）会被挤出第一页 —— 直接
 * `locator(".el-table__row", { hasText: "xadmin" })` 就会「找不到行」。而 webkit 是
 * 第二个执行的浏览器阶段、用户累积最多，于是只在 webkit 上失败，历史上被误判为
 * 「时序 flaky」（真实原因与处理纪律见 e2e/README.md「列表断言陷阱」）。
 *
 * 注意**不要**用 `?username=xadmin` 这种 route.query 方式预置：RePlusPage 会把
 * route.query 合并进 searchFields 并回填搜索框，但首屏列表请求并未带上该条件
 * （实测：搜索框显示 xadmin、表格仍是未过滤的第一页），必须在页面上真实触发一次搜索。
 */
export async function openList(
  page: Page,
  path: string,
  filter?: { placeholder: string; value: string }
) {
  await page.goto(`/#${path}`);
  await expect(page.locator(".el-table").first()).toBeVisible({
    timeout: 15_000
  });
  if (!filter) return;
  await filterList(page, filter.placeholder, filter.value);
}

/**
 * 在当前列表页真实触发一次服务端搜索（定位目标行用）。
 *
 * 「列表断言陷阱」（见 README）：服务端分页下目标行可能不在第一页——webkit 是
 * 第二个执行的浏览器阶段，库里数据累积最多，首开即断言目标行可见会稳定失败
 * （曾误判 webkit flaky）。用例侧应先按唯一条件搜索过滤，再定位目标行。
 *
 * 搜索项多时默认折叠，展开后条件输入与「搜索」按钮才可见。单次「等任一形态 →
 * 判定 → 点击」会被中间态打穿（并行高负载下搜索区的响应式宽度可能被锁死，
 * 2026-09-17 zz-preview 五连挂），这里循环自愈：每轮等输入可见（8s），不可见
 * 则容错点「展开」，最多 3 轮；最坏 ~30s 有界。
 */
export async function filterList(
  page: Page,
  placeholder: string,
  value: string
) {
  const input = page.getByPlaceholder(placeholder).first();
  const expandBtn = page.getByRole("button", { name: /展开/ }).first();
  for (let attempt = 0; attempt < 3; attempt++) {
    const visible = await input
      .waitFor({ state: "visible", timeout: 8_000 })
      .then(() => true)
      .catch(() => false);
    if (visible) break;
    await expandBtn.click({ timeout: 3_000 }).catch(() => null);
  }
  await expect(input).toBeVisible({ timeout: 10_000 });
  await input.fill(value);
  await page.getByRole("button", { name: "搜索", exact: true }).first().click();
}

/**
 * 进入「用户管理」页，兼容两种侧栏形态：
 * - 管理员：完整三级目录（系统管理 → 组织与权限 → 用户管理），逐级展开后点链接；
 * - 受限角色（e2e_dp / e2e_ro / e2e_fp）：单子级目录被侧栏折叠，「组织与权限」
 *   不单独出现，直接显示「用户管理」项且链接指向父目录（`#/system/org`），
 *   由目录路由的 redirect 落到用户管理页。
 */
export async function openUserManagement(page: Page) {
  const dir = page
    .locator(".el-sub-menu__title", { hasText: "系统管理" })
    .first();
  await dir.waitFor({ state: "visible", timeout: 15_000 });
  const opened = await dir
    .locator("xpath=ancestor::li[contains(@class,'el-sub-menu')][1]")
    .getAttribute("class")
    .then(className => className?.includes("is-opened") ?? false)
    .catch(() => false);
  if (!opened) await dir.click();

  const leaf = page
    .getByRole("menuitem", { name: "用户管理", exact: true })
    .first();
  const leafVisible = await leaf
    .waitFor({ state: "visible", timeout: 3_000 })
    .then(() => true)
    .catch(() => false);
  if (leafVisible) {
    await leaf.click();
  } else {
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
  }
  await expect(page.locator(".el-table").first()).toBeVisible({
    timeout: 15_000
  });
}

/**
 * 等待应用 WebSocket 建立（过滤 vite HMR 的 ws）。
 * 应用 ws 地址：/ws/message/{group}/{username}，见 src/utils/websocket.ts。
 */
export function waitAppWebSocket(page: Page, timeout = 20_000) {
  return page.waitForEvent("websocket", {
    predicate: ws => APP_WS_PATTERN.test(ws.url()),
    timeout
  });
}

/**
 * 登录握手用的一次性临时 Token（后端校验见 system/utils/auth.py::check_tmp_token）。
 *
 * 必须与后续登录请求保持同一 User-Agent：临时 Token 绑定
 * get_request_ident(request)（IP + UA 等），两端 UA 不一致会命中
 * 「临时Token校验失败」，登录请求根本走不到失败计数逻辑。
 */
export async function fetchTempToken(page: Page): Promise<string> {
  const response = await page.request.get(
    `${FRONT_URL}/api/identity/auth/token`,
    {
      headers: { "User-Agent": E2E_USER_AGENT }
    }
  );
  expect(response.status()).toBe(200);
  const payload = await response.json();
  return String(payload?.token ?? payload?.data?.token ?? "");
}

/** 从 cookie 读取 access token，供 page.request 越权断言使用（utils/auth.ts 口径） */
export async function getAccessToken(page: Page): Promise<string> {
  const cookies = await page.context().cookies();
  const tokenCookie = cookies.find(cookie => cookie.name === "X-Token");
  return tokenCookie?.value ?? "";
}

/**
 * 打开用户管理抽屉（操作列「管理」按钮；行内头像与用户名同为入口）。
 * 用户页的行操作已收敛进抽屉，返回的 locator 供 clickUserAction 继续操作。
 */
export async function openUserPanel(page: Page, row: Locator) {
  await row.getByRole("button", { name: "管理" }).first().click();
  const drawer = page
    .locator(".el-drawer")
    .filter({ hasText: "管理用户" })
    .first();
  await expect(drawer).toBeVisible({ timeout: 15_000 });
  return drawer;
}

/** 在已打开的用户抽屉内点击动作（按 data-action-code 精确定位，避免文案耦合） */
export async function clickUserAction(drawer: Locator, code: string) {
  return clickPanelAction(drawer, code);
}

/**
 * 打开行操作抽屉（通用）：点行内入口按钮（默认为「管理」）并返回抽屉 locator。
 * 页面侧入口文案不同则传 name（如知识库为「预览」）。
 */
export async function openEntityPanel(page: Page, row: Locator, name = "管理") {
  await row.getByRole("button", { name }).first().click();
  const drawer = page.locator(".el-drawer:visible").first();
  await expect(drawer).toBeVisible({ timeout: 15_000 });
  return drawer;
}

/** 点击抽屉内的动作按钮（按 data-action-code 精确定位，与文案解耦） */
export async function clickPanelAction(panel: Locator, code: string) {
  const action = panel.locator(`[data-action-code="${code}"]`).first();
  await expect(action).toBeVisible({ timeout: 10_000 });
  await action.click();
}
/**
 * 打开「项目设置」面板：收起态只是 translate 出视口（DOM 仍在），
 * 因此按 boundingBox 判定开合并必要时点击顶栏齿轮打开。
 */
export async function openSettingPanel(page: Page) {
  // 仅在当前页面没有设置入口（非布局页，如账户设置）时回退到首页：
  // 多余的跳转会在 multiTagsCache 关闭时重置标签页，破坏「先开页签再改偏好」的用例
  const hasTrigger = await page
    .locator(".set-icon")
    .first()
    .isVisible()
    .catch(() => false);
  if (!hasTrigger) await page.goto("/#/welcome");
  await page.locator(".set-icon").first().waitFor({ timeout: 15_000 });
  const panel = page.locator(".right-panel").first();
  const width = page.viewportSize()?.width ?? 1280;
  const box = await panel.boundingBox();
  if (!box || box.x >= width - 20) {
    await page.locator(".set-icon").first().click();
  }
  await expect(panel).toBeVisible({ timeout: 15_000 });
  return panel;
}

/** 切换「项目设置」面板页签（外观 / 布局 / 通用；非活动页签内容不可见） */
export async function switchSettingTab(page: Page, label: string | RegExp) {
  const tab = page.locator(".right-panel .el-tabs__item").filter({
    hasText: label
  });
  await tab.first().click();
  await expect(tab.first()).toHaveClass(/is-active/, { timeout: 10_000 });
}

/** 站点级共享配置快照：失败路径也能在 afterEach 原样写回。 */
export type SiteConfigSnapshot = { pk: string; value: unknown };
const SITE_CONFIG_API = `${FRONT_URL}/api/system/config/system`;

export async function captureSiteConfig(
  page: Page
): Promise<SiteConfigSnapshot | null> {
  try {
    const resp = await page.request.get(
      `${SITE_CONFIG_API}?key=WEB_SITE_CONFIG`
    );
    if (!resp.ok()) return null;
    const body = (await resp.json()) as {
      data?: { results?: Array<{ pk: string; key: string; value: unknown }> };
    };
    const row = (body.data?.results ?? []).find(
      item => item.key === "WEB_SITE_CONFIG"
    );
    if (!row) return null;
    const value =
      typeof row.value === "string" ? JSON.parse(row.value) : row.value;
    return { pk: String(row.pk), value };
  } catch {
    return null;
  }
}

export async function restoreSiteConfig(
  page: Page,
  snapshot: SiteConfigSnapshot | null
) {
  if (!snapshot) return;
  const expected = snapshot.value as Record<string, unknown>;
  let last: Record<string, unknown> | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    // 聚合端点（/api/system/configs/WEB_SITE_CONFIG）会同步刷新站点配置读缓存；
    // 通用 CRUD 端点写库不刷新缓存，直写后后续 spec 仍可能读到旧值。
    await page.request
      .patch(`${FRONT_URL}/api/system/configs/WEB_SITE_CONFIG`, {
        data: expected
      })
      .catch(() => undefined);
    const resp = await page.request
      .get(`${FRONT_URL}/api/system/configs/WEB_SITE_CONFIG`)
      .catch(() => null);
    if (resp?.ok()) {
      last = ((await resp.json())?.config ?? {}) as Record<string, unknown>;
      // 站点配置含对象/数组键（SplitPanes / NavbarOrder 等）：必须深比较，
      // 严格不等会把「值相同的新对象」误判为未写回
      const mismatched = Object.keys(expected).filter(
        key => !isDeepStrictEqual(last?.[key], expected[key])
      );
      if (mismatched.length === 0) return;
    }
    if (attempt < 2) await page.waitForTimeout(400);
  }
  // 清理失败只记日志：不能用还原错误覆盖用例本身的业务断言
  console.warn(
    `[e2e] 站点配置未能完全写回快照：${JSON.stringify(
      Object.fromEntries(
        Object.keys(expected)
          .filter(key => !isDeepStrictEqual(last?.[key], expected[key]))
          .map(key => [key, { expected: expected[key], actual: last?.[key] }])
      )
    )}`
  );
}

/** AI 站点级共享态（激活档案 + 开关）：跨 spec 失败路径同样需要复位。 */
export const AI_SWITCH_KEYS = [
  "AI_ASSISTANT_ENABLED",
  "AI_NL_QUERY_ENABLED",
  "AI_ACTION_ENABLED",
  "AI_NATIVE_TOOLS_ENABLED",
  "AI_CODEGEN_DRAFT_ENABLED"
] as const;

export type AiStateSnapshot = {
  activeProfile: string;
  switches: Record<string, unknown>;
};

const AI_CONFIG_API = `${FRONT_URL}/api/ai/assistant/config`;

export async function captureAiState(page: Page): Promise<AiStateSnapshot> {
  const state: AiStateSnapshot = { activeProfile: "", switches: {} };
  try {
    const [profilesResp, configResp] = await Promise.all([
      page.request.get(`${FRONT_URL}/api/ai/profiles?size=100`),
      page.request.get(AI_CONFIG_API)
    ]);
    if (profilesResp.ok()) {
      const body = (await profilesResp.json()) as {
        data?: { results?: Array<{ pk: string; is_active?: boolean }> };
      };
      state.activeProfile =
        (body.data?.results ?? []).find(row => row.is_active)?.pk ?? "";
    }
    if (configResp.ok()) {
      const body = (await configResp.json()) as {
        data?: Record<string, unknown>;
      };
      for (const key of AI_SWITCH_KEYS) {
        if (body.data && key in body.data) state.switches[key] = body.data[key];
      }
    }
  } catch {
    // 快照失败不阻塞用例；清理阶段按能恢复的部分尽力恢复
  }
  return state;
}

export async function restoreAiState(
  page: Page,
  state: AiStateSnapshot,
  createdProfiles: string[] = []
) {
  for (const pk of [...createdProfiles].reverse()) {
    await page.request
      .post(`${FRONT_URL}/api/ai/profiles/${pk}/deactivate`)
      .catch(() => undefined);
    await page.request
      .delete(`${FRONT_URL}/api/ai/profiles/${pk}`)
      .catch(() => undefined);
  }
  if (state.activeProfile) {
    await page.request
      .post(`${FRONT_URL}/api/ai/profiles/${state.activeProfile}/activate`)
      .catch(() => undefined);
  }
  if (Object.keys(state.switches).length) {
    await page.request
      .patch(AI_CONFIG_API, { data: state.switches })
      .catch(() => undefined);
  }
}

/** 在当前测试内监听创建类请求，afterEach 统一删除（本 run 资源登记）。 */
export type CreatedResource = { path: string; pk: string };

export function collectCreatedResources(
  page: Page,
  pathPatterns: RegExp[]
): CreatedResource[] {
  const created: CreatedResource[] = [];
  page.on("response", async response => {
    const request = response.request();
    if (request.method() !== "POST" || !response.ok()) return;
    const path = new URL(response.url()).pathname.replace(/\/+$/, "");
    if (!pathPatterns.some(pattern => pattern.test(path))) return;
    try {
      const body = (await response.json()) as {
        code?: number;
        data?: { pk?: string | number; id?: string | number };
      };
      const pk = body.data?.pk ?? body.data?.id;
      if (body.code === 1000 && pk !== undefined && pk !== null) {
        created.push({ path, pk: String(pk) });
      }
    } catch {
      // 非 JSON / 流式响应不纳入资源清理
    }
  });
  return created;
}

export async function deleteCreatedResources(
  page: Page,
  created: CreatedResource[]
) {
  for (const item of [...created].reverse()) {
    if (item.path.endsWith("/api/ai/profiles")) {
      await page.request
        .post(`${FRONT_URL}${item.path}/${item.pk}/deactivate`)
        .catch(() => undefined);
    }
    if (item.path.endsWith("/api/identity/personal-access-tokens")) {
      // 凭证走吊销（is_active=false）而非硬删：保留调用记录，且与 UI「吊销」同语义
      await page.request
        .patch(`${FRONT_URL}${item.path}/${item.pk}`, {
          data: { is_active: false }
        })
        .catch(() => undefined);
      continue;
    }
    // 上传/创建动作与资源集合路由不同（如 /api/file/file/upload → /api/file/file/<pk>）
    const basePath = item.path.endsWith("/upload")
      ? item.path.slice(0, -"/upload".length)
      : item.path;
    await page.request
      .delete(`${FRONT_URL}${basePath}/${item.pk}`)
      .catch(() => undefined);
  }
}

/** 系统配置行（按 key 查询）：种子 UUID 会随换库/重建变化，用例不写死主键 */
export type SystemConfigRow = { pk: string; value: unknown };

export async function findSystemConfig(
  page: Page,
  key: string
): Promise<SystemConfigRow | null> {
  const resp = await page.request.get(
    `${FRONT_URL}/api/system/config/system?key=${encodeURIComponent(key)}`
  );
  if (!resp.ok()) return null;
  const body = (await resp.json()) as {
    data?: { results?: Array<{ pk: string; key: string; value: unknown }> };
  };
  const row = (body.data?.results ?? []).find(item => item.key === key);
  return row ? { pk: String(row.pk), value: row.value } : null;
}

/** 按 key 写系统配置值（value 原样写入：数组/对象不做二次序列化） */
export async function setSystemConfigByKey(
  page: Page,
  key: string,
  value: unknown,
  token?: string
) {
  const row = await findSystemConfig(page, key);
  if (!row) throw new Error(`系统配置不存在：${key}`);
  const resp = await page.request.patch(
    `${FRONT_URL}/api/system/config/system/${row.pk}`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      data: { value }
    }
  );
  expect(resp.ok(), await resp.text()).toBeTruthy();
}

/** 设置页原值快照（路径 → 受管键当前值）：失败路径按原值写回 */
export type SettingsSnapshot = Record<string, Record<string, unknown>>;

export async function captureSettings(
  page: Page,
  paths: string[],
  keys: string[]
): Promise<SettingsSnapshot> {
  const snapshot: SettingsSnapshot = {};
  for (const path of paths) {
    const resp = await page.request.get(`${FRONT_URL}${path}`);
    if (!resp.ok()) continue;
    const body = (await resp.json()) as { data?: Record<string, unknown> };
    const data = body.data ?? {};
    snapshot[path] = Object.fromEntries(
      keys.filter(key => key in data).map(key => [key, data[key]])
    );
  }
  return snapshot;
}

export async function restoreSettings(page: Page, snapshot: SettingsSnapshot) {
  for (const [path, data] of Object.entries(snapshot)) {
    if (Object.keys(data).length === 0) continue;
    await page.request
      .patch(`${FRONT_URL}${path}`, { data })
      .catch(() => undefined);
  }
}

/**
 * 截图/基线用的固定时间点：视觉回归的确定性时间源。
 * 页面内的时钟组件（工作台点阵时钟、大屏顶栏时钟）与 token TTL 逻辑读取 Date；
 * `page.clock.setFixedTime(E2E_CLOCK_FROZEN_AT)` 只固定 Date，**计时器与
 * requestAnimationFrame 照常运行**，时钟区域每次渲染都是同一时刻的像素。
 *
 * 只在 `stabilizeForScreenshot` 内调用（全部交互完成之后）：**冻结的 Date 会让
 * Element Plus el-menu 的目录点击展开失效**（2026-11-06 A/B 实测：无 clock /
 * clock.install 均可展开，setFixedTime 下点击事件到达、Vue handler 在位但菜单
 * 状态不迁移），登录、菜单导航等一切交互必须在冻结前完成。
 *
 * 不要用 `clock.install()` + `pauseAt()`：那会连 rAF 一起暂停，页面内任何以
 * rAF 驱动的等待（含 stabilizeForScreenshot 的 DOM 静默窗）会永久挂起，
 * 视觉用例只能靠 120s 超时收场（实测 login 连续两次 2.0m 超时）。
 */
export const E2E_CLOCK_FROZEN_AT = "2026-01-01T08:00:00";

/**
 * 截图稳定化（视觉基线 / 设计对照截图共用）——全部确定性信号，无盲等：
 * 1) `emulateMedia({ reducedMotion: "reduce" })`——页面侧消费该偏好的组件全部走稳态：
 *    图表主题注入 animation:false（chartTheme，canvas 内部动画的总闸）、CountTo 直接
 *    终值、搜索区高度过渡跳过；配合注入的 CSS `animation/transition-duration: 0s`
 *    双保险，替代旧版「等 2.5s 让 ECharts 动画自己播完」的盲等；
 * 2) `clock.setFixedTime(E2E_CLOCK_FROZEN_AT)`——固定 Date（**须在全部交互之后**，
 *    冻结的 Date 会让 el-menu 目录点击展开失效，见 E2E_CLOCK_FROZEN_AT 注释）；
 * 3) 菜单装配稳定：Playwright 侧轮询计数连续两窗不变；
 * 4) MutationObserver 静默窗：600ms 无 DOM 变化视为渲染就绪，4s 兜底放行
 *    （在线推送通知等环境级 mutation 不阻塞截图）。冻结后 DOM 文本时钟（大屏
 *    顶栏）只会再变更一次文本（真实时间 → 冻结时刻），静默窗天然等到它落定；
 * 5) canvas 稳定窗：图表数据装载/动画与点阵时钟重绘都只发生在 canvas 上
 *    （无 DOM mutation，静默窗探不到），对全部 canvas 取像素指纹、连续两轮
 *    600ms 采样不变才放行（图表落定 + 时钟收敛为冻结时刻的联合信号）；
 * 6) 侧栏滚动位置归一：深层路由「激活项滚入可视区」的滚动落点随触发时序
 *    漂移，截图前把侧栏滚动容器归零（基线恒定以侧栏顶部为规范形态）。
 */
export async function stabilizeForScreenshot(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addStyleTag({
    content:
      "*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; " +
      "transition-duration: 0s !important; transition-delay: 0s !important; caret-color: transparent !important; }"
  });
  // 固定 Date：此刻起页面所有读 Date 的动态（点阵时钟、大屏时钟文本）都是
  // 同一时刻。注意 reducedMotion 注入在前——点阵时钟因偏好变化重启出的新
  // interval 是真实计时器，1.2s 下界等待（第 5 步）才对它有效
  await page.clock.setFixedTime(E2E_CLOCK_FROZEN_AT);
  await page.waitForLoadState("networkidle").catch(() => undefined);

  // 菜单是登录后按 routes 渐进装配的（分组逐段插入）：等项计数连续两窗不变，
  // 否则基线可能截到「只有部分菜单」的中间态（system-user 命中过）
  let prevCount = -1;
  let stableRounds = 0;
  for (let i = 0; i < 30 && stableRounds < 2; i++) {
    const count = await page
      .evaluate(
        () =>
          document.querySelectorAll(".sidebar-container .el-menu-item").length
      )
      .catch(() => -1);
    if (count >= 0 && count === prevCount) stableRounds += 1;
    else {
      stableRounds = 0;
      prevCount = count;
    }
    if (stableRounds < 2) await page.waitForTimeout(250);
  }

  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  // DOM 静默窗：performance.now + rAF 驱动（冻结 Date 不影响二者）
  await page
    .evaluate(
      () =>
        new Promise<void>(resolve => {
          let lastMutation = performance.now();
          const observer = new MutationObserver(() => {
            lastMutation = performance.now();
          });
          observer.observe(document.documentElement, {
            subtree: true,
            childList: true,
            attributes: true,
            characterData: true
          });
          const startedAt = performance.now();
          const tick = () => {
            const now = performance.now();
            if (now - lastMutation >= 600 || now - startedAt > 4000) {
              observer.disconnect();
              resolve();
            } else {
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
        })
    )
    .catch(() => undefined);

  // canvas 稳定窗：图表数据装载、动画推进与点阵时钟重绘都只发生在 canvas 上
  //（无 DOM mutation），上面的静默窗探不到（2026-11-06 实测大屏截图拿到
  // 「只有坐标轴」的空数据中间态）。对页面全部 canvas 取像素指纹
  //（toDataURL 滚动哈希），连续两轮（600ms 采样间隔）不变视为画布稳定：
  // - 图表动画/数据到达 → 指纹持续变化直到落定；
  // - 冻结后的点阵时钟每秒画同一时刻 → 指纹恒定；若仍显示真实时间，
  //   1s 重绘周期下连续两轮（1.2s）无变化不可能发生 → 不会误判提前放行。
  // 有界轮询（≤8 轮），超时放行（与静默窗 4s 兜底同口径：环境级慢查询不阻塞）。
  // 无 canvas 的页面（多数核心页）直接跳过，不引入额外等待。
  const canvasCount = await page
    .evaluate(() => document.querySelectorAll("canvas").length)
    .catch(() => 0);
  if (canvasCount > 0) {
    const canvasHash = () =>
      page.evaluate(() => {
        let h = 0;
        for (const c of document.querySelectorAll("canvas")) {
          try {
            const url = (c as HTMLCanvasElement).toDataURL();
            for (let i = 0; i < url.length; i += 97) {
              h = (h * 31 + url.charCodeAt(i)) | 0;
            }
            h = (h * 31 + url.length) | 0;
          } catch {
            // 跨源污染画布读不出指纹：计入变化，交给有界轮询
            h = (h * 31 + 1) | 0;
          }
        }
        return h;
      });
    let canvasStable = 0;
    let prevHash = await canvasHash().catch(() => 0);
    for (let i = 0; i < 8 && canvasStable < 2; i++) {
      await page.waitForTimeout(600);
      const cur = await canvasHash().catch(() => -1);
      if (cur === prevHash) {
        canvasStable += 1;
      } else {
        canvasStable = 0;
        prevHash = cur;
      }
    }
  }

  // 侧栏滚动位置归一：深层路由的「激活项滚入可视区」（useMenuScrollActive）
  // 滚动落点随触发时序漂移（实测 system-role 三轮比对中一轮双浏览器同时
  // 偏移 3%）。全部稳定窗结束后把侧栏滚动容器归零——基线恒定以「侧栏顶部」
  // 为规范形态；此刻导航与菜单变更都已结束，不会再触发新的自动滚动。
  // 侧栏本就放得下的页面（多数核心页）scrollTop 已是 0，此步为空操作
  await page
    .evaluate(() => {
      document
        .querySelectorAll(".sidebar-container .el-scrollbar__wrap")
        .forEach(wrap => {
          if ((wrap as HTMLElement).scrollTop > 0) {
            (wrap as HTMLElement).scrollTop = 0;
          }
        });
    })
    .catch(() => undefined);
}
