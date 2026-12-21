import { nextTick, watch, type Ref } from "vue";
import type { useChatMention } from "./useChatMention";

/**
 * 输入区行为（自 ChatWindow 抽出，行数门禁）：光标处插入（表情包 / AI 命令前缀）、
 * Enter 发送、`@` 候选接管上下键与 Esc、切换会话清空草稿。
 *
 * 插入口径：有选区则替换选区，无选区追加末尾；textarea DOM 由宿主持有，插入后
 * 恢复焦点并把光标停在插入内容之后。
 */
export function useChatComposer(deps: {
  draft: Ref<string>;
  inputWrap: Ref<HTMLElement | null>;
  roomId: () => number | undefined;
  /** AI 流式回答进行中（期间禁用发送，避免草稿清空后消息静默丢失） */
  isStreaming: Ref<boolean>;
  mention: ReturnType<typeof useChatMention>;
  onSend: (content: string) => void;
}) {
  /** 光标处插入文本（实现见上）；表情与命令前缀共用同一口径 */
  function insertText(text: string) {
    const textarea = deps.inputWrap.value?.querySelector("textarea");
    const start = textarea?.selectionStart ?? deps.draft.value.length;
    const end = textarea?.selectionEnd ?? start;
    deps.draft.value =
      deps.draft.value.slice(0, start) + text + deps.draft.value.slice(end);
    nextTick(() => {
      if (!textarea) return;
      const position = start + text.length;
      textarea.focus();
      textarea.setSelectionRange(position, position);
    });
  }

  /** AI 会话快捷命令：在光标处插入 `/kb ` / `/do ` 前缀 */
  function insertAiCommand(prefix: string) {
    insertText(`${prefix} `);
  }

  function submit() {
    if (deps.isStreaming.value) return;
    const content = deps.draft.value.trim();
    if (!content) return;
    deps.draft.value = "";
    // 由父组件按当前会话类型路由到「普通发送」或「AI 提问」
    deps.onSend(content);
  }

  /** 输入区键盘：@ 候选打开时上下键/Enter/Esc 由候选接管，否则 Enter 发送 */
  function onComposerKeydown(event: Event | KeyboardEvent) {
    if (!(event instanceof KeyboardEvent)) return;
    // 输入法组词确认（isComposing / 229）期间回车只用于选词，不发送
    if (event.isComposing || event.keyCode === 229) return;
    if (deps.mention.mentionCandidates.value.length) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        deps.mention.moveMention(event.key === "ArrowDown" ? 1 : -1);
        return;
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        deps.mention.chooseMention();
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        deps.mention.dismissMentions();
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  // 切换会话时清空草稿（避免把 A 会话的内容发到 B 会话）。
  // 只按「有效会话」比较：会话列表刷新 / 加载态会使 room 短暂为 undefined，
  // 若把它当作一次切换，用户正在输入的内容会被清掉（发送按钮随即置灰）。
  let lastRoomId: string | number | undefined;
  watch(
    deps.roomId,
    id => {
      if (id === undefined) return;
      if (lastRoomId !== undefined && id !== lastRoomId) deps.draft.value = "";
      lastRoomId = id;
    },
    { immediate: true }
  );

  return {
    insertEmoji: insertText,
    insertAiCommand,
    submit,
    onComposerKeydown
  };
}
