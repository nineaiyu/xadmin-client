// 必须位于首行：先登记环境替身，再加载裁剪组件
import "./cropperMocks";
import {
  flushPromises,
  mount,
  type DOMWrapper,
  type VueWrapper
} from "@vue/test-utils";
import type { Component, Ref } from "vue";
import { nextTick } from "vue";
import { vi } from "vitest";
import ReCropper from "../src/index";
import { i18n } from "@/plugins/i18n";
import {
  cropperEnv,
  resetCropperMocks,
  type CropperEngine,
  type FakeCanvas,
  type TippyHandle
} from "./cropperMocks";

/**
 * ReCropper 挂载夹具 + 各 spec 共用的夹具与断言辅助。
 *
 * 守护对象是「组件边界 → 裁剪引擎 / 右键菜单 / 裁剪产出事件」这条链路：
 * 引擎与菜单用替身（交出调用记录与句柄），工具栏则真实渲染出来交互；
 * 长按、事件绑定、FileReader 与防抖 / 延时走真实实现，由假时钟驱动。
 */

/** 只伪造 setTimeout 一族：setImmediate 留给 flushPromises 与 jsdom 的 FileReader */
const FAKE_TIMER_APIS = [
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval"
] as const;

/** 图片源 / 兜底图的固定测试值 */
export const SRC = "logo.png";
export const ERR_SRC = "fallback.png";

/** 二维绘图上下文替身：记录圆形裁剪用到的调用 */
export interface FakeContext2D {
  imageSmoothingEnabled: boolean;
  globalCompositeOperation: string;
  drawImage: ReturnType<typeof vi.fn>;
  beginPath: ReturnType<typeof vi.fn>;
  arc: ReturnType<typeof vi.fn>;
  fill: ReturnType<typeof vi.fn>;
}

/** 圆形画布：真实 canvas 元素 + 补出的上下文与导出（toBlob 独立记录） */
export type FakeRoundedCanvas = HTMLCanvasElement & {
  context: FakeContext2D;
};

type Mounted = {
  wrapper: VueWrapper;
  menus: Array<{ menu: VueWrapper; container: HTMLElement }>;
  createElementSpy: ReturnType<typeof vi.spyOn>;
};

const mounted: Mounted[] = [];

const createCanvas = (
  width: number,
  height: number,
  content: string
): FakeCanvas => ({
  width,
  height,
  toBlob: vi.fn((callback: BlobCallback, type?: string) => {
    callback(new Blob([content], { type }));
  })
});

const createRoundedCanvas = (): FakeRoundedCanvas => {
  const context: FakeContext2D = {
    imageSmoothingEnabled: false,
    globalCompositeOperation: "",
    drawImage: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn()
  };
  // jsdom 没有画布实现：在真实 canvas 元素上补出上下文与导出，
  // 既保留元素类型，又让调用可断言
  const canvas = document.createElement("canvas");
  Object.defineProperty(canvas, "getContext", {
    value: vi.fn(() => context)
  });
  Object.defineProperty(canvas, "toBlob", {
    value: vi.fn((callback: BlobCallback, type?: string) => {
      callback(new Blob(["rounded"], { type }));
    })
  });
  return Object.assign(canvas, { context });
};

export interface MountCropperOptions {
  /** 覆盖组件 props（src / errSrc 缺省为固定测试值） */
  props?: Record<string, unknown>;
  /** 透传到根元素的属性（class 等） */
  attrs?: Record<string, unknown>;
  /** 裁剪画布尺寸（缺省方形 960） */
  canvas?: { width?: number; height?: number };
}

export interface CropperFixture {
  wrapper: VueWrapper;
  /** 组件当前收到的 props */
  props: () => Record<string, unknown>;
  /** 裁剪引擎产出的画布（toBlob 记录入参） */
  canvas: FakeCanvas;
  /** 圆形裁剪新建的画布（document.createElement("canvas") 的返回值） */
  rounded: FakeRoundedCanvas;
  /** 第 index 个引擎实例；缺省取最新一个 */
  engine: (index?: number) => CropperEngine;
  engines: () => CropperEngine[];
  /** 根容器（未渲染时不存在） */
  root: () => DOMWrapper<HTMLDivElement>;
  img: () => DOMWrapper<HTMLImageElement>;
  cropEvents: () => Array<[CropperPayload]>;
  lastCrop: () => CropperPayload | undefined;
  /** 推进假时钟；推进前后都先让在途的真实任务（FileReader 读取）落地 */
  tick: (ms?: number) => Promise<void>;
  /** 触发引擎 ready：随后冲出首帧裁剪产出 */
  ready: () => Promise<void>;
  /** 右键打开菜单，返回真实渲染出的工具栏 */
  openMenu: (clientX?: number, clientY?: number) => Promise<VueWrapper>;
  /** 菜单句柄（按创建顺序） */
  menus: () => TippyHandle[];
  /** 容器尺寸变化 */
  resize: () => Promise<void>;
}

/** 裁剪产出载荷 */
export interface CropperPayload {
  base64: string;
  blob: Blob;
  info: { size: number; width: number; height: number };
}

/** 挂载裁剪组件：假时钟、画布替身与 createElement 哨兵一并就位 */
export async function mountCropper(
  options: MountCropperOptions = {}
): Promise<CropperFixture> {
  const env = cropperEnv();
  vi.useFakeTimers({ toFake: [...FAKE_TIMER_APIS] });
  const canvas = createCanvas(
    options.canvas?.width ?? 960,
    options.canvas?.height ?? 960,
    "crop"
  );
  const rounded = createRoundedCanvas();
  env.canvas.cropped = canvas;

  // 圆形裁剪经 document.createElement("canvas") 新建画布：jsdom 无画布实现，改交替身
  const createElement = document.createElement.bind(document);
  const createElementSpy = vi
    .spyOn(document, "createElement")
    .mockImplementation(((
      tagName: string,
      elementOptions?: ElementCreationOptions
    ) =>
      tagName.toLowerCase() === "canvas"
        ? rounded
        : createElement(
            tagName,
            elementOptions
          )) as typeof document.createElement);

  const wrapper = mount(ReCropper as Component, {
    props: { src: SRC, errSrc: ERR_SRC, ...options.props },
    attrs: options.attrs,
    global: { plugins: [i18n] },
    attachTo: document.body
  });
  const menus: Mounted["menus"] = [];
  mounted.push({ wrapper, menus, createElementSpy });
  await nextTick();

  // jsdom 的 FileReader 按规范拆成三个真实任务（loadstart / progress / load+loadend），
  // 假时钟管不到它们：推进计时器的前后都要让这些真实任务跑完
  const settleIO = async () => {
    for (let turn = 0; turn < 4; turn += 1) await flushPromises();
  };
  const tick = async (ms = 0) => {
    await settleIO();
    await vi.advanceTimersByTimeAsync(ms);
    await settleIO();
    await nextTick();
  };

  return {
    wrapper,
    props: () => wrapper.vm.$props as Record<string, unknown>,
    canvas,
    rounded,
    engine: (index?: number) => {
      const instances = env.FakeCropper.instances;
      return instances[index ?? instances.length - 1];
    },
    engines: () => [...env.FakeCropper.instances],
    root: () => wrapper.find("div"),
    img: () => wrapper.find("img"),
    cropEvents: () =>
      (wrapper.emitted("cropper") ?? []) as Array<[CropperPayload]>,
    lastCrop: () => {
      const events = wrapper.emitted("cropper");
      return events ? (events.at(-1)?.[0] as CropperPayload) : undefined;
    },
    tick,
    ready: async () => {
      env.FakeCropper.instances.at(-1)?.emit("ready");
      await nextTick();
      await tick();
    },
    openMenu: async (clientX = 10, clientY = 20) => {
      await wrapper.find("div").trigger("contextmenu", { clientX, clientY });
      const handle = env.tippy.handles.at(-1);
      const container = document.createElement("div");
      document.body.appendChild(container);
      const menu = mount(handle?.props.content as Component, {
        attachTo: container
      });
      menus.push({ menu, container });
      // 长按指令的事件绑定落在渲染后的 post flush，这里冲掉再交给用例
      await flushPromises();
      return menu;
    },
    menus: () => [...env.tippy.handles],
    resize: async () => {
      env.resizeObservers.at(-1)?.callback();
      await nextTick();
    }
  };
}

/** 卸载当前用例挂载的组件与菜单，并还原时钟、画布哨兵与替身状态 */
export function unmountCropper() {
  while (mounted.length > 0) {
    const entry = mounted.pop();
    if (!entry) break;
    entry.menus.forEach(({ menu, container }) => {
      menu.unmount();
      container.remove();
    });
    entry.wrapper.unmount();
    entry.createElementSpy.mockRestore();
  }
  vi.useRealTimers();
  resetCropperMocks();
}

/** 工具栏图标（按 data-icon 定位） */
export const icon = (menu: VueWrapper, name: string) =>
  menu.find(`[data-icon="${name}"]`);

/** 工具栏全部图标的 data-icon 序列 */
export const iconNames = (menu: VueWrapper) =>
  menu.findAll("[data-icon]").map(node => node.attributes("data-icon") ?? "");

/** 菜单句柄的锚点元素（useTippy 的第一个入参是 ref） */
export const anchorOf = (handle: TippyHandle) =>
  (handle.target as Ref<Element | null>).value;

export { flushPromises };
