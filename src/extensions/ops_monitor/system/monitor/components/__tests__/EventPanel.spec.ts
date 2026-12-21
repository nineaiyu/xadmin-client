import { flushPromises, mount } from "@vue/test-utils";
import type { ComponentPublicInstance } from "vue";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  events: vi.fn()
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/router/utils", () => ({ hasAuth: () => true }));
vi.mock("@/extensions/ops_monitor/api/system/monitor", () => ({
  monitorApi: { events: state.events }
}));

import EventPanel from "../EventPanel.vue";

const stubs = {
  "el-card": { template: '<div><slot name="header" /><slot /></div>' },
  "el-radio-group": { template: "<div><slot /></div>" },
  "el-radio-button": { template: "<div><slot /></div>" },
  "el-button": { template: "<button><slot /></button>" },
  "el-alert": { template: "<div />" },
  "el-tabs": { template: "<div><slot /></div>" },
  "el-tab-pane": { template: "<div><slot /></div>" },
  "el-tag": { template: "<span><slot /></span>" },
  ReReadonlyTable: {
    name: "ReReadonlyTable",
    props: ["emptyText", "rows"],
    template: "<div />"
  }
};

const ok = (rows: unknown[]) => ({ code: 1000, data: { results: rows } });

/** 可控 Promise：用于制造「旧请求后到」的乱序响应 */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("监控事件面板业务码失败", () => {
  it("HTTP 200 + code≠1000 时按加载失败展示，而不是「无异常」", async () => {
    state.events.mockResolvedValue({
      code: 1001,
      detail: "无权限",
      data: null
    });
    const wrapper = mount(EventPanel, { global: { stubs } });
    await flushPromises();

    const tables = wrapper.findAllComponents({ name: "ReReadonlyTable" });
    expect(tables[0].props("emptyText")).toBe("systemMonitor.eventsLoadFailed");
  });

  it("刷新期间旧响应后到时不覆盖新结果", async () => {
    const staleError = deferred<unknown>();
    const staleTask = deferred<unknown>();
    const freshError = deferred<unknown>();
    const freshTask = deferred<unknown>();
    state.events
      .mockReturnValueOnce(staleError.promise)
      .mockReturnValueOnce(staleTask.promise)
      .mockReturnValueOnce(freshError.promise)
      .mockReturnValueOnce(freshTask.promise);

    const wrapper = mount(EventPanel, { global: { stubs } });
    await flushPromises();

    const panel = wrapper.vm as ComponentPublicInstance & {
      refresh: () => Promise<void>;
    };
    void panel.refresh();
    await flushPromises();

    // 新一轮先返回
    freshError.resolve(ok([{ pk: 2, method: "POST" }]));
    freshTask.resolve(ok([]));
    await flushPromises();
    expect(
      wrapper.findAllComponents({ name: "ReReadonlyTable" })[0].props("rows")
    ).toEqual([{ pk: 2, method: "POST" }]);

    // 上一轮的慢响应后到：不得回写，也不得把加载失败标记带出来
    staleError.resolve(ok([{ pk: 1, method: "GET" }]));
    staleTask.reject(new Error("boom"));
    await flushPromises();
    const tables = wrapper.findAllComponents({ name: "ReReadonlyTable" });
    expect(tables[0].props("rows")).toEqual([{ pk: 2, method: "POST" }]);
    expect(tables[0].props("emptyText")).toBe("systemMonitor.noErrorEvent");
  });
});
