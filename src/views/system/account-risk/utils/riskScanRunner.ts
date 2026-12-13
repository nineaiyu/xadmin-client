import { ref, type Ref } from "vue";
import type { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import type { accountRiskApi } from "@/api/system/security";
import { normalizeError } from "@/utils/apiError";
import { message } from "@/utils/message";

type TFunction = ReturnType<typeof useI18n>["t"];
type LoadingRef = { value: boolean } | undefined;

const POLL_INTERVAL = 1000;
const MAX_POLL_MS = 10 * 60 * 1000;

/** 进度响应落位所需的外部依赖 */
interface StatusContext {
  t: TFunction;
  api: Pick<typeof accountRiskApi, "scanStatus">;
  progress: Ref<number>;
  stage: Ref<string>;
  /** 仍应落位？失活 / 销毁期间到达的响应不写状态、不提示 */
  isActive: () => boolean;
  finish: (loading?: LoadingRef) => void;
  onDone: () => void;
}

/** 落位一次进度响应：返回 true 表示还需要下一轮轮询 */
async function applyStatus(
  taskId: string,
  loading: LoadingRef,
  ctx: StatusContext
): Promise<boolean> {
  const res = await ctx.api.scanStatus(taskId).catch(normalizeError);
  if (!ctx.isActive()) return false;
  if (!isSuccess(res) || !res.data) {
    ctx.finish(loading);
    message(String(res.detail || ctx.t("accountRisk.scanStatusFailed")), {
      type: "error"
    });
    return false;
  }
  const data = res.data;
  ctx.progress.value = data.progress;
  ctx.stage.value = data.stage;
  if (data.status === "SUCCESS") {
    ctx.progress.value = 100;
    ctx.finish(loading);
    ctx.onDone();
    message(ctx.t("accountRisk.scanDone", { total: data.result?.total ?? 0 }), {
      type: "success"
    });
    return false;
  }
  if (["FAILURE", "REVOKED"].includes(data.status)) {
    ctx.finish(loading);
    message(data.error || ctx.t("accountRisk.scanFailed"), { type: "error" });
    return false;
  }
  return true;
}

/**
 * 巡检进度轮询器：投递任务后按秒取 scan-status，终态由 onDone 收口。
 *
 * keep-alive 失活只暂停「取进度」，服务端任务照常运行（不取消）；回到页面
 * 按保留的任务号续取，进度与终态提示不会落到别的页面上。
 */
export function createScanRunner({
  t,
  api,
  onDone
}: {
  t: TFunction;
  api: Pick<typeof accountRiskApi, "scan" | "scanStatus">;
  onDone: () => void;
}) {
  const scanning = ref(false);
  const progress = ref(0);
  const stage = ref("");
  let timer: ReturnType<typeof setTimeout> | null = null;
  let deadline = 0;
  let disposed = false;
  let paused = false;
  /** 在途任务号：恢复轮询时接着取同一任务 */
  let taskId: string | null = null;
  /** 启动时的按钮 loading：恢复轮询沿用同一引用 */
  let busy: LoadingRef;

  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const finish = (loading?: LoadingRef) => {
    scanning.value = false;
    taskId = null;
    stop();
    if (loading) loading.value = false;
  };

  const poll = async (id: string, loading?: LoadingRef) => {
    if (disposed || paused) return;
    busy = loading;
    if (Date.now() > deadline) {
      finish(loading);
      message(t("accountRisk.scanTimeout"), { type: "warning" });
      return;
    }
    const more = await applyStatus(id, loading, {
      t,
      api,
      progress,
      stage,
      isActive: () => !disposed && !paused,
      finish,
      onDone
    });
    // 失活 / 销毁期间返回的响应不再续表：回到页面后按任务号重新取
    if (!more) return;
    timer = setTimeout(() => void poll(id, loading), POLL_INTERVAL);
  };

  const scan = async (loading?: LoadingRef) => {
    if (scanning.value) return;
    scanning.value = true;
    progress.value = 0;
    stage.value = "";
    deadline = Date.now() + MAX_POLL_MS;
    if (loading) loading.value = true;
    const res = await api.scan().catch(normalizeError);
    if (!isSuccess(res) || !res.data?.task_id) {
      finish(loading);
      message(String(res.detail || t("accountRisk.scanFailed")), {
        type: "error"
      });
      return;
    }
    taskId = res.data.task_id;
    void poll(taskId, loading);
  };

  /** 失活暂停：只停表，保留任务号（服务端任务不受影响） */
  const pause = () => {
    paused = true;
    stop();
  };

  const resume = () => {
    paused = false;
    if (!scanning.value || !taskId || timer) return;
    void poll(taskId, busy);
  };

  const dispose = () => {
    disposed = true;
    stop();
  };

  return { scanning, progress, stage, scan, pause, resume, dispose };
}
