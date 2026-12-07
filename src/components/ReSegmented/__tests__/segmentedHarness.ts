import {
  flushPromises,
  mount,
  type DOMWrapper,
  type VueWrapper
} from "@vue/test-utils";
import { defineComponent, h, nextTick, type Directive } from "vue";
import { vi } from "vitest";

import ReSegmented from "../src/index";
import type { OptionsType } from "../src/type";

/**
 * ReSegmented 挂载夹具 + 环境替身。
 *
 * 只替换组件之外的依赖：容器尺寸观察（依赖真实布局）、图标解析（依赖图标集）、
 * v-tippy 指令（浮层定位依赖 popper）。选项渲染、原生 radio 与滑块定位走真实实现；
 * jsdom 没有布局引擎，选项的宽度与偏移由用例按需补出。
 */

/** 尺寸观察的登记项 */
const resizeObservers: Array<{ callback: () => void }> = vi.hoisted(() => []);

vi.mock("@vueuse/core", async importOriginal => ({
  ...(await importOriginal<typeof import("@vueuse/core")>()),
  useResizeObserver: vi.fn((_target, callback) => {
    resizeObservers.push({ callback });
    return { stop: vi.fn() };
  })
}));

vi.mock("@/components/ReIcon/src/hooks", () => ({
  useRenderIcon: (icon: unknown, attrs?: Record<string, unknown>) =>
    defineComponent({
      name: "IconStub",
      setup: () => () =>
        h("i", {
          "data-icon": String(icon),
          "data-icon-attrs": JSON.stringify(attrs ?? null)
        })
    })
}));

/** v-tippy 指令桩：把绑定值写进 data-tip，供断言提示内容与层级 */
const tippyDirective: Directive<
  HTMLElement,
  { content?: string; zIndex?: number }
> = {
  mounted: (el, binding) =>
    el.setAttribute("data-tip", JSON.stringify(binding.value)),
  updated: (el, binding) =>
    el.setAttribute("data-tip", JSON.stringify(binding.value))
};

/** 缺省选项：两个可选项 + 一个禁用项 */
export const OPTIONS: OptionsType[] = [
  { label: "列表" },
  { label: "卡片" },
  { label: "看板", disabled: true }
];

export interface SegmentedFixture {
  wrapper: VueWrapper;
  /** 各选项的 label 元素（下标即选项下标） */
  labels: () => DOMWrapper<HTMLElement>[];
  /** 各选项的原生 radio */
  radios: () => DOMWrapper<HTMLInputElement>[];
  /** 选中滑块 */
  thumb: () => DOMWrapper<HTMLElement>;
  /** 给第 index 个选项补出几何（jsdom 无布局引擎，宽度与偏移缺省为 0） */
  layout: (index: number, box: { width: number; left: number }) => void;
  /** 触发一次容器尺寸变化 */
  resize: () => Promise<void>;
}

/** 已挂载的实例：用例结束统一卸载 */
const mounted: VueWrapper[] = [];

/** 挂载分段控制器；缺省为受控形态（跟随 update:modelValue 回写） */
export function mountSegmented(
  props: Record<string, unknown> = {},
  options: OptionsType[] = OPTIONS
): SegmentedFixture {
  const slot: { wrapper?: VueWrapper } = {};
  const wrapper = mount(ReSegmented, {
    props: {
      options,
      "onUpdate:modelValue": (index: number) => {
        void slot.wrapper?.setProps({ modelValue: index });
      },
      ...props
    },
    global: { directives: { tippy: tippyDirective } }
  });
  slot.wrapper = wrapper;
  mounted.push(wrapper);

  const labels = () => wrapper.findAll<HTMLElement>(".pure-segmented-item");
  return {
    wrapper,
    labels,
    radios: () => wrapper.findAll<HTMLInputElement>('input[type="radio"]'),
    thumb: () => wrapper.find<HTMLElement>(".pure-segmented-item-selected"),
    layout: (index, box) => {
      const element = labels()[index]?.element;
      if (!element) throw new Error(`没有第 ${index} 个选项`);
      Object.defineProperty(element, "clientWidth", {
        configurable: true,
        value: box.width
      });
      Object.defineProperty(element, "offsetLeft", {
        configurable: true,
        value: box.left
      });
    },
    resize: async () => {
      resizeObservers.at(-1)?.callback();
      await settle();
    }
  };
}

/** 等滑块定位（nextTick 回调）与随后的渲染落地 */
export const settle = async () => {
  await nextTick();
  await flushPromises();
};

export function unmountAll() {
  while (mounted.length > 0) mounted.pop()?.unmount();
}
