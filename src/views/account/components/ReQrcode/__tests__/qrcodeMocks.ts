import { vi } from "vitest";

/**
 * ReQrcode 挂载测试的环境替身。
 *
 * 只替换组件之外的依赖：二维码库（qrcode 依赖真实画布实现）、画布上下文与导出
 * （jsdom 没有画布实现，getContext / toDataURL 恒为 null）、图片加载（jsdom 不
 * 加载图片）。组件自身的时序（nextTick、异步渲染、watch）走真实实现。
 *
 * 使用方 spec 必须把本模块放在第一条 import，确保替身先于组件模块登记。
 */

/** 二维码模块数：真实库按内容算，这里固定，画布尺寸 = 模块数 × 缩放 */
const MODULES = 25;

/** toCanvas 的调用入参：目标画布 / 内容 / 渲染选项 */
export type CanvasCall = [HTMLCanvasElement, string, Record<string, unknown>?];

/** toDataURL 的调用入参：内容 / 渲染选项 */
export type DataUrlCall = [string, Record<string, unknown>?];

/** 二维绘图上下文替身：记录 logo 合成用到的调用 */
export interface FakeContext2D {
  beginPath: ReturnType<typeof vi.fn>;
  moveTo: ReturnType<typeof vi.fn>;
  arcTo: ReturnType<typeof vi.fn>;
  closePath: ReturnType<typeof vi.fn>;
  fill: ReturnType<typeof vi.fn>;
  drawImage: ReturnType<typeof vi.fn>;
  createPattern: ReturnType<typeof vi.fn>;
}

/** 一块画布的替身记录（首次取上下文或导出时登记） */
export interface CanvasRecord {
  element: HTMLCanvasElement;
  /** 方法调用记录 */
  context: FakeContext2D;
  /** 组件实际拿到的上下文对象：属性赋值（fillStyle 等）落在这里 */
  exposed: CanvasRenderingContext2D;
  /** toDataURL 的返回值 */
  dataUrl: string;
}

/** 待加载的 logo 图片：jsdom 不加载图片，由用例调 load() 模拟加载完成 */
export class FakeImage {
  static instances: FakeImage[] = [];
  onload: ((event: Event) => void) | null = null;
  src = "";
  private readonly attributes = new Map<string, string>();

  constructor() {
    FakeImage.instances.push(this);
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  load() {
    this.onload?.(new Event("load"));
  }
}

/** 二维码库替身：交出调用记录，默认实现由 setupQrcodeEnv 补上 */
const env = vi.hoisted(() => ({
  toCanvas:
    vi.fn<
      (
        canvas: HTMLCanvasElement,
        text: string,
        options?: Record<string, unknown>
      ) => Promise<void>
    >(),
  toDataURL:
    vi.fn<
      (text: string, options?: Record<string, unknown>) => Promise<string>
    >()
}));

vi.mock("qrcode", () => ({
  default: env,
  toCanvas: env.toCanvas,
  toDataURL: env.toDataURL
}));

/** 二维码库替身（hoisted 变量不能直接导出，经函数交出） */
export const qrcodeEnv = () => env;

/** 已登记的画布记录（按首次使用顺序） */
const records: CanvasRecord[] = [];

/** 取（或登记）某画布的替身记录 */
const recordOf = (canvas: HTMLCanvasElement): CanvasRecord => {
  let record = records.find(item => item.element === canvas);
  if (!record) {
    const context: FakeContext2D = {
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      arcTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      drawImage: vi.fn(),
      createPattern: vi.fn()
    };
    record = {
      element: canvas,
      context,
      // 上下文替身与组件见到的对象是同一个：方法引用复制过去，属性赋值留在其上
      exposed: Object.assign(Object.create(null), context),
      dataUrl: `data:image/png;base64,canvas-${records.length + 1}`
    };
    records.push(record);
  }
  return record;
};

/** 已登记的画布记录 */
export const canvasRecords = (): CanvasRecord[] => [...records];

/** 某画布的替身记录（未登记返回 undefined） */
export const findRecord = (
  canvas: HTMLCanvasElement
): CanvasRecord | undefined => records.find(item => item.element === canvas);

/**
 * 就位环境替身（每个用例开头调用）：清空记录、给二维码库与画布补默认实现。
 * 画布方法挂在原型上，由全局 afterEach 的 restoreAllMocks 还原。
 */
export function setupQrcodeEnv() {
  records.length = 0;
  FakeImage.instances = [];

  // 真实渲染器把画布设为「模块数 × 缩放」的正方形，未指定缩放时按 4
  env.toCanvas.mockImplementation(
    async (canvas, _text, options?: Record<string, unknown>) => {
      const scale = typeof options?.scale === "number" ? options.scale : 4;
      canvas.width = MODULES * scale;
      canvas.height = MODULES * scale;
    }
  );
  env.toDataURL.mockImplementation(
    async (text, options?: Record<string, unknown>) =>
      `data:image/png;base64,${encodeURIComponent(text)}@${String(options?.width ?? 0)}`
  );

  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (this: HTMLCanvasElement) {
      return recordOf(this).exposed;
    }
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(
    function (this: HTMLCanvasElement) {
      return recordOf(this).dataUrl;
    }
  );
  vi.stubGlobal("Image", FakeImage);
}
