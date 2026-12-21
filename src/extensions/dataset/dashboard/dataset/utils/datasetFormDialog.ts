import { h, onMounted, ref } from "vue";
import { addDialog } from "@/components/ReDialog";
import { dialogSize } from "@/components/ReDialog/size";
import { isSuccess } from "@/api/types";
import { normalizeError } from "@/utils/apiError";
import { message } from "@/utils/message";
import { useDialogForm } from "@/hooks/useDialogForm";
import {
  datasetApi,
  type DatasetItem,
  type DatasetMeta
} from "@/extensions/dataset/api/dataset/datasets";
import DatasetForm from "../components/DatasetForm.vue";
import type { Ref } from "vue";
import type { useI18n } from "vue-i18n";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 数据集新建/编辑弹窗与设计器元数据（自 hook.tsx 抽出）。
 * 元数据拉取失败点名：此前无捕获，失败后编辑弹窗模型/字段下拉恒空，无从判断。
 */
export function useDatasetFormDialog({
  t,
  tableRef
}: {
  t: TFunction;
  tableRef: Ref;
}) {
  /** 设计器元数据（模型白名单 + 字段清单）：编辑弹窗与列格式共用 */
  const meta = ref<DatasetMeta>({ models: [], fields: {} });

  onMounted(async () => {
    const res = await datasetApi.meta().catch(() => null);
    if (res && isSuccess(res)) {
      meta.value = res.data;
    } else {
      message(t("dataDataset.metaLoadFailed"), { type: "warning" });
    }
  });

  const formRef = ref<InstanceType<typeof DatasetForm>>();

  /** 渲染弹窗：row = null 为新建；编辑传 retrieve 取回的详情（列表行不含定义明细） */
  const showForm = (row: DatasetItem | null) => {
    formRef.value = undefined;
    // 显式指定载荷泛型：ref 包装的实例类型无法从 getPayload 返回类型反推（TS 退化 unknown）
    const { beforeSure } = useDialogForm<Record<string, unknown>>({
      formRef,
      submit: payload =>
        row
          ? datasetApi.partialUpdate(row.pk, payload)
          : datasetApi.create(payload),
      successText: t("dataDataset.saveOk"),
      // 先关弹窗再刷新列表，避免刷新耗时导致弹窗滞留（useDialogForm 内 done 先于回调）
      onSuccess: () => tableRef.value?.handleGetData()
    });
    addDialog({
      title: row ? t("dataDataset.edit") : t("dataDataset.create"),
      width: dialogSize("lg"),
      draggable: true,
      destroyOnClose: true,
      closeOnClickModal: false,
      sureBtnLoading: true,
      contentRenderer: () =>
        h(DatasetForm, { ref: formRef, row, meta: meta.value }),
      beforeSure
    });
  };

  /** 取详情失败的结果分支：提示可读原因后不弹窗，避免在空表单上二次提交覆盖既有定义 */
  const detailOf = async (row: DatasetItem): Promise<DatasetItem | null> => {
    const res = await datasetApi
      .retrieve<DatasetItem>(row.pk)
      .catch(normalizeError);
    if (isSuccess(res) && res.data) return res.data;
    message(String(res.detail || t("dataDataset.detailLoadFailed")), {
      type: "error"
    });
    return null;
  };

  /**
   * 打开新建/编辑弹窗。
   *
   * 编辑态先按 pk 取详情：列表响应已裁掉 filters / ordering（弹窗专用的定义明细），
   * 直读列表行会把过滤条件与排序回填成空值并在保存时清空既有定义。
   * 取数期间按钮自旋（loading 由行内按钮注入，与执行预览同款）。
   */
  const openDialog = async (
    row: DatasetItem | null,
    loading?: { value: boolean }
  ) => {
    if (!row) {
      showForm(null);
      return;
    }
    if (loading) loading.value = true;
    try {
      const detail = await detailOf(row);
      if (detail) showForm(detail);
    } finally {
      if (loading) loading.value = false;
    }
  };

  return { meta, openDialog };
}
