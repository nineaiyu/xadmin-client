import { computed, h, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import type { AiConsoleFeature, AiToolsResult } from "@/api/ai/ai";
import { addDrawer } from "@/components/ReDrawer";
import { drawerSize } from "@/components/ReDialog/size";
import ToolCatalogDrawer from "../components/ToolCatalogDrawer.vue";

/**
 * 工具目录（只读）：命令式抽屉，内容组件只接收工具清单。
 *
 * 入口只在「指令执行」出现：问答 / 数据查询不消费工具清单。
 */
export function useAiToolsCatalog(deps: {
  feature: Ref<AiConsoleFeature>;
  tools: Ref<AiToolsResult | null>;
}) {
  const { t } = useI18n();

  const openToolCatalog = () => {
    addDrawer({
      title: t("ai.toolCatalogTitle"),
      size: drawerSize("sm"),
      hideFooter: true,
      contentRenderer: () =>
        h(ToolCatalogDrawer, { tools: deps.tools.value?.tools ?? [] })
    });
  };

  const showToolCatalog = computed(
    () =>
      deps.feature.value === "action" && Boolean(deps.tools.value?.tools.length)
  );

  return { openToolCatalog, showToolCatalog };
}
