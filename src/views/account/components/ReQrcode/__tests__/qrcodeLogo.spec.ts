// 必须位于首行：先登记环境替身，再加载二维码组件
import "./qrcodeMocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  flushPromises,
  mountQrcode,
  unmountAll,
  type QrcodeFixture
} from "./qrcodeHarness";
import { setupQrcodeEnv } from "./qrcodeMocks";

/** 等到二维码画完、logo 图片已创建（尚未加载） */
const rendered = async () => {
  await flushPromises();
};

/** 模拟 logo 图片加载完成，并等合成与 done 事件落地 */
const loadLogo = async (pane: QrcodeFixture, index = 0) => {
  pane.logoImages()[index]?.load();
  await flushPromises();
};

/** 模拟 logo 图片加载失败（地址失效 / 跨域被拒）：替身未声明 onerror，按事件名反射取用 */
const failLogo = async (pane: QrcodeFixture, index = 0) => {
  const image = pane.logoImages()[index];
  Reflect.get(image, "onerror")?.call(image, new Event("error"));
  await flushPromises();
};

describe("ReQrcode logo 合成", () => {
  beforeEach(setupQrcodeEnv);
  afterEach(() => {
    unmountAll();
    vi.unstubAllGlobals();
  });

  it("字符串 logo：先铺圆角底色，图片加载完成后把 logo 画在正中", async () => {
    const pane = mountQrcode({ logo: "logo.png" });
    await rendered();

    // 画布 200：logo 占 15% = 30，居中起点 85；底色块再外扩 5% = 40，起点 80
    const record = pane.recordOf(pane.target());
    const { context, exposed } = record ?? {};
    expect(pane.logoImages()).toHaveLength(1);
    expect(pane.logoImages()[0]?.src).toBe("logo.png");
    // 底色块：圆角矩形（半径 8）+ 白底
    expect(context?.moveTo).toHaveBeenNthCalledWith(1, 88, 80);
    expect(context?.arcTo).toHaveBeenNthCalledWith(1, 120, 80, 120, 120, 8);
    expect(context?.arcTo).toHaveBeenCalledTimes(4);
    expect(context?.closePath).toHaveBeenCalledTimes(1);
    expect(exposed?.fillStyle).toBe("#ffffff");
    expect(context?.fill).toHaveBeenCalledTimes(1);
    expect(context?.drawImage).not.toHaveBeenCalled();
    // 图片未加载完成：不出结果
    expect(pane.done()).toEqual([]);
    expect(pane.loading()).toBe("true");

    await loadLogo(pane);
    expect(context?.drawImage).toHaveBeenCalledWith(
      pane.logoImages()[0],
      85,
      85,
      30,
      30
    );
    expect(pane.done()).toEqual([[record?.dataUrl]]);
    expect(pane.loading()).toBe("false");
  });

  it("logo 以对象配置：取 src 作图片地址，底色与尺寸比例可调", async () => {
    const pane = mountQrcode({
      logo: { src: "brand.png", logoSize: 0.2, bgColor: "#000000" }
    });
    await rendered();

    // logo 占 20% = 40，居中起点 80；底色块 25% = 50，起点 75，圆角半径仍取默认 8
    const { context, exposed } = pane.recordOf(pane.target()) ?? {};
    expect(pane.logoImages()[0]?.src).toBe("brand.png");
    expect(context?.moveTo).toHaveBeenNthCalledWith(1, 83, 75);
    expect(exposed?.fillStyle).toBe("#000000");

    await loadLogo(pane);
    expect(context?.drawImage).toHaveBeenCalledWith(
      pane.logoImages()[0],
      80,
      80,
      40,
      40
    );
  });

  it("圆角 logo：先用离屏画布承接图案，再以圆角路径填充到主画布", async () => {
    const pane = mountQrcode({
      logo: { src: "brand.png", logoRadius: 6 }
    });
    await rendered();

    const main = pane.recordOf(pane.target());
    const pattern = { kind: "pattern" };
    main?.context.createPattern.mockReturnValue(pattern);

    await loadLogo(pane);

    // 底色块在主画布；圆角 logo 经第二块画布（尺寸 = logo 起点 + 边长）
    expect(pane.records()).toHaveLength(2);
    const offscreen = pane.records()[1];
    expect(offscreen?.element).not.toBe(pane.target());
    expect(offscreen?.element.width).toBe(115);
    expect(offscreen?.element.height).toBe(115);
    expect(offscreen?.context.drawImage).toHaveBeenCalledWith(
      pane.logoImages()[0],
      85,
      85,
      30,
      30
    );
    // 主画布：底色块一次 + 圆角 logo 一次；logo 起点内缩半径（85 + 6）
    expect(main?.context.createPattern).toHaveBeenCalledWith(
      offscreen?.element,
      "no-repeat"
    );
    expect(main?.exposed.fillStyle).toBe(pattern);
    expect(main?.context.moveTo).toHaveBeenNthCalledWith(2, 91, 85);
    expect(main?.context.fill).toHaveBeenCalledTimes(2);
    expect(main?.context.drawImage).not.toHaveBeenCalled();
  });

  it("圆角半径不超过边长的一半", async () => {
    const pane = mountQrcode({
      logo: { src: "brand.png", borderRadius: 100 }
    });
    await rendered();

    // 底色块边长 40：半径被夹到 20
    const { context } = pane.recordOf(pane.target()) ?? {};
    expect(context?.moveTo).toHaveBeenNthCalledWith(1, 100, 80);
    expect(context?.arcTo.mock.calls.map(call => call.at(-1))).toEqual([
      20, 20, 20, 20
    ]);
  });

  it("logo 图片默认带跨域属性，调用方置空则不设置", async () => {
    const anonymous = mountQrcode({ logo: "logo.png" });
    await rendered();
    expect(anonymous.logoImages()[0]?.getAttribute("crossOrigin")).toBe(
      "anonymous"
    );

    const plain = mountQrcode({
      logo: { src: "brand.png", crossOrigin: "" }
    });
    await rendered();
    expect(plain.logoImages()[0]?.getAttribute("crossOrigin")).toBeNull();
  });

  it("画布拿不到绘图上下文时跳过合成，仍以已渲染的二维码结束加载", async () => {
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    const pane = mountQrcode({ logo: "logo.png" });
    await rendered();

    expect(pane.logoImages()).toEqual([]);
    expect(pane.done()).toEqual([[undefined]]);
    expect(pane.loading()).toBe("false");
  });

  it("对象配置未给图片地址时不合成，直接以已渲染的二维码结束加载", async () => {
    const pane = mountQrcode({ logo: {} });
    await rendered();

    // 不创建图片（没有可等待的加载事件），也不在画布上留底色块
    expect(pane.logoImages()).toEqual([]);
    expect(pane.done()).toEqual([[pane.recordOf(pane.target())?.dataUrl]]);
    expect(pane.loading()).toBe("false");
  });

  it("logo 加载失败时以已渲染的二维码收口，不留永久加载态", async () => {
    const pane = mountQrcode({ logo: "broken.png" });
    await rendered();

    expect(pane.logoImages()).toHaveLength(1);
    expect(pane.done()).toEqual([]);
    expect(pane.loading()).toBe("true");

    await failLogo(pane);

    const record = pane.recordOf(pane.target());
    expect(pane.done()).toEqual([[record?.dataUrl]]);
    expect(pane.loading()).toBe("false");
    // 失败不叠加 logo：主画布只有底色块，没有图片合成
    expect(record?.context.drawImage).not.toHaveBeenCalled();
  });
});
