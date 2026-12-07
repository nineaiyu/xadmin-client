import { ref, type Ref } from "vue";
import type Cropper from "cropperjs";
import {
  getRoundedCanvas,
  resolveImageQuality,
  type CroppedCanvasOptions
} from "./utils";

/** 裁剪结果（cropper 事件载荷） */
export interface CroppedResult {
  base64: string;
  blob: Blob;
  info: { size: number; width: number; height: number };
}

/** 导出参数读取器：一律在导出时取值 */
export interface CroppedOutputParams {
  /** 圆形裁剪形态 */
  circled: () => boolean;
  canvasOption: () => CroppedCanvasOptions;
  quality: () => number;
  type: () => string;
  /** 实时预览：开启时才随裁剪框变化产出 */
  realTimePreview: () => boolean;
}

/** 导出链路上的两个对外事件 */
export interface CroppedOutputEvents {
  cropper: (result: CroppedResult) => void;
  /** 裁剪结果读取失败 */
  error: () => void;
}

/**
 * 裁剪产出：把裁剪框内的画面导出为 Blob → data URL，以 cropper 事件上抛；
 * 圆形形态下先经 getRoundedCanvas 裁成内切圆。当前结果（imgBase64）供下载取用。
 */
export function useCroppedOutput(
  cropper: Ref<Nullable<Cropper> | undefined>,
  params: CroppedOutputParams,
  events: CroppedOutputEvents
) {
  /** 当前结果（data URL）：尚无产出时为空串 */
  const imgBase64 = ref("");

  /** 导出当前裁剪帧并上抛；画布导不出（如不支持该 mime）时静默 */
  function croppered() {
    if (!cropper.value) return;
    const sourceCanvas = cropper.value.getCroppedCanvas(params.canvasOption());
    const canvas = params.circled()
      ? getRoundedCanvas(sourceCanvas)
      : sourceCanvas;
    const { quality, type } = resolveImageQuality(
      canvas,
      params.quality(),
      params.type()
    );
    // https://developer.mozilla.org/zh-CN/docs/Web/API/HTMLCanvasElement/toBlob
    canvas.toBlob(
      blob => {
        if (!blob) return;
        const fileReader: FileReader = new FileReader();
        fileReader.readAsDataURL(blob);
        fileReader.onloadend = e => {
          const base64 = e.target?.result;
          // readAsDataURL 的结果恒为非空 data URL 字符串
          if (!base64 || typeof base64 !== "string" || !blob) return;
          imgBase64.value = base64;
          events.cropper({
            base64,
            blob,
            // info: { size: blob.size, ...cropper.value.getData() }
            info: {
              size: blob.size,
              width: canvas.width,
              height: canvas.height
            }
          });
        };
        fileReader.onerror = () => {
          events.error();
        };
      },
      type,
      quality
    );
  }

  /** 实时预览开启时才随裁剪框变化产出 */
  function realTimeCroppered() {
    if (params.realTimePreview()) {
      croppered();
    }
  }

  /** 卸载时清空当前结果 */
  function reset() {
    imgBase64.value = "";
  }

  return { imgBase64, croppered, realTimeCroppered, reset };
}
