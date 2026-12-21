import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent } from "vue";
import { useAiConsoleStatus } from "../useAiConsoleStatus";

const { statusMock, toolsMock, messageMock } = vi.hoisted(() => ({
  statusMock: vi.fn(),
  toolsMock: vi.fn(),
  messageMock: vi.fn()
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/api/ai/ai", () => ({
  aiAssistantApi: { status: statusMock, tools: toolsMock }
}));
vi.mock("@/utils/message", () => ({ message: messageMock }));

const statusPayload = (enabled: boolean, chunks = 3) => ({
  code: 1000,
  data: { enabled, configured: true, chunks, synced_at: "" }
});
const toolsPayload = () => ({
  code: 1000,
  data: { action_enabled: true, tools: [] }
});

/** 在宿主组件内装配 hook（useI18n 需要组件上下文） */
function mountHook(canExecute: () => boolean = () => true) {
  let api: ReturnType<typeof useAiConsoleStatus> | null = null;
  const Host = defineComponent({
    setup() {
      api = useAiConsoleStatus({ canExecute });
      return () => null;
    }
  });
  const app = createApp(Host);
  app.mount(document.createElement("div"));
  return { api: api!, unmount: () => app.unmount() };
}

beforeEach(() => {
  statusMock.mockReset();
  toolsMock.mockReset();
  messageMock.mockReset();
  statusMock.mockResolvedValue(statusPayload(true));
  toolsMock.mockResolvedValue(toolsPayload());
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useAiConsoleStatus", () => {
  it("并行拉取状态与工具清单：成功后均落库且无失败标记", async () => {
    const { api, unmount } = mountHook();
    await api.loadStatus();

    expect(api.status.value?.enabled).toBe(true);
    expect(api.tools.value?.tools).toEqual([]);
    expect(api.statusFailed.value).toBe(false);
    expect(api.toolsFailed.value).toBe(false);
    expect(messageMock).not.toHaveBeenCalled();
    unmount();
  });

  it("状态失败且无缓存值：标记失败，重新拉取成功后复位", async () => {
    const { api, unmount } = mountHook();
    statusMock.mockResolvedValueOnce(null);
    await api.loadStatus();
    expect(api.status.value).toBeNull();
    expect(api.statusFailed.value).toBe(true);

    await api.loadStatus();
    expect(api.statusFailed.value).toBe(false);
    unmount();
  });

  it("已有状态时刷新失败：保留已渲染状态，不打成错误态", async () => {
    const { api, unmount } = mountHook();
    await api.loadStatus();
    statusMock.mockResolvedValueOnce(null);
    await api.loadStatus();

    expect(api.status.value?.enabled).toBe(true);
    expect(api.statusFailed.value).toBe(false);
    unmount();
  });

  it("工具清单失败且无缓存值：提示一次并标记失败", async () => {
    const { api, unmount } = mountHook();
    toolsMock.mockResolvedValueOnce(null);
    await api.loadStatus();

    expect(api.toolsFailed.value).toBe(true);
    expect(messageMock).toHaveBeenCalledWith("ai.toolsLoadFailed", {
      type: "warning"
    });
    unmount();
  });

  it("无「指令执行」权限时不请求工具清单", async () => {
    const { api, unmount } = mountHook(() => false);
    await api.loadStatus();

    expect(toolsMock).not.toHaveBeenCalled();
    expect(api.toolsFailed.value).toBe(false);
    unmount();
  });

  it("keep-alive 反复激活：迟到的旧响应不覆盖新状态", async () => {
    const { api, unmount } = mountHook();
    let resolveSlow: (value: unknown) => void = () => undefined;
    statusMock.mockReturnValueOnce(
      new Promise(resolve => {
        resolveSlow = resolve;
      })
    );
    const slow = api.loadStatus();

    statusMock.mockResolvedValueOnce(statusPayload(true, 9));
    await api.loadStatus();
    expect(api.status.value?.chunks).toBe(9);

    // 旧响应此时才到：整批作废，不回写状态
    resolveSlow(statusPayload(false, 0));
    await slow;

    expect(api.status.value?.enabled).toBe(true);
    expect(api.status.value?.chunks).toBe(9);
    unmount();
  });
});
