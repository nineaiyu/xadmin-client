import { ref } from "vue";
import type { useI18n } from "vue-i18n";
import { message } from "@/utils/message";
import { aiProfileApi, type AiProfileItem } from "@/api/ai/ai";
import { runProfileTask, runProfileTest } from "./aiProfileTest";

/**
 * AI 档案异步任务动作（自确认类动作中分离）：连通性测试与能力探测。
 *
 * 两者都提交到 celery 并按 task_id 轮询回读（eager 环境直接消费结论）；
 * busyPk 用于防重复提交与按钮加载态（同一档案同一时刻只跑一个任务）。
 * 激活/停用/删除见 useAiProfileMutations。
 */
export function useAiProfileActions({
  t,
  refresh
}: {
  t: ReturnType<typeof useI18n>["t"];
  refresh: () => void;
}) {
  /** 正在执行异步任务（测试/探测）的档案：防重 + 抽屉按钮转圈 */
  const busyPk = ref<string>("");

  const runOnce = async (pk: string, task: () => Promise<void>) => {
    if (busyPk.value === pk) return;
    busyPk.value = pk;
    try {
      await task();
    } finally {
      busyPk.value = "";
    }
  };

  /** 连通性测试：提交/轮询流程在 aiProfileTest（纯流程），此处只接文案 */
  const testProfile = (row: AiProfileItem) =>
    runOnce(row.pk, () =>
      runProfileTest(row.pk, {
        ok: t("aiConfig.testOk"),
        fail: t("aiConfig.testFailed"),
        timeout: t("aiConfig.testTimeout"),
        running: t("aiConfig.testRunning")
      })
    );

  /**
   * 能力探测：提交后按 task_id 轮询 test-result 回读画像（与连通性测试同一
   * 回读协议，探测是多轮外呼的异步任务），全程「探测中」常驻提示；
   * withVision=true 追加多模态探测（默认按钮不触发，避免无多模态模型的无谓等待）。
   */
  const probeProfile = (row: AiProfileItem, withVision = false) =>
    runOnce(row.pk, async () => {
      const running = message(t("aiConfig.probeRunning"), {
        type: "info",
        duration: 0
      });
      try {
        const outcome = await runProfileTask(
          row.pk,
          () =>
            aiProfileApi.probe(
              row.pk,
              withVision ? { vision: true } : undefined
            ) as Promise<{ code: number; detail?: string; data?: unknown }>,
          { timeout: t("aiConfig.testTimeout") }
        );
        if (outcome === null) return;
        if (outcome.ok === false) {
          message(String(outcome.detail || t("aiConfig.testFailed")), {
            type: "warning"
          });
          return;
        }
        const data = (outcome.result ?? {}) as Record<
          string,
          { ok?: boolean } | undefined
        >;
        const okList = ["json", "tool_calls", "reasoning"]
          .concat(withVision ? ["vision"] : [])
          .filter(key => data[key]?.ok);
        message(
          `${t("aiConfig.probeDone")}: ${okList.length ? okList.join(" / ") : t("aiConfig.capUnknown")}`,
          { type: okList.length ? "success" : "warning" }
        );
        refresh();
      } finally {
        running.close();
      }
    });

  return { testProfile, probeProfile, busyPk };
}
