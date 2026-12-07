import type { Ref } from "vue";
import { useRouter } from "vue-router";
import { goUserDetail } from "@/views/system/hooks";
import type { PageColumn, PageTableColumn } from "@/components/RePlusPage";
import { formatOperationLogDetailColumns } from "./operationLogDetailColumns";
import {
  formatOperationLogListColumns,
  type OperationLogCreatorRow
} from "./operationLogListColumns";
import type { useI18n } from "vue-i18n";

type TFunction = ReturnType<typeof useI18n>["t"];

// 保持既有公开出口：diff 解析已下沉到 operationLogChanges
export { parseChanges } from "./operationLogChanges";

/**
 * 操作日志列渲染（自 hook.tsx 抽出）：列表列（创建人跳转 / 方法+路径 /
 * 慢请求标红）与详情抽屉列（changes 对照表、request_uuid 可复制）。
 * 具体列处理器见 operationLogListColumns / operationLogDetailColumns。
 */
export function useOperationLogColumns({
  t,
  slowThreshold
}: {
  t: TFunction;
  slowThreshold: Ref<number>;
}) {
  const router = useRouter();

  const onGoDetail = (row: OperationLogCreatorRow) => {
    goUserDetail(router, row?.creator?.pk);
  };

  return {
    listColumnsFormat: (columns: PageTableColumn[]) =>
      formatOperationLogListColumns(columns, { onGoDetail, slowThreshold }),
    detailColumnsFormat: (columns: PageColumn[]) =>
      formatOperationLogDetailColumns(columns, { t, slowThreshold })
  };
}
