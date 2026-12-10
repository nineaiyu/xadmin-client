import { expect, test, type Page } from "@playwright/test";

import {
  APPROVER,
  BACKEND_URL,
  FRONT_URL,
  getAccessToken,
  login,
  openMenuPath
} from "./helpers";
import {
  cleanupApprovalIsolation,
  startApprovalIsolation
} from "./approval-isolation";

test.afterEach(async ({ page }) => cleanupApprovalIsolation(page));

/**
 * 审批流增强 E2E：
 * 1）统一审批中心切「流程审批」→ 发起申请：扩展控件（单选/多选/开关/明细）
 *    + 发起人自选审批人节点；
 * 2）审批人依次处理两个并行分支（汇聚进度 1/2）+ 终审 → 我的申请已通过；
 * 3）流程定义抽屉能回显并行网关/汇聚节点配置。
 *
 * 流程定义经 API 预置（超管 token），业务动作全部走真实 UI。
 */

const FLOW_DEF_URL = "/approval/flow/index";
const FLOW_LIST_URL = "/approval/instance/index";

async function createParallelFlow(page: Page, token: string, code: string) {
  const resp = await page.request.post(
    `${BACKEND_URL}/api/approval/approval-flows`,
    {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        name: `E2E并行-${code}`,
        code,
        form_schema: [
          {
            key: "kind",
            label: "类型",
            type: "radio",
            required: true,
            options: ["a", "b"]
          },
          {
            key: "tags",
            label: "标签",
            type: "checkbox",
            options: ["x", "y"]
          },
          { key: "urgent", label: "加急", type: "switch" },
          {
            key: "items",
            label: "明细",
            type: "table",
            columns: [
              { key: "name", label: "名称", type: "text" },
              { key: "qty", label: "数量", type: "number" }
            ]
          }
        ],
        nodes: [
          {
            name: "并行网关",
            order: 1,
            node_type: "fork",
            routes: [{ target: 2 }, { target: 3 }]
          },
          {
            name: "分支A",
            order: 2,
            approve_type: "OR",
            assignee_type: "user",
            assignee_value: APPROVER.username
          },
          {
            name: "分支B",
            order: 3,
            approve_type: "OR",
            assignee_type: "select"
          },
          { name: "汇聚", order: 4, node_type: "join" },
          {
            name: "终审",
            order: 5,
            approve_type: "OR",
            assignee_type: "user",
            assignee_value: APPROVER.username
          }
        ]
      }
    }
  );
  expect(resp.ok(), await resp.text()).toBeTruthy();
  const payload = await resp.json();
  expect(payload.code).toBe(1000);
  return payload.data.pk as string;
}

async function waitInstanceByTitle(page: Page, token: string, title: string) {
  let found: { pk: string } | undefined;
  await expect
    .poll(
      async () => {
        const resp = await page.request.get(
          `${BACKEND_URL}/api/approval/approval-instances`,
          {
            headers: { Authorization: `Bearer ${token}` },
            params: { title, page: 1, size: 20 }
          }
        );
        const payload = await resp.json();
        found = (payload?.data?.results ?? []).find(
          (item: { title?: string }) => item.title === title
        );
        return found?.pk ?? null;
      },
      { timeout: 20_000, intervals: [500, 1000] }
    )
    .not.toBeNull();
  return found as { pk: string };
}

type InstanceDetail = {
  branch_progress?: { total: number; done: number } | null;
  status?: { value?: string } | string;
  current_node_name?: string;
};

async function fetchInstanceDetail(page: Page, token: string, pk: string) {
  const resp = await page.request.get(
    `${BACKEND_URL}/api/approval/approval-instances/${pk}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const payload = await resp.json();
  return payload.data as InstanceDetail;
}

/** 轮询详情直到谓词成立（列表不做实时推送，审批推进以详情为准） */
async function waitDetail(
  page: Page,
  token: string,
  pk: string,
  predicate: (detail: InstanceDetail) => boolean,
  message: string
) {
  let detail: InstanceDetail | undefined;
  await expect
    .poll(
      async () => {
        detail = await fetchInstanceDetail(page, token, pk);
        return predicate(detail);
      },
      { timeout: 20_000, intervals: [500, 1000], message }
    )
    .toBe(true);
  return detail as InstanceDetail;
}

test("并行网关 + 扩展表单 + 自选审批人 + 分支进度", async ({ page }) => {
  test.setTimeout(240_000);
  await login(page);
  await startApprovalIsolation(page);
  const token = await getAccessToken(page);
  const stamp = Date.now();
  const code = `e2e_parallel_${stamp}`;
  const flowName = `E2E并行-${code}`;
  const title = `E2E并行申请-${stamp}`;
  await createParallelFlow(page, token, code);

  // ---- 统一审批中心：切流程审批 → 发起申请（扩展控件 + 自选审批人） ----
  await openMenuPath(page, ["审批管理"], "/approval/index");
  await page
    .locator(".el-radio-button", { hasText: "流程审批" })
    .first()
    .click();
  await expect(page.getByRole("tab", { name: /待我审批/ }).first()).toBeVisible(
    { timeout: 20_000 }
  );
  await page.getByRole("button", { name: "发起申请" }).first().click();
  const dialog = page.locator(".el-dialog:visible").first();
  await expect(dialog).toBeVisible({ timeout: 15_000 });

  await dialog.locator(".el-select").first().click();
  await page
    .locator(".el-select__popper:visible .el-select-dropdown__item")
    .filter({ hasText: flowName })
    .first()
    .click();
  await dialog.getByPlaceholder("请输入申请标题").fill(title);

  const formItem = (label: string) =>
    dialog.locator(".el-form-item").filter({ hasText: label }).last();
  await formItem("类型").locator(".el-radio", { hasText: "a" }).click();
  await formItem("标签").locator(".el-checkbox", { hasText: "x" }).click();
  await formItem("加急").locator(".el-switch").click();
  await formItem("明细").getByRole("button", { name: "添加一行" }).click();
  await formItem("明细").locator(".el-table__row input").first().fill("物料A");

  // 自选审批人节点：勾选 E2E 审批人（候选目录首屏即含该用户，必要时远程搜索）
  const selectItem = formItem("自选审批人");
  await selectItem.locator(".el-select__wrapper").click();
  const userOption = page
    .locator(".el-select__popper:visible .el-select-dropdown__item")
    .filter({ hasText: APPROVER.username })
    .first();
  if (!(await userOption.isVisible().catch(() => false))) {
    await selectItem.locator("input").fill(APPROVER.username);
  }
  await userOption.click({ timeout: 15_000 });
  await page.keyboard.press("Escape");

  await dialog.getByRole("button", { name: "提交申请" }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });

  const instance = await waitInstanceByTitle(page, token, title);

  // ---- 审批人：并行分支 A → 分支 B（汇聚进度 1/2）→ 终审 ----
  const browser = page.context().browser();
  const approverContext = await browser!.newContext({
    baseURL: FRONT_URL,
    locale: "zh-CN"
  });
  const approverPage = await approverContext.newPage();
  await login(approverPage, APPROVER);
  await openMenuPath(approverPage, ["审批"], FLOW_LIST_URL);
  const confirmApprove = async () => {
    const approveDialog = approverPage
      .locator(".el-dialog:visible")
      .filter({ hasText: title })
      .first();
    await expect(approveDialog).toBeVisible({ timeout: 10_000 });
    await approveDialog
      .getByRole("button", { name: /保存|确定/ })
      .first()
      .click();
  };

  const pendingRow = approverPage
    .locator(".el-table__row", { hasText: title })
    .first();
  await expect(pendingRow).toBeVisible({ timeout: 20_000 });
  await pendingRow.getByRole("button", { name: "通过" }).first().click();
  await confirmApprove();
  // 首分支通过：汇聚等待另一分支（当前节点为汇聚，分支进度 1/2）
  let detail = await waitDetail(
    page,
    token,
    instance.pk,
    item => item.branch_progress?.done === 1,
    "首分支完成"
  );
  expect(detail.branch_progress).toEqual({ total: 2, done: 1 });
  expect(detail.current_node_name).toBe("汇聚");

  // 审批人列表不做实时推送：重载后处理第二个分支
  await approverPage.reload();
  const pendingRow2 = approverPage
    .locator(".el-table__row", { hasText: title })
    .first();
  await expect(pendingRow2).toBeVisible({ timeout: 20_000 });
  await pendingRow2.getByRole("button", { name: "通过" }).first().click();
  await confirmApprove();
  // 汇聚完成 → 进入终审；重载列表后断言当前节点
  await waitDetail(
    page,
    token,
    instance.pk,
    item => item.current_node_name === "终审",
    "进入终审"
  );
  await approverPage.reload();
  const pendingRow3 = approverPage
    .locator(".el-table__row", { hasText: title })
    .first();
  await expect(pendingRow3).toBeVisible({ timeout: 20_000 });
  await expect(pendingRow3).toContainText("终审", { timeout: 20_000 });
  await pendingRow3.getByRole("button", { name: "通过" }).first().click();
  await confirmApprove();
  await waitDetail(
    page,
    token,
    instance.pk,
    item =>
      (typeof item.status === "string" ? item.status : item.status?.value) ===
      "APPROVED",
    "终审通过"
  );
  await approverContext.close();

  // ---- 申请人视角：我的申请已通过 ----
  await page.reload();
  await page
    .locator(".el-radio-button", { hasText: "流程审批" })
    .first()
    .click();
  await page.getByRole("tab", { name: "我的申请" }).first().click();
  const myRow = page.locator(".el-table__row", { hasText: title }).first();
  await expect(myRow).toBeVisible({ timeout: 20_000 });
  await expect(myRow).toContainText("已通过", { timeout: 20_000 });
  detail = await fetchInstanceDetail(page, token, instance.pk);
  expect(detail.status).toMatchObject({ value: "APPROVED" });

  // ---- 流程定义抽屉：并行网关 / 汇聚节点回显 ----
  await openMenuPath(page, ["审批"], FLOW_DEF_URL);
  const defRow = page.locator(".el-table__row", { hasText: flowName }).first();
  await expect(defRow).toBeVisible({ timeout: 20_000 });
  await defRow.getByRole("button", { name: "编辑配置" }).first().click();
  const drawer = page.locator(".el-drawer:visible").first();
  await expect(drawer).toBeVisible({ timeout: 15_000 });
  await expect(drawer).toContainText("并行分支");
  await expect(drawer).toContainText("汇聚");
});
