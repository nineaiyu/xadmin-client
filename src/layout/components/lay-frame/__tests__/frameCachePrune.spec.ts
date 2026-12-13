import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RouteLocationNormalizedLoaded } from "vue-router";
import LayFrame from "../index.vue";
import { useMultiFrame } from "@/layout/hooks/useMultiFrame";
import { useMultiTagsStoreHook } from "@/store/modules/multiTags";
import type { RouteConfigs } from "@/layout/types";

const FRAME_SRC = "https://frame.example.com/embed";

/** 构造 iframe 页签（缓存键取 fullPath，缺省回落 path） */
function frameTag(path: string): RouteConfigs {
  return { path, name: path, meta: { frameSrc: `${FRAME_SRC}${path}` } };
}

function mountFrame(fullPath: string) {
  // 组件只消费 fullPath 与 meta.frameSrc，其余路由字段与本用例无关
  const currRoute = {
    fullPath,
    path: fullPath,
    meta: { title: "frame", frameSrc: FRAME_SRC }
  } as RouteLocationNormalizedLoaded;
  return mount(LayFrame, {
    props: {
      currRoute,
      currComp: { render: () => null }
    },
    slots: { default: "<div />" }
  });
}

describe("LayFrame iframe 缓存按页签清理", () => {
  const frame = useMultiFrame();
  const store = useMultiTagsStoreHook();
  let wrappers: ReturnType<typeof mountFrame>[] = [];

  beforeEach(() => {
    frame.clearMap();
    wrappers = [];
  });

  afterEach(() => {
    wrappers.forEach(wrapper => wrapper.unmount());
    wrappers = [];
    frame.clearMap();
  });

  it("关闭页签（原地 splice）后清理该 iframe 缓存", async () => {
    store.handleTags("equal", [frameTag("/a"), frameTag("/b")]);
    frame.setMap("/a", { name: "A" });
    frame.setMap("/b", { name: "B" });
    wrappers.push(mountFrame("/a"));

    // 关闭 /a：handleTags("splice") 原地改写数组，引用不变
    store.handleTags("splice", "/a");
    await nextTick();

    expect(frame.MAP.has("/a")).toBe(false);
    expect(frame.MAP.has("/b")).toBe(true);
  });

  it("页签全部关闭后缓存清空（不依赖当前停在 iframe 路由）", async () => {
    store.handleTags("equal", [frameTag("/a")]);
    frame.setMap("/a", { name: "A" });
    // 当前停在普通页面：清理不应以「当前路由是 iframe」为前提
    wrappers.push(mountFrame("/plain"));

    store.handleTags("splice", "/a");
    await nextTick();

    expect(frame.MAP.size).toBe(0);
  });
});
