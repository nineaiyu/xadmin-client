import { vi } from "vitest";

/**
 * 页面壳（index.vue）挂载夹具的模块替身：
 * - 数据与请求链路（usePlusPage）、依赖观察者/帧的几何组合式函数、搜索卡片折叠过渡、
 *   视图套用 → 以可注入实现的 vi.fn 顶替，实现由夹具在每个用例前重置；
 * - 子组件与三方组件 → pageShellStubs 里的替身；
 * - 其余轻量模块（框架态、回收站入口计算、元数据缺失警示、可访问名同步、测量接线）
 *   保持真实，页面壳对它们的调用顺序照常执行。
 */

const env = vi.hoisted(() => ({
  /** deviceDetection() 的返回（搜索区折叠阈值的移动端分支） */
  mobile: false,
  usePlusPage: vi.fn(),
  useTableLayout: vi.fn(),
  useOperationContentWidth: vi.fn(),
  useSearchCardCollapse: vi.fn(),
  createApplySavedView: vi.fn()
}));

const stubs = () => import("./pageShellStubs");

vi.mock("@pureadmin/utils", async importOriginal => ({
  ...(await importOriginal<typeof import("@pureadmin/utils")>()),
  deviceDetection: () => env.mobile
}));

vi.mock("@pureadmin/table", async () => ({
  default: (await stubs()).StubPureTable
}));

vi.mock("plus-pro-components", async () => ({
  PlusSearch: (await stubs()).StubPlusSearch
}));

vi.mock("~icons/ep/delete", async () => ({
  default: (await stubs()).StubDeleteIcon
}));

vi.mock("@/components/RePureTableBar", async () => ({
  PureTableBar: (await stubs()).StubTableBar
}));

vi.mock("@/components/ReIcon/src/hooks", () => ({
  useRenderIcon: (icon: unknown) => icon
}));

vi.mock("../utils/hook", () => ({ usePlusPage: env.usePlusPage }));
vi.mock("../utils/useTableLayout", () => ({
  useTableLayout: env.useTableLayout
}));
vi.mock("../utils/useOperationContentWidth", () => ({
  useOperationContentWidth: env.useOperationContentWidth
}));
vi.mock("../utils/useSearchCardCollapse", () => ({
  useSearchCardCollapse: env.useSearchCardCollapse
}));
vi.mock("../utils/savedView", () => ({
  createApplySavedView: env.createApplySavedView
}));

vi.mock("../components/PageState.vue", async () => ({
  default: (await stubs()).StubPageState
}));
vi.mock("../components/ReRecycleBin.vue", async () => ({
  default: (await stubs()).StubRecycleBin
}));
vi.mock("../components/SavedViews.vue", async () => ({
  default: (await stubs()).StubSavedViews
}));
vi.mock("../components/AdvancedFilterEntry.vue", async () => ({
  default: (await stubs()).StubAdvancedFilterEntry
}));
vi.mock("../components/ButtonOperation", async () => {
  const { StubButtonOperation } = await stubs();
  return { default: StubButtonOperation };
});

export const pageShellEnv = () => env;
