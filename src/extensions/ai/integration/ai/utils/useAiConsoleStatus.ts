import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { message } from "@/utils/message";
import { isSuccess } from "@/api/types";
import { aiAssistantApi, type AiStatus, type AiToolsResult } from "@/api/ai/ai";
import { createRequestSeqGuard } from "@/utils/requestSeq";

/**
 * AI 控制台的状态与工具清单：两者独立渲染，并行拉取；失败态各自记录，
 * 避免入口在界面上静默消失（无状态 / 无工具数却看不出原因）。
 *
 * keep-alive 反复激活会并发重拉，序号守卫只采纳最新一次响应——否则先发后到的
 * 旧响应会把新状态覆盖回旧值（服务端刚开启助手，页面仍停在「未启用」）。
 */
export function useAiConsoleStatus({
  canExecute
}: {
  /** 「指令执行」权限：只授问答的角色不拉工具清单，避免其 403 叠加误导性提示 */
  canExecute: () => boolean;
}) {
  const { t } = useI18n();
  const status = ref<AiStatus | null>(null);
  const tools = ref<AiToolsResult | null>(null);
  /** 状态拉取失败（尚无可渲染的状态时）显示显式错误态而非整页空白 */
  const statusFailed = ref(false);
  /** 工具清单加载失败（无缓存值时）：显式提示 + 重试入口 */
  const toolsFailed = ref(false);
  const guard = createRequestSeqGuard();

  const loadStatus = async () => {
    const ticket = guard.start();
    toolsFailed.value = false;
    // 状态与工具清单并行拉取（两者独立渲染，串行只是历史写法的两段 RTT）
    const withTools = canExecute();
    const [res, toolRes] = await Promise.all([
      aiAssistantApi.status().catch(() => null),
      withTools
        ? aiAssistantApi.tools().catch(() => null)
        : Promise.resolve(null)
    ]);
    // 期间已发起更新的请求：整批响应作废，不得回写状态或收口失败提示
    if (!guard.isLatest(ticket)) return;

    if (res && isSuccess(res)) {
      status.value = res.data as AiStatus;
      statusFailed.value = false;
    } else if (!status.value) {
      // 重新进入页面（keep-alive）时的失败保留已渲染的控制台，只有无任何状态时才显错误态
      statusFailed.value = true;
    }
    if (!withTools) return;

    if (toolRes && isSuccess(toolRes)) {
      tools.value = toolRes.data as AiToolsResult;
      toolsFailed.value = false;
    } else if (!tools.value) {
      // 工具清单失败且无缓存值：显式提示（此前静默，工具数恒显示 0 无从判断）
      toolsFailed.value = true;
      message(t("ai.toolsLoadFailed"), { type: "warning" });
    }
  };

  return { status, tools, statusFailed, toolsFailed, loadStatus };
}
