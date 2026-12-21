import { h } from "vue";
import type { useI18n } from "vue-i18n";
import { addDialog } from "@/components/ReDialog";
import { dialogSize } from "@/components/ReDialog/size";
import KnowledgeRetrieveTest from "../components/KnowledgeRetrieveTest.vue";

/**
 * 知识库检索测试台弹窗：按问题验证问答链路对当前知识库的实际命中效果
 * （词频 + 可用时的向量混合、查询侧停用词过滤，与问答链路同源）。
 */
export function useKnowledgeRetrieveTest({
  t
}: {
  t: ReturnType<typeof useI18n>["t"];
}) {
  const openRetrieveTest = () => {
    addDialog({
      title: t("aiKnowledge.retrieveTest"),
      width: dialogSize("md"),
      hideFooter: true,
      contentRenderer: () => h(KnowledgeRetrieveTest)
    });
  };

  return { openRetrieveTest };
}
