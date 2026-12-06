import { mount, type VueWrapper } from "@vue/test-utils";
import { nextTick } from "vue";
import { createI18n } from "vue-i18n";

import { ReSplitPane, type ContextProps } from "../index";

const i18n = createI18n({
  legacy: false,
  locale: "zh-CN",
  messages: { "zh-CN": { buttons: { splitPaneReset: "重置分栏" } } }
});

/** 缺省分栏配置：左右分栏，两侧各留 10%，重置回到 40% */
export const SPLIT_SET: ContextProps = {
  minPercent: 10,
  defaultPercent: 40,
  split: "vertical"
};

/** 缺省容器几何：宽 1000，左边缘在页面 x=100 */
export const BOX: LayoutBox = { width: 1000, height: 1000, left: 100, top: 0 };

/** 容器的布局几何（jsdom 没有布局引擎，偏移与尺寸缺省恒为 0） */
export interface LayoutBox {
  width: number;
  height: number;
  /** 容器自身相对定位父级的偏移 */
  left: number;
  top: number;
  /** 定位父级自身的偏移：换算要沿 offsetParent 链累加 */
  parentLeft?: number;
}

export interface MountPaneOptions {
  splitSet?: ContextProps;
  /** 初始受控比例，缺省 60 */
  percent?: number;
  /** 缺省跟随 update:percent 回写受控值（等价 v-model:percent）；false = 父组件不处理 */
  controlled?: boolean;
}

export interface PaneFixture {
  wrapper: VueWrapper;
  /** 卸载组件（可重复调用） */
  unmount: () => void;
  /** 根容器：mousemove 的监听者，也是几何换算的参照 */
  container: HTMLElement;
  /** 分隔条（role=separator，可聚焦） */
  separator: HTMLElement;
  /** 分隔条中央的重置按钮（纯视觉元素，按下/抬起由分隔条统一处理） */
  resetButton: HTMLElement;
  /** 某事件按发生顺序的全部载荷 */
  events: (name: string) => unknown[][];
  /** 防划选遮罩是否显示 */
  maskVisible: () => boolean;
  /** 给容器补出布局几何 */
  layout: (box: LayoutBox) => void;
}

/** 指针位置（页坐标；jsdom 无滚动，与 client 坐标一致） */
export interface Pointer {
  x: number;
  y: number;
}

/** 已挂载的分栏：用例结束统一卸载，不让在途的按下态跨用例残留 */
const mounted: Array<{ unmount: () => void }> = [];

export function mountPane(options: MountPaneOptions = {}): PaneFixture {
  // 受控回写（等价 v-model:percent）要用挂载后的 wrapper：挂载在前、回调在后，经槽位延迟取用
  const slot: { wrapper?: VueWrapper } = {};
  const wrapper = mount(ReSplitPane, {
    props: {
      splitSet: options.splitSet ?? SPLIT_SET,
      percent: options.percent ?? 60,
      "onUpdate:percent":
        options.controlled === false
          ? undefined
          : (percent: number) => {
              void slot.wrapper?.setProps({ percent });
            }
    },
    global: { plugins: [i18n] },
    slots: {
      paneL: "<div class='left'>左</div>",
      paneR: "<div class='right'>右</div>"
    }
  });
  slot.wrapper = wrapper;
  const state = { unmounted: false };
  const unmount = () => {
    if (state.unmounted) return;
    state.unmounted = true;
    wrapper.unmount();
  };
  mounted.push({ unmount });

  const container = wrapper.element as HTMLElement;
  return {
    wrapper,
    unmount,
    container,
    separator: container.querySelector<HTMLElement>(
      ".splitter-pane-resizer"
    ) as HTMLElement,
    resetButton: container.querySelector<HTMLElement>(
      ".splitter-reset-btn"
    ) as HTMLElement,
    events: name => wrapper.emitted(name) ?? [],
    maskVisible: () =>
      (
        container.querySelector<HTMLElement>(
          ".vue-splitter-container-mask"
        ) as HTMLElement
      ).style.display !== "none",
    layout: box => {
      const define = (element: HTMLElement, name: string, value: unknown) =>
        Object.defineProperty(element, name, {
          configurable: true,
          value
        });
      define(container, "offsetWidth", box.width);
      define(container, "offsetHeight", box.height);
      define(container, "offsetLeft", box.left);
      define(container, "offsetTop", box.top);
      if (box.parentLeft !== undefined) {
        const parent = document.createElement("div");
        define(parent, "offsetLeft", box.parentLeft);
        define(container, "offsetParent", parent);
      }
    }
  };
}

export function unmountAll() {
  while (mounted.length > 0) mounted.pop()?.unmount();
}

/** 鼠标事件：按住拖动时传 `buttons: 1`（左键按下态） */
export function mouse(
  type: string,
  pointer: Pointer,
  init: MouseEventInit = {}
): MouseEvent {
  return new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    ...init,
    clientX: pointer.x,
    clientY: pointer.y
  });
}

/** 在分隔条上派发键盘事件，返回事件本身（断言是否阻止了默认行为） */
export function pressKey(
  separator: HTMLElement,
  init: KeyboardEventInit
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init
  });
  separator.dispatchEvent(event);
  return event;
}

/** 让受控值回写与随后的渲染落地 */
export const settle = async () => {
  await nextTick();
  await nextTick();
};
