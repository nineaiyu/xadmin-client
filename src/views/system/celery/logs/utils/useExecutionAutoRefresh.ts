import { onActivated, onDeactivated, onMounted, onUnmounted } from "vue";

/** 执行历史自动刷新间隔：进行中的行无需手动刷新 */
export const EXECUTION_AUTO_REFRESH_MS = 10_000;

type TableRef = { value?: { handleGetData?: () => void } };

/**
 * 页面存活期间定时刷新列表；隐藏标签页时跳过，避免后台空转。
 *
 * 页面被 keep-alive 缓存：切走触发 deactivated 即停表，回到页面（activated）
 * 重启，避免在别的页面上继续每 10s 打列表接口。
 */
export function useExecutionAutoRefresh(
  tableRef: TableRef | undefined,
  interval = EXECUTION_AUTO_REFRESH_MS
) {
  let timer: ReturnType<typeof setInterval> | undefined;

  const stop = () => {
    if (timer) clearInterval(timer);
    timer = undefined;
  };

  const start = () => {
    // 首次挂载会连续触发 mounted 与 activated：先清旧表，避免两个定时器叠加
    stop();
    timer = setInterval(() => {
      if (document.hidden) return;
      tableRef?.value?.handleGetData?.();
    }, interval);
  };

  onMounted(start);
  onActivated(start);
  onDeactivated(stop);
  onUnmounted(stop);
}
