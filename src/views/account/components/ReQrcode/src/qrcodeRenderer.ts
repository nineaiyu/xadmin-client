import QRCode, { type QRCodeRenderersOptions } from "qrcode";
import { cloneDeep } from "@pureadmin/utils";
import { createLogoCode, type QrcodeLogo } from "./qrcodeLogo";

const { toCanvas, toDataURL } = QRCode;

/** 一次渲染的输入（从组件 props 读出的快照） */
export interface QrcodeRenderInput {
  /** 渲染目标类型：canvas（支持嵌入 logo）/ img */
  tag: string;
  text: string;
  /** 目标宽度（px）；0 表示不缩放 */
  width: number;
  /** qrcode.js 渲染选项 */
  options: QRCodeRenderersOptions;
  /** logo：字符串即图片地址；仅 canvas 支持 */
  logo: Partial<QrcodeLogo> | string;
}

/** 对于内容少的 QrCode，增大容错率 */
function getErrorCorrectionLevel(content: string) {
  if (content.length > 36) {
    return "M";
  } else if (content.length > 16) {
    return "Q";
  } else {
    return "H";
  }
}

/** 得到原 QrCode 的大小，以便缩放得到正确的 QrCode 大小 */
async function getOriginWidth(
  content: string,
  options: QRCodeRenderersOptions
): Promise<number> {
  const canvas = document.createElement("canvas");
  await toCanvas(canvas, content, options);
  return canvas.width;
}

/**
 * 把二维码渲染到目标元素（canvas 或 img），返回最终图片的 data URL。
 *
 * canvas：默认按内容长度选容错率，并按目标宽度缩放；带 logo 时返回合成后的图片。
 * img：默认高容错率，不支持 logo。
 */
export async function renderQrcode(
  target: HTMLCanvasElement | HTMLImageElement | null,
  input: QrcodeRenderInput
): Promise<string | undefined> {
  const options = cloneDeep(input.options || {});
  if (input.tag === "canvas") {
    // 容错率，默认对内容少的二维码采用高容错率，内容多的二维码采用低容错率
    options.errorCorrectionLevel =
      options.errorCorrectionLevel || getErrorCorrectionLevel(input.text);
    const originWidth = await getOriginWidth(input.text, options);
    options.scale =
      input.width === 0 ? undefined : (input.width / originWidth) * 4;
    // 渲染目标即模板 canvas（wrapRef）：直接复用同一元素，无需依赖 toCanvas 的返回值类型
    const canvasEl = target as HTMLCanvasElement;
    await toCanvas(canvasEl, input.text, options);
    if (input.logo) {
      return createLogoCode(canvasEl, input.logo);
    }
    return canvasEl.toDataURL();
  }
  const url = await toDataURL(input.text, {
    errorCorrectionLevel: "H",
    width: input.width,
    ...options
  });
  (target as HTMLImageElement).src = url;
  return url;
}
