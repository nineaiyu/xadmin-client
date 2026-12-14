import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

/** 固定锁屏时刻：锁屏时间按当前界面语言（en-US）格式化，而不是浏览器默认语言 */
const LOCKED_AT = new Date("2026-01-02T03:04:05").getTime();

vi.mock("vue-i18n", async () => {
  const { ref } = await import("vue");
  return {
    useI18n: () => ({
      t: (key: string) => key,
      locale: ref("en-US")
    })
  };
});
vi.mock("@/layout/hooks/useNav", () => ({
  useNav: () => ({ t: (key: string) => key, logout: vi.fn() })
}));
vi.mock("@/layout/hooks/useLockScreen", async () => {
  const { ref } = await import("vue");
  return {
    useLockScreen: () => ({
      isLocked: ref(true),
      lockedAt: ref(LOCKED_AT),
      unlock: vi.fn()
    })
  };
});
vi.mock("../useLockClock", async () => {
  const { ref } = await import("vue");
  return { useLockClock: () => ({ now: ref(new Date(LOCKED_AT)) }) };
});
vi.mock("@/hooks/useFocusTrap", () => ({ useFocusTrap: vi.fn() }));
vi.mock("@/api/user/userinfo", () => ({
  userInfoApi: { verifyPassword: vi.fn() }
}));
vi.mock("@/utils/aes", () => ({ AesEncrypted: vi.fn() }));
vi.mock("@/store/modules/user", () => ({
  useUserStoreHook: () => ({ username: "alice", nickname: "Alice", avatar: "" })
}));

import LayLock from "../index.vue";

describe("锁屏卡片", () => {
  it("锁定时间按当前 i18n 语言格式化", () => {
    const wrapper = mount(LayLock, {
      global: {
        stubs: {
          ElAvatar: true,
          ElInput: true,
          ElButton: true,
          IconifyIconOffline: true
        }
      }
    });

    const expected = new Date(LOCKED_AT).toLocaleString("en-US");
    expect(wrapper.find(".lock-screen__time").text()).toContain(expected);
  });
});
