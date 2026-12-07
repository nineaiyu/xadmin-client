// 站点水印应用侧接线的守护测试：可见性判定、挂载时序（先清后挂）、
// 文案/样式变更重挂载、时间戳定时器启停。路由/用户/store/水印实现全部注入替身。
import { effectScope, nextTick, reactive } from "vue";
import { flushPromises } from "@vue/test-utils";
import { describe, expect, it, vi, afterEach } from "vitest";
import {
  useSiteWatermark,
  type SiteWatermarkRoute,
  type SiteWatermarkStore,
  type SiteWatermarkUser
} from "@/app/useSiteWatermark";
import {
  defaultSiteWatermark,
  type SiteWatermarkConfig
} from "@/utils/watermark";

const USER: SiteWatermarkUser = {
  username: "alice",
  nickname: "爱丽丝",
  phone: "13800000000",
  email: "alice@example.com",
  pk: 42
};

afterEach(() => {
  vi.useRealTimers();
});

function createWatermark(overrides: Partial<SiteWatermarkConfig> = {}) {
  const scope = effectScope();
  const setWatermark = vi.fn();
  const clear = vi.fn();
  const route = reactive<SiteWatermarkRoute>({
    name: "Home",
    path: "/dashboard",
    meta: {}
  });
  const user = reactive<SiteWatermarkUser>({ ...USER });
  const store = reactive<SiteWatermarkStore>({
    siteWatermark: { ...defaultSiteWatermark, ...overrides }
  });
  const state = scope.run(() =>
    useSiteWatermark({ route, user, store, setWatermark, clear })
  );
  if (!state) throw new Error("effectScope.run 未返回水印状态");
  return { scope, state, route, user, store, setWatermark, clear };
}

describe("useSiteWatermark：可见性与挂载", () => {
  it("未开启时第一次同步只清除、不挂载", async () => {
    const { state, setWatermark, clear } = createWatermark();
    state.syncWatermark();
    await flushPromises();

    expect(setWatermark).not.toHaveBeenCalled();
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it("开启且命中路径前缀时先 clear 再挂载，文案含用户名", async () => {
    const { state, setWatermark, clear } = createWatermark({
      enabled: true,
      template: "{username}-{nickname}-{time}",
      paths: ["/dashboard"]
    });
    state.syncWatermark();
    await flushPromises();

    expect(setWatermark).toHaveBeenCalledTimes(1);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(clear.mock.invocationCallOrder[0]).toBeLessThan(
      setWatermark.mock.invocationCallOrder[0]
    );
    const [text, options] = setWatermark.mock.calls[0];
    expect(text).toContain("alice");
    expect(text).toContain("爱丽丝");
    expect(options).toEqual({
      font: expect.stringContaining("16px"),
      globalAlpha: defaultSiteWatermark.opacity,
      rotate: defaultSiteWatermark.rotate,
      color: undefined,
      verticalOffset: 170
    });
  });

  it("登录页与路径不命中时只清除；菜单级水印开关可置顶强制挂载", async () => {
    const login = createWatermark({
      enabled: true,
      paths: ["/dashboard"]
    });
    login.route.name = "Login";
    login.state.syncWatermark();
    await flushPromises();
    expect(login.setWatermark).not.toHaveBeenCalled();
    expect(login.clear).toHaveBeenCalled();

    const outside = createWatermark({ enabled: true, paths: ["/other"] });
    outside.state.syncWatermark();
    await flushPromises();
    expect(outside.setWatermark).not.toHaveBeenCalled();

    const forced = createWatermark({ enabled: true, paths: ["/other"] });
    forced.route.meta = { watermark: true };
    forced.state.syncWatermark();
    await flushPromises();
    expect(forced.setWatermark).toHaveBeenCalledTimes(1);
  });

  it("文案或样式变更触发重挂载（再次先清后挂）", async () => {
    const { state, store, setWatermark, clear } = createWatermark({
      enabled: true,
      template: "{username}",
      paths: ["/dashboard"]
    });
    state.syncWatermark();
    await flushPromises();

    store.siteWatermark!.template = "{nickname}";
    await flushPromises();
    expect(setWatermark).toHaveBeenCalledTimes(2);
    expect(setWatermark.mock.calls[1][0]).toContain("爱丽丝");

    store.siteWatermark!.fontSize = 24;
    await flushPromises();
    expect(setWatermark).toHaveBeenCalledTimes(3);
    expect(setWatermark.mock.calls[2][1].font).toContain("24px");
    expect(clear).toHaveBeenCalledTimes(3);
  });

  it("从生效到不生效时只清除，不残留水印节点", async () => {
    const { state, store, setWatermark, clear } = createWatermark({
      enabled: true,
      paths: ["/dashboard"]
    });
    state.syncWatermark();
    await flushPromises();
    expect(setWatermark).toHaveBeenCalledTimes(1);

    store.siteWatermark!.enabled = false;
    await nextTick();
    await flushPromises();
    expect(clear).toHaveBeenCalledTimes(2);
    expect(setWatermark).toHaveBeenCalledTimes(1);
  });
});

describe("useSiteWatermark：时间戳定时器", () => {
  it("可见时每分钟刷新时间，停止后不再刷新", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(new Date(2026, 9, 3, 21, 0, 0));
    const { state } = createWatermark({ enabled: true, paths: ["/dashboard"] });
    state.syncWatermark();
    await flushPromises();

    expect(state.watermarkTime.value).toBe("2026-10-03 21:00");
    state.startMinuteTimer();
    vi.advanceTimersByTime(60_000);
    expect(state.watermarkTime.value).toBe("2026-10-03 21:01");

    state.stopMinuteTimer();
    vi.advanceTimersByTime(60_000);
    expect(state.watermarkTime.value).toBe("2026-10-03 21:01");
  });

  it("不可见时定时器不更新时间", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(new Date(2026, 9, 3, 21, 0, 0));
    const { state } = createWatermark({ enabled: false });
    state.syncWatermark();
    await flushPromises();

    state.startMinuteTimer();
    vi.advanceTimersByTime(120_000);
    expect(state.watermarkTime.value).toBe("2026-10-03 21:00");
    state.stopMinuteTimer();
  });
});
