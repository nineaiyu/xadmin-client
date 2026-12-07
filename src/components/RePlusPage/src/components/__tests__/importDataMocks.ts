import { vi } from "vitest";

/**
 * 导入弹窗（ImportData.vue）挂载夹具的模块替身：表单组件与图标换成
 * importDataStubs 里的替身，全局提示与权限判定换成可断言、可注入的 vi.fn
 * （实现由夹具 resetImportDataEnv 复位）；业务码判定、错误归一、常量与词条保持真实。
 */

const env = vi.hoisted(() => ({
  message: vi.fn(),
  hasAuth: vi.fn()
}));

const stubs = () => import("./importDataStubs");

vi.mock("plus-pro-components", async () => ({
  PlusForm: (await stubs()).StubPlusForm
}));

vi.mock("~icons/ep/upload", async () => ({
  default: (await stubs()).StubUploadIcon
}));

vi.mock("@/utils/message", () => ({ message: env.message }));

vi.mock("@/router/utils", () => ({ hasAuth: env.hasAuth }));

vi.mock("../../utils/renders", () => ({
  // 布尔分段渲染器只以标记参与列定义，便于断言
  renderBooleanSegmentedOption: () => "boolean-segmented-renderer"
}));

export const importDataEnv = () => env;
