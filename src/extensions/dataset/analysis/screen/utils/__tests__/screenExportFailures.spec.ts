import { computed, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key })
}));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));
// 合成 / 采样实现不在本用例守护面内（导出失败提示才是）
vi.mock("../screenSnapshot", () => ({ composeScreenSnapshot: vi.fn() }));
vi.mock("../screenPageSnapshot", () => ({ collectPageTiles: vi.fn() }));

import { message } from "@/utils/message";
import { useScreenExport } from "../useScreenExport";
import { useScreenPageExport } from "../useScreenPageExport";
import type { CardRenderHandle, PaneRenderHandle } from "../screenExportFiles";

/**
 * 大屏导出：渲染 / 下载失败必须给用户可读提示。
 *
 * 回归点：三个出口（ZIP / 快照长图 / 页面截图）此前只 `finally` 复位 loading，
 * 收集或渲染抛错时异常逃逸——按钮 loading 结束但页面毫无反应（无提示、无下载）。
 */

const throwingPane = (): PaneRenderHandle => ({
  renderImages: () => Promise.reject(new Error("render failed")),
  renderTiles: () => Promise.reject(new Error("render failed"))
});

/** ZIP / 快照出口的 deps：computed 形态（hook 内部按 .value 读取） */
const exportDeps = (paneRefs: Record<string, PaneRenderHandle | null>) => ({
  isCanvas: computed(() => true),
  currentCards: computed(() => []),
  cardRefs: ref<Record<string, CardRenderHandle | undefined>>({}),
  paneRefs: ref(paneRefs),
  layoutPanes: computed(() => [
    { pk: "p1", type: "dashboard", dashboard: "d1" }
  ]),
  paneCards: () => [],
  screenTitle: () => "大屏",
  isDark: () => true
});

/** 页面截图出口的 deps：getter 形态（与 display 页调用口径一致） */
const pageExportDeps = (paneRefs: Record<string, PaneRenderHandle | null>) => ({
  isCanvas: () => true,
  currentCards: () => [],
  cardRefs: () => ({}),
  paneRefs: () => paneRefs,
  layoutPanes: () => [{ pk: "p1", rotate: 0 }],
  stageEl: () => document.createElement("div"),
  screenTitle: () => "大屏",
  isDark: () => true
});

/** 失败提示：与手写调用点的既有口径一致（results.failed + warning） */
const expectFailureNotice = () =>
  expect(vi.mocked(message)).toHaveBeenCalledWith(
    "results.failed",
    expect.objectContaining({ type: "warning" })
  );

describe("大屏导出失败提示", () => {
  beforeEach(() => {
    vi.mocked(message).mockClear();
  });

  it("ZIP 导出：逐窗格渲染抛错时提示并复位 loading", async () => {
    const api = useScreenExport(exportDeps({ p1: throwingPane() }));
    await api.exportScreen();

    expectFailureNotice();
    expect(api.exporting.value).toBe(false);
  });

  it("快照长图：内容收集抛错时提示并复位 loading", async () => {
    const api = useScreenExport(exportDeps({ p1: throwingPane() }));
    await api.exportScreenSnapshot();

    expectFailureNotice();
    expect(api.exporting.value).toBe(false);
  });

  it("页面截图：采样抛错时提示并复位 loading", async () => {
    const { collectPageTiles } = await import("../screenPageSnapshot");
    vi.mocked(collectPageTiles).mockRejectedValue(new Error("sample failed"));
    const api = useScreenPageExport(pageExportDeps({ p1: throwingPane() }));
    await api.exportScreenPage();

    expectFailureNotice();
    expect(api.exporting.value).toBe(false);
  });
});
