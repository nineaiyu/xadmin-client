import { defineComponent, h, type PropType } from "vue";
import { useI18n } from "vue-i18n";
import { ElInput, ElOption, ElSelect } from "element-plus";
import { approvalFlowApi } from "@/api/approval/approvalFlow";
import ApproverPicker from "@/extensions/approval/approval/components/ApproverPicker.vue";
import { splitValues } from "@/extensions/approval/approval/utils/assigneeValues";
import type { FieldRow, NodeRow } from "./flowConfig";
import {
  approverTypeOf,
  isApproverType,
  writeAssigneeValue,
  writeCcUsers
} from "./utils/flowNodesOps";

/**
 * 节点编辑表格「审批人值 / 抄送人」两列的单元格渲染（自 FlowNodesEditor 模板抽出，
 * 行数门禁）：每格只渲染一个控件或其占位符，不引入包裹元素，DOM 与抽取前一致。
 */

/** 审批人值：部门负责人只读 / 候选目录多选 / 发起人自选 / 表单字段 / 未知类型纯文本 */
export const NodeAssigneeValueCell = defineComponent({
  name: "FlowNodeAssigneeValueCell",
  props: {
    row: { type: Object as PropType<NodeRow>, required: true },
    nodes: { type: Array as PropType<NodeRow[]>, required: true },
    index: { type: Number, required: true },
    fields: { type: Array as PropType<FieldRow[]>, default: undefined }
  },
  setup(props) {
    const { t } = useI18n();
    // 静态 key 分派：避免 t(`..._${type}`) 这类动态调用（i18n 门禁无法静态核对）
    const hintOf = (type: string) => {
      switch (type) {
        case "user":
          return t("systemApprovalFlow.assigneeHint_user");
        case "post":
          return t("systemApprovalFlow.assigneeHint_post");
        case "field":
          return t("systemApprovalFlow.assigneeHint_field");
        case "leader":
          return t("systemApprovalFlow.assigneeHint_leader");
        case "select":
          return t("systemApprovalFlow.assigneeHint_select");
        default:
          return t("systemApprovalFlow.assigneeHint_role");
      }
    };
    return () => {
      const row = props.row;
      const label = t("systemApprovalFlow.assigneeValue");
      const onInput = (value: string) => {
        row.assignee_value = value;
      };
      if (row.node_type !== "approval") return h("span", "—");
      if (row.assignee_type === "leader") {
        return h(ElInput, {
          size: "small",
          disabled: true,
          modelValue: row.assignee_value,
          "onUpdate:modelValue": onInput,
          placeholder: t("systemApprovalFlow.assigneeHint_leader"),
          "aria-label": label
        });
      }
      if (isApproverType(row.assignee_type)) {
        return h(ApproverPicker, {
          size: "small",
          modelValue: splitValues(row.assignee_value),
          type: approverTypeOf(row.assignee_type),
          fetcher: approvalFlowApi.candidateOptions,
          truncatedHint: true,
          placeholder: hintOf(row.assignee_type),
          "aria-label": label,
          "onUpdate:modelValue": (value: unknown) =>
            writeAssigneeValue(props.nodes, props.index, value)
        });
      }
      if (row.assignee_type === "select") {
        return h(ElInput, {
          size: "small",
          modelValue: row.assignee_value,
          "onUpdate:modelValue": onInput,
          placeholder: t("systemApprovalFlow.assigneeHint_select"),
          "aria-label": label
        });
      }
      const fields = props.fields ?? [];
      if (row.assignee_type === "field" && fields.length) {
        return h(
          ElSelect,
          {
            size: "small",
            clearable: true,
            modelValue: row.assignee_value,
            "onUpdate:modelValue": onInput,
            placeholder: t("systemApprovalFlow.assigneeHint_field"),
            "aria-label": label
          },
          () =>
            fields.map(field =>
              h(ElOption, {
                key: field.key,
                label: field.label || field.key,
                value: field.key
              })
            )
        );
      }
      return h(ElInput, {
        size: "small",
        modelValue: row.assignee_value,
        "onUpdate:modelValue": onInput,
        placeholder: hintOf(row.assignee_type),
        "aria-label": label
      });
    };
  }
});

/** 节点级抄送人：与审批人同口径的多选（用户名数组），非审批节点只显示占位符 */
export const NodeCcUsersCell = defineComponent({
  name: "FlowNodeCcUsersCell",
  props: {
    row: { type: Object as PropType<NodeRow>, required: true }
  },
  setup(props) {
    const { t } = useI18n();
    return () => {
      const row = props.row;
      if (row.node_type !== "approval") return h("span", "—");
      return h(ApproverPicker, {
        modelValue: row.cc_users || [],
        type: "user",
        fetcher: approvalFlowApi.candidateOptions,
        placeholder: t("systemApprovalFlow.ccUsersHint"),
        "aria-label": t("systemApprovalFlow.ccUsers"),
        "onUpdate:modelValue": (value: unknown) => writeCcUsers(row, value)
      });
    };
  }
});
