// ExtensionAdminPanel 与运行时扩展的联动：安装 / 移除成功后重新扫描索引让变更在当前页生效，
// 同步失败时提示刷新页面而不影响已展示的列表，并展示每个扩展在本页的实际加载结果。
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  api,
  mountPanel,
  ok,
  resetExtensionAdminPanel,
  runtime,
  selectFile
} from "./extensionAdminPanelMocks";
import { message } from "@/utils/message";

beforeEach(() => {
  resetExtensionAdminPanel();
});

describe("ExtensionAdminPanel 联动运行时扩展", () => {
  const installData = {
    ok: true,
    action: "install",
    id: "acme_ext",
    version: "1.1.0",
    path: "/tmp/extensions/acme_ext/1.1.0",
    manifest_path: "",
    dir: "/tmp/extensions",
    trust: "trusted",
    signed: true,
    policy: "signed-only",
    warnings: [],
    problems: []
  };
  const removeData = {
    ok: true,
    action: "remove",
    id: "acme_ext",
    version: "1.0.0",
    path: "/tmp/extensions/acme_ext/1.0.0",
    removed: ["/tmp/extensions/acme_ext/1.0.0"],
    dir: "/tmp/extensions",
    problems: []
  };

  it("安装成功后重新扫描运行时扩展索引，新装的扩展在当前页面即可生效", async () => {
    api.install.mockResolvedValue(ok(installData));
    const wrapper = await mountPanel();
    runtime.rescan.mockClear();

    await selectFile(
      wrapper,
      new File(["zip"], "acme.zip"),
      "extension-install"
    );

    expect(runtime.rescan).toHaveBeenCalledTimes(1);
    // 服务端目录与本页加载状态都已刷新
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(
      wrapper.find('[data-testid="extension-runtime-acme_ext-1.0.0"]').text()
    ).toBe("codegen.extensionRuntimeLoaded");
  });

  it("移除成功后重新扫描运行时扩展索引（卸载已不在索引中的扩展）", async () => {
    api.remove.mockResolvedValue(ok(removeData));
    const wrapper = await mountPanel();
    runtime.rescan.mockClear();

    await wrapper
      .find('[data-testid="extension-remove-acme_ext-1.0.0"]')
      .trigger("click");
    await flushPromises();

    expect(runtime.rescan).toHaveBeenCalledTimes(1);
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it("安装失败时不触发运行时同步", async () => {
    api.install.mockResolvedValue({
      code: 1001,
      detail: "归档损坏",
      data: { ok: false, problems: [] }
    });
    const wrapper = await mountPanel();
    runtime.rescan.mockClear();

    await selectFile(
      wrapper,
      new File(["zip"], "acme.zip"),
      "extension-install"
    );

    expect(runtime.rescan).not.toHaveBeenCalled();
  });

  it("刷新按钮同时重新拉取列表并重新扫描运行时", async () => {
    const wrapper = await mountPanel();
    runtime.rescan.mockClear();
    api.list.mockClear();

    await wrapper.find('[data-testid="extension-refresh"]').trigger("click");
    await flushPromises();

    expect(api.list).toHaveBeenCalledTimes(1);
    expect(runtime.rescan).toHaveBeenCalledTimes(1);
  });

  it("运行时同步失败（索引不可用）时提示刷新页面，不影响已展示的列表", async () => {
    runtime.rescan.mockResolvedValue({
      status: "failed",
      attempts: 1,
      error: "HTTP 500"
    });
    api.install.mockResolvedValue(ok(installData));
    const wrapper = await mountPanel();

    await selectFile(
      wrapper,
      new File(["zip"], "acme.zip"),
      "extension-install"
    );

    expect(message).toHaveBeenCalledWith("codegen.extensionRuntimeSyncFailed", {
      type: "warning"
    });
    expect(wrapper.findAll(".el-table__row")).toHaveLength(2);
  });

  it("运行时扩展模块不可用（加载异常）时同样提示刷新页面且不抛未捕获异常", async () => {
    runtime.rescan.mockRejectedValue(new Error("chunk load failed"));
    api.remove.mockResolvedValue(ok(removeData));
    const wrapper = await mountPanel();

    await wrapper
      .find('[data-testid="extension-remove-acme_ext-1.0.0"]')
      .trigger("click");
    await flushPromises();

    expect(message).toHaveBeenCalledWith("codegen.extensionRuntimeSyncFailed", {
      type: "warning"
    });
  });

  it("运行时扩展功能关闭（idle）时不提示同步失败", async () => {
    runtime.rescan.mockResolvedValue({ status: "idle", attempts: 0 });
    api.install.mockResolvedValue(ok(installData));
    const wrapper = await mountPanel();
    vi.mocked(message).mockClear();

    await selectFile(
      wrapper,
      new File(["zip"], "acme.zip"),
      "extension-install"
    );

    expect(message).not.toHaveBeenCalledWith(
      "codegen.extensionRuntimeSyncFailed",
      expect.anything()
    );
  });

  it("表格展示本页实际加载状态：已加载 / 加载失败 / 未加载", async () => {
    runtime.loadStates.mockReturnValue([
      { id: "acme_ext", version: "1.0.0", status: "loaded" },
      {
        id: "beta_ext",
        version: "0.2.0",
        status: "failed",
        code: "XADM-EXT-005",
        error: "扩展入口动态加载失败"
      }
    ]);
    const wrapper = await mountPanel();

    const loaded = wrapper.find(
      '[data-testid="extension-runtime-acme_ext-1.0.0"]'
    );
    const failed = wrapper.find(
      '[data-testid="extension-runtime-beta_ext-0.2.0"]'
    );
    expect(loaded.text()).toBe("codegen.extensionRuntimeLoaded");
    expect(failed.text()).toBe("codegen.extensionRuntimeFailed");
    // 失败原因经原生 title 暴露，便于定位
    expect(failed.attributes("title")).toContain("扩展入口动态加载失败");
    expect(wrapper.text()).toContain("codegen.extensionColRuntimeState");
  });

  it("服务端有目录但本页尚未同步时展示未加载", async () => {
    const wrapper = await mountPanel();
    expect(
      wrapper.find('[data-testid="extension-runtime-acme_ext-1.0.0"]').text()
    ).toBe("codegen.extensionRuntimeNotLoaded");
  });
});
