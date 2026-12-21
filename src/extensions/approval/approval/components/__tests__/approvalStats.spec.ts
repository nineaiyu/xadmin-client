import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, KeepAlive, nextTick } from "vue";
import { enableAutoUnmount, mount } from "@vue/test-utils";

/** 统计卡首页进入只拉一次：keep-alive 的挂载会连续触发 mounted 与 activated */

const statsSpy = vi.fn();

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key })
}));

vi.mock("@/router/utils", () => ({
  hasAuth: () => true
}));

vi.mock("@/api/approval/approval", () => ({
  approvalApi: {
    stats: () => statsSpy()
  }
}));

vi.mock("@/components/ReStat", async () => {
  const { defineComponent: define } = await import("vue");
  return {
    StatGrid: define({
      name: "StatGrid",
      props: { items: { type: Array, default: () => [] } },
      template: '<div class="stat-grid-stub" />'
    })
  };
});

import ApprovalStats from "../ApprovalStats.vue";

enableAutoUnmount(afterEach);

const Host = defineComponent({
  name: "StatsHost",
  components: { ApprovalStats, KeepAlive },
  props: { show: { type: Boolean, default: true } },
  template: '<KeepAlive><ApprovalStats v-if="show" /></KeepAlive>'
});

const mountOptions = {
  global: {
    directives: { loading: {} },
    stubs: {
      "el-card": { template: "<div><slot /></div>" },
      "el-alert": { template: "<div />" },
      "el-tag": { template: "<span><slot /></span>" }
    }
  }
};

const flush = async () => {
  await nextTick();
  await Promise.resolve();
  await nextTick();
};

describe("审批统计卡首次进入", () => {
  beforeEach(() => {
    statsSpy.mockReset();
    statsSpy.mockResolvedValue({
      code: 1000,
      data: {
        days: 30,
        submitted: 1,
        approved: 2,
        rejected: 0,
        avg_approval_seconds: 90,
        pending: 3
      }
    });
  });

  it("keep-alive 首挂载只请求一次统计", async () => {
    mount(Host, mountOptions);
    await flush();
    expect(statsSpy).toHaveBeenCalledTimes(1);
  });

  it("切走再切回时重新拉取统计", async () => {
    const wrapper = mount(Host, mountOptions);
    await flush();
    // 失活 / 激活：离开期间其它页面的审批动作不得漏刷
    await wrapper.setProps({ show: false });
    await wrapper.setProps({ show: true });
    await flush();
    expect(statsSpy).toHaveBeenCalledTimes(2);
  });
});
