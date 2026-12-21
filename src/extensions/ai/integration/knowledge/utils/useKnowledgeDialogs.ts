import { h } from "vue";
import type { useI18n } from "vue-i18n";
import { openManageDrawer } from "@/components/ReActionPanel";
import KnowledgePanel from "../components/KnowledgePanel.vue";
import { buildKnowledgeActionGroups } from "./knowledgeActions";
import type { KnowledgeRow } from "./useKnowledgeDocument";

import { drawerSize } from "@/components/ReDialog/size";
type TFunction = ReturnType<typeof useI18n>["t"];

/** 行内字典化字段取标量值：后端 LabeledChoice 下发 {value,label}（或原始字符串） */
export const dictValue = (value: unknown): string =>
  typeof value === "string"
    ? value
    : ((value as { value?: string })?.value ?? "");

/**
 * 知识库「管理文档」抽屉（上传弹窗见 useKnowledgeUpload）：
 * 资料 + 全文/分块 + 启停/删除动作，行操作唯一入口。
 */
export function useKnowledgeDialogs({
  t,
  flags: { canUpdate, canDestroy },
  document: { toggleActive, confirmRemove, isToggling, updateCategory }
}: {
  t: TFunction;
  flags: { canUpdate: boolean; canDestroy: boolean };
  document: {
    toggleActive: (row: KnowledgeRow) => Promise<void>;
    confirmRemove: (row: KnowledgeRow) => void;
    /** 该行启停执行中（抽屉按钮转圈） */
    isToggling?: (pk: string) => boolean;
    /** 修改分类（抽屉「分类」维护入口） */
    updateCategory: (row: KnowledgeRow) => Promise<void>;
  };
}) {
  const openKnowledgePanel = (row: KnowledgeRow) => {
    openManageDrawer({
      title: t("aiKnowledge.panelTitle", { title: row.title }),
      size: drawerSize("lg"),
      drawerOptions: { closeOnClickModal: false },
      render: ({ withClosed }) =>
        h(KnowledgePanel, {
          row,
          groups: buildKnowledgeActionGroups({
            t,
            toggleBusy: isToggling ? () => isToggling(row.pk) : undefined,
            flags: { canUpdate, canDestroy },
            target: {
              isActive: Boolean(row.is_active),
              removable: dictValue(row.source_type) === "upload"
            },
            handlers: {
              // 状态变更类动作执行前先收起抽屉：抽屉内的状态标签与动作文案基于
              // 行快照，收起后重开即为最新状态（同时避免与确认弹窗叠加）
              toggle: withClosed(() => toggleActive(row)),
              remove: withClosed(() => confirmRemove(row)),
              editCategory: withClosed(() => updateCategory(row))
            }
          })
        })
    });
  };

  return { openKnowledgePanel };
}
