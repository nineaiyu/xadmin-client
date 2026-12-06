import { ref } from "vue";
import { delay } from "@pureadmin/utils";

/** 换图后需要宿主配合的两个动作 */
export interface ImageSourceHooks {
  /** 图片加载失败：先撤掉当前引擎，兜底图就位后再重建 */
  onLoadError: () => void;
  /** 以当前图片元素重建引擎 */
  onRebuild: () => void;
}

/**
 * 图片来源：初始取 src；加载失败换兜底图并重建引擎；上传则读成 data URL 后换图。
 *
 * 换图靠「先清空再写入」驱动根节点重建（旧引擎的容器随之移除）。读图完成时
 * 新图片元素已经渲染出来：浏览器在每个事件回调返回后清一次微任务队列，
 * load 回调写入新源触发的渲染刷新先于 loadend 派发。兜底图也加载失败时
 * 限次重试，否则 400ms 间隔无限循环。
 */
export function useImageSource(
  initial: { src: string | undefined; errSrc: () => string | undefined },
  hooks: ImageSourceHooks
) {
  const inSrc = ref(initial.src);
  let imageErrorRetries = 0;

  function onImageError() {
    inSrc.value = initial.errSrc();
    hooks.onLoadError();
    // 兜底图也加载失败时限制重试次数（否则 400ms 间隔无限循环）
    if (imageErrorRetries++ >= 2) return;
    delay(400).then(() => {
      hooks.onRebuild();
    });
  }

  /** ElUpload before-upload：读成 data URL 后换图；返回 false 阻止自动上传 */
  function beforeUpload(file: File) {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    inSrc.value = "";
    reader.onload = (e: ProgressEvent<FileReader>) => {
      inSrc.value = e.target?.result as string;
    };
    reader.onloadend = () => {
      hooks.onRebuild();
    };
    return false;
  }

  return { inSrc, onImageError, beforeUpload };
}
