import { message } from "@/utils/message";
import { handleOperation } from "./handle";
import { confirmImpact } from "./impact";
import { ref, type Ref } from "vue";
import type { BaseApi } from "@/api/base";
import type { PlusPageFormApi } from "./plusPageFormApi";
import type { useI18n } from "vue-i18n";

type TFunction = ReturnType<typeof useI18n>["t"];

type PageDeleteContext = {
  dataList: Ref<unknown[]>;
  searchFields: Ref<{ page?: number }>;
  tablePagination: Ref<{ currentPage?: number; pageSize?: number }>;
};

/**
 * 删空当前页后页码回落：删除前当前页数据量不超过本次删除量、且不在第一页时，
 * 先回到上一页再刷新。否则请求仍带原页码，后端对越界页返回 404，
 * 列表会停在「加载失败」错误态且重试仍是同一越界页。
 */
function rollbackPageIfEmptied(
  { dataList, searchFields, tablePagination }: PageDeleteContext,
  removed: number
) {
  const currentPage = Number(tablePagination.value.currentPage) || 1;
  if (currentPage <= 1 || dataList.value.length > removed) return;
  const page = currentPage - 1;
  tablePagination.value.currentPage = page;
  searchFields.value.page = page;
}

/** 批量删除部分失败的汇总提示（最多展示前 3 条明细） */
function notifyBatchPartial(
  t: TFunction,
  failures: Array<{ pk: string; detail: string }>
) {
  message(
    t("results.batchPartial", {
      n: failures.length,
      detail: failures
        .slice(0, 3)
        .map(item => `${String(item.pk).slice(0, 8)}: ${item.detail}`)
        .join("；")
    }),
    { type: "warning" }
  );
}

/** 删除与批量删除（自 usePlusPageForm.ts 抽出），均含影响面预检 */
export function createDeleteActions({
  rawApi,
  api,
  t,
  dataList,
  searchFields,
  tablePagination,
  selectedNum,
  getSelectPks,
  onSelectionCancel,
  handleGetData
}: {
  rawApi: Partial<BaseApi>;
  api: PlusPageFormApi;
  t: TFunction;
  dataList: Ref<unknown[]>;
  searchFields: Ref<{ page?: number }>;
  tablePagination: Ref<{ currentPage?: number; pageSize?: number }>;
  selectedNum: Ref<number>;
  getSelectPks: (key?: string) => (string | number)[];
  onSelectionCancel: () => void;
  handleGetData: (queryParams?: object) => void;
}) {
  const pageContext: PageDeleteContext = {
    dataList,
    searchFields,
    tablePagination
  };

  const handleDelete = async (
    row: { pk?: string | number; id?: string | number },
    requestEnd?: (options?: object) => void
  ) => {
    const pk = (row?.pk ?? row?.id) as string | number;
    // 影响面预检：有引用先弹窗确认；取消时收尾按钮 loading
    if (!(await confirmImpact(rawApi as BaseApi, [pk], t))) {
      requestEnd?.();
      return;
    }
    handleOperation({
      t,
      apiReq: api.destroy(pk, { impact_confirmed: true }),
      success() {
        rollbackPageIfEmptied(pageContext, 1);
        handleGetData();
      },
      requestEnd
    });
  };

  /** 批量删除请求中的 loading（影响面预检 → 请求结束全程），防重复点击 */
  const batchDeleteLoading = ref(false);

  const handleManyDelete = async () => {
    if (selectedNum.value === 0) {
      message(t("results.noSelectedData"), { type: "error" });
      return;
    }
    if (batchDeleteLoading.value) return;
    const pks = getSelectPks("pk");
    batchDeleteLoading.value = true;
    if (!(await confirmImpact(rawApi as BaseApi, pks, t))) {
      batchDeleteLoading.value = false;
      return;
    }

    handleOperation({
      t,
      apiReq: api.batchDestroy(pks, { impact_confirmed: true }),
      requestEnd() {
        batchDeleteLoading.value = false;
      },
      success(res) {
        const failures =
          (res?.data as { failures?: Array<{ pk: string; detail: string }> })
            ?.failures ?? [];
        if (failures.length) notifyBatchPartial(t, failures);
        // 部分失败时按实际删除量判断是否删空当前页
        rollbackPageIfEmptied(pageContext, pks.length - failures.length);
        onSelectionCancel();
        handleGetData();
      }
    });
  };

  return { handleDelete, handleManyDelete, batchDeleteLoading };
}
