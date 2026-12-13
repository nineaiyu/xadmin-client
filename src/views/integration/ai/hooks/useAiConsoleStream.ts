import { computed, ref, type Ref } from "vue";
import type { useI18n } from "vue-i18n";
import { isAbortError } from "@/utils/sse";
import type { AiConsoleFeature, AiConsoleMessage } from "@/api/ai/ai";
import {
  buildSettledHandlers,
  FAILED_KEY,
  runConsoleEntry
} from "./aiConsoleStreamHandlers";
import {
  keepPartialMessage,
  notifyStreamError,
  type StreamState
} from "./useAiConsoleFrames";

type TFunction = ReturnType<typeof useI18n>["t"];

/** AI 控制台流式发送域：同一时刻只允许一路生成；三入口共用帧分派（useAiConsoleFrames）。 */
export function useAiConsoleStream({
  t,
  feature,
  conversationId,
  onConversation,
  atBottom,
  upsertMessage,
  pushOptimistic,
  removeOptimistic,
  scrollToBottom
}: {
  t: TFunction;
  feature: Ref<AiConsoleFeature>;
  conversationId: Ref<string>;
  onConversation?: (id: string) => void;
  atBottom: Ref<boolean>;
  upsertMessage: (incoming: AiConsoleMessage) => void;
  pushOptimistic: (content: string) => void;
  removeOptimistic: (content: string) => void;
  scrollToBottom: () => void;
}) {
  const streaming = ref<StreamState | null>(null);

  const activeStreaming = computed(() =>
    streaming.value && streaming.value.feature === feature.value
      ? streaming.value
      : null
  );
  let streamAbort: AbortController | null = null;

  let settled = false;

  const failedDraft = ref<{ seq: number; text: string } | null>(null);
  let draftSeq = 0;

  const handlers = buildSettledHandlers(
    { streaming, atBottom, scrollToBottom, upsertMessage, onConversation },
    () => (settled = true)
  );

  /** 单次流式请求：乐观上屏 → 帧分派 → 失败归一 → 复位 */
  async function runStream(kind: AiConsoleFeature, text: string) {
    pushOptimistic(text);
    scrollToBottom();
    streaming.value = { feature: kind, content: "", reasoning: "" };
    settled = false;
    streamAbort = new AbortController();
    const signal = streamAbort.signal;
    try {
      await runConsoleEntry(
        kind,
        text,
        handlers,
        signal,
        conversationId.value || undefined
      );
      if (!settled && !signal.aborted) {
        failedDraft.value = { seq: ++draftSeq, text };
        keepPartialMessage(streaming.value, t, upsertMessage);
        notifyStreamError(
          new Error("unexpected EOF"),
          t(FAILED_KEY[kind]),
          text,
          removeOptimistic
        );
      }
    } catch (error) {
      if (!isAbortError(error)) {
        failedDraft.value = { seq: ++draftSeq, text };
        keepPartialMessage(streaming.value, t, upsertMessage);
      }
      notifyStreamError(error, t(FAILED_KEY[kind]), text, removeOptimistic);
    } finally {
      streaming.value = null;
      streamAbort = null;
    }
  }

  const send = (text: string) => {
    const content = text.trim();
    if (content && !streaming.value) runStream(feature.value, content);
  };

  function abortStream() {
    keepPartialMessage(streaming.value, t, upsertMessage);
    streamAbort?.abort();
    streamAbort = null;
    streaming.value = null;
  }

  return {
    streaming,
    activeStreaming,
    failedDraft,
    send,
    abortStream
  };
}
