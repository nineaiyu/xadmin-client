import {
  onActivated,
  onDeactivated,
  onScopeDispose,
  watch,
  type Ref
} from "vue";
import type { RecordType } from "plus-pro-components";
import { isInProgress } from "./recordShared";

/** 轮询间隔（任务中心无记录状态变更的 WS 广播，列表进度以轮询刷新驱动） */
const PROGRESS_POLL_INTERVAL = 5000;

/** 页面列表实例中被轮询用到的面：当前行数据与取数入口 */
export interface RecordTableHandle {
  dataList?: RecordType[];
  handleGetData?: () => void;
}

/**
 * 进行中记录的进度轮询。
 *
 * 页面无记录状态变更的 WS 广播（任务日志 WS 是按记录订阅的日志流，非列表事件），
 * 列表存在 RUNNING/PENDING 行时启用定时重拉，全部到达终态后停止。
 * 重拉复用列表自身取数（不传参 = 沿用当前搜索/分页条件），刷新后的数据经 watch
 * 重新判定是否继续轮询；页面被 keep-alive 缓存时失活即停表、回页续上，
 * 作用域销毁时停止。
 *
 * @param tableRef 页面 RePlusPage 实例引用
 */
export function useRecordProgressPolling(
  tableRef?: Ref<RecordTableHandle>
): void {
  let pollTimer: number | null = null;
  /** keep-alive 失活：停表但保留「仍有进行中行」的事实，回到页面再续 */
  let suspended = false;

  const hasInProgress = () =>
    (tableRef?.value?.dataList ?? []).some(isInProgress);

  const stop = () => {
    if (pollTimer === null) return;
    window.clearInterval(pollTimer);
    pollTimer = null;
  };

  const start = () => {
    if (pollTimer !== null || suspended) return;
    pollTimer = window.setInterval(() => {
      // 页签切走/最小化时跳过本轮（回到前台后下一轮自然恢复）
      if (document.visibilityState !== "visible") return;
      if (!hasInProgress()) {
        stop();
        return;
      }
      tableRef?.value?.handleGetData?.();
    }, PROGRESS_POLL_INTERVAL);
  };

  // 每次列表数据落位（首开/搜索/翻页/轮询重拉）后按「存在进行中行」启停轮询
  watch(
    () => tableRef?.value?.dataList,
    rows => {
      if ((rows ?? []).some(isInProgress)) start();
      else stop();
    },
    { deep: false }
  );
  // 页面缓存（keep-alive）：失活停表，回到页面时数据未变（watch 不触发）需自行续上
  onActivated(() => {
    suspended = false;
    if (hasInProgress()) start();
  });
  onDeactivated(() => {
    suspended = true;
    stop();
  });
  onScopeDispose(() => {
    suspended = true;
    stop();
  });
}
