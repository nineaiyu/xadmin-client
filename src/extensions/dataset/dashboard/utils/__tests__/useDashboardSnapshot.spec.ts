import { computed, ref } from "vue";
import { describe, expect, it, vi } from "vitest";

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));
// 用户仓库只在合成分支取水印昵称：桩掉，避免把 pinia / i18n 插件链拉进本用例
vi.mock("@/store/modules/user", () => ({
  useUserStoreHook: () => ({ nickname: "", username: "tester" })
}));
// @pureadmin/utils 的 useDark 只读站点主题：导出未进入合成分支，桩掉避免拉起响应式存储
vi.mock("@pureadmin/utils", () => ({
  useDark: () => ({ isDark: { value: false } })
}));

import { message } from "@/utils/message";
import { useDashboardSnapshot } from "../useDashboardSnapshot";

/**
 * 仪表盘快照导出：空布局（新建后未加卡 / 卡片全部不可见）点导出必须有可读反馈，
 * 不能静默返回——否则用户只看到「点了没反应」。
 */
describe("useDashboardSnapshot", () => {
  it("空布局导出：给出可读提示且不进入导出流程", async () => {
    const { exportDashboardSnapshot, exporting } = useDashboardSnapshot({
      layout: computed(() => []),
      current: ref(null),
      cardRefs: ref({}),
      rowEl: () => null
    });

    await exportDashboardSnapshot();

    expect(message).toHaveBeenCalledWith("dataScreen.paneNoCard", {
      type: "warning"
    });
    expect(exporting.value).toBe(false);
  });

  it("导出进行中再次点击：不重复提示", async () => {
    const { exportDashboardSnapshot, exporting } = useDashboardSnapshot({
      layout: computed(() => [{ id: "c1", title: "卡片" }]),
      current: ref(null),
      cardRefs: ref({}),
      rowEl: () => null
    });
    exporting.value = true;
    // 已在下发中：直接忽略，不弹任何提示
    await exportDashboardSnapshot();
    expect(message).not.toHaveBeenCalled();
  });
});
