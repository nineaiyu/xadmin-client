import { flushPromises } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useUserRowHandlers } from "../useUserRowHandlers";

const mocks = vi.hoisted(() => ({
  handleOperation: vi.fn(),
  push: vi.fn(),
  confirm: vi.fn(),
  switchIdentity: vi.fn()
}));

vi.mock("vue-router", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => mocks.confirm }));
vi.mock("@/components/RePlusPage", () => ({
  handleOperation: mocks.handleOperation
}));
vi.mock("@/store/modules/user", () => ({
  useUserStoreHook: () => ({ switchIdentity: mocks.switchIdentity })
}));

type Params = Parameters<typeof useUserRowHandlers>[0];

/** t 仅返回键名（必要时附参数），用于稳定断言确认文案 */
const t = ((key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key) as Params["t"];

function setup() {
  const api = {
    resetMfa: vi.fn(() => Promise.resolve({ code: 0 })),
    logout: vi.fn(() => Promise.resolve({ code: 0 })),
    invite: vi.fn(() => Promise.resolve({ code: 0 })),
    impersonate: vi.fn(() => Promise.resolve({ code: 0 }))
  };
  const tableRef = ref({ handleGetData: vi.fn() });
  const handlers = useUserRowHandlers({
    t,
    api: api as never,
    tableRef
  });
  return { api, tableRef, handlers };
}

beforeEach(() => {
  mocks.handleOperation.mockReset();
  mocks.push.mockReset();
  mocks.confirm.mockReset();
  mocks.confirm.mockResolvedValue(true);
  mocks.switchIdentity.mockReset();
});

describe("useUserRowHandlers 返回面", () => {
  it("按键顺序暴露五个行级动作与忙碌标记", () => {
    const { handlers } = setup();
    expect(Object.keys(handlers)).toEqual([
      "handleResetMfa",
      "handleLogout",
      "handleSendNotice",
      "handleInvite",
      "handleImpersonate",
      "busyPk"
    ]);
  });

  it("即时写执行期间标记 busyPk，结束后回落并忽略重复触发", async () => {
    const { api, handlers } = setup();

    handlers.handleResetMfa({ pk: 7 });
    expect(handlers.busyPk.value).toBe("7");

    handlers.handleResetMfa({ pk: 8 });
    expect(api.resetMfa).toHaveBeenCalledTimes(1);

    await flushPromises();
    expect(handlers.busyPk.value).toBe("");
  });
});

describe("handleResetMfa", () => {
  it("重置 MFA 走接口并成功后刷新列表（无二次确认）", () => {
    const { api, tableRef, handlers } = setup();

    handlers.handleResetMfa({ pk: 7 });

    expect(api.resetMfa).toHaveBeenCalledWith(7);
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.handleOperation).toHaveBeenCalledTimes(1);
    const options = mocks.handleOperation.mock.calls[0][0];
    expect(options.t).toBe(t);
    options.success();
    expect(tableRef.value.handleGetData).toHaveBeenCalledTimes(1);
  });
});

describe("handleLogout", () => {
  it("取消确认时不发请求", async () => {
    mocks.confirm.mockResolvedValue(false);
    const { api, handlers } = setup();

    await handlers.handleLogout({ pk: 7, username: "alice" });

    expect(mocks.confirm).toHaveBeenCalledWith(
      'systemOnline.forceLogoutConfirm:{"name":"alice"}'
    );
    expect(api.logout).not.toHaveBeenCalled();
    expect(mocks.handleOperation).not.toHaveBeenCalled();
  });

  it("确认后吊销会话并成功后刷新", async () => {
    const { api, tableRef, handlers } = setup();

    await handlers.handleLogout({ pk: 7, username: "alice" });

    expect(api.logout).toHaveBeenCalledWith(7, {});
    const options = mocks.handleOperation.mock.calls[0][0];
    options.success();
    expect(tableRef.value.handleGetData).toHaveBeenCalledTimes(1);
  });
});

describe("handleSendNotice", () => {
  it("跳转通知公告并预填单行收件人", () => {
    const { handlers } = setup();

    handlers.handleSendNotice({ pk: "u-9", username: "bob" });

    expect(mocks.push).toHaveBeenCalledWith({
      name: "SystemNotice",
      query: {
        notice_user: JSON.stringify([{ pk: "u-9", username: "bob" }])
      }
    });
  });
});

describe("handleInvite", () => {
  it("取消二次确认时不发邀请", async () => {
    mocks.confirm.mockResolvedValue(false);
    const { api, handlers } = setup();

    handlers.handleInvite({ pk: 3 });
    await flushPromises();

    expect(api.invite).not.toHaveBeenCalled();
    expect(mocks.handleOperation).not.toHaveBeenCalled();
  });

  it("确认后发邀请并成功后刷新", async () => {
    const { api, tableRef, handlers } = setup();

    handlers.handleInvite({ pk: 3 });
    await flushPromises();

    expect(api.invite).toHaveBeenCalledWith(3);
    const options = mocks.handleOperation.mock.calls[0][0];
    options.success();
    expect(tableRef.value.handleGetData).toHaveBeenCalledTimes(1);
  });
});

describe("handleImpersonate", () => {
  it("取消二次确认时不换签", async () => {
    mocks.confirm.mockResolvedValue(false);
    const { api, handlers } = setup();

    handlers.handleImpersonate({ pk: "u-1", username: "carol" });
    await flushPromises();

    expect(mocks.confirm).toHaveBeenCalledWith(
      'systemUser.impersonateConfirm:{"user":"carol"}',
      { title: "systemUser.impersonate" }
    );
    expect(api.impersonate).not.toHaveBeenCalled();
  });

  it("确认后换签身份：带数据才切换，空数据不触发", async () => {
    const { api, handlers } = setup();

    handlers.handleImpersonate({ pk: "u-1", username: "carol" });
    await flushPromises();

    expect(api.impersonate).toHaveBeenCalledWith("u-1");
    const options = mocks.handleOperation.mock.calls[0][0];
    expect(options.showSuccessMsg).toBe(false);

    options.success({});
    expect(mocks.switchIdentity).not.toHaveBeenCalled();

    options.success({ data: { token: "new-token" } });
    expect(mocks.switchIdentity).toHaveBeenCalledWith({ token: "new-token" });
  });
});
