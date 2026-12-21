import { onMounted, ref } from "vue";
import type { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import {
  webhookSubscriptionApi,
  type WebhookEvent
} from "@/extensions/open_platform/api/task/webhook";
import { message } from "@/utils/message";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 事件目录（自 subscription/utils/hook 抽出）：进入页面拉取事件清单，
 * 供事件列标签与表单多选共用；拉取失败降级为原始 key 展示（eventLabel 兜底），
 * 但需一次性可读提示——静默会让事件列整列退化为裸标识而无从解释。
 *
 * 失败同时暴露 `failed` 与 `reloadEvents`：表单多选以目录为候选、又要求至少选一项，
 * 目录失败时若不给出重试入口，用户会卡在一个「点开什么都没有」的空下拉里。
 *
 * `enabled=false`（无 events 权限）时不发请求也不提示：事件列按 key 展示是
 * 该权限下的预期降级，反复弹「加载失败」只会误导。
 */
export function useSubscriptionEvents({
  t,
  enabled = true
}: {
  t: TFunction;
  enabled?: boolean;
}) {
  const events = ref<WebhookEvent[]>([]);
  /** 目录拉取进行中：表单多选的 loading 与重试防重入共用 */
  const loading = ref(false);
  /** 目录拉取失败（供表单字段给出失败态 + 重试入口） */
  const failed = ref(false);

  const eventLabel = (key: string) =>
    events.value.find(item => item.key === key)?.label ?? key;

  const loadEvents = async () => {
    if (!enabled || loading.value) return;
    loading.value = true;
    try {
      const res = await webhookSubscriptionApi.events().catch(() => null);
      if (res && isSuccess(res)) {
        events.value = (res.data as never as WebhookEvent[]) ?? [];
        failed.value = false;
      } else {
        // 保留已加载的候选：重试失败不该把既有目录（以及已选值的标签回显）一起清掉
        failed.value = true;
        message(t("webhook.eventsLoadFailed"), { type: "warning" });
      }
    } finally {
      loading.value = false;
    }
  };

  onMounted(loadEvents);

  return {
    events,
    eventLabel,
    loading,
    failed,
    /** 重试入口：目录失败后由表单字段 / 页面触发重拉 */
    reloadEvents: loadEvents
  };
}
