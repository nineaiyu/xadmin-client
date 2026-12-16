import { reactive, ref } from "vue";

import { approvalInstanceApi } from "@/api/approval/approvalFlow";
import { getDictItems, type DictItem } from "@/utils/dict";
import type { FlowOption, FormField } from "./startInstanceForm";

/**
 * 发起申请弹窗的数据源：可发起流程清单与动态字段的字典候选项。
 *
 * 流程选项走 `available-flows` 轻量接口（申请人无需流程定义管理权限）；
 * 字典拉取失败降级为空候选（选择器仍可手填其余字段），不让单条失败中断后续字段。
 */
export function useStartInstanceFlows() {
  const loading = ref(false);
  const flows = ref<FlowOption[]>([]);
  const dictOptions = reactive<Record<string, DictItem[]>>({});

  async function loadDicts(rows: FormField[]) {
    for (const field of rows) {
      const code = (field.dict ?? "").trim();
      if (code && !dictOptions[code]) {
        dictOptions[code] = await getDictItems(code).catch(() => []);
      }
    }
  }

  async function loadFlows() {
    loading.value = true;
    try {
      // http 层失败已统一提示，归一为 null：流程列表保持空态
      const res = await approvalInstanceApi.availableFlows().catch(() => null);
      // DataListResult 的行类型为通用 RecordType：按本接口契约收窄为 FlowOption
      flows.value =
        res && Array.isArray(res.data) ? (res.data as FlowOption[]) : [];
    } finally {
      loading.value = false;
    }
  }

  return { loading, flows, dictOptions, loadDicts, loadFlows };
}
