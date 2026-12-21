import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ElAlert,
  ElButton,
  ElCheckbox,
  ElDrawer,
  ElForm,
  ElFormItem,
  ElInput,
  ElInputNumber,
  ElRadioButton,
  ElRadioGroup
} from "element-plus";

const api = vi.hoisted(() => ({
  createSource: vi.fn(),
  updateSource: vi.fn(),
  testSource: vi.fn()
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string, args?: Record<string, unknown>) =>
      args ? `${key}:${JSON.stringify(args)}` : key
  })
}));
vi.mock("@/api/system/pluginMarket", () => ({
  pluginMarketApi: api
}));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));

import { message } from "@/utils/message";
import MarketSourceFormDrawer from "../MarketSourceFormDrawer.vue";
import type { MarketSourceItem } from "@/api/system/pluginMarket";

const globalComponents = {
  ElAlert,
  ElButton,
  ElCheckbox,
  ElDrawer,
  ElForm,
  ElFormItem,
  ElInput,
  ElInputNumber,
  ElRadioButton,
  ElRadioGroup
};

const ok = (data: unknown) => ({ code: 1000, data });

const sourceItem = (
  patch: Partial<MarketSourceItem> = {}
): MarketSourceItem => ({
  id: 7,
  name: "My Source",
  source_type: "index",
  url: "https://plugins.example.com/index.json",
  enabled: true,
  allow_private_network: false,
  is_system: false,
  priority: 100,
  last_refreshed_at: null,
  last_error: "",
  token_configured: false,
  config: { allowed_hosts: [] },
  ...patch
});

const mountForm = async (props: Record<string, unknown> = {}) => {
  const wrapper = mount(MarketSourceFormDrawer, {
    props: {
      modelValue: true,
      source: null,
      canTest: true,
      ...props
    },
    global: { components: globalComponents }
  });
  await flushPromises();
  return wrapper;
};

beforeEach(() => {
  api.createSource.mockReset();
  api.updateSource.mockReset();
  api.testSource.mockReset();
  vi.mocked(message).mockClear();
});

describe("MarketSourceFormDrawer 插件源表单", () => {
  it("新建时先校验必填项，通过后提交创建载荷", async () => {
    api.createSource.mockResolvedValue(ok({ ok: true }));
    const wrapper = await mountForm();
    expect(
      wrapper.find('[data-testid="market-source-test-hint"]').exists()
    ).toBe(true);
    expect(
      wrapper.find('[data-testid="market-source-test-btn"]').exists()
    ).toBe(false);

    await wrapper
      .find('[data-testid="market-source-save-btn"]')
      .trigger("click");
    await flushPromises();
    expect(api.createSource).not.toHaveBeenCalled();
    expect(message).toHaveBeenCalledWith("pluginMarket.sourceFormInvalid", {
      type: "warning"
    });
    expect(
      wrapper.find('[data-testid="market-source-name-error"]').exists()
    ).toBe(true);
    expect(
      wrapper.find('[data-testid="market-source-url-error"]').exists()
    ).toBe(true);

    await wrapper
      .find('[data-testid="market-source-name"]')
      .setValue(" 内网源 ");
    await wrapper
      .find('[data-testid="market-source-url"]')
      .setValue("https://plugins.example.com/index.json");
    await wrapper
      .find('[data-testid="market-source-save-btn"]')
      .trigger("click");
    await flushPromises();
    expect(api.createSource).toHaveBeenCalledWith({
      name: "内网源",
      source_type: "index",
      enabled: true,
      priority: 100,
      url: "https://plugins.example.com/index.json",
      allow_private_network: false,
      config: { allowed_hosts: [] }
    });
    expect(message).toHaveBeenCalledWith("pluginMarket.sourceSaveOk", {
      type: "success"
    });
    expect(wrapper.emitted("saved")).toHaveLength(1);
  });

  it("保存失败展示 detail 与 problems 且不触发 saved", async () => {
    api.createSource.mockResolvedValue({
      code: 1001,
      detail: "源名称重复",
      data: {
        ok: false,
        problems: [{ code: "XADM-PKG-445", message: "duplicate name" }]
      }
    });
    const wrapper = await mountForm();
    await wrapper.find('[data-testid="market-source-name"]').setValue("内网源");
    await wrapper
      .find('[data-testid="market-source-url"]')
      .setValue("https://plugins.example.com/index.json");
    await wrapper
      .find('[data-testid="market-source-save-btn"]')
      .trigger("click");
    await flushPromises();
    const failure = wrapper.find('[data-testid="market-source-form-failure"]');
    expect(failure.text()).toContain("源名称重复");
    expect(failure.text()).toContain("XADM-PKG-445");
    expect(failure.text()).toContain("duplicate name");
    expect(wrapper.emitted("saved")).toBeUndefined();
  });

  it("官方源只读，仅提交启用状态变更", async () => {
    api.updateSource.mockResolvedValue(ok({ ok: true }));
    const wrapper = await mountForm({
      source: sourceItem({ is_system: true, name: "Official" })
    });
    expect(
      wrapper.find('[data-testid="market-source-official"]').exists()
    ).toBe(true);
    expect(
      wrapper.find('[data-testid="market-source-name"]').attributes("disabled")
    ).toBeDefined();
    await wrapper
      .find('[data-testid="market-source-enabled"] input')
      .setValue(false);
    await wrapper
      .find('[data-testid="market-source-save-btn"]')
      .trigger("click");
    await flushPromises();
    expect(api.updateSource).toHaveBeenCalledWith(7, { enabled: false });
    expect(wrapper.emitted("saved")).toHaveLength(1);
  });

  it("编辑已有源可测试连接并展示结果", async () => {
    api.testSource.mockResolvedValue(ok({ ok: true, entries: 3 }));
    const wrapper = await mountForm({ source: sourceItem() });
    const testBtn = wrapper.find('[data-testid="market-source-test-btn"]');
    expect(testBtn.exists()).toBe(true);
    await testBtn.trigger("click");
    await flushPromises();
    expect(api.testSource).toHaveBeenCalledWith(7);
    expect(message).toHaveBeenCalledWith(
      'pluginMarket.sourceTestOk:{"count":3}',
      { type: "success" }
    );
    expect(
      wrapper.find('[data-testid="market-source-test-result"]').text()
    ).toContain('pluginMarket.sourceTestOk:{"count":3}');
  });

  it("测试连接失败展示问题列表且不抛异常", async () => {
    api.testSource.mockResolvedValue({
      code: 1001,
      detail: "源不可达",
      data: {
        ok: false,
        problems: [{ code: "XADM-PKG-440", message: "connection refused" }]
      }
    });
    const wrapper = await mountForm({ source: sourceItem() });
    await wrapper
      .find('[data-testid="market-source-test-btn"]')
      .trigger("click");
    await flushPromises();
    const result = wrapper.find('[data-testid="market-source-test-result"]');
    expect(result.text()).toContain("源不可达");
    expect(result.text()).toContain("XADM-PKG-440");
    expect(result.text()).toContain("connection refused");
    expect(message).toHaveBeenCalledWith("源不可达", { type: "error" });
  });
});
