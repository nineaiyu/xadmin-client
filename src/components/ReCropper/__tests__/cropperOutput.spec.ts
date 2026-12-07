// 必须位于首行：先登记环境替身，再加载夹具与组件
import "./cropperMocks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountCropper, unmountCropper } from "./cropperHarness";

afterEach(() => {
  unmountCropper();
});

describe("ReCropper 裁剪产出", () => {
  it("载荷：base64 / blob / 尺寸信息；getCroppedCanvas 收到 canvasOption", async () => {
    const bar = await mountCropper({
      props: { canvasOption: { maxWidth: 300 } },
      canvas: { width: 300, height: 200 }
    });
    await bar.ready();
    const [payload] = bar.cropEvents()[0];

    expect(bar.engine().argsOf("getCroppedCanvas")).toEqual([
      [{ maxWidth: 300 }]
    ]);
    expect(payload.base64).toMatch(/^data:image\/png;base64,/);
    expect(payload.blob).toBeInstanceOf(Blob);
    expect(payload.info).toEqual({
      size: payload.blob.size,
      width: 300,
      height: 200
    });
  });

  it("缺省口径：画布上限 1280×960、PNG、质量 0.98，原样传给导出", async () => {
    const bar = await mountCropper();
    await bar.ready();

    expect(bar.engine().argsOf("getCroppedCanvas")).toEqual([
      [{ maxHeight: 1280, maxWidth: 960 }]
    ]);
    expect(bar.canvas.toBlob).toHaveBeenCalledWith(
      expect.any(Function),
      "image/png",
      0.98
    );
  });

  it("quality / type 透传；quality=0 按像素量选压缩档", async () => {
    const explicit = await mountCropper({
      props: { quality: 0.5, type: "image/webp" }
    });
    await explicit.ready();
    expect(explicit.canvas.toBlob).toHaveBeenCalledWith(
      expect.any(Function),
      "image/webp",
      0.5
    );
    unmountCropper();

    // 120 万像素：超过 100 万档，落到 0.6 的 jpeg
    const adaptive = await mountCropper({
      props: { quality: 0 },
      canvas: { width: 1200, height: 1000 }
    });
    await adaptive.ready();
    expect(adaptive.canvas.toBlob).toHaveBeenCalledWith(
      expect.any(Function),
      "image/jpeg",
      0.6
    );
  });

  it("圆形裁剪：新建画布按内切圆导出，产出来自圆形画布", async () => {
    const bar = await mountCropper({ props: { circled: true } });
    await bar.ready();
    const { context } = bar.rounded;

    expect(bar.rounded.width).toBe(960);
    expect(bar.rounded.height).toBe(960);
    expect(bar.rounded.getContext).toHaveBeenCalledWith("2d");
    expect(context.drawImage).toHaveBeenCalledWith(bar.canvas, 0, 0, 960, 960);
    expect(context.globalCompositeOperation).toBe("destination-in");
    expect(context.arc).toHaveBeenCalledWith(
      480,
      480,
      480,
      0,
      2 * Math.PI,
      true
    );
    expect(context.fill).toHaveBeenCalledOnce();

    expect(bar.canvas.toBlob).not.toHaveBeenCalled();
    expect(bar.rounded.toBlob).toHaveBeenCalledOnce();
    expect(bar.cropEvents()[0][0].blob.size).toBe("rounded".length);
  });

  it("非圆形：直接导出裁剪画布，不新建画布", async () => {
    const bar = await mountCropper();
    await bar.ready();

    expect(bar.rounded.toBlob).not.toHaveBeenCalled();
    expect(bar.cropEvents()[0][0].blob.size).toBe("crop".length);
  });

  it("实时预览关闭：就绪与裁剪事件都不产出；图片显示与 readied 照常", async () => {
    const bar = await mountCropper({ props: { realTimePreview: false } });
    await bar.ready();
    for (const name of ["crop", "zoom", "cropmove"] as const) {
      bar.engine().emit(name);
    }
    await bar.tick(400);

    expect(bar.cropEvents()).toEqual([]);
    expect(bar.img().isVisible()).toBe(true);
    expect(bar.wrapper.emitted("readied")).toHaveLength(1);
  });

  it("就绪的首帧立即产出；裁剪类事件 80ms 内合并为一次", async () => {
    const bar = await mountCropper();
    const crops = () => bar.engine().argsOf("getCroppedCanvas").length;

    bar.engine().emit("ready");
    bar.engine().emit("crop");
    bar.engine().emit("zoom");
    bar.engine().emit("cropmove");
    await bar.tick(79);
    expect(crops()).toBe(1);

    await bar.tick(1);
    expect(crops()).toBe(2);

    bar.engine().emit("crop");
    bar.engine().emit("cropmove");
    await bar.tick(80);
    expect(crops()).toBe(3);
  });

  it("画布导出返回 null（不支持该 mime 等）：不产出", async () => {
    const bar = await mountCropper();
    bar.canvas.toBlob.mockImplementation(() => undefined);
    await bar.ready();

    expect(bar.cropEvents()).toEqual([]);
  });

  it("读取裁剪结果失败：发出 error 事件、不产出", async () => {
    // FileReader 的读取失败在 jsdom 里造不出来：换成异步回调 onerror 的替身
    class FailingReader {
      result: string | null = null;
      onload: (() => void) | null = null;
      onloadend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        // 真实实现的回调是异步的：组件在发起读取之后才挂上处理器
        setTimeout(() => this.onerror?.(), 0);
      }
    }
    vi.stubGlobal("FileReader", FailingReader);
    try {
      const bar = await mountCropper();
      await bar.ready();

      expect(bar.cropEvents()).toEqual([]);
      expect(bar.wrapper.emitted("error")).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("每次产出覆盖上一帧：后一帧的 base64 即对外暴露的当前结果", async () => {
    const bar = await mountCropper();
    await bar.ready();
    bar.canvas.toBlob.mockImplementation(
      (callback: BlobCallback, type?: string) =>
        callback(new Blob(["second"], { type }))
    );
    bar.engine().emit("crop");
    await bar.tick(80);

    expect(bar.cropEvents()).toHaveLength(2);
    expect(bar.lastCrop()?.blob.size).toBe("second".length);
  });
});
