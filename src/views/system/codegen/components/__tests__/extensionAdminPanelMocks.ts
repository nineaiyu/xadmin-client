import { flushPromises, mount } from "@vue/test-utils";
import {
  ElAlert,
  ElButton,
  ElCheckbox,
  ElDrawer,
  ElTable,
  ElTableColumn,
  ElTag
} from "element-plus";
import { vi } from "vitest";

/**
 * ExtensionAdminPanel 测试的环境替身与公共夹具。
 *
 * 替换 i18n、权限码（`hasAuth`）、扩展管理接口、全局提示与运行时扩展宿主接入
 * （面板经动态 `import()` 调用后者，这里用桩观察联动）。
 * 使用方 spec 必须把本模块放在第一条 import，确保替身先于被测模块登记。
 */

const auth = vi.hoisted(() => ({ codes: [] as string[] }));
const api = vi.hoisted(() => ({
  list: vi.fn(),
  install: vi.fn(),
  remove: vi.fn()
}));
/** 运行时扩展宿主接入：面板经动态 import 调用，这里用桩观察联动 */
const runtime = vi.hoisted(() => ({
  rescan: vi.fn(),
  loadStates: vi.fn()
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string, args?: Record<string, unknown>) =>
      args ? `${key}:${JSON.stringify(args)}` : key
  })
}));
vi.mock("@/router/utils", () => ({
  hasAuth: (code: string) => auth.codes.includes(code)
}));
vi.mock("@/api/system/extensionAdmin", () => ({
  extensionAdminApi: api
}));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));
vi.mock("@/plugins/runtimeExtensions", () => ({
  rescanRuntimeExtensions: runtime.rescan,
  getRuntimeExtensionLoadStates: runtime.loadStates
}));

import { message } from "@/utils/message";
import ExtensionAdminPanel from "../ExtensionAdminPanel.vue";

export { api, auth, runtime };

const ALL_CODES = [
  "list:ExtensionAdmin",
  "install:ExtensionAdmin",
  "remove:ExtensionAdmin"
];

const globalComponents = {
  ElAlert,
  ElButton,
  ElCheckbox,
  ElDrawer,
  ElTable,
  ElTableColumn,
  ElTag
};

/** 服务端扩展目录的默认返回：一条已签名的 versioned 扩展、一条未签名的 flat 扩展 */
const listPayload = {
  ok: true,
  dir: "/tmp/extensions",
  count: 2,
  extensions: [
    {
      id: "acme_ext",
      version: "1.0.0",
      path: "/tmp/extensions/acme_ext/1.0.0",
      manifest_path: "/tmp/extensions/acme_ext/1.0.0/xadmin-extension.json",
      layout: "versioned",
      trust: "trusted",
      trusted: true,
      signed: true
    },
    {
      id: "beta_ext",
      version: "0.2.0",
      path: "/tmp/extensions/beta_ext",
      manifest_path: "/tmp/extensions/beta_ext/xadmin-extension.json",
      layout: "flat",
      trust: "unsigned",
      trusted: true,
      signed: false
    }
  ],
  problems: [
    { code: "XADM-PKG-101", message: "stale manifest", path: "/tmp/broken" }
  ]
};

const ok = (data: unknown) => ({ code: 1000, data });

const mountPanel = async () => {
  const wrapper = mount(ExtensionAdminPanel, {
    global: { components: globalComponents }
  });
  wrapper.vm.open?.();
  await flushPromises();
  return wrapper;
};

const selectFile = async (
  wrapper: Awaited<ReturnType<typeof mountPanel>>,
  file: File,
  triggerTestId?: string
) => {
  if (triggerTestId) {
    await wrapper.find(`[data-testid="${triggerTestId}"]`).trigger("click");
  }
  const input = wrapper.find('[data-testid="extension-file-input"]');
  Object.defineProperty(input.element, "files", {
    value: [file],
    configurable: true
  });
  await input.trigger("change");
  await flushPromises();
};

/** 每个用例的默认环境：全量权限、可用的扩展目录、运行时同步成功且无扩展在本页加载 */
const resetExtensionAdminPanel = () => {
  auth.codes = [...ALL_CODES];
  api.list.mockReset().mockResolvedValue(ok(listPayload));
  api.install.mockReset();
  api.remove.mockReset();
  runtime.rescan.mockReset().mockImplementation(async () => {
    runtime.loadStates.mockReturnValue([
      { id: "acme_ext", version: "1.0.0", status: "loaded" }
    ]);
    return { status: "ready", attempts: 1 };
  });
  runtime.loadStates.mockReset().mockReturnValue([]);
  vi.mocked(message).mockClear();
};

export {
  globalComponents,
  mountPanel,
  ok,
  resetExtensionAdminPanel,
  selectFile
};
