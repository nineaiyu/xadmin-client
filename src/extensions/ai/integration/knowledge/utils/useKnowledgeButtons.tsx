import { shallowRef, type Ref } from "vue";
import type { useI18n } from "vue-i18n";
import { hasAuth } from "@/router/utils";
import {
  withButtonLoading,
  type OperationProps
} from "@/components/RePlusPage";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import Plus from "~icons/ep/plus";
import Refresh from "~icons/ep/refresh";
import Check from "~icons/ep/check";
import Close from "~icons/ep/close";
import type { KnowledgeRow } from "./useKnowledgeDocument";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 知识库按钮装配（自 knowledge/utils/hook 抽出）：工具栏「上传 / 同步仓库 /
 * 构建向量索引 / 批量启停」（批量删除走框架内建入口）与行操作「预览」。
 */
export function useKnowledgeButtons({
  t,
  flags: { canCreate, canSync, canBatchToggle, canBuildEmbeddings },
  hasSelection,
  openUpload,
  syncRepo,
  buildEmbeddings,
  batchToggle,
  openKnowledgePanel,
  openRetrieveTest,
  canRetrieveTest
}: {
  t: TFunction;
  flags: {
    canCreate: boolean;
    canSync: boolean;
    canBatchToggle: boolean;
    canBuildEmbeddings: boolean;
  };
  /** 当前是否勾选行（批量启停与框架批量删除同口径：未选不出现） */
  hasSelection: Ref<boolean>;
  openUpload: () => void;
  syncRepo: () => Promise<void>;
  buildEmbeddings: () => Promise<void>;
  batchToggle: (isActive: boolean) => () => Promise<void>;
  openKnowledgePanel: (row: KnowledgeRow) => void;
  openRetrieveTest: () => void;
  canRetrieveTest: boolean;
}) {
  const tableBarButtonsProps = shallowRef<OperationProps>({
    buttons: [
      {
        text: t("aiKnowledge.upload"),
        code: "upload",
        props: {
          type: "primary",
          icon: useRenderIcon(Plus)
        },
        onClick: openUpload,
        show: canCreate
      },
      {
        text: t("aiKnowledge.syncRepo"),
        code: "syncRepo",
        props: { icon: useRenderIcon(Refresh) },
        onClick: withButtonLoading(syncRepo),
        show: canSync
      },
      {
        text: t("aiKnowledge.buildEmbeddings"),
        code: "buildEmbeddings",
        props: { icon: useRenderIcon("ep/magic-stick") },
        onClick: withButtonLoading(buildEmbeddings),
        show: canBuildEmbeddings
      },
      {
        text: t("aiKnowledge.retrieveTest"),
        code: "retrieveTest",
        props: { plain: true, icon: useRenderIcon("ep/search") },
        onClick: openRetrieveTest,
        show: canRetrieveTest
      },
      {
        text: t("aiKnowledge.batchEnable"),
        code: "batchEnable",
        props: { plain: true, icon: useRenderIcon(Check) },
        onClick: withButtonLoading(batchToggle(true)),
        show: () => canBatchToggle && hasSelection.value
      },
      {
        text: t("aiKnowledge.batchDisable"),
        code: "batchDisable",
        props: { plain: true, icon: useRenderIcon(Close) },
        onClick: withButtonLoading(batchToggle(false)),
        show: () => canBatchToggle && hasSelection.value
      }
    ]
  });

  const operationButtonsProps = shallowRef<OperationProps>({
    // 行操作收敛进抽屉后操作列只需容纳「预览」一个入口
    width: 140,
    // 文档资料与正文由「管理文档」抽屉承载，关闭框架默认详情入口避免重复
    hideDetail: true,
    buttons: [
      {
        text: t("aiKnowledge.preview"),
        code: "preview",
        props: { link: true },
        onClick: ({ row }) => openKnowledgePanel(row as KnowledgeRow),
        index: 10,
        // 抽屉读文档详情（retrieve）：无权限时隐藏入口而不是点开报 403
        show: hasAuth("retrieve:AiKnowledge")
      }
    ]
  });

  return { tableBarButtonsProps, operationButtonsProps };
}
