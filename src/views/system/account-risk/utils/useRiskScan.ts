import { onActivated, onDeactivated, onUnmounted } from "vue";
import type { Ref } from "vue";
import type { useI18n } from "vue-i18n";
import type { accountRiskApi } from "@/api/system/security";
import { createScanRunner } from "./riskScanRunner";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 异步巡检：投递后轮询 scan-status，页面显示 progress/stage；
 * 终态刷新列表与统计。同步接口时代的长耗时请求不再阻塞浏览器。
 *
 * 轮询本体见 riskScanRunner；此处只做页面接线与 keep-alive 生命周期：
 * 失活暂停取进度、回到页面恢复、卸载终止（服务端任务不会被取消）。
 */
export function useRiskScan({
  t,
  api,
  tableRef,
  refreshStats
}: {
  t: TFunction;
  api: Pick<typeof accountRiskApi, "scan" | "scanStatus">;
  tableRef: Ref;
  refreshStats: () => void;
}) {
  const runner = createScanRunner({
    t,
    api,
    onDone: () => {
      tableRef.value?.handleGetData?.();
      refreshStats();
    }
  });

  onActivated(runner.resume);
  onDeactivated(runner.pause);
  onUnmounted(runner.dispose);

  const { scan, scanning, progress, stage } = runner;
  return { scan, scanning, progress, stage };
}
