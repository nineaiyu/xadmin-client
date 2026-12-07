import { vi, type Mock } from "vitest";

/**
 * ReCropper 挂载测试的环境替身。
 *
 * 只替换组件之外的依赖：裁剪引擎（cropperjs 依赖真实布局与画布）、右键菜单
 * （vue-tippy：浮层定位依赖 popper，替身交出 show / destroy 以便模拟）、
 * 工具栏内联 svg（测试环境没有 svg 组件化加载器）、上传组件与容器尺寸观察。
 * 长按指令、事件绑定与防抖 / 延时走真实实现；FileReader 的读取走 jsdom 实现，
 * 但事件派发时序改成浏览器语义（见下方 BrowserFileReader）。
 *
 * 使用方 spec 必须把本模块放在第一条 import，确保替身先于组件模块登记。
 */

/** cropperjs 事件回调名（组件注册到实例选项上的四个） */
export type CropperEvent = "ready" | "crop" | "zoom" | "cropmove";

/** 引擎方法调用记录 */
export type EngineCall = { method: string; args: unknown[] };

/** 裁剪引擎替身的实例面：用例经此读取构造参数、方法调用并触发事件回调 */
export interface CropperEngine {
  element: HTMLImageElement;
  options: Record<string, unknown>;
  calls: EngineCall[];
  /** 触发组件注册在实例选项上的事件回调 */
  emit(name: CropperEvent): void;
  /** 某个方法截至目前的全部调用入参 */
  argsOf(method: string): unknown[][];
}

/** 画布导出入口：回调 + mime + 质量（与 HTMLCanvasElement.toBlob 同形） */
export type ToBlob = (
  callback: BlobCallback,
  type?: string,
  quality?: number
) => void;

/** 裁剪画布的替身：toBlob 记录入参并按给定 mime 产出一个 Blob */
export interface FakeCanvas {
  width: number;
  height: number;
  toBlob: Mock<ToBlob>;
}

/** 右键菜单替身的一次 useTippy 句柄 */
export interface TippyHandle {
  target: unknown;
  /** 首次入参与后续 setProps 的合并结果 */
  props: Record<string, unknown>;
  /** 真实实现的 state：show 同步置 isVisible，过渡结束才置 isShown */
  state: { value: Record<string, boolean> };
  show: ReturnType<typeof vi.fn>;
  hide: ReturnType<typeof vi.fn>;
  setProps: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
}

/** 容器尺寸观察的登记项 */
export interface ResizeObserverEntry {
  target: unknown;
  callback: () => void;
}

const stubs = () => import("./cropperStubs");

const env = vi.hoisted(() => {
  /** 裁剪引擎替身：记录构造参数与方法调用，事件回调由用例触发 */
  class FakeCropper {
    static instances: CropperEngine[] = [];
    calls: EngineCall[] = [];

    constructor(
      public element: HTMLImageElement,
      public options: Record<string, unknown>
    ) {
      FakeCropper.instances.push(this);
    }

    record(method: string, args: unknown[] = []) {
      this.calls.push({ method, args });
    }

    reset() {
      this.record("reset");
    }

    move(x: number, y: number) {
      this.record("move", [x, y]);
    }

    scaleX(value: number) {
      this.record("scaleX", [value]);
    }

    scaleY(value: number) {
      this.record("scaleY", [value]);
    }

    rotate(value: number) {
      this.record("rotate", [value]);
    }

    zoom(value: number) {
      this.record("zoom", [value]);
    }

    destroy() {
      this.record("destroy");
    }

    getCroppedCanvas(options: unknown) {
      this.record("getCroppedCanvas", [options]);
      return env.canvas.cropped;
    }

    /** 触发组件注册在实例选项上的事件回调 */
    emit(name: CropperEvent) {
      const handler = this.options[name] as (() => void) | undefined;
      handler?.();
    }

    /** 某个方法截至目前的全部调用入参 */
    argsOf(method: string) {
      return this.calls
        .filter(call => call.method === method)
        .map(call => call.args);
    }
  }

  return {
    FakeCropper,
    /** getCroppedCanvas 的返回值（由夹具每次挂载时赋值） */
    canvas: { cropped: null as FakeCanvas | null },
    /** 每次 useTippy 的句柄，按创建顺序；visibleOnShow=false 模拟 show 后浮层仍不可见 */
    tippy: { handles: [] as TippyHandle[], visibleOnShow: true },
    /** 容器尺寸观察的登记项 */
    resizeObservers: [] as ResizeObserverEntry[],
    downloadByBase64: vi.fn()
  };
});

/** 读取环境替身的可变状态与替身类 */
export const cropperEnv = () => env;

vi.mock("cropperjs", () => ({ default: env.FakeCropper }));

vi.mock("vue-tippy", async () => ({
  directive: (await stubs()).tippyDirective,
  useTippy: (target: unknown, options: Record<string, unknown>) => {
    const state = {
      value: {
        isEnabled: true,
        isVisible: false,
        isDestroyed: false,
        isMounted: false,
        isShown: false
      }
    };
    const handle: TippyHandle = {
      target,
      props: { ...options },
      state,
      show: vi.fn(() => {
        if (env.tippy.visibleOnShow) state.value.isVisible = true;
      }),
      hide: vi.fn(() => {
        state.value.isVisible = false;
      }),
      setProps: vi.fn((partial: Record<string, unknown>) => {
        Object.assign(handle.props, partial);
      }),
      destroy: vi.fn()
    };
    env.tippy.handles.push(handle);
    return handle;
  }
}));

vi.mock("../src/svg", async () => (await stubs()).cropperIconStubs);

vi.mock("element-plus", async importOriginal => ({
  ...(await importOriginal<typeof import("element-plus")>()),
  ElUpload: (await stubs()).StubUpload
}));

vi.mock("@pureadmin/utils", async importOriginal => ({
  ...(await importOriginal<typeof import("@pureadmin/utils")>()),
  useResizeObserver: (target: unknown, callback: () => void) => {
    env.resizeObservers.push({ target, callback });
    return () => undefined;
  },
  downloadByBase64: env.downloadByBase64
}));

const JsdomFileReader = globalThis.FileReader;

/**
 * FileReader 的浏览器语义替身：读取仍走 jsdom 实现，只改事件派发时序。
 *
 * jsdom 把 load 与 loadend 放在同一个任务回调里连续派发，中途不清微任务队列；
 * 浏览器在每次事件回调返回后都会清一次。「上传换图」依赖后者：load 回调写入
 * 新源触发的渲染刷新先于 loadend 派发，重建引擎时新图片元素已经就位——按
 * jsdom 的时序会拿到空元素，与真实浏览器不符（E2E cropper 已在双浏览器实证）。
 */
class BrowserFileReader {
  private readonly reader = new JsdomFileReader();

  result: string | ArrayBuffer | null = null;
  onload: ((event: ProgressEvent<FileReader>) => void) | null = null;
  onloadend: ((event: ProgressEvent<FileReader>) => void) | null = null;
  onerror: ((event: ProgressEvent<FileReader>) => void) | null = null;

  constructor() {
    const progress = (event: Event) => event as ProgressEvent<FileReader>;
    this.reader.addEventListener("load", event => {
      this.result = this.reader.result;
      this.onload?.(progress(event));
      // 回调返回后先清微任务队列，再派发 loadend
      queueMicrotask(() => this.onloadend?.(progress(event)));
    });
    this.reader.addEventListener("error", event => {
      this.onerror?.(progress(event));
    });
  }

  readAsDataURL(blob: Blob) {
    this.reader.readAsDataURL(blob);
  }
}

const installFileReaderShim = () =>
  vi.stubGlobal("FileReader", BrowserFileReader);

installFileReaderShim();

/** 用例间清理：引擎实例、菜单句柄、尺寸观察与画布，并复位 FileReader 替身 */
export function resetCropperMocks() {
  installFileReaderShim();
  env.FakeCropper.instances.length = 0;
  env.canvas.cropped = null;
  env.tippy.handles.length = 0;
  env.tippy.visibleOnShow = true;
  env.resizeObservers.length = 0;
  env.downloadByBase64.mockReset();
}
