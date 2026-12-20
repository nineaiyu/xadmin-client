import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  clickUserAction,
  filterList,
  FRONT_URL,
  getAccessToken,
  login,
  openList,
  openMenuPath,
  openUserPanel,
  waitForLoadingMaskGone
} from "./helpers";

/**
 * 大版本权限改动扩展 E2E（增量 5/6 + 字段只读分级）：
 * - 角色新增/编辑弹层：数据权限多选（rules）保存、回显与 API 落库；
 * - 角色授权树：字段权限勾选 + 字段「只读」标记保存、回显、取消只读清除；
 * - 权限预览：用户预览「角色授权」分组与字段矩阵「只读」标签、角色预览「数据权限」区块、
 *   字段试算（scope=field）readonly_fields；
 * - 数据权限管理：绑定角色列（roles）显示角色标签；非超管（种子角色 test）可见统计列与绑定角色列；
 * - 回归：勾选单个权限点不得把祖先目录展开为整棵子树授权（曾放大为 403 项）。
 *
 * 用例全部通过唯一命名的临时夹具（角色/数据权限/用户）+ try/finally 清理保证双浏览器共享库幂等。
 */

test.use({ viewport: { width: 1440, height: 1080 } });

const ROLE_TREE = '[data-testid="permission-tree"]';
const TOTAL = '[data-testid="permission-total"]';
const TEMP_PASSWORD = "E2E-RoleExt-2026!";

type JsonObject = Record<string, unknown>;

type JsonResult = {
  status: number;
  ok: boolean;
  body: {
    code?: number;
    data?: JsonObject & { pk?: unknown; results?: unknown; models?: unknown };
    [key: string]: unknown;
  };
};

function asObject(value: unknown): JsonObject {
  return value && typeof value === "object" ? (value as JsonObject) : {};
}

function asObjects(value: unknown): JsonObject[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is JsonObject => Boolean(item) && typeof item === "object"
      )
    : [];
}

async function apiRequest(
  page: Page,
  method: "get" | "post" | "patch" | "delete",
  path: string,
  token: string,
  data?: unknown
): Promise<JsonResult> {
  const response = await page.request[method](`${FRONT_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    ...(data !== undefined ? { data } : {})
  });
  const body = (await response.json().catch(() => ({}))) as JsonResult["body"];
  return { status: response.status(), ok: response.ok(), body };
}

async function deleteQuietly(page: Page, token: string, path: string) {
  await page.request
    .delete(`${FRONT_URL}${path}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    .catch(() => undefined);
}

function suffixToken(): string {
  return `${Date.now()}${Math.floor(Math.random() * 1000)}`;
}

async function createDataPermission(
  page: Page,
  token: string,
  name: string
): Promise<string> {
  const resp = await apiRequest(page, "post", "/api/system/permission", token, {
    name,
    mode_type: 0,
    rules: [
      {
        table: "identity.userinfo",
        field: "id",
        type: "value.all",
        match: "all",
        value: "",
        exclude: false
      }
    ],
    is_active: true,
    menu: []
  });
  expect(resp.ok, JSON.stringify(resp.body)).toBeTruthy();
  expect(resp.body?.code, JSON.stringify(resp.body)).toBe(1000);
  const pk = resp.body?.data?.pk;
  expect(pk).toBeTruthy();
  return String(pk);
}

async function createRole(
  page: Page,
  token: string,
  data: {
    name: string;
    code: string;
    menu?: string[];
    rules?: string[];
    fields?: Record<string, unknown>;
    readonly_fields?: Record<string, unknown>;
  }
): Promise<string> {
  const resp = await apiRequest(page, "post", "/api/identity/role", token, {
    is_active: true,
    menu: [],
    fields: {},
    ...data
  });
  expect(resp.ok, JSON.stringify(resp.body)).toBeTruthy();
  expect(resp.body?.code, JSON.stringify(resp.body)).toBe(1000);
  const pk = resp.body?.data?.pk;
  expect(pk).toBeTruthy();
  return String(pk);
}

async function createUser(
  page: Page,
  token: string,
  username: string,
  roles: string[]
): Promise<string> {
  const resp = await apiRequest(page, "post", "/api/identity/user", token, {
    username,
    nickname: username,
    password: TEMP_PASSWORD,
    roles
  });
  expect(resp.ok, JSON.stringify(resp.body)).toBeTruthy();
  expect(resp.body?.code, JSON.stringify(resp.body)).toBe(1000);
  const pk = resp.body?.data?.pk;
  expect(pk).toBeTruthy();
  return String(pk);
}

async function fetchRoleDetail(page: Page, token: string, rolePk: string) {
  const resp = await apiRequest(
    page,
    "get",
    `/api/identity/role/${rolePk}`,
    token
  );
  expect(resp.ok, JSON.stringify(resp.body)).toBeTruthy();
  return asObject(resp.body.data);
}

async function fetchListUserMenuAndUsernameField(
  page: Page,
  token: string
): Promise<{ menuPk: string; fieldPk: string }> {
  const menus = await apiRequest(
    page,
    "get",
    "/api/system/menu?size=1000",
    token
  );
  expect(menus.ok, JSON.stringify(menus.body)).toBeTruthy();
  const menuRows = asObjects(menus.body?.data?.results);
  const listMenu = menuRows.find(item => item.name === "list:SystemUser");
  if (!listMenu) throw new Error("种子菜单缺少 list:SystemUser");

  const fields = await apiRequest(
    page,
    "get",
    "/api/system/field?field_type=0&size=1000",
    token
  );
  expect(fields.ok, JSON.stringify(fields.body)).toBeTruthy();
  const fieldRows = asObjects(fields.body?.data?.results);
  const parentPk = (row: JsonObject): string | undefined => {
    const parent = row.parent;
    if (parent && typeof parent === "object") {
      const parentValue = asObject(parent).pk;
      return parentValue === undefined ? undefined : String(parentValue);
    }
    return typeof parent === "string" ? parent : undefined;
  };
  const root = fieldRows.find(
    row => row.name === "identity.userinfo" && !parentPk(row)
  );
  if (!root) throw new Error("种子 ROLE 字段树缺少 identity.userinfo 根");
  const username = fieldRows.find(
    row => row.name === "username" && parentPk(row) === root.pk
  );
  if (!username)
    throw new Error("种子 ROLE 字段树缺少 identity.userinfo.username");
  return { menuPk: String(listMenu.pk), fieldPk: String(username.pk) };
}

async function openRolePage(page: Page, roleName?: string) {
  await openMenuPath(
    page,
    ["系统管理", "组织与权限", "权限管理"],
    "/system/role/index"
  );
  await expect(page.getByRole("button", { name: "新增" }).first()).toBeVisible({
    timeout: 15_000
  });
  if (roleName) await filterList(page, "角色名称", roleName);
}

async function openRoleEditDialog(
  page: Page,
  roleName: string
): Promise<Locator> {
  const row = page
    .locator(".el-table__row")
    .filter({ hasText: roleName })
    .first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.getByRole("button", { name: "编辑", exact: true }).first().click();
  const dialog = page
    .locator(".el-dialog")
    .filter({ has: page.locator(ROLE_TREE) })
    .first();
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await expect(dialog.locator(ROLE_TREE)).toBeVisible({ timeout: 15_000 });
  return dialog;
}

/** 表单里「数据权限」列（按 label 开头精确匹配，避免命中含该文案的授权树表单项） */
function rulesFormItem(dialog: Locator): Locator {
  return dialog
    .locator(".el-form-item")
    .filter({ hasText: /^数据权限[:：]/ })
    .first();
}

async function pickRulesOption(page: Page, dialog: Locator, name: string) {
  const item = rulesFormItem(dialog);
  await item.locator(".el-select").click();
  const option = page
    .locator(".el-select-dropdown__item:visible")
    .filter({ hasText: name })
    .first();
  await expect(option).toBeVisible({ timeout: 10_000 });
  await option.click();
  await page.keyboard.press("Escape");
  await expect(item).toContainText(name);
}

function nodeContent(dialog: Locator, title: string): Locator {
  return dialog
    .locator(ROLE_TREE)
    .locator(".el-tree-node__content")
    .filter({ hasText: title })
    .first();
}

async function expandTreeAll(dialog: Locator) {
  const expandBtn = dialog.getByRole("button", { name: "展开全部" });
  if (await expandBtn.isVisible().catch(() => false)) {
    await expandBtn.click();
  }
}

/** 定位 list:SystemUser 下的 identity.userinfo.username 字段叶子节点 */
async function locateUsernameField(dialog: Locator) {
  const permissionContent = nodeContent(dialog, "U-获取用户的列表");
  await expect(permissionContent).toBeVisible({ timeout: 10_000 });
  const permissionNode = permissionContent.locator("xpath=..");
  const childContents = permissionNode.locator(
    ".el-tree-node__children .el-tree-node__content"
  );
  const fieldContent = childContents.filter({ hasText: "username" }).first();
  if (!(await fieldContent.isVisible().catch(() => false))) {
    const fieldGroup = childContents.filter({ hasText: "用户信息" }).first();
    await expect(fieldGroup).toBeVisible({ timeout: 10_000 });
    await fieldGroup.click();
  }
  await expect(fieldContent).toBeVisible({ timeout: 10_000 });
  return { permissionContent, fieldContent };
}

/** 行操作按钮：直接按钮或折叠进「更多」下拉 */
async function clickRowButton(page: Page, row: Locator, buttonText: string) {
  const opCell = row.locator("td").last();
  const direct = opCell.getByRole("button", { name: buttonText });
  if (await direct.count()) {
    await direct.first().click();
    return;
  }
  await opCell.locator(".el-dropdown").first().click();
  const item = page
    .locator(".el-dropdown-menu__item")
    .filter({ hasText: buttonText })
    .locator("visible=true")
    .first();
  await expect(item).toBeVisible({ timeout: 10_000 });
  await item.click();
}

test.describe("角色数据权限与字段只读", () => {
  test("角色新增/编辑弹层：数据权限多选保存、回显与列表绑定角色", async ({
    page
  }) => {
    await login(page);
    const token = await getAccessToken(page);
    const suffix = suffixToken();
    // 复用种子数据权限保持双浏览器共享库幂等（新建/改名后角色表单 choices 的元数据
    // 缓存失效由后端单测与列表断言覆盖）；绑定种子规则同样可验证落库、回显与绑定角色列
    const dpName = "E2E-仅本人用户数据";
    const roleName = `E2E-扩展规则角色-${suffix}`;
    const roleCode = `e2e_ext_rules_${suffix}`;
    const dpResp = await apiRequest(
      page,
      "get",
      `/api/system/permission?name=${encodeURIComponent(dpName)}`,
      token
    );
    expect(dpResp.ok, JSON.stringify(dpResp.body)).toBeTruthy();
    const seedDp = asObjects(dpResp.body?.data?.results).find(
      item => item.name === dpName
    );
    expect(seedDp, "E2E 种子缺少数据权限 E2E-仅本人用户数据").toBeTruthy();
    const dpPk = String(seedDp!.pk);
    let rolePk = "";

    try {
      await openRolePage(page);
      await page.getByRole("button", { name: "新增" }).first().click();
      const dialog = page
        .locator(".el-dialog")
        .filter({ has: page.locator(ROLE_TREE) })
        .first();
      await expect(dialog).toBeVisible({ timeout: 15_000 });
      await expect(dialog.locator(ROLE_TREE)).toBeVisible({ timeout: 15_000 });

      await dialog
        .locator(".el-form-item")
        .filter({ hasText: /^角色名称[:：]/ })
        .locator("input")
        .first()
        .fill(roleName);
      await dialog
        .locator(".el-form-item")
        .filter({ hasText: /^角色标识[:：]/ })
        .locator("input")
        .first()
        .fill(roleCode);

      // 数据权限多选：选中临时规则后保存
      await pickRulesOption(page, dialog, dpName);
      await dialog.getByRole("button", { name: "保存", exact: true }).click();
      await expect(dialog).toBeHidden({ timeout: 20_000 });

      // 搜索定位临时角色（避免列表分页/排序导致目标行不在第一页）
      await openRolePage(page, roleName);
      const row = page
        .locator(".el-table__row")
        .filter({ hasText: roleName })
        .first();
      await expect(row).toBeVisible({ timeout: 15_000 });

      const listResp = await apiRequest(
        page,
        "get",
        `/api/identity/role?name=${encodeURIComponent(roleName)}`,
        token
      );
      expect(listResp.ok, JSON.stringify(listResp.body)).toBeTruthy();
      const savedRole = asObjects(listResp.body?.data?.results).find(
        item => item.name === roleName
      );
      expect(savedRole, "新建角色未出现在列表接口结果").toBeTruthy();
      rolePk = String(savedRole!.pk);

      // API 断言：role.rules 以对象数组回显且包含所选数据权限主键
      const detail = await fetchRoleDetail(page, token, rolePk);
      const rulePks = asObjects(detail.rules).map(item => String(item.pk));
      expect(rulePks).toContain(dpPk);

      // 重新打开编辑弹层：数据权限多选回显已选规则
      const reopened = await openRoleEditDialog(page, roleName);
      await expect(rulesFormItem(reopened)).toContainText(dpName);
      await reopened.locator(".el-dialog__headerbtn").first().click();
      await expect(reopened).toBeHidden({ timeout: 15_000 });

      // 数据权限列表：绑定角色列展示角色标签
      await openList(page, "/system/permission/index", {
        placeholder: "请输入权限名称",
        value: dpName
      });
      const headerTexts: string[] = [];
      for (const expected of [
        "规则数",
        "生效接口",
        "分配用户",
        "分配部门",
        "绑定角色"
      ]) {
        const header = page
          .getByRole("columnheader", { name: expected })
          .first();
        await expect(header).toBeVisible({ timeout: 15_000 });
        headerTexts.push(expected);
      }
      expect(headerTexts).toHaveLength(5);
      const dpRow = page
        .locator(".el-table__row")
        .filter({ hasText: dpName })
        .first();
      await expect(dpRow).toBeVisible({ timeout: 15_000 });
      await expect(
        dpRow.locator("td").filter({ hasText: roleName }).first()
      ).toBeVisible();
    } finally {
      if (rolePk)
        await deleteQuietly(page, token, `/api/identity/role/${rolePk}`);
    }
  });

  test("字段只读：勾选字段并标记只读保存回显，取消只读后清除", async ({
    page
  }) => {
    test.slow();
    await login(page);
    const token = await getAccessToken(page);
    const suffix = suffixToken();
    const roleName = `E2E-扩展只读角色-${suffix}`;
    const rolePk = await createRole(page, token, {
      name: roleName,
      code: `e2e_ext_ro_${suffix}`
    });

    try {
      await openRolePage(page, roleName);
      const dialog = await openRoleEditDialog(page, roleName);

      // 清空后勾选单个权限点及其字段，并勾选字段只读
      await dialog.getByRole("button", { name: "清空" }).click();
      await expect(dialog.locator(TOTAL)).toContainText("已选 0 /");
      await expandTreeAll(dialog);
      const { permissionContent, fieldContent } =
        await locateUsernameField(dialog);
      await permissionContent.locator(".el-checkbox").first().click();
      await expect(
        permissionContent.locator(".el-checkbox").first()
      ).toHaveClass(/is-checked/);
      await fieldContent.locator(".el-checkbox").first().click();
      await expect(fieldContent.locator(".el-checkbox").first()).toHaveClass(
        /is-checked/
      );
      const readonlyCheckbox = fieldContent
        .getByTestId("permission-field-readonly")
        .first();
      await expect(readonlyCheckbox).toBeVisible();
      await readonlyCheckbox.click();
      await expect(readonlyCheckbox).toHaveClass(/is-checked/);

      await dialog.getByRole("button", { name: "保存", exact: true }).click();
      await expect(dialog).toBeHidden({ timeout: 20_000 });

      const detail = await fetchRoleDetail(page, token, rolePk);
      const menuNames = asObjects(detail.menu).map(item => String(item.name));
      // 回归：只勾选单个权限点不得把祖先目录展开成整棵子树（曾放大为 403 项）
      expect(menuNames).toEqual(
        expect.arrayContaining([
          "system",
          "SystemOrg",
          "SystemUser",
          "list:SystemUser"
        ])
      );
      expect(menuNames).not.toContain("SystemMenu");
      expect(menuNames).not.toContain("list:SystemRole");
      expect(menuNames.length).toBe(4);

      const fieldPks = flatGrants(detail.field);
      const readonlyPks = flatGrants(detail.field_readonly);
      expect(fieldPks).toHaveLength(1);
      expect(readonlyPks).toEqual(fieldPks);

      // 重新打开：勾选与只读标记回显
      const reopened = await openRoleEditDialog(page, roleName);
      await expect(reopened.locator(TOTAL)).toContainText(/已选\s*4\s*\//);
      await expandTreeAll(reopened);
      const restored = await locateUsernameField(reopened);
      await expect(
        restored.permissionContent.locator(".el-checkbox").first()
      ).toHaveClass(/is-checked/);
      await expect(
        restored.fieldContent.locator(".el-checkbox").first()
      ).toHaveClass(/is-checked/);
      const restoredReadonly = restored.fieldContent
        .getByTestId("permission-field-readonly")
        .first();
      await expect(restoredReadonly).toHaveClass(/is-checked/);

      // 取消只读 → 保存：只读清除、可见字段仍保留
      await restoredReadonly.click();
      await expect(restoredReadonly).not.toHaveClass(/is-checked/);
      await reopened.getByRole("button", { name: "保存", exact: true }).click();
      await expect(reopened).toBeHidden({ timeout: 20_000 });

      const cleared = await fetchRoleDetail(page, token, rolePk);
      expect(flatGrants(cleared.field)).toEqual(fieldPks);
      expect(flatGrants(cleared.field_readonly)).toEqual([]);
    } finally {
      await deleteQuietly(page, token, `/api/identity/role/${rolePk}`);
    }
  });
});

function flatGrants(grants: unknown): string[] {
  if (!grants || typeof grants !== "object") return [];
  return Object.values(grants as Record<string, string[]>).flatMap(value =>
    Array.isArray(value) ? value.map(String) : []
  );
}

test.describe("权限预览新维度与字段试算", () => {
  test("用户预览角色授权/只读标签、角色预览数据权限区块与字段试算 readonly_fields", async ({
    page
  }) => {
    test.slow();
    await login(page);
    const token = await getAccessToken(page);
    const suffix = suffixToken();
    const dpName = `E2E-扩展预览规则-${suffix}`;
    const roleName = `E2E-扩展预览角色-${suffix}`;
    const username = `e2e_ext_preview_${suffix}`;
    const dpPk = await createDataPermission(page, token, dpName);
    let rolePk = "";
    let userPk = "";

    try {
      const { menuPk, fieldPk } = await fetchListUserMenuAndUsernameField(
        page,
        token
      );
      rolePk = await createRole(page, token, {
        name: roleName,
        code: `e2e_ext_preview_${suffix}`,
        menu: [menuPk],
        rules: [dpPk],
        fields: { [menuPk]: [fieldPk] },
        readonly_fields: { [menuPk]: [fieldPk] }
      });
      userPk = await createUser(page, token, username, [rolePk]);

      // ---- API 断言：用户预览 role_grants / 字段矩阵 readonly_fields ----
      const userPreview = await apiRequest(
        page,
        "get",
        `/api/identity/user/${userPk}/preview`,
        token
      );
      expect(userPreview.ok, JSON.stringify(userPreview.body)).toBeTruthy();
      const previewData = asObject(userPreview.body.data);
      const dataPermissions = asObject(previewData.data_permissions);
      const roleGrants = asObjects(dataPermissions.role_grants);
      const matchedRoleGrant = roleGrants.find(
        grant => String(asObject(grant.role).pk) === rolePk
      );
      expect(matchedRoleGrant, "用户预览缺少角色授权分组").toBeTruthy();
      if (!matchedRoleGrant) throw new Error("用户预览缺少角色授权分组");
      expect(
        asObjects(matchedRoleGrant.permissions).map(item => item.name)
      ).toContain(dpName);
      const matrixEntry = asObjects(previewData.field_permissions).find(
        row =>
          String(asObject(row.menu).pk) === menuPk &&
          row.model === "identity.userinfo"
      );
      expect(matrixEntry, "用户预览字段矩阵缺少目标菜单字段").toBeTruthy();
      if (!matrixEntry) throw new Error("用户预览字段矩阵缺少目标菜单字段");
      expect(matrixEntry.fields).toContain("username");
      expect(matrixEntry.readonly_fields).toContain("username");

      // ---- API 断言：字段试算 scope=field 返回只读字段 ----
      const fieldTrial = await apiRequest(
        page,
        "post",
        `/api/identity/user/${userPk}/preview/trial`,
        token,
        { scope: "field", menu: menuPk }
      );
      expect(fieldTrial.ok, JSON.stringify(fieldTrial.body)).toBeTruthy();
      const trialData = asObject(fieldTrial.body?.data);
      const trialModels = asObjects(trialData.models);
      const trialUserInfo = trialModels.find(
        item => item.model === "identity.userinfo"
      );
      expect(trialUserInfo, "字段试算缺少 identity.userinfo").toBeTruthy();
      if (!trialUserInfo) throw new Error("字段试算缺少 identity.userinfo");
      expect(trialUserInfo.fields).toContain("username");
      expect(trialUserInfo.readonly_fields).toContain("username");

      // ---- API 断言：角色预览 data_permissions 与字段只读 ----
      const rolePreview = await apiRequest(
        page,
        "get",
        `/api/identity/role/${rolePk}/preview`,
        token
      );
      expect(rolePreview.ok, JSON.stringify(rolePreview.body)).toBeTruthy();
      const rolePreviewData = asObject(rolePreview.body.data);
      expect(
        asObjects(rolePreviewData.data_permissions).map(item => item.name)
      ).toContain(dpName);
      const roleFieldEntry = asObjects(rolePreviewData.field_permissions).find(
        item => String(asObject(item.menu).pk) === menuPk
      );
      expect(roleFieldEntry, "角色预览缺少字段权限").toBeTruthy();
      if (!roleFieldEntry) throw new Error("角色预览缺少字段权限");
      const roleModel = asObjects(roleFieldEntry.models).find(
        item => item.model === "identity.userinfo"
      );
      expect(roleModel, "角色预览缺少字段权限模型").toBeTruthy();
      if (!roleModel) throw new Error("角色预览缺少字段权限模型");
      expect(roleModel.readonly_fields).toContain("username");

      // ---- UI：用户权限预览抽屉 ----
      await openList(page, "/system/user/index", {
        placeholder: "请输入用户名",
        value: username
      });
      const userRow = page
        .locator(".el-table__row")
        .filter({ hasText: username })
        .first();
      await expect(userRow).toBeVisible({ timeout: 15_000 });
      await waitForLoadingMaskGone(page);
      await clickUserAction(await openUserPanel(page, userRow), "preview");
      const userDrawer = page
        .locator(".el-drawer")
        .filter({ hasText: "用户权限预览" });
      await expect(userDrawer).toBeVisible({ timeout: 15_000 });

      // 角色授权分组（默认折叠，点击分组头展开）与规则解码
      const roleGrantsTitle = userDrawer.getByText("角色授权（1）", {
        exact: true
      });
      await expect(roleGrantsTitle).toBeVisible({ timeout: 15_000 });
      await roleGrantsTitle.click();
      await expect(userDrawer).toContainText(roleName);
      await expect(userDrawer).toContainText(dpName);
      await expect(userDrawer).toContainText("不限（全部）");

      // 字段矩阵：用户名 + 只读标签
      const fieldTable = userDrawer
        .locator(".el-table")
        .filter({ hasText: "identity.userinfo" })
        .first();
      await expect(fieldTable).toBeVisible({ timeout: 15_000 });
      await expect(fieldTable).toContainText("用户名");
      await expect(
        fieldTable.getByText("只读", { exact: true }).first()
      ).toBeVisible();

      // ---- UI：角色授权预览「数据权限」区块 ----
      await openList(page, "/system/role/index", {
        placeholder: "角色名称",
        value: roleName
      });
      const roleRow = page
        .locator(".el-table__row")
        .filter({ hasText: roleName })
        .first();
      await expect(roleRow).toBeVisible({ timeout: 15_000 });
      await waitForLoadingMaskGone(page);
      await clickRowButton(page, roleRow, "授权预览");
      const roleDrawer = page
        .locator(".el-drawer")
        .filter({ hasText: "角色授权预览" });
      await expect(roleDrawer).toBeVisible({ timeout: 15_000 });
      const dataTitle = roleDrawer.getByText("数据权限（1）", { exact: true });
      await expect(dataTitle).toBeVisible({ timeout: 15_000 });
      await dataTitle.click();
      await expect(roleDrawer).toContainText(dpName);
      await expect(roleDrawer).toContainText("不限（全部）");
    } finally {
      if (userPk)
        await deleteQuietly(page, token, `/api/identity/user/${userPk}`);
      if (rolePk)
        await deleteQuietly(page, token, `/api/identity/role/${rolePk}`);
      await deleteQuietly(page, token, `/api/system/permission/${dpPk}`);
    }
  });
});

test.describe("数据权限列表非超管视图", () => {
  test("种子角色 test 非超管可见统计列与绑定角色列", async ({ page }) => {
    await login(page);
    const adminToken = await getAccessToken(page);
    const suffix = suffixToken();
    const username = `e2e_ext_viewer_${suffix}`;
    const roleName = `E2E-扩展列表角色-${suffix}`;

    // 种子角色 test：有 DataPermission 菜单权限与字段白名单（含 roles/统计列）
    const testRoleResp = await apiRequest(
      page,
      "get",
      "/api/identity/role?code=test",
      adminToken
    );
    expect(testRoleResp.ok, JSON.stringify(testRoleResp.body)).toBeTruthy();
    const seedTestRole = asObjects(testRoleResp.body?.data?.results).find(
      item => item.code === "test"
    );
    expect(seedTestRole, "E2E 种子缺少角色 test").toBeTruthy();

    // 数据权限过滤默认拒绝：绑定种子数据权限「仅查询数据」（含 system.datapermission 规则）
    const dpResp = await apiRequest(
      page,
      "get",
      `/api/system/permission?name=${encodeURIComponent("仅查询数据")}`,
      adminToken
    );
    expect(dpResp.ok, JSON.stringify(dpResp.body)).toBeTruthy();
    const onlyQueryDp = asObjects(dpResp.body?.data?.results).find(
      item => item.name === "仅查询数据"
    );
    expect(onlyQueryDp, "E2E 种子缺少数据权限「仅查询数据」").toBeTruthy();

    let rolePk = "";
    let userPk = "";
    try {
      rolePk = await createRole(page, adminToken, {
        name: roleName,
        code: `e2e_ext_list_${suffix}`,
        rules: [String(onlyQueryDp!.pk)]
      });
      userPk = await createUser(page, adminToken, username, [
        String(seedTestRole!.pk),
        rolePk
      ]);

      // 切换为非超管会话
      await login(page, { username, password: TEMP_PASSWORD });
      const userToken = await getAccessToken(page);

      await openList(page, "/system/permission/index", {
        placeholder: "请输入权限名称",
        value: "仅查询数据"
      });
      for (const expected of [
        "规则数",
        "生效接口",
        "分配用户",
        "分配部门",
        "绑定角色"
      ]) {
        await expect(
          page.getByRole("columnheader", { name: expected }).first()
        ).toBeVisible({ timeout: 15_000 });
      }
      const row = page
        .locator(".el-table__row")
        .filter({ hasText: "仅查询数据" })
        .first();
      await expect(row).toBeVisible({ timeout: 15_000 });
      await expect(
        row.locator("td").filter({ hasText: roleName }).first()
      ).toBeVisible();
      await expect(
        row.locator("td").filter({ hasText: "5 个接口" }).first()
      ).toBeVisible();

      // API 断言：非超管响应确实带出 roles 与统计列
      const listResp = await apiRequest(
        page,
        "get",
        `/api/system/permission?name=${encodeURIComponent("仅查询数据")}`,
        userToken
      );
      expect(listResp.ok, JSON.stringify(listResp.body)).toBeTruthy();
      expect(listResp.body?.code).toBe(1000);
      const rows = asObjects(listResp.body?.data?.results);
      const found = rows.find(item => item.name === "仅查询数据");
      expect(found, "非超管数据权限列表未返回目标行").toBeTruthy();
      if (!found) throw new Error("非超管数据权限列表未返回目标行");
      expect(found.rule_count).toBe(4);
      expect(found.menu_count).toBe(5);
      expect(typeof found.user_count).toBe("number");
      expect(typeof found.dept_count).toBe("number");
      expect(
        asObjects(found.roles).some(
          item => String(item.pk) === rolePk && item.name === roleName
        ),
        "绑定角色列未包含临时角色"
      ).toBe(true);
    } finally {
      if (userPk)
        await deleteQuietly(page, adminToken, `/api/identity/user/${userPk}`);
      if (rolePk)
        await deleteQuietly(page, adminToken, `/api/identity/role/${rolePk}`);
    }
  });
});
