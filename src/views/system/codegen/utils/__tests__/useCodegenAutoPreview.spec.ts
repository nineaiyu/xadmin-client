import { mount } from "@vue/test-utils";
import { computed, defineComponent, h, nextTick, ref, type Ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCodegenAutoPreview } from "../useCodegenAutoPreview";

/** 实时预览防抖窗口 */
const DEBOUNCE = 600;

function mountAutoPreview(initialPreviewed = true) {
  const mode = ref<"single" | "batch">("single");
  const signature = ref("a");
  const payloadSignature = computed(() => signature.value);
  const hasPreviewed = ref(initialPreviewed);
  const runPreview = vi.fn(() => Promise.resolve());
  let autoPreview!: Ref<boolean>;

  const Page = defineComponent({
    name: "AutoPreviewHost",
    setup() {
      autoPreview = useCodegenAutoPreview({
        mode,
        payloadSignature,
        hasPreviewed,
        runPreview
      }).autoPreview;
      return () => h("div");
    }
  });
  const wrapper = mount(Page);
  return {
    wrapper,
    mode,
    signature,
    hasPreviewed,
    runPreview,
    setAutoPreview: (value: boolean) => {
      autoPreview.value = value;
    }
  };
}

describe("代码生成实时预览防抖", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("未手动预览过时，表单变化不自动请求", async () => {
    const page = mountAutoPreview(false);
    page.signature.value = "b";
    await nextTick();
    vi.advanceTimersByTime(DEBOUNCE);
    expect(page.runPreview).not.toHaveBeenCalled();
  });

  it("防抖窗口内的连续变更只发一次预览", async () => {
    const page = mountAutoPreview();
    page.signature.value = "b";
    await nextTick();
    page.signature.value = "c";
    await nextTick();
    vi.advanceTimersByTime(DEBOUNCE);
    expect(page.runPreview).toHaveBeenCalledTimes(1);
  });

  it("切到批量模式后窗口内的定时器被清掉，不再发单模型预览", async () => {
    const page = mountAutoPreview();
    page.signature.value = "b";
    await nextTick();
    page.mode.value = "batch";
    await nextTick();
    vi.advanceTimersByTime(DEBOUNCE);
    expect(page.runPreview).not.toHaveBeenCalled();
  });

  it("关掉实时预览开关后不再自动请求", async () => {
    const page = mountAutoPreview();
    page.setAutoPreview(false);
    page.signature.value = "b";
    await nextTick();
    vi.advanceTimersByTime(DEBOUNCE);
    expect(page.runPreview).not.toHaveBeenCalled();
  });

  it("卸载后不再发预览请求", async () => {
    const page = mountAutoPreview();
    page.signature.value = "b";
    await nextTick();
    page.wrapper.unmount();
    vi.advanceTimersByTime(DEBOUNCE);
    expect(page.runPreview).not.toHaveBeenCalled();
  });
});
