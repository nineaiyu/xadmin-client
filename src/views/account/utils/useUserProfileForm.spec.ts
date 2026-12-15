import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, ref } from "vue";

/**
 * 资料页表单特征测试：列定义（含性别选项 computed）、挂载回刷、更新载荷与
 * 头像上传回调。只经返回面与依赖替身断言可观察行为。
 */

type FormInstanceStub = {
  validate: (callback: (valid: boolean) => void) => void;
};

const mocks = vi.hoisted(() => ({
  handleOperation: vi.fn(),
  partialUpdate: vi.fn(),
  choices: vi.fn(),
  getUserInfo: vi.fn(),
  handleUpload: vi.fn(),
  formatFormColumns: vi.fn(),
  formatOptions: vi.fn(() => [{ label: "male", value: 1 }]),
  avatarUploadCalls: [] as Array<{
    api: { upload: unknown };
    onUploaded: () => void;
  }>
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, te: () => true })
}));
vi.mock("@/store/modules/user", () => ({
  useUserStoreHook: () => ({ getUserInfo: mocks.getUserInfo })
}));
vi.mock("@/views/system/hooks", () => ({
  formatFormColumns: mocks.formatFormColumns,
  formatOptions: mocks.formatOptions
}));
vi.mock("@/components/RePlusPage", () => ({
  handleOperation: mocks.handleOperation
}));
vi.mock("./useApiAuth", () => ({
  useApiAuth: () => ({
    api: {
      partialUpdate: mocks.partialUpdate,
      choices: mocks.choices
    },
    auth: { upload: true, partialUpdate: true }
  })
}));
vi.mock("./useAvatarUpload", () => ({
  useAvatarUpload: (options: {
    api: { upload: unknown };
    onUploaded: () => void;
  }) => {
    mocks.avatarUploadCalls.push(options);
    return { handleUpload: mocks.handleUpload };
  }
}));

import { useUserProfileForm } from "./useUserProfileForm";
import { FORM_SPAN_FIELD, FORM_SPAN_FULL } from "@/utils/formSpan";

const formRef = ref<{ formInstance?: FormInstanceStub } | undefined>();

let hook: ReturnType<typeof useUserProfileForm> | undefined;

const Host = defineComponent({
  setup() {
    hook = useUserProfileForm(formRef);
    return () => null;
  }
});

const mountHost = async () => {
  const wrapper = mount(Host);
  await flushPromises();
  return wrapper;
};

const current = () => {
  if (!hook) throw new Error("hook 未装配");
  return hook;
};

beforeEach(() => {
  mocks.avatarUploadCalls.length = 0;
  mocks.getUserInfo.mockResolvedValue({
    data: { nickname: "回显昵称", posts: ["研发工程师"] }
  });
  mocks.choices.mockResolvedValue({
    choices_dict: { gender: [{ label: "男", value: 1 }] }
  });
  mocks.partialUpdate.mockReturnValue({ code: 1000 });
  formRef.value = undefined;
});

describe("useUserProfileForm 装配与列定义", () => {
  it("返回面键集与顺序稳定", async () => {
    const wrapper = await mountHost();

    expect(Object.keys(current())).toEqual([
      "t",
      "api",
      "auth",
      "columns",
      "userInfo",
      "choicesDict",
      "userinfoStore",
      "userInfoFailed",
      "getUserInfo",
      "handleUpload",
      "handleUpdate"
    ]);
    wrapper.unmount();
  });

  it("资料行初值稳定（含只读岗位数组）", () => {
    const wrapper = mount(Host);
    // onMounted 触发的回刷是异步的：同步断言初始行后再放行微任务
    expect(current().userInfo.value).toEqual({
      username: "",
      nickname: "",
      avatar: "",
      phone: "",
      email: "",
      gender: 0,
      posts: []
    });
    wrapper.unmount();
  });

  it("列定义顺序/占位档位稳定，标签翻译交给 formatFormColumns", async () => {
    const wrapper = await mountHost();
    const { columns, t } = current();

    expect(columns.map(column => column.prop)).toEqual([
      "avatar",
      "username",
      "nickname",
      "gender",
      "operation"
    ]);
    expect(columns[0].colProps).toEqual(FORM_SPAN_FULL);
    expect(columns[1].colProps).toEqual(FORM_SPAN_FIELD);
    expect(columns[4].hasLabel).toBe(false);
    expect(mocks.formatFormColumns).toHaveBeenCalledWith(
      {},
      columns,
      t,
      expect.any(Function),
      "userinfo"
    );
    wrapper.unmount();
  });

  it("性别选项由 choicesDict 经 formatOptions 计算（回刷后可见）", async () => {
    const wrapper = await mountHost();

    const options = current().columns[3].options as { value: unknown };
    expect(options.value).toEqual([{ label: "male", value: 1 }]);
    expect(mocks.formatOptions).toHaveBeenCalledWith([
      { label: "男", value: 1 }
    ]);
    wrapper.unmount();
  });

  it("挂载即回刷资料再拉选项，用户信息按 data 合并进本地行", async () => {
    const wrapper = await mountHost();

    expect(mocks.getUserInfo).toHaveBeenCalledTimes(1);
    expect(mocks.getUserInfo.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.choices.mock.invocationCallOrder[0]
    );
    expect(mocks.choices).toHaveBeenCalledTimes(1);
    expect(current().userInfo.value).toMatchObject({
      nickname: "回显昵称",
      posts: ["研发工程师"]
    });
    expect(current().choicesDict.value).toEqual({
      gender: [{ label: "男", value: 1 }]
    });
    wrapper.unmount();
  });

  it("头像上传装配：透传 api 与上传后回刷回调", async () => {
    const wrapper = await mountHost();

    expect(mocks.avatarUploadCalls).toHaveLength(1);
    const options = mocks.avatarUploadCalls[0];
    expect(options.api).toMatchObject({ partialUpdate: mocks.partialUpdate });
    mocks.getUserInfo.mockClear();
    options.onUploaded();
    expect(mocks.getUserInfo).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });
});

describe("useUserProfileForm 资料回刷失败态", () => {
  it("首次加载失败：暴露失败态且不抛未捕获异常", async () => {
    mocks.getUserInfo.mockRejectedValueOnce({ code: 500 });
    const wrapper = await mountHost();

    expect(current().userInfoFailed.value).toBe(true);
    expect(current().userInfo.value.nickname).toBe("");
    wrapper.unmount();
  });

  it("失败不清空既有回显，重试成功后失败态复位", async () => {
    const wrapper = await mountHost();
    expect(current().userInfo.value.nickname).toBe("回显昵称");
    expect(current().userInfoFailed.value).toBe(false);

    mocks.getUserInfo.mockRejectedValueOnce(new Error("network down"));
    await current().getUserInfo();
    expect(current().userInfoFailed.value).toBe(true);
    // 既有数据保留：失败不得把已回显的资料清空
    expect(current().userInfo.value.nickname).toBe("回显昵称");

    mocks.getUserInfo.mockResolvedValueOnce({
      data: { nickname: "重试成功", posts: [] }
    });
    await current().getUserInfo();
    expect(current().userInfoFailed.value).toBe(false);
    expect(current().userInfo.value.nickname).toBe("重试成功");
    wrapper.unmount();
  });
});

describe("useUserProfileForm 选择项字典失败态", () => {
  it("业务码失败（信封无 choices_dict）：落回空字典，性别选项计算不抛错", async () => {
    mocks.choices.mockResolvedValueOnce({ code: 1001, detail: "boom" });
    const wrapper = await mountHost();
    await flushPromises();

    // 空字典而非 undefined：列定义的 options 计算会就地取 gender 键
    expect(current().choicesDict.value).toEqual({});
    const options = current().columns[3].options as { value: unknown };
    expect(() => options.value).not.toThrow();
    expect(mocks.formatOptions).toHaveBeenLastCalledWith(undefined);
    wrapper.unmount();
  });

  it("请求异常：归一为失败信封，不抛未捕获拒绝且字典保持空", async () => {
    mocks.choices.mockRejectedValueOnce(new Error("network down"));
    const wrapper = await mountHost();
    await flushPromises();

    expect(current().choicesDict.value).toEqual({});
    wrapper.unmount();
  });
});

describe("useUserProfileForm.update", () => {
  it("校验通过：只提交 username/nickname/gender，成功后再次回刷", async () => {
    let validCallback: ((valid: boolean) => void) | undefined;
    formRef.value = {
      formInstance: {
        validate: callback => {
          validCallback = callback;
        }
      }
    };
    const wrapper = await mountHost();
    const { handleUpdate } = current();
    mocks.getUserInfo.mockClear();

    handleUpdate({ username: "u1", nickname: "n1", gender: 1, avatar: "x" });
    expect(mocks.partialUpdate).not.toHaveBeenCalled();
    validCallback?.(true);

    expect(mocks.partialUpdate).toHaveBeenCalledWith(
      {},
      { username: "u1", nickname: "n1", gender: 1 }
    );
    expect(mocks.handleOperation).toHaveBeenCalledTimes(1);
    const request = mocks.handleOperation.mock.calls[0][0] as {
      apiReq: unknown;
      success: () => void;
    };
    expect(request.apiReq).toEqual({ code: 1000 });
    request.success();
    expect(mocks.getUserInfo).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it("校验失败：不发起更新", async () => {
    let validCallback: ((valid: boolean) => void) | undefined;
    formRef.value = {
      formInstance: {
        validate: callback => {
          validCallback = callback;
        }
      }
    };
    const wrapper = await mountHost();

    current().handleUpdate({ username: "u1" });
    validCallback?.(false);

    expect(mocks.partialUpdate).not.toHaveBeenCalled();
    expect(mocks.handleOperation).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("表单实例未就绪：静默跳过，不抛错", async () => {
    const wrapper = await mountHost();

    expect(() => current().handleUpdate({ username: "u1" })).not.toThrow();
    expect(mocks.partialUpdate).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("getUserInfo 直接调用：按 data 合并回本地行", async () => {
    const wrapper = await mountHost();
    mocks.getUserInfo.mockResolvedValueOnce({
      data: { nickname: "第二次", posts: [] }
    });

    current().getUserInfo();
    await flushPromises();

    expect(current().userInfo.value.nickname).toBe("第二次");
    wrapper.unmount();
  });
});
