import type { Ref } from "vue";
import { message } from "@/utils/message";

/**
 * 大屏导出包装：防重入、失败提示、loading 复位（ZIP / 快照 / 页面截图共用）。
 *
 * 逐卡渲染 / 打包 / 下载任一环失败都要让用户看见，不静默吞掉；
 * 已有导出在途时直接返回，避免并发合成抢 canvas。
 */
export async function runScreenExport(
  exporting: Ref<boolean>,
  failText: string,
  job: () => Promise<void>
) {
  if (exporting.value) return;
  exporting.value = true;
  try {
    await job();
  } catch {
    message(failText, { type: "warning" });
  } finally {
    exporting.value = false;
  }
}
