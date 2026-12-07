import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import {
  computed,
  defineComponent,
  getCurrentInstance,
  h,
  ref,
  type ComponentPublicInstance
} from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import { useTagScroll } from "../useTagScroll";
import type { RouteConfigs } from "../../../../types";

type TagApi = ReturnType<typeof useTagScroll>;

const Blank = defineComponent({ render: () => null });

/** 固定元素的尺寸（jsdom 的 offset* 恒为 0） */
function fixSize(element: HTMLElement, width: number, left = 0) {
  Object.defineProperties(element, {
    offsetWidth: { configurable: true, get: () => width },
    offsetLeft: { configurable: true, get: () => left }
  });
}

/** 挂载宿主并装配滚动 hook：可视区 300px、标签总长 600px（存在溢出） */
async function setup({
  url = "/b",
  tags,
  routes
}: {
  url?: string;
  tags: RouteConfigs[];
  routes?: Array<{ path: string; name?: string }>;
}) {
  const router = createRouter({
    history: createMemoryHistory(),
    // 兜底路由会让 route.params 带 pathMatch，按标签路径逐条登记
    routes: (routes ?? tags.map(tag => ({ path: tag.path ?? "/" }))).map(
      route => ({
        ...route,
        component: Blank
      })
    )
  });
  await router.push(url);
  const translateX = ref(0);
  const isScrolling = ref(false);
  let api!: TagApi;
  let instance!: Parameters<typeof useTagScroll>[0]["instance"];
  type RefTarget = Element | ComponentPublicInstance | null;
  // 与 lay-tag/index.vue 同构：标签条容器与可视区容器绑定 hook 的模板引用，
  // 标签项带 v-for 引用（refs["dynamic<下标>"] 为数组）
  const wrapper = mount(
    defineComponent({
      setup() {
        instance = getCurrentInstance();
        api = useTagScroll({
          route: router.currentRoute.value,
          multiTags: computed(() => tags),
          instance,
          translateX,
          isScrolling
        });
        return () =>
          h(
            "div",
            {
              ref: (element: RefTarget) => {
                api.tabDom.value = element;
              }
            },
            [
              h(
                "div",
                {
                  ref: (element: RefTarget) => {
                    api.scrollbarDom.value = element;
                  }
                },
                tags.map((_, index) =>
                  h("span", {
                    key: index,
                    ref: `dynamic${index}`,
                    ref_for: true
                  })
                )
              )
            ]
          );
      }
    })
  );
  return { api, wrapper, router, translateX, isScrolling, instance };
}

type Fixture = Awaited<ReturnType<typeof setup>>;

/** 给出标签条尺寸：可视区 300px、标签总长 600px（存在溢出） */
function layout(fixture: Fixture) {
  fixSize(fixture.api.tabDom.value, 600);
  fixSize(fixture.api.scrollbarDom.value, 300);
}

/** 第 index 个标签的尺寸与相对标签条起点的位置（v-for 引用形态为元素数组） */
function sizeTag(fixture: Fixture, index: number, width: number, left = 0) {
  const refs = fixture.instance!.refs as Record<string, HTMLElement[]>;
  fixSize(refs[`dynamic${index}`][0], width, left);
}

const wheel = (deltaX: number, deltaY = 0) =>
  new WheelEvent("wheel", { deltaX, deltaY });

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["requestAnimationFrame", "cancelAnimationFrame"]
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("标签滚动：激活标签定位", () => {
  it("无查询串与参数时按路径匹配并定位到可视区", async () => {
    const fixture = await setup({
      tags: [{ path: "/a" }, { path: "/b" }, { path: "/c" }]
    });
    layout(fixture);
    sizeTag(fixture, 1, 100, 450);

    await fixture.api.dynamicTagView();

    expect(fixture.translateX.value).toBe(-260);
    expect(fixture.api.isShowArrow.value).toBe(true);
  });

  it("可视区左侧的标签向右让出导航内边距", async () => {
    const fixture = await setup({
      tags: [{ path: "/a" }, { path: "/b" }]
    });
    layout(fixture);
    sizeTag(fixture, 1, 100, 40);
    fixture.translateX.value = -200;

    await fixture.api.dynamicTagView();

    expect(fixture.translateX.value).toBe(-30);
  });

  it("已在可视区内的标签不再位移", async () => {
    const fixture = await setup({
      tags: [{ path: "/a" }, { path: "/b" }]
    });
    layout(fixture);
    sizeTag(fixture, 1, 80, 100);
    fixture.translateX.value = -50;

    await fixture.api.dynamicTagView();

    expect(fixture.translateX.value).toBe(0);
    expect(fixture.api.isShowArrow.value).toBe(true);
  });

  it("标签未溢出时不显示箭头", async () => {
    const fixture = await setup({
      tags: [{ path: "/a" }, { path: "/b" }]
    });
    layout(fixture);
    sizeTag(fixture, 1, 80, 100);
    fixSize(fixture.api.tabDom.value, 200);

    await fixture.api.dynamicTagView();

    expect(fixture.api.isShowArrow.value).toBe(false);
  });

  it("没有匹配的标签或缺少模板引用时不位移", async () => {
    const fixture = await setup({
      tags: [{ path: "/a" }, { path: "/b" }],
      routes: [{ path: "/a" }, { path: "/b" }, { path: "/zzz" }],
      url: "/zzz"
    });
    layout(fixture);
    sizeTag(fixture, 0, 100, 450);
    fixture.translateX.value = -120;

    await fixture.api.dynamicTagView();

    expect(fixture.translateX.value).toBe(-120);
  });

  it("带查询串时按查询串匹配（同一路径的多份查询各自定位）", async () => {
    const fixture = await setup({
      url: "/a?tab=2",
      tags: [
        { path: "/a", query: { tab: "1" } },
        { path: "/a", query: { tab: "2" } }
      ]
    });
    // 首个标签在可视区内、第二个在右侧：定位到谁由匹配结果决定
    layout(fixture);
    sizeTag(fixture, 0, 100, 0);
    sizeTag(fixture, 1, 100, 450);

    await fixture.api.dynamicTagView();

    expect(fixture.translateX.value).toBe(-260);
  });

  it("无查询串但带路径参数时按参数匹配", async () => {
    const fixture = await setup({
      url: "/user/7",
      tags: [
        { path: "/user/7", params: { id: "8" } },
        { path: "/user/7", params: { id: "7" } }
      ],
      routes: [{ path: "/user/:id" }]
    });
    layout(fixture);
    sizeTag(fixture, 0, 100, 0);
    sizeTag(fixture, 1, 100, 450);

    await fixture.api.dynamicTagView();

    expect(fixture.translateX.value).toBe(-260);
  });
});

describe("标签滚动：单步滚动", () => {
  it("向右回滚不超过 0；滚动态标记复位", async () => {
    const fixture = await setup({ tags: [{ path: "/a" }, { path: "/b" }] });
    layout(fixture);
    sizeTag(fixture, 0, 100);
    fixture.translateX.value = -30;
    fixture.isScrolling.value = true;

    fixture.api.handleScroll(50);

    expect(fixture.translateX.value).toBe(0);
    expect(fixture.isScrolling.value).toBe(false);
  });

  it("向左滚动不超过「标签总长 - 可视区」", async () => {
    const fixture = await setup({ tags: [{ path: "/a" }, { path: "/b" }] });
    layout(fixture);
    sizeTag(fixture, 0, 100);
    fixture.translateX.value = -30;

    fixture.api.handleScroll(-40);
    expect(fixture.translateX.value).toBe(-70);

    fixture.translateX.value = -300;
    fixture.api.handleScroll(-40);
    expect(fixture.translateX.value).toBe(-300);
  });

  it("标签未溢出时一律回到 0", async () => {
    const fixture = await setup({ tags: [{ path: "/a" }, { path: "/b" }] });
    layout(fixture);
    sizeTag(fixture, 0, 100);
    fixSize(fixture.api.tabDom.value, 200);
    fixture.translateX.value = -30;

    fixture.api.handleScroll(-40);

    expect(fixture.translateX.value).toBe(0);
  });
});

describe("标签滚动：滚轮平滑滚动", () => {
  it("deltaX 为负：向右回看，按每帧 20px 分 3 帧走完滚动量", async () => {
    const fixture = await setup({ tags: [{ path: "/a" }, { path: "/b" }] });
    layout(fixture);
    sizeTag(fixture, 0, 100);
    fixture.translateX.value = -100;

    fixture.api.handleWheel(wheel(-60));
    expect(fixture.isScrolling.value).toBe(true);
    expect(fixture.translateX.value).toBe(-100);

    vi.advanceTimersToNextFrame();
    expect(fixture.translateX.value).toBe(-80);
    expect(fixture.isScrolling.value).toBe(false);
    vi.advanceTimersToNextFrame();
    expect(fixture.translateX.value).toBe(-60);
    vi.advanceTimersToNextFrame();
    expect(fixture.translateX.value).toBe(-40);

    vi.advanceTimersToNextFrame();
    expect(fixture.translateX.value).toBe(-40);
  });

  it("deltaX 为正：向左看更多标签，滚动量取两轴绝对值之和", async () => {
    const fixture = await setup({ tags: [{ path: "/a" }, { path: "/b" }] });
    layout(fixture);
    sizeTag(fixture, 0, 100);
    fixture.translateX.value = -200;

    fixture.api.handleWheel(wheel(30, 40));
    vi.advanceTimersToNextFrame();

    expect(fixture.translateX.value).toBe(-220);
  });

  it("两轴滚动量都为 0 时按 100px 兜底，方向与向左看一致", async () => {
    const fixture = await setup({ tags: [{ path: "/a" }, { path: "/b" }] });
    layout(fixture);
    sizeTag(fixture, 0, 100);
    fixture.translateX.value = -200;

    fixture.api.handleWheel(wheel(0));
    vi.advanceTimersToNextFrame();
    expect(fixture.translateX.value).toBe(-220);
  });

  it("连续滚轮取消上一轮动画，避免帧率叠加", async () => {
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    const fixture = await setup({ tags: [{ path: "/a" }, { path: "/b" }] });
    layout(fixture);
    sizeTag(fixture, 0, 100);
    fixture.translateX.value = -100;

    fixture.api.handleWheel(wheel(-40));
    fixture.api.handleWheel(wheel(-40));
    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(fixture.translateX.value).toBe(-60);
    vi.advanceTimersToNextFrame();
    expect(fixture.translateX.value).toBe(-60);
  });

  it("卸载时取消未完成的动画帧", async () => {
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    const fixture = await setup({ tags: [{ path: "/a" }, { path: "/b" }] });
    layout(fixture);
    sizeTag(fixture, 0, 100);
    fixture.translateX.value = -100;
    fixture.api.handleWheel(wheel(-60));
    vi.advanceTimersToNextFrame();
    expect(fixture.translateX.value).toBe(-80);

    fixture.wrapper.unmount();

    expect(cancel).toHaveBeenCalledTimes(1);
    vi.advanceTimersToNextFrame();
    expect(fixture.translateX.value).toBe(-80);
  });
});
