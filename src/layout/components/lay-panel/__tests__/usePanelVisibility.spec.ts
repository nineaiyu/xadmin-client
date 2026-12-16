import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  focusTrapOptions: null as null | {
    initialFocus?: string;
    onEscape?: () => void;
  },
  outsideHandler: null as null | ((event: MouseEvent) => void),
  emitterOn: vi.fn(),
  emitterOff: vi.fn(),
  ensurePreferenceBaseline: vi.fn(),
  mounted: [] as Array<() => void>,
  unmounted: [] as Array<() => void>
}));

vi.mock("vue", async () => {
  const actual = await vi.importActual<typeof import("vue")>("vue");
  return {
    ...actual,
    onMounted: (fn: () => void) => mocks.mounted.push(fn),
    onBeforeUnmount: (fn: () => void) => mocks.unmounted.push(fn)
  };
});

vi.mock("@/hooks/useFocusTrap", () => ({
  useFocusTrap: (
    _target: unknown,
    _active: unknown,
    options: { initialFocus?: string; onEscape?: () => void }
  ) => {
    mocks.focusTrapOptions = options;
  }
}));

vi.mock("@vueuse/core", () => ({
  onClickOutside: (_target: unknown, handler: (event: MouseEvent) => void) => {
    mocks.outsideHandler = handler;
  }
}));

vi.mock("@/utils/mitt", () => ({
  emitter: { on: mocks.emitterOn, off: mocks.emitterOff }
}));

vi.mock("@/store/modules/siteConfig", () => ({
  useSiteConfigStoreHook: () => ({
    ensurePreferenceBaseline: mocks.ensurePreferenceBaseline
  })
}));

import { usePanelVisibility } from "../usePanelVisibility";

function setup() {
  mocks.focusTrapOptions = null;
  mocks.outsideHandler = null;
  mocks.mounted.length = 0;
  mocks.unmounted.length = 0;
  return usePanelVisibility();
}

/** 合成点击事件：composedPath 由用例决定，用于区分「弹层内点击」 */
function mouseEvent(clientX: number, path: HTMLElement[] = []) {
  const event = new MouseEvent("click", { clientX });
  Object.defineProperty(event, "composedPath", { value: () => path });
  return event;
}

/** 可见弹层：jsdom 的 getBoundingClientRect 恒为 0，需显式给宽度才算「打开」 */
function appendVisiblePopup(className: string) {
  const el = document.createElement("div");
  el.className = className;
  el.getBoundingClientRect = () => ({ width: 200 }) as DOMRect;
  document.body.appendChild(el);
  return el;
}

function appendShortcutRecorder() {
  const el = document.createElement("input");
  el.className = "shortcut-input__trigger is-recording";
  document.body.appendChild(el);
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("usePanelVisibility", () => {
  it("默认关闭，且把面板头部按钮作为焦点圈定的初始焦点", () => {
    const { show } = setup();
    expect(show.value).toBe(false);
    expect(mocks.focusTrapOptions?.initialFocus).toBe(
      ".lay-panel__header button"
    );
  });

  it("Esc 在快捷键录制中让给录制控件（不关闭面板）", () => {
    const { show } = setup();
    show.value = true;
    appendShortcutRecorder();
    mocks.focusTrapOptions?.onEscape?.();
    expect(show.value).toBe(true);
  });

  it("Esc 在弹层可见时先交给弹层（不关闭面板）", () => {
    const { show } = setup();
    show.value = true;
    appendVisiblePopup("el-popper");
    mocks.focusTrapOptions?.onEscape?.();
    expect(show.value).toBe(true);
  });

  it("Esc 无干扰时关闭面板", () => {
    const { show } = setup();
    show.value = true;
    mocks.focusTrapOptions?.onEscape?.();
    expect(show.value).toBe(false);
  });

  it("点击遮罩关闭面板", () => {
    const { show, closeByMask } = setup();
    show.value = true;
    closeByMask();
    expect(show.value).toBe(false);
  });

  it("面板外点击：命中 teleport 弹层时忽略（不连带关闭面板）", () => {
    const { show } = setup();
    show.value = true;
    const popup = document.createElement("div");
    popup.className = "el-popper";
    mocks.outsideHandler?.(mouseEvent(0, [popup]));
    expect(show.value).toBe(true);
  });

  it("面板外点击：坐标落在面板右侧不关闭，落在面板左侧才关闭", () => {
    const { show, target } = setup();
    const panel = document.createElement("div");
    Object.defineProperty(panel, "offsetLeft", { value: 100 });
    target.value = panel;
    show.value = true;

    mocks.outsideHandler?.(mouseEvent(150));
    expect(show.value).toBe(true);

    mocks.outsideHandler?.(mouseEvent(50));
    expect(show.value).toBe(false);
  });

  it("openPanel 打开时兜底同步基线；卸载时解绑公共事件", () => {
    const { show } = setup();
    mocks.mounted.forEach(fn => fn());

    const handler = mocks.emitterOn.mock.calls[0][1] as () => void;
    handler();

    expect(mocks.ensurePreferenceBaseline).toHaveBeenCalledOnce();
    expect(show.value).toBe(true);

    mocks.unmounted.forEach(fn => fn());
    expect(mocks.emitterOff).toHaveBeenCalledWith("openPanel");
  });
});
