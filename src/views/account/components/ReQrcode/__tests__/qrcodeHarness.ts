// 必须位于首行：先登记环境替身，再加载二维码组件
import "./qrcodeMocks";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, type Directive } from "vue";

import ReQrcode from "../src/index";
import {
  canvasRecords,
  findRecord,
  qrcodeEnv,
  FakeImage,
  type CanvasCall,
  type CanvasRecord,
  type DataUrlCall
} from "./qrcodeMocks";

/** v-loading 指令桩：把绑定值写进 data-loading，供用例断言加载态 */
const loadingDirective: Directive<HTMLElement, boolean> = {
  mounted: (el, binding) =>
    el.setAttribute("data-loading", String(binding.value)),
  updated: (el, binding) =>
    el.setAttribute("data-loading", String(binding.value))
};

/** 线下图标替身（应用里全局注册的 IconifyIconOffline）：记录尺寸与颜色 */
const IconStub = defineComponent({
  name: "IconifyIconOffline",
  props: {
    icon: { type: [String, Object], default: "" },
    width: { type: [Number, String], default: "" },
    color: { type: String, default: "" }
  },
  setup: props => () =>
    h("i", {
      "data-icon": "refresh",
      "data-width": props.width,
      "data-color": props.color
    })
});

export interface QrcodeFixture {
  wrapper: VueWrapper;
  /** 渲染目标：canvas 或 img 元素 */
  target: () => HTMLCanvasElement | HTMLImageElement;
  /** 某画布的替身记录（未登记返回 undefined） */
  recordOf: (
    canvas: HTMLCanvasElement | HTMLImageElement
  ) => CanvasRecord | undefined;
  /** 全部画布记录（按首次使用顺序） */
  records: () => CanvasRecord[];
  /** done 事件的全部载荷 */
  done: () => unknown[];
  /** v-loading 的当前绑定值 */
  loading: () => string;
  /** 二维码库 toCanvas 的全部调用（量原始宽度一次 + 正式渲染一次） */
  canvasCalls: () => CanvasCall[];
  /** 二维码库 toDataURL 的全部调用 */
  dataUrlCalls: () => DataUrlCall[];
  /** 已创建的 logo 图片 */
  logoImages: () => FakeImage[];
}

const mounted: VueWrapper[] = [];

/** 挂载二维码组件：text 缺省为 "abc"（短内容 → 高容错率） */
export function mountQrcode(
  props: Record<string, unknown> = {}
): QrcodeFixture {
  const wrapper = mount(ReQrcode, {
    props: { text: "abc", ...props },
    global: {
      directives: { loading: loadingDirective },
      components: { IconifyIconOffline: IconStub }
    }
  });
  mounted.push(wrapper);
  // 只交出本组件之后创建的 logo 图片（同一用例可以挂多个组件）
  const imageStart = FakeImage.instances.length;
  // 组件根是 Fragment（$el 为锚点文本节点）：容器、渲染目标都按选择器定位
  const root = () => wrapper.find(".qrcode");
  return {
    wrapper,
    target: () =>
      root().find("canvas, img").element as
        HTMLCanvasElement | HTMLImageElement,
    recordOf: canvas =>
      canvas instanceof HTMLCanvasElement ? findRecord(canvas) : undefined,
    records: canvasRecords,
    done: () => wrapper.emitted("done") ?? [],
    loading: () => root().attributes("data-loading") ?? "",
    canvasCalls: () => qrcodeEnv().toCanvas.mock.calls,
    dataUrlCalls: () => qrcodeEnv().toDataURL.mock.calls,
    logoImages: () => FakeImage.instances.slice(imageStart)
  };
}

/** 卸载当前用例挂载的组件 */
export function unmountAll() {
  while (mounted.length > 0) mounted.pop()?.unmount();
}

export { flushPromises };
