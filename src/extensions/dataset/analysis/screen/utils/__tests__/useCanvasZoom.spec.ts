import { mount } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref, type Ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCanvasZoom } from "../useCanvasZoom";
import { FREE_DESIGN_DEFAULTS } from "../freeLayout";

/**
 * 自由画布显示缩放：视口观察的挂载与重挂。
 *
 * 回归点：自由 ↔ 栅格来回切换会重挂画布板（视口元素被替换）。若只在首挂时
 * `observe`，观察对象会停在已脱离文档的旧节点上——之后容器尺寸变化不再重算
 * 「适应窗口」，缩放停在过期比例（内容被裁切 / 留白）。
 */

class ResizeObserverStub implements ResizeObserver {
  static instances: ResizeObserverStub[] = [];

  observed: Element[] = [];
  disconnected = false;

  constructor(readonly callback: ResizeObserverCallback) {
    ResizeObserverStub.instances.push(this);
  }

  observe(target: Element) {
    this.observed.push(target);
  }

  unobserve(target: Element) {
    this.observed = this.observed.filter(item => item !== target);
  }

  disconnect() {
    this.disconnected = true;
    this.observed = [];
  }

  /** 用例手动触发一次尺寸变化通知 */
  emitResize() {
    // 替身实现了 ResizeObserver 全部成员，可直接作为 observer 传入
    this.callback([], this);
  }
}

const viewportEl = (width: number, height: number) => {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", {
    value: width,
    configurable: true
  });
  Object.defineProperty(el, "clientHeight", {
    value: height,
    configurable: true
  });
  return el;
};

function mountZoom(viewport: Ref<HTMLElement | undefined>) {
  let api: ReturnType<typeof useCanvasZoom>;
  const Host = defineComponent({
    setup() {
      api = useCanvasZoom({
        design: ref({ ...FREE_DESIGN_DEFAULTS }),
        viewport
      });
      return () => h("div");
    }
  });
  const wrapper = mount(Host);
  return { wrapper, api: api! };
}

describe("useCanvasZoom：视口观察", () => {
  let wrapper: ReturnType<typeof mount> | undefined;

  beforeEach(() => {
    ResizeObserverStub.instances = [];
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.unstubAllGlobals();
  });

  it("首次挂载即适应窗口，并观察当前视口元素", async () => {
    const viewport = ref<HTMLElement>();
    const mounted = mountZoom(viewport);
    wrapper = mounted.wrapper;

    const first = viewportEl(800, 600);
    viewport.value = first;
    await nextTick();

    // 1920×1080 画幅放进 800×600（左右各留白 16px）→ 0.4
    expect(mounted.api.zoom.value).toBe(0.4);
    const observer = ResizeObserverStub.instances.at(-1)!;
    expect(observer.observed).toEqual([first]);
  });

  it("画布板重挂（视口换元素）后重新观察，容器尺寸变化仍跟随", async () => {
    const viewport = ref<HTMLElement>();
    const mounted = mountZoom(viewport);
    wrapper = mounted.wrapper;

    const first = viewportEl(800, 600);
    viewport.value = first;
    await nextTick();
    const firstObserver = ResizeObserverStub.instances.at(-1)!;

    // 模式切走：画布板卸载，视口消失
    viewport.value = undefined;
    await nextTick();
    // 模式切回：新元素（画布板重挂）
    const second = viewportEl(1600, 900);
    viewport.value = second;
    await nextTick();

    const secondObserver = ResizeObserverStub.instances.at(-1)!;
    expect(secondObserver).not.toBe(firstObserver);
    expect(firstObserver.disconnected).toBe(true);
    expect(secondObserver.observed).toEqual([second]);
    // 1568/1920 = 0.816、868/1080 = 0.803 → 向下取整到 1% = 0.8
    expect(mounted.api.zoom.value).toBe(0.8);

    // 窗口/侧栏尺寸变化（容器变小）：新观察者回调能重算「适应窗口」
    Object.defineProperty(second, "clientWidth", {
      value: 800,
      configurable: true
    });
    Object.defineProperty(second, "clientHeight", {
      value: 600,
      configurable: true
    });
    secondObserver.emitResize();
    await nextTick();
    expect(mounted.api.zoom.value).toBe(0.4);
  });

  it("手动选档后重挂视口不覆盖用户缩放", async () => {
    const viewport = ref<HTMLElement>();
    const mounted = mountZoom(viewport);
    wrapper = mounted.wrapper;

    viewport.value = viewportEl(800, 600);
    await nextTick();
    mounted.api.setZoom(1);
    expect(mounted.api.autoFit.value).toBe(false);

    viewport.value = undefined;
    await nextTick();
    viewport.value = viewportEl(1600, 900);
    await nextTick();

    expect(mounted.api.zoom.value).toBe(1);
  });
});
