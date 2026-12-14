import { isString } from "@pureadmin/utils";

/** logo 配置：字符串形式等价于 `{ src: 地址 }` */
export interface QrcodeLogo {
  src?: string;
  logoSize?: number;
  bgColor?: string;
  borderSize?: number;
  crossOrigin?: string;
  borderRadius?: number;
  logoRadius?: number;
}

/** logo 可调项（不含图片地址） */
type LogoOptions = Required<Omit<QrcodeLogo, "src">>;

/** 补齐缺省项后的 logo 配置（图片地址取决于调用方是否提供） */
type ResolvedLogo = LogoOptions & Pick<QrcodeLogo, "src">;

/** logo 可调项的缺省值 */
const LOGO_DEFAULTS: LogoOptions = {
  logoSize: 0.15,
  bgColor: "#ffffff",
  borderSize: 0.05,
  crossOrigin: "anonymous",
  borderRadius: 8,
  logoRadius: 0
};

/** 合并 logo 配置：缺省项与显式传入的 undefined 都落到默认值 */
function resolveLogoOptions(logo: Partial<QrcodeLogo> | string): ResolvedLogo {
  const merged: QrcodeLogo = {
    ...LOGO_DEFAULTS,
    ...(isString(logo) ? {} : logo)
  };
  return {
    src: isString(logo) ? logo : logo.src,
    logoSize: merged.logoSize ?? LOGO_DEFAULTS.logoSize,
    bgColor: merged.bgColor ?? LOGO_DEFAULTS.bgColor,
    borderSize: merged.borderSize ?? LOGO_DEFAULTS.borderSize,
    crossOrigin: merged.crossOrigin ?? LOGO_DEFAULTS.crossOrigin,
    borderRadius: merged.borderRadius ?? LOGO_DEFAULTS.borderRadius,
    logoRadius: merged.logoRadius ?? LOGO_DEFAULTS.logoRadius
  };
}

/** 用于绘制圆角：返回在给定上下文上画圆角矩形路径的函数（半径不超过边长的一半） */
function canvasRoundRect(ctx: CanvasRenderingContext2D) {
  return (x: number, y: number, w: number, h: number, r: number) => {
    const minSize = Math.min(w, h);
    if (r > minSize / 2) {
      r = minSize / 2;
    }
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    return ctx;
  };
}

/** 圆角 logo：先在离屏画布上按落位承接图片，再以圆角路径从离屏画布取图案填充 */
function drawLogoWithCanvas(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  size: number,
  radius: number
) {
  const canvasImage = document.createElement("canvas");
  canvasImage.width = x + size;
  canvasImage.height = x + size;
  const imageCanvas = canvasImage.getContext("2d");
  if (!imageCanvas) return;
  // 使用 canvas 绘制以获得更多的功能（如圆角）
  imageCanvas.drawImage(image, x, x, size, size);
  canvasRoundRect(ctx)(x, x, size, size, radius);
  const fillStyle = ctx.createPattern(canvasImage, "no-repeat");
  if (fillStyle) {
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }
}

/**
 * 把 logo 绘制到已渲染好二维码的画布上，返回合成后的 data URL。
 *
 * 底色块同步铺好；logo 等图片加载完成后再画，随后才出结果。
 * 地址缺失或图片加载失败时都以已渲染的二维码收口（不叠加 logo）。
 * 画布拿不到绘图上下文时不做任何绘制，直接返回 undefined。
 */
export function createLogoCode(
  canvasRef: HTMLCanvasElement,
  logo: Partial<QrcodeLogo> | string
): Promise<string> | undefined {
  const {
    src: logoSrc,
    logoSize,
    bgColor,
    borderSize,
    crossOrigin,
    borderRadius,
    logoRadius
  } = resolveLogoOptions(logo);
  const canvasWidth = canvasRef.width;
  const logoWidth = canvasWidth * logoSize;
  const logoXY = (canvasWidth * (1 - logoSize)) / 2;
  const logoBgWidth = canvasWidth * (logoSize + borderSize);
  const logoBgXY = (canvasWidth * (1 - logoSize - borderSize)) / 2;
  const ctx = canvasRef.getContext("2d");
  if (!ctx) return;
  // 地址缺失（对象配置未给 src / 空串）：不合成，直接以已渲染的二维码出结果；
  // 否则要等一个永远不会触发的 onload，调用方的加载态会永久悬挂
  if (!logoSrc) return Promise.resolve(canvasRef.toDataURL());
  // logo 底色
  canvasRoundRect(ctx)(
    logoBgXY,
    logoBgXY,
    logoBgWidth,
    logoBgWidth,
    borderRadius
  );
  ctx.fillStyle = bgColor;
  ctx.fill();
  // logo：使用 image 绘制可以避免某些跨域情况
  const image = new Image();
  if (crossOrigin || logoRadius) {
    image.setAttribute("crossOrigin", crossOrigin);
  }
  return new Promise<string>(resolve => {
    // 加载失败（地址失效 / 跨域被拒）与加载中一样要收口，否则调用方拿不到结果、
    // 加载态永久悬挂；失败时以已渲染的二维码出结果（不叠加 logo）
    image.onerror = () => resolve(canvasRef.toDataURL());
    image.onload = () => {
      if (logoRadius) {
        drawLogoWithCanvas(ctx, image, logoXY, logoWidth, logoRadius);
      } else {
        ctx.drawImage(image, logoXY, logoXY, logoWidth, logoWidth);
      }
      resolve(canvasRef.toDataURL());
    };
    image.src = logoSrc;
  });
}
