import { computed } from "vue";
import { hasAuth } from "@/router/utils";

/**
 * AI 控制台权限点：权限表是异步就绪的 store 状态，setup 期一次性快照会失真，
 * 故一律用 computed 响应式求值。
 */
export function useAiConsolePermissions() {
  const canAsk = computed(() => hasAuth("ask:AiAssistant"));
  const canInterpret = computed(() => hasAuth("interpret:AiAssistant"));
  const canRun = computed(() => hasAuth("run:AiAssistant"));
  const canExecute = computed(() => hasAuth("actionExecute:AiAssistant"));
  const canUseConsole = computed(
    () => canAsk.value || canInterpret.value || canExecute.value
  );
  /** 配置页有独立权限面：无权限的账号不渲染跳转（否则落到 404），降级提示联系管理员 */
  const canOpenConfig = computed(() => hasAuth("list:AiAssistantConfig"));

  return {
    canAsk,
    canInterpret,
    canRun,
    canExecute,
    canUseConsole,
    canOpenConfig
  };
}
