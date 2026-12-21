import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ElAlert, ElButton, ElCheckbox, ElTag } from "element-plus";

const api = vi.hoisted(() => ({ install: vi.fn(), upgrade: vi.fn() }));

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
import MarketInstallConfirm from "../MarketInstallConfirm.vue";
import type {
  MarketPluginDetail,
  MarketPluginVersion
} from "@/api/system/pluginMarket";

const ElDialogStub = {
  name: "ElDialog",
  props: { modelValue: Boolean, title: String },
  emits: ["update:modelValue"],
  template: `
    <div class="dialog-stub" :aria-hidden="String(!modelValue)" :data-title="title">
      <slot />
      <slot name="footer" />
    </div>
  `
};

const ok = (data: unknown) => ({ code: 1000, data });

const makeVersion = (
  patch: Partial<MarketPluginVersion> = {}
): MarketPluginVersion => ({
  version: "2.0.0",
  host: ">=6.0,<7",
  sdk: { backend: ">=2" },
  published_at: "2026-12-21T00:00:00Z",
  size: 2048,
  sha256: "b".repeat(64),
  permissions: ["extension.register", "net.outbound"],
  changelog: "changelog",
  deprecated: false,
  compatible: true,
  ...patch
});

const makeDetail = (
  patch: Partial<MarketPluginDetail> = {}
): MarketPluginDetail => ({
  id: "acme_plugin",
  name: "Acme Plugin",
  summary: "summary",
  description: "description",
  latest_version: "2.0.0",
  author: "xadmin",
  license: "MIT",
  homepage: "",
  repository: "",
  icon: "",
  categories: [],
  tags: [],
  source_id: 5,
  source_name: "Official",
  source_type: "index",
  origin: "runtime",
  versions: [makeVersion()],
  installed: {
    version: "1.0.0",
    enabled: true,
    granted_permissions: ["extension.register"]
  },
  updatable: true,
  reviews: { average: null, count: 0, items: [] },
  sources: [],
  problems: [],
  ...patch
});

const mountConfirm = (props: Record<string, unknown> = {}) =>
  mount(MarketInstallConfirm, {
    props: {
      modelValue: true,
      mode: "install",
      detail: makeDetail({ installed: null }),
      version: makeVersion(),
      ...props
    },
    global: {
      components: {
        ElAlert,
        ElButton,
        ElCheckbox,
        ElTag,
        ElDialog: ElDialogStub
      }
    }
  });

beforeEach(() => {
  api.install.mockReset();
  api.upgrade.mockReset();
  vi.mocked(message).mockClear();
});

describe("MarketInstallConfirm 安装确认", () => {
  it("展示权限授权对比、信任提示与安装选项", () => {
    const wrapper = mountConfirm({
      detail: makeDetail()
    });
    const dialog = wrapper.find(".dialog-stub");
    expect(dialog.exists()).toBe(true);
    expect(dialog.text()).toContain("pluginMarket.confirmTrustTitle");
    expect(
      wrapper
        .find('[data-testid="market-install-permission-extension.register"]')
        .text()
    ).toContain("pluginMarket.permissionGranted");
    expect(
      wrapper
        .find('[data-testid="market-install-permission-net.outbound"]')
        .text()
    ).toContain("pluginMarket.permissionPending");
    expect(wrapper.find('[data-testid="market-install-enable"]').exists()).toBe(
      true
    );
    expect(wrapper.find('[data-testid="market-install-force"]').exists()).toBe(
      true
    );
    expect(
      wrapper.find('[data-testid="market-install-current"]').text()
    ).toContain("1.0.0");
  });

  it("确认安装提交选项并提示成功，触发 installed 事件", async () => {
    api.install.mockResolvedValue(
      ok({ ok: true, package_id: "acme_plugin", version: "2.0.0" })
    );
    const wrapper = mountConfirm();
    await wrapper
      .find('[data-testid="market-install-enable"] input')
      .setValue(true);
    await wrapper
      .find('[data-testid="market-install-force"] input')
      .setValue(true);
    await wrapper
      .find('[data-testid="market-install-submit"]')
      .trigger("click");
    await flushPromises();

    expect(api.install).toHaveBeenCalledWith({
      source_id: 5,
      package_id: "acme_plugin",
      version: "2.0.0",
      enable: true,
      force: true
    });
    expect(message).toHaveBeenCalledWith(
      expect.stringContaining("pluginMarket.installOk"),
      { type: "success" }
    );
    expect(wrapper.emitted("installed")).toHaveLength(1);
    expect(wrapper.emitted("installed")?.[0]?.[1]).toBe("install");
  });

  it("升级模式隐藏启用与强制覆盖选项并调用升级接口", async () => {
    api.upgrade.mockResolvedValue(
      ok({ ok: true, package_id: "acme_plugin", version: "2.0.0" })
    );
    const wrapper = mountConfirm({ mode: "upgrade", detail: makeDetail() });
    expect(wrapper.find('[data-testid="market-install-enable"]').exists()).toBe(
      false
    );
    expect(wrapper.find('[data-testid="market-install-force"]').exists()).toBe(
      false
    );
    await wrapper
      .find('[data-testid="market-install-submit"]')
      .trigger("click");
    await flushPromises();
    expect(api.upgrade).toHaveBeenCalledWith({
      source_id: 5,
      package_id: "acme_plugin",
      version: "2.0.0"
    });
    expect(api.install).not.toHaveBeenCalled();
    expect(wrapper.emitted("installed")?.[0]?.[1]).toBe("upgrade");
  });

  it("不兼容版本禁用提交并标注原因", async () => {
    const wrapper = mountConfirm({
      version: makeVersion({ compatible: false })
    });
    expect(
      wrapper.find('[data-testid="market-install-incompatible"]').exists()
    ).toBe(true);
    const submit = wrapper.find('[data-testid="market-install-submit"]');
    expect(submit.attributes("disabled")).toBeDefined();
    await submit.trigger("click");
    await flushPromises();
    expect(api.install).not.toHaveBeenCalled();
  });

  it("缺少插件源时阻止提交并展示错误", async () => {
    const wrapper = mountConfirm({ detail: makeDetail({ source_id: null }) });
    await wrapper
      .find('[data-testid="market-install-submit"]')
      .trigger("click");
    await flushPromises();
    expect(api.install).not.toHaveBeenCalled();
    const failure = wrapper.find('[data-testid="market-install-failure"]');
    expect(failure.text()).toContain("pluginMarket.detailMissingSource");
  });

  it("安装失败展示 detail 与 problems 且不触发 installed", async () => {
    api.install.mockResolvedValue({
      code: 1001,
      detail: "验签失败",
      data: {
        ok: false,
        problems: [{ code: "XADM-PKG-443", message: "sha mismatch" }]
      }
    });
    const wrapper = mountConfirm();
    await wrapper
      .find('[data-testid="market-install-submit"]')
      .trigger("click");
    await flushPromises();
    expect(message).toHaveBeenCalledWith("验签失败", { type: "error" });
    const failure = wrapper.find('[data-testid="market-install-failure"]');
    expect(failure.text()).toContain("验签失败");
    expect(failure.text()).toContain("XADM-PKG-443");
    expect(failure.text()).toContain("sha mismatch");
    expect(wrapper.emitted("installed")).toBeUndefined();
  });
});
