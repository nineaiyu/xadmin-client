import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 账户管理（绑定邮箱/手机、修改密码）特征测试：只经 hook 返回面断言
 * 弹层参数、状态回刷与请求结束复位的可观察行为。
 */

const mocks = vi.hoisted(() => ({
  openDialogDrawer: vi.fn(),
  handleOperation: vi.fn(),
  bind: vi.fn(),
  resetPassword: vi.fn(),
  getUserInfo: vi.fn(),
  buildChangePasswordPayload: vi.fn(),
  confirmBindConflict: vi.fn(),
  bindAvailability: { email: true, sms: false }
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/store/modules/user", () => ({
  useUserStoreHook: () => ({
    username: "bob",
    getUserInfo: mocks.getUserInfo
  })
}));
vi.mock("@/components/RePlusPage", () => ({
  handleOperation: mocks.handleOperation,
  openDialogDrawer: mocks.openDialogDrawer
}));
vi.mock("@/views/account/components/BindEmailOrPhone.vue", () => ({
  default: { name: "BindEmailOrPhone" }
}));
vi.mock("@/views/account/components/ChangePassword.vue", () => ({
  default: { name: "ChangePassword" }
}));
vi.mock("./useApiAuth", () => ({
  useApiAuth: () => ({
    api: {
      bind: mocks.bind,
      resetPassword: mocks.resetPassword
    },
    auth: { bind: true }
  })
}));
vi.mock("./useBindAvailability", () => ({
  useBindAvailability: () => ({ bindAvailability: mocks.bindAvailability })
}));
vi.mock("./changePasswordPayload", () => ({
  buildChangePasswordPayload: mocks.buildChangePasswordPayload
}));
vi.mock("./confirmBindConflict", () => ({
  confirmBindConflict: mocks.confirmBindConflict
}));

import { useAccountManage } from "./useAccountManage";

const lastDialog = () =>
  mocks.openDialogDrawer.mock.calls.at(-1)![0] as {
    isAdd: boolean;
    title: string;
    rawRow: Record<string, unknown>;
    rawColumns: Array<{ label: string; prop: string; valueType: string }>;
    props: { category: string };
    form: { name: string };
    saveCallback: (payload: {
      formData: Record<string, unknown>;
      done: () => void;
      closeLoading: () => void;
    }) => void | Promise<void>;
  };

beforeEach(() => {
  mocks.bind.mockReturnValue({ code: 1000 });
  mocks.resetPassword.mockReturnValue({ code: 1000 });
  mocks.confirmBindConflict.mockReturnValue(true);
  mocks.buildChangePasswordPayload.mockResolvedValue({
    old_password: "enc-old",
    sure_password: "enc-new"
  });
});

describe("useAccountManage 返回面与绑定弹层", () => {
  it("返回面键集与顺序稳定（页签组件按名解构）", () => {
    const result = useAccountManage();
    expect(Object.keys(result)).toEqual([
      "t",
      "api",
      "auth",
      "userinfoStore",
      "bindAvailability",
      "handleChangePassword",
      "handleBindEmailOrPhone"
    ]);
    expect(result.auth).toEqual({ bind: true });
    expect(result.bindAvailability).toEqual({ email: true, sms: false });
    expect(result.api.bind).toBe(mocks.bind);
  });

  it("绑定邮箱：弹层列表/行/表单透传稳定", () => {
    const { handleBindEmailOrPhone } = useAccountManage();

    handleBindEmailOrPhone("bind_email");

    const options = lastDialog();
    expect(options).toMatchObject({
      isAdd: false,
      title: "userinfo.bindEmail",
      props: { category: "bind_email" },
      form: { name: "BindEmailOrPhone" }
    });
    expect(Object.keys(options.rawRow)).toEqual([
      "form_type",
      "verify_code",
      "verify_token"
    ]);
    expect(options.rawRow.form_type).toBe("email");
    expect(options.rawRow.verify_code).toBe("");
    expect(options.rawRow.verify_token).toBeUndefined();
    expect(
      options.rawColumns.map(column => [
        column.label,
        column.prop,
        column.valueType
      ])
    ).toEqual([
      ["userinfo.avatar", "avatar", "avatar"],
      ["userinfo.username", "username", "input"],
      ["userinfo.nickname", "nickname", "input"]
    ]);
  });

  it("绑定手机：仅标题与 form_type 切换为手机口径", () => {
    const { handleBindEmailOrPhone } = useAccountManage();

    handleBindEmailOrPhone("bind_phone");

    const options = lastDialog();
    expect(options.title).toBe("userinfo.bindPhone");
    expect(options.rawRow.form_type).toBe("phone");
    expect(options.props).toEqual({ category: "bind_phone" });
  });

  it("绑定提交被冲突确认拦下：不发起请求，仅由确认逻辑关闭 loading", () => {
    mocks.confirmBindConflict.mockReturnValue(false);
    const { handleBindEmailOrPhone } = useAccountManage();
    handleBindEmailOrPhone("bind_email");
    const done = vi.fn();
    const closeLoading = vi.fn();

    lastDialog().saveCallback({
      formData: { verify_token: "t", verify_code: "123" },
      done,
      closeLoading
    });

    expect(mocks.handleOperation).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
    expect(mocks.bind).not.toHaveBeenCalled();
  });

  it("绑定提交通过：载荷只含验证字段，成功回刷用户信息，requestEnd 关闭 loading", () => {
    const { handleBindEmailOrPhone } = useAccountManage();
    handleBindEmailOrPhone("bind_email");
    const done = vi.fn();
    const closeLoading = vi.fn();
    const formData = { verify_token: "t", verify_code: "123", avatar: "x" };

    lastDialog().saveCallback({ formData, done, closeLoading });

    expect(mocks.confirmBindConflict).toHaveBeenCalledWith(
      formData,
      expect.any(Function),
      closeLoading
    );
    expect(mocks.bind).toHaveBeenCalledWith({
      verify_token: "t",
      verify_code: "123"
    });
    expect(mocks.handleOperation).toHaveBeenCalledTimes(1);
    const request = mocks.handleOperation.mock.calls[0][0] as {
      apiReq: unknown;
      success: () => void;
      requestEnd: () => void;
    };
    expect(request.apiReq).toEqual({ code: 1000 });
    request.success();
    expect(mocks.getUserInfo).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);
    request.requestEnd();
    expect(closeLoading).toHaveBeenCalledTimes(1);
  });
});

describe("useAccountManage 修改密码", () => {
  it("弹层初值键顺序稳定（sure_password 即新密码，new_password 仅为表单校验字段）", () => {
    const { handleChangePassword } = useAccountManage();

    handleChangePassword();

    const options = lastDialog();
    expect(options.title).toBe("userinfo.changePassword");
    expect(Object.keys(options.rawRow)).toEqual([
      "old_password",
      "new_password",
      "sure_password"
    ]);
    expect(options.rawRow).toEqual({
      old_password: "",
      new_password: "",
      sure_password: ""
    });
    expect(options.form).toEqual({ name: "ChangePassword" });
  });

  it("提交：先构造密文载荷（username 协议入参），再发起重置，成功关闭弹层", async () => {
    const { api, handleChangePassword } = useAccountManage();
    handleChangePassword();
    const done = vi.fn();
    const closeLoading = vi.fn();
    const formData = {
      old_password: "old",
      new_password: "new",
      sure_password: "new"
    };

    await lastDialog().saveCallback({ formData, done, closeLoading });

    expect(mocks.buildChangePasswordPayload).toHaveBeenCalledWith(
      expect.objectContaining({ resetPassword: mocks.resetPassword }),
      "bob",
      formData
    );
    expect(api.resetPassword).toBe(mocks.resetPassword);
    expect(mocks.resetPassword).toHaveBeenCalledWith({
      old_password: "enc-old",
      sure_password: "enc-new"
    });
    expect(mocks.handleOperation).toHaveBeenCalledTimes(1);
    const request = mocks.handleOperation.mock.calls[0][0] as {
      apiReq: unknown;
      success: () => void;
      requestEnd: () => void;
    };
    expect(request.apiReq).toEqual({ code: 1000 });
    request.success();
    expect(done).toHaveBeenCalledTimes(1);
    request.requestEnd();
    expect(closeLoading).toHaveBeenCalledTimes(1);
  });
});
