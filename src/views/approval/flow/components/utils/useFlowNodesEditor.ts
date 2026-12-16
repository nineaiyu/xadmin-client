/**
 * 审批节点编辑表格的事件接线（确认框 + 路由弹层），纯逻辑见同目录 flowNodesOps.ts。
 *
 * 自 FlowNodesEditor.vue 抽出（行数门禁）：返回的函数即模板里绑定的处理器。
 */
import { h, ref } from "vue";
import { useI18n } from "vue-i18n";
import { addDialog } from "@/components/ReDialog";
import { dialogSize } from "@/components/ReDialog/size";
import { useConfirm } from "@/hooks/useConfirm";
import type { NodeRow } from "../flowConfig";
import RouteEditorForm from "../RouteEditorForm.vue";
import {
  appendNode,
  buildRouteEditorContext,
  deleteNodeAt,
  moveNodeAt
} from "./flowNodesOps";

export function useFlowNodesEditor() {
  const { t } = useI18n();
  const confirm = useConfirm();
  const routeFormRef = ref<InstanceType<typeof RouteEditorForm>>();

  async function removeNode(nodes: NodeRow[], index: number) {
    if (!(await confirm(t("systemApprovalFlow.removeNodeConfirm")))) return;
    deleteNodeAt(nodes, index);
  }

  function openRouteEditor(nodes: NodeRow[], index: number) {
    routeFormRef.value = undefined;
    addDialog({
      title: t("systemApprovalFlow.routesTitle"),
      width: dialogSize("lg"),
      draggable: true,
      destroyOnClose: true,
      closeOnClickModal: false,
      contentRenderer: () =>
        h(RouteEditorForm, {
          ref: routeFormRef,
          ...buildRouteEditorContext(nodes, index)
        }),
      beforeSure: (done, { closeLoading }) => {
        const updated = routeFormRef.value?.getRoutes();
        if (!updated) {
          closeLoading();
          return;
        }
        // 回写：过滤自环与越界 target（同原实现口径）
        nodes[index].routes = updated;
        done();
      }
    });
  }

  return {
    addNode: appendNode,
    removeNode,
    moveNode: moveNodeAt,
    openRouteEditor
  };
}
