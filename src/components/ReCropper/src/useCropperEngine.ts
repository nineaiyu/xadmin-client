import { ref, type Ref } from "vue";
import Cropper from "cropperjs";
import { debounce, delay } from "@pureadmin/utils";
import { defaultOptions, type CropperOptions } from "./utils";

/** 裁剪器命令：工具栏按钮 / 长按手势触发的动作集合（对应 Cropper 实例方法） */
export type CropperCommand =
  "reset" | "move" | "scaleX" | "scaleY" | "rotate" | "zoom";

/** 引擎事件的去向（由宿主接线：产出裁剪帧 / 对外发出 readied） */
export interface CropperEngineHooks {
  /** 引擎就绪：裁剪框已就位 */
  onReady: () => void;
  /** 就绪 400ms 后触发，载荷为当前引擎实例 */
  onReadied: (instance: Nullable<Cropper> | undefined) => void;
  /** 裁剪框变化（crop / zoom / cropmove 同一入口） */
  onCropChange: () => void;
}

/**
 * 裁剪引擎（cropperjs 实例）的持有者：生命周期与命令分发。
 *
 * 实例引用由宿主创建并传给裁剪产出（两者共用）；同一时刻只有一个实例，
 * 重建前先销毁旧实例——旧容器与全局监听否则永不释放。就绪前图片保持隐藏
 * （isReady）；水平 / 垂直翻转是开关，按 -1 / 1 交替下发。
 */
export function useCropperEngine(
  cropper: Ref<Nullable<Cropper> | undefined>,
  options: () => CropperOptions,
  hooks: CropperEngineHooks
) {
  const isReady = ref(false);
  let scaleX = 1;
  let scaleY = 1;
  /** 裁剪框变化的 80ms 尾沿防抖：连续拖动只按帧产出 */
  const onCropChange = debounce(hooks.onCropChange, 80);

  /** 以图片元素（重新）建实例；没有图片元素（根节点未渲染）时不做任何事 */
  function mount(imgEl: HTMLImageElement | null | undefined) {
    if (!imgEl) return;
    cropper.value?.destroy();
    cropper.value = new Cropper(imgEl, {
      ...defaultOptions,
      ready: () => {
        isReady.value = true;
        hooks.onReady();
        delay(400).then(() => hooks.onReadied(cropper.value));
      },
      crop: onCropChange,
      zoom: onCropChange,
      cropmove: onCropChange,
      // 组件级 options 排在最后：同名回调覆盖内建接线
      ...options()
    });
  }

  /** 向引擎下发命令；引擎不存在（尚未建实例 / 已销毁）时忽略 */
  function handCropper(event: CropperCommand, arg?: number | Array<number>) {
    if (event === "scaleX") {
      scaleX = arg = scaleX === -1 ? 1 : -1;
    }

    if (event === "scaleY") {
      scaleY = arg = scaleY === -1 ? 1 : -1;
    }
    const instance = cropper.value;
    if (!instance) return;
    switch (event) {
      case "reset":
        instance.reset();
        break;
      case "move":
        if (Array.isArray(arg)) instance.move(arg[0], arg[1]);
        break;
      case "scaleX":
        instance.scaleX(arg as number);
        break;
      case "scaleY":
        instance.scaleY(arg as number);
        break;
      case "rotate":
        instance.rotate(arg as number);
        break;
      case "zoom":
        instance.zoom(arg as number);
        break;
    }
  }

  /** 卸载：销毁实例并复位就绪态与翻转开关 */
  function teardown() {
    cropper.value?.destroy();
    isReady.value = false;
    cropper.value = null;
    scaleX = 1;
    scaleY = 1;
  }

  return { isReady, mount, handCropper, teardown };
}
