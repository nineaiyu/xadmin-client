import { describe, expect, it, vi } from "vitest";

import {
  buildImageStyle,
  buildWrapperStyle,
  getRoundedCanvas,
  resolveImageQuality
} from "../src/utils";

const canvas = (width: number, height: number) =>
  ({ width, height }) as HTMLCanvasElement;

describe("ReCropper 纯逻辑", () => {
  it("quality 显式传入时不改写 type/quality", () => {
    expect(resolveImageQuality(canvas(100, 100), 0.8, "image/webp")).toEqual({
      quality: 0.8,
      type: "image/webp"
    });
  });

  it("quality=0 按像素量选择压缩档（越大越狠）", () => {
    expect(resolveImageQuality(canvas(100, 100), 0, "image/png")).toEqual({
      quality: 1,
      type: "image/png"
    });
    const medium = resolveImageQuality(canvas(800, 800), 0, "image/png");
    expect(medium.type).toBe("image/jpeg");
    expect(medium.quality).toBeLessThan(1);
    const huge = resolveImageQuality(canvas(4000, 4000), 0, "image/png");
    expect(huge.quality).toBe(0.2);
  });

  it("图片样式保留高度并叠加调用方覆盖", () => {
    expect(
      buildImageStyle(120, { maxWidth: "50%", objectFit: "cover" })
    ).toMatchObject({ height: 120, maxWidth: "50%", objectFit: "cover" });
  });

  it("容器样式：高度归一为像素行高（数值与带单位字符串同义）", () => {
    expect(buildWrapperStyle(360)).toEqual({ height: "360px" });
    expect(buildWrapperStyle("240px")).toEqual({ height: "240px" });
  });

  it("圆形裁剪：新建同尺寸画布，先铺原图再以内切圆做 destination-in", () => {
    const context = {
      imageSmoothingEnabled: false,
      globalCompositeOperation: "source-over",
      drawImage: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn()
    };
    // jsdom 没有画布实现：在真实 canvas 元素上补出上下文
    const created = document.createElement("canvas");
    Object.defineProperty(created, "getContext", { value: () => context });
    const source = canvas(120, 80);
    const createElement = vi
      .spyOn(document, "createElement")
      .mockReturnValue(created);

    const rounded = getRoundedCanvas(source);

    expect(rounded).toBe(created);
    expect(created.width).toBe(120);
    expect(created.height).toBe(80);
    expect(context.imageSmoothingEnabled).toBe(true);
    expect(context.drawImage).toHaveBeenCalledWith(source, 0, 0, 120, 80);
    expect(context.globalCompositeOperation).toBe("destination-in");
    expect(context.arc).toHaveBeenCalledWith(60, 40, 40, 0, 2 * Math.PI, true);
    expect(context.fill).toHaveBeenCalledOnce();
    createElement.mockRestore();
  });
});
