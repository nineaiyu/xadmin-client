import { h } from "vue";
import type { useI18n } from "vue-i18n";
import { addDrawer } from "@/components/ReDrawer";
import { isSuccess } from "@/api/types";
import { mcpServerApi, type McpServerItem } from "@/extensions/ai/api/ai/mcp";
import { message } from "@/utils/message";
import { normalizeError } from "@/utils/apiError";
import McpToolsDrawer from "../components/McpToolsDrawer.vue";
import McpCallLogsDrawer from "../components/McpCallLogsDrawer.vue";

import { drawerSize } from "@/components/ReDialog/size";
type TFunction = ReturnType<typeof useI18n>["t"];

/** MCP 服务器行操作（自 mcp/utils/hook 抽出）：同步工具快照 / 工具抽屉 / 调用审计 */
export function useMcpTools({
  t,
  refresh
}: {
  t: TFunction;
  refresh: () => void;
}) {
  /** 行内同步：loading 由按钮组件按行持有（每行独立实例），同步期间禁点防并发触发 */
  const runSync = async (row: McpServerItem, loading?: { value: boolean }) => {
    if (loading?.value) return;
    if (loading) loading.value = true;
    try {
      const res = await mcpServerApi.sync(row.pk).catch(normalizeError);
      if (isSuccess(res)) {
        const count = (res.data as { count?: number } | null)?.count ?? 0;
        message(t("mcp.syncDone", { count }), { type: "success" });
      } else {
        message(String(res.detail ?? t("results.failed")), { type: "warning" });
      }
    } finally {
      if (loading) loading.value = false;
    }
    refresh();
  };

  const openTools = (row: McpServerItem) => {
    addDrawer({
      title: t("mcp.drawerTitle", { name: row.name }),
      size: drawerSize("lg"),
      destroyOnClose: true,
      closeOnClickModal: false,
      hideFooter: true,
      contentRenderer: () =>
        h(McpToolsDrawer, { row, onSynced: () => refresh() })
    });
  };

  /** 调用审计抽屉：单服务器流水（list:McpCallLog 权限点在按钮 show 已收敛） */
  const openLogs = (row: McpServerItem) => {
    addDrawer({
      title: t("mcp.logs"),
      size: drawerSize("lg"),
      destroyOnClose: true,
      closeOnClickModal: false,
      hideFooter: true,
      contentRenderer: () => h(McpCallLogsDrawer, { server: row })
    });
  };

  return { runSync, openTools, openLogs };
}
