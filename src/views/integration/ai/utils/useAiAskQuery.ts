import { onActivated, onMounted, ref, type ComputedRef, type Ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { AiConsoleFeature } from "@/api/ai/ai";

/**
 * 命令面板「问 AI」预填载荷（经 ?q= 携带）：seq 保证同词两次进入也触发预填。
 *
 * 首次挂载拉取状态并消费 ?q=；keep-alive 二次进入重新拉取状态并再消费一次
 * （首轮 activated 跳过，否则与 onMounted 叠成双请求）。
 */
export function useAiAskQuery(deps: {
  feature: Ref<AiConsoleFeature>;
  canAsk: ComputedRef<boolean>;
  loadStatus: () => void | Promise<void>;
}) {
  const route = useRoute();
  const router = useRouter();
  const askPayload = ref<{ seq: number; text: string } | null>(null);
  let askSeq = 0;
  let activatedOnce = false;

  /** 消费 ?q=：切到问答入口并预填输入框（消费后从 URL 移除，避免刷新重复预填） */
  function consumeAskQuery() {
    const question =
      typeof route.query.q === "string" ? route.query.q.trim() : "";
    if (!question || !deps.canAsk.value) return;
    deps.feature.value = "docs";
    askPayload.value = { seq: ++askSeq, text: question };
    router.replace({ query: { ...route.query, q: undefined } });
  }

  onMounted(() => {
    deps.loadStatus();
    consumeAskQuery();
    activatedOnce = true;
  });

  onActivated(() => {
    if (!activatedOnce) {
      activatedOnce = true;
      return;
    }
    deps.loadStatus();
    consumeAskQuery();
  });

  return { askPayload, consumeAskQuery };
}
