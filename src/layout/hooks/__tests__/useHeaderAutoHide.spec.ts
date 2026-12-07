import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, nextTick, reactive, ref } from "vue";

/** 全局存储桩：hook 经 useGlobal 读取 headerAutoHide 开关 */
const storage = reactive<{ configure: Record<string, unknown> }>({
  configure: { headerAutoHide: true }
});

vi.mock("@pureadmin/utils", async importOriginal => {
  const actual = await importOriginal<typeof import("@pureadmin/utils")>();
  return { ...actual, useGlobal: () => ({ $storage: storage }) };
});

import {
  HEADER_HIDE_OFFSET,
  HEADER_SHOW_OFFSET,
  TOGGLE_SILENCE_MS,
  useHeaderAutoHide
} from "../useHeaderAutoHide";

type Api = ReturnType<typeof useHeaderAutoHide>;

/** 可控时钟：静默窗按 Date.now 判定 */
let now = 1_700_000_000_000;
const mounted: VueWrapper[] = [];

/**
 * 滚动容器：固定头布局的滚动发生在 .app-main 内的 el-scrollbar__wrap 上。
 * inMain=false 模拟面板 / 下拉等局部滚动容器。
 */
function createScroller(className = "el-scrollbar__wrap", inMain = true) {
  const wrap = document.createElement("div");
  wrap.className = className;
  Object.defineProperties(wrap, {
    scrollTop: { configurable: true, writable: true, value: 0 },
    scrollHeight: { configurable: true, writable: true, value: 1000 }
  });
  const host = document.createElement("main");
  if (inMain) host.className = "app-main";
  host.appendChild(wrap);
  document.body.appendChild(host);
  return wrap;
}

function mountHost(enabled?: () => boolean, alwaysHide?: () => boolean) {
  let api!: Api;
  const wrapper = mount(
    defineComponent({
      setup() {
        api = useHeaderAutoHide(enabled, alwaysHide);
        return () => h("div");
      }
    })
  );
  mounted.push(wrapper);
  return api;
}

/** 改写容器内容高度（jsdom 的 scrollHeight 只读，按自有属性覆盖） */
function setContentHeight(scroller: HTMLElement, height: number) {
  Object.defineProperty(scroller, "scrollHeight", {
    configurable: true,
    writable: true,
    value: height
  });
}

/** 滚动容器滚到 top 并派发 scroll 事件（捕获型监听挂在 document 上） */
function scrollTo(scroller: HTMLElement, top: number) {
  scroller.scrollTop = top;
  scroller.dispatchEvent(new Event("scroll"));
}

/** 等隐藏态切换的静默窗生效，并把时钟推过静默窗（之后的滚动事件才参与方向判定） */
async function passSilenceWindow() {
  await nextTick();
  now += TOGGLE_SILENCE_MS + 1;
}

beforeEach(() => {
  vi.spyOn(Date, "now").mockImplementation(() => now);
});

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount());
  vi.restoreAllMocks();
  document.body.innerHTML = "";
  storage.configure = { headerAutoHide: true };
});

describe("顶栏滚动自动隐藏：方向与阈值", () => {
  it("下滚越过隐藏阈值才隐藏；未越过保持显示", () => {
    const api = mountHost();
    const wrap = createScroller();

    scrollTo(wrap, HEADER_HIDE_OFFSET - 10);
    expect(api.hidden.value).toBe(false);
    expect(api.scrollTop.value).toBe(HEADER_HIDE_OFFSET - 10);

    scrollTo(wrap, HEADER_HIDE_OFFSET + 10);
    expect(api.hidden.value).toBe(true);
  });

  it("隐藏后上滚超过恢复阈值即恢复", async () => {
    const api = mountHost();
    const wrap = createScroller();
    scrollTo(wrap, 300);
    expect(api.hidden.value).toBe(true);
    await passSilenceWindow();

    scrollTo(wrap, 300 - HEADER_SHOW_OFFSET + 2);
    expect(api.hidden.value).toBe(true);

    // 上一次事件已把基准更新到 290：回滚量相对最新基准计算
    scrollTo(wrap, 300 - 2 * HEADER_SHOW_OFFSET);
    expect(api.hidden.value).toBe(false);
  });

  it("auto-scroll：任意方向都隐藏，上滚不恢复，回到顶部才恢复", async () => {
    const api = mountHost(undefined, () => true);
    const wrap = createScroller();
    scrollTo(wrap, 300);
    await passSilenceWindow();

    scrollTo(wrap, 100);
    expect(api.hidden.value).toBe(true);

    scrollTo(wrap, HEADER_SHOW_OFFSET);
    expect(api.hidden.value).toBe(false);
  });

  it("回到顶部无条件显示，且不受静默窗影响", async () => {
    const api = mountHost();
    const wrap = createScroller();
    scrollTo(wrap, 300);
    await nextTick();

    scrollTo(wrap, 0);

    expect(api.hidden.value).toBe(false);
  });
});

describe("顶栏滚动自动隐藏：伪滚动事件的过滤", () => {
  it("静默窗内的滚动事件只更新基准，不作方向判定", async () => {
    const api = mountHost();
    const wrap = createScroller();
    scrollTo(wrap, 300);
    await nextTick();

    // 静默窗内：看似上滚，不恢复
    scrollTo(wrap, 100);
    expect(api.hidden.value).toBe(true);

    // 窗口过后以静默期内更新的基准（100）判定方向
    now += TOGGLE_SILENCE_MS + 1;
    scrollTo(wrap, HEADER_HIDE_OFFSET + 5);
    expect(api.hidden.value).toBe(true);
    scrollTo(wrap, HEADER_HIDE_OFFSET - 10);
    expect(api.hidden.value).toBe(false);
  });

  it("容器内容高度变化（浏览器钳制 scrollTop）不触发方向判定", async () => {
    const api = mountHost();
    const wrap = createScroller();
    scrollTo(wrap, 300);
    await passSilenceWindow();

    // 隐藏后内容区让位、高度收缩，scrollTop 被钳制：看似上滚
    setContentHeight(wrap, 500);
    scrollTo(wrap, 250);
    expect(api.hidden.value).toBe(true);

    // 高度稳定后的真实上滚才恢复
    scrollTo(wrap, 230);
    expect(api.hidden.value).toBe(false);
  });

  it("未知容器视为「从顶部开始」：首次下滚越过阈值即隐藏", () => {
    const api = mountHost();
    const wrap = createScroller();

    scrollTo(wrap, HEADER_HIDE_OFFSET + 10);

    expect(api.hidden.value).toBe(true);
  });

  it("各滚动容器的方向基准相互独立", async () => {
    const api = mountHost();
    const first = createScroller();
    const second = createScroller();
    scrollTo(first, 300);
    expect(api.hidden.value).toBe(true);
    await passSilenceWindow();

    // 第二个容器首次滚动：按「从顶部开始」判定，未越过阈值不改变状态
    scrollTo(second, HEADER_HIDE_OFFSET - 10);
    expect(api.hidden.value).toBe(true);

    // 第一个容器的基准未被第二个容器污染
    scrollTo(first, 280);
    expect(api.hidden.value).toBe(false);
  });
});

describe("顶栏滚动自动隐藏：开关与滚动源", () => {
  it("开关关闭时不隐藏；关闭开关让已隐藏的顶栏复位", async () => {
    const flag = ref(false);
    const api = mountHost(() => flag.value);
    const wrap = createScroller();

    scrollTo(wrap, 300);
    expect(api.hidden.value).toBe(false);

    flag.value = true;
    await nextTick();
    scrollTo(wrap, 320);
    expect(api.hidden.value).toBe(true);

    flag.value = false;
    await nextTick();
    expect(api.hidden.value).toBe(false);
    expect(api.isEnabled.value).toBe(false);
  });

  it("未传开关回调时读界面偏好的 headerAutoHide", () => {
    storage.configure = { headerAutoHide: false };
    const api = mountHost();
    const wrap = createScroller();

    scrollTo(wrap, 300);
    expect(api.isEnabled.value).toBe(false);
    expect(api.hidden.value).toBe(false);
  });

  it("只响应主内容容器与文档：面板 / 下拉等局部滚动不参与", () => {
    const api = mountHost();
    const panelScroller = createScroller("el-scrollbar__wrap", false);
    const plain = createScroller("some-list", true);

    scrollTo(panelScroller, 300);
    scrollTo(plain, 300);

    expect(api.scrollTop.value).toBe(0);
    expect(api.hidden.value).toBe(false);
  });

  it("文档级滚动参与判定", () => {
    const api = mountHost();

    document.dispatchEvent(new Event("scroll"));

    expect(api.scrollTop.value).toBe(window.scrollY);
    expect(api.hidden.value).toBe(false);
  });

  it("卸载时复位隐藏态", () => {
    const api = mountHost();
    const wrap = createScroller();
    scrollTo(wrap, 300);
    expect(api.hidden.value).toBe(true);

    mounted.splice(0).forEach(wrapper => wrapper.unmount());

    expect(api.hidden.value).toBe(false);
  });
});
