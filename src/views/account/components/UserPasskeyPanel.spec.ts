import { flushPromises, mount } from "@vue/test-utils";
import { ElButton } from "element-plus";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  message: vi.fn(),
  confirm: vi.fn(),
  prompt: vi.fn()
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/api/system/security", () => ({
  passkeyApi: {
    list: vi.fn().mockResolvedValue({ code: 1000, data: { results: [] } }),
    challenge: vi.fn(),
    register: vi.fn().mockResolvedValue({ code: 1000, detail: "ok" }),
    destroy: vi.fn()
  }
}));
vi.mock("@/utils/message", () => ({ message: mocks.message }));
vi.mock("@/utils/webauthn", () => ({
  isPasskeySupported: () => true,
  b64urlToBuffer: () => new Uint8Array([1]),
  bufferToB64url: () => "b64"
}));
vi.mock("@/hooks/useConfirm", () => ({
  useConfirm: () => mocks.confirm
}));
vi.mock("@/hooks/useMessageBox", () => ({
  usePrompt: () => mocks.prompt
}));
// 表格渲染细节不在本 spec 关注面内：桩掉以隔离注册仪式断言（操作列插槽透传一行）
vi.mock("@/components/ReReadonlyTable", () => ({
  ReReadonlyTable: {
    name: "ReReadonlyTable",
    props: ["columns", "rows"],
    template: '<div><slot name="operation" :row="rows[0]" /></div>'
  }
}));

import { passkeyApi } from "@/api/system/security";
import UserPasskeyPanel from "./UserPasskeyPanel.vue";

const challengeData = (rpName?: string) => ({
  code: 1000,
  detail: "ok",
  data: {
    challenge: "chal",
    rp_id: "admin.example.com",
    ...(rpName === undefined ? {} : { rp_name: rpName }),
    user_id: "u1",
    username: "alice",
    display_name: "Alice"
  }
});

const mountPanel = async () => {
  const wrapper = mount(UserPasskeyPanel, {
    global: { components: { ElButton } }
  });
  await flushPromises();
  return wrapper;
};

const allowNamePrompt = () => {
  mocks.prompt.mockResolvedValue({ value: "my key" });
};

const credential = {
  response: { clientDataJSON: "cdj", attestationObject: "att" }
};

// jsdom 未实现 WebAuthn：注入桩对象承接注册仪式调用
Object.defineProperty(window.navigator, "credentials", {
  value: { create: mocks.create, get: vi.fn() },
  configurable: true
});

describe("UserPasskeyPanel 注册仪式 rp 展示名", () => {
  it("challenge 下发 rp_name 时作为 publicKey.rp.name", async () => {
    vi.mocked(passkeyApi.challenge).mockResolvedValue(
      challengeData("Xadmin 控制台") as never
    );
    allowNamePrompt();
    mocks.create.mockResolvedValue(credential);
    const wrapper = await mountPanel();

    await wrapper.find("button").trigger("click");
    await flushPromises();

    const options = mocks.create.mock.calls[0][0].publicKey;
    expect(options.rp).toEqual({
      id: "admin.example.com",
      name: "Xadmin 控制台"
    });
    expect(passkeyApi.register).toHaveBeenCalled();
  });

  it("rp_name 缺失时回落 rp_id（兼容在途后端）", async () => {
    vi.mocked(passkeyApi.challenge).mockResolvedValue(
      challengeData(undefined) as never
    );
    allowNamePrompt();
    mocks.create.mockResolvedValue(credential);
    const wrapper = await mountPanel();

    await wrapper.find("button").trigger("click");
    await flushPromises();

    const options = mocks.create.mock.calls[0][0].publicKey;
    expect(options.rp).toEqual({
      id: "admin.example.com",
      name: "admin.example.com"
    });
  });
});

describe("UserPasskeyPanel 列表失败与删除防重", () => {
  it("列表业务码失败：进入错误态并展示服务端原因", async () => {
    vi.mocked(passkeyApi.list).mockResolvedValueOnce({
      code: 1001,
      detail: "无权访问"
    } as never);
    const wrapper = await mountPanel();

    const alert = wrapper.find('[data-testid="passkey-list-error"]');
    expect(alert.exists()).toBe(true);
    expect(alert.attributes("title")).toBe("无权访问");
  });

  it("列表业务码失败且无 detail：回退既有失败词条", async () => {
    vi.mocked(passkeyApi.list).mockResolvedValueOnce({ code: 1001 } as never);
    const wrapper = await mountPanel();

    expect(
      wrapper.find('[data-testid="passkey-list-error"]').attributes("title")
    ).toBe("passkey.failed");
  });

  it("删除在途：按钮禁用，重复点击不再发请求", async () => {
    vi.mocked(passkeyApi.list).mockResolvedValue({
      code: 1000,
      data: { results: [{ pk: 5, name: "key" }] }
    } as never);
    mocks.confirm.mockResolvedValue(true);
    let resolveDestroy!: (value: unknown) => void;
    vi.mocked(passkeyApi.destroy).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveDestroy = resolve;
        }) as never
    );
    const wrapper = await mountPanel();
    const deleteButton = wrapper
      .findAll("button")
      .find(button => button.text() === "buttons.delete");
    expect(deleteButton).toBeTruthy();

    await deleteButton!.trigger("click");
    await flushPromises();
    expect(passkeyApi.destroy).toHaveBeenCalledWith(5);
    expect(
      wrapper
        .findAll("button")
        .find(button => button.text() === "buttons.delete")
        ?.attributes("disabled")
    ).toBeDefined();

    await deleteButton!.trigger("click");
    await flushPromises();
    expect(passkeyApi.destroy).toHaveBeenCalledTimes(1);

    resolveDestroy({ code: 1000, detail: "ok" });
    await flushPromises();
    expect(passkeyApi.destroy).toHaveBeenCalledTimes(1);
  });
});
