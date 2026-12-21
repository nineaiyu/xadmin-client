import { describe, expect, it, vi } from "vitest";
import { computed, ref, shallowRef } from "vue";

import type {
  DashboardCard,
  DashboardItem
} from "@/extensions/dataset/api/dataset/datasets";
import { useDashboardLive } from "../useDashboardLive";

/**
 * 取数节奏接线：自动刷新档位、实时推送开关（编辑态不吃推送）、快照导出落点。
 * 三个子 composable 各自已有用例，这里只钉住页面级判据与参数透传。
 */

type Captured = {
  auto?: { requestedSeconds: unknown; refresh: () => void; kiosk: unknown };
  channel?: {
    enabled: { value: boolean };
    dashboardPk: { value: string | null };
    applyFrame: (frame: unknown) => void;
    dataFrameAt: { value: number };
  };
  snapshot?: { layout: { value: unknown }; rowEl: () => HTMLElement | null };
  applyFrame?: (...args: unknown[]) => void;
  seconds?: { value: number };
  exporting?: { value: boolean };
  exportSnapshot?: () => void;
};

const captured = vi.hoisted<Captured>(() => ({}));

vi.mock("../useDashboardAutoRefresh", async () => {
  const { ref: createRef } = await import("vue");
  captured.seconds = createRef(0);
  return {
    REALTIME_REFRESH_SECONDS: -1,
    useDashboardAutoRefresh: (options: Captured["auto"]) => {
      captured.auto = options;
      return {
        seconds: captured.seconds,
        stop: vi.fn(),
        realtimeFallback: createRef(false)
      };
    }
  };
});
vi.mock("../useDashboardChannel", async () => {
  const { ref: createRef } = await import("vue");
  return {
    applyDashboardFrame: (...args: unknown[]) => captured.applyFrame?.(...args),
    useDashboardChannel: (options: Captured["channel"]) => {
      captured.channel = options;
      return { stopWs: vi.fn(), dataFrameAt: createRef(0) };
    }
  };
});
vi.mock("../useDashboardSnapshot", async () => {
  const { ref: createRef } = await import("vue");
  captured.exporting = createRef(false);
  captured.exportSnapshot = vi.fn();
  return {
    useDashboardSnapshot: (deps: Captured["snapshot"]) => {
      captured.snapshot = deps;
      return {
        exporting: captured.exporting,
        exportDashboardSnapshot: captured.exportSnapshot
      };
    }
  };
});

function setup(editingValue = false) {
  const layout = computed<DashboardCard[]>(() => []);
  const current = ref<DashboardItem | null>({
    pk: "d1",
    name: "看板",
    visibility: "shared",
    layout: []
  });
  const editing = ref(editingValue);
  const rowEl = { id: "row" };
  const rowRef = shallowRef<{ $el?: unknown } | undefined>({ $el: rowEl });
  const cardRefs = ref({});
  const refreshCards = vi.fn();
  const live = useDashboardLive({
    kiosk: computed(() => false),
    route: { query: { refresh: "30" } } as never,
    view: { current, refreshCards },
    edit: { editing, layout, rowRef },
    cardRefs
  });
  return { live, current, editing, cardRefs, refreshCards, rowEl };
}

describe("自动刷新与实时通道", () => {
  it("刷新回调走静默重拉；档位来自自动刷新 hook", () => {
    const { live, refreshCards } = setup();
    captured.auto?.refresh();
    expect(refreshCards).toHaveBeenCalledWith({ silent: true });
    expect(captured.auto?.requestedSeconds).toBe("30");
    expect(live.autoRefreshSeconds).toBe(captured.seconds);
  });

  it("仅「实时」档且非编辑态才连推送通道", () => {
    const { current, editing } = setup();

    captured.seconds!.value = 30;
    expect(captured.channel?.enabled.value).toBe(false);

    captured.seconds!.value = -1;
    expect(captured.channel?.enabled.value).toBe(true);

    editing.value = true;
    expect(captured.channel?.enabled.value).toBe(false);

    editing.value = false;
    expect(captured.channel?.enabled.value).toBe(true);
    expect(captured.channel?.dashboardPk.value).toBe("d1");

    current.value = null;
    expect(captured.channel?.dashboardPk.value).toBeNull();
  });

  it("推送帧按卡片句柄路由", () => {
    const { cardRefs } = setup();
    const applyFrame = vi.fn();
    captured.applyFrame = applyFrame;
    const frame = { cards: [], errors: [] };

    captured.channel?.applyFrame(frame);

    expect(applyFrame).toHaveBeenCalledWith(frame, cardRefs.value);
  });
});

describe("快照导出", () => {
  it("导出态与动作透传；行元素取卡片容器的 $el", () => {
    const { live, rowEl } = setup();
    expect(live.exportingSnapshot).toBe(captured.exporting);
    expect(live.exportDashboardSnapshot).toBe(captured.exportSnapshot);
    expect(captured.snapshot?.rowEl()).toBe(rowEl);
  });
});
