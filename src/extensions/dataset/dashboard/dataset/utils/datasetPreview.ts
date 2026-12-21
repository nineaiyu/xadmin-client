import { computed, reactive, ref } from "vue";
import { isSuccess } from "@/api/types";
import { message } from "@/utils/message";
import { downloadBlob } from "@/utils/download";
import {
  datasetApi,
  type DatasetItem
} from "@/extensions/dataset/api/dataset/datasets";
import { escapeCsvCell } from "./csv";
import type { useI18n } from "vue-i18n";

type TFunction = ReturnType<typeof useI18n>["t"];

/** 行明细预览结果（执行结果可见列 / 行 / 总数） */
type PreviewResult = {
  columns: string[];
  rows: Record<string, unknown>[];
  total: number;
};

/** 聚合预览结果（序列 name/value，与图表数据源同口径） */
type AggregateResult = {
  name: string;
  series: { name: string; value: number }[];
};

/** 聚合预览参数：分组 / 指标 / 数值字段 / 时间粒度（与看板卡片同款语义） */
type AggregateForm = {
  group_by: string;
  metric: "count" | "sum" | "avg";
  value_field: string;
  date_trunc: "" | "day" | "month";
};

/**
 * 对象 URL 释放延迟：下载是浏览器的异步动作，同帧 `revokeObjectURL` 在 Safari /
 * WebKit 上会赶在读取 blob 之前释放，落成 0 字节文件。取与图片导出同一延迟口径
 * （`@/utils/imageExport` 的 10s），有界且不长期占用内存。
 */
const CSV_REVOKE_DELAY_MS = 10_000;

/** 预览结果导出 CSV（前端生成，字段权限已在执行侧收敛，导出的即所见行） */
function downloadCsv(lines: string[], filename: string) {
  // BOM 头保证 Excel 打开中文不乱码
  const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], {
    type: "text/csv;charset=utf-8"
  });
  downloadBlob(filename, blob, CSV_REVOKE_DELAY_MS);
}

/** 预览取数结果：网络失败与业务失败分开，供调用方选提示文案 */
type PreviewFetchResult =
  | { ok: true; preview: PreviewResult }
  | { ok: false; kind: "network" }
  | { ok: false; kind: "business"; detail?: string };

/** 预览取数：http 层失败已统一提示，归一为 null 后区分网络 / 业务失败 */
async function fetchPreview(row: DatasetItem): Promise<PreviewFetchResult> {
  const res = await datasetApi.execute(row.pk).catch(() => null);
  if (!res) return { ok: false, kind: "network" };
  if (isSuccess(res) && res.data) {
    return { ok: true, preview: res.data as never };
  }
  // 业务失败（配置/权限/服务端校验）：优先展示服务端 detail
  return { ok: false, kind: "business", detail: res.detail };
}

/** 聚合取数结果：失败时携带服务端 detail（缺省回落到调用方文案） */
type AggregateFetchResult =
  { ok: true; result: AggregateResult } | { ok: false; detail?: string };

/** 聚合取数：http 层失败归一为 null，业务码失败取 detail */
async function fetchAggregatePreview(
  row: DatasetItem,
  form: AggregateForm,
  needsValue: boolean
): Promise<AggregateFetchResult> {
  const res = await datasetApi
    .aggregate(row.pk, {
      group_by: form.group_by,
      metric: form.metric,
      date_trunc: form.date_trunc || undefined,
      value_field: needsValue ? form.value_field : undefined
    })
    .catch(() => null);
  if (res && isSuccess(res)) {
    return { ok: true, result: res.data as never };
  }
  return { ok: false, detail: res?.detail };
}

/** 预览状态：行明细与聚合预览共用的选择态 / 结果态 / 请求序号 */
function createPreviewState() {
  const previewDialog = ref(false);
  const previewRow = ref<DatasetItem | null>(null);
  const preview = ref<PreviewResult | null>(null);

  /** 预览模式：rows = 行明细；aggregate = 聚合序列（图表数据源同口径） */
  const previewMode = ref<"rows" | "aggregate">("rows");
  const aggregateForm = reactive<AggregateForm>({
    group_by: "",
    metric: "count",
    value_field: "",
    date_trunc: ""
  });
  const aggregateResult = ref<AggregateResult | null>(null);
  const aggregateLoading = ref(false);

  const needsAggregateValue = computed(
    () => aggregateForm.metric === "sum" || aggregateForm.metric === "avg"
  );

  /** sum/avg 数值字段候选：数值列 ∩ 执行结果可见列（字段权限裁掉的列不再可选） */
  const aggregateNumericColumns = computed(() => {
    const numeric = previewRow.value?.numeric_columns ?? [];
    const visible = new Set(preview.value?.columns ?? []);
    return numeric.filter(column => visible.has(column));
  });

  /** 预览请求序号：快速连续点不同行时，先发后到的旧响应不能覆盖新状态 */
  const previewSeq = { value: 0 };

  return {
    previewDialog,
    previewRow,
    preview,
    previewMode,
    aggregateForm,
    aggregateResult,
    aggregateLoading,
    needsAggregateValue,
    aggregateNumericColumns,
    previewSeq
  };
}

type PreviewState = ReturnType<typeof createPreviewState>;

/** 预览动作域：指标切换、聚合执行、行明细预览（含过期响应守卫） */
function createPreviewActions({
  t,
  state
}: {
  t: TFunction;
  state: PreviewState;
}) {
  const {
    previewDialog,
    previewRow,
    preview,
    previewMode,
    aggregateForm,
    aggregateResult,
    aggregateLoading,
    needsAggregateValue,
    aggregateNumericColumns,
    previewSeq
  } = state;

  /** 指标切换：count 不需要取值列；sum/avg 缺省补首个数值列 */
  const onAggregateMetricChange = () => {
    if (
      needsAggregateValue.value &&
      !aggregateNumericColumns.value.includes(aggregateForm.value_field)
    ) {
      aggregateForm.value_field = aggregateNumericColumns.value[0] ?? "";
    }
    if (!needsAggregateValue.value) {
      aggregateForm.value_field = "";
    }
  };

  const runAggregatePreview = async () => {
    const row = previewRow.value;
    if (!row) return;
    aggregateLoading.value = true;
    try {
      const res = await fetchAggregatePreview(
        row,
        aggregateForm,
        needsAggregateValue.value
      );
      if (res.ok) {
        aggregateResult.value = res.result;
      } else {
        // 清空上次结果，避免展示陈旧聚合
        aggregateResult.value = null;
        message(String(res.detail || t("results.failed")), {
          type: "warning"
        });
      }
    } finally {
      aggregateLoading.value = false;
    }
  };

  /** 预览取数：行内「预览」按钮经 onClick 上下文注入 loading（按钮自旋） */
  const openPreview = async (
    row: DatasetItem,
    loading?: { value: boolean }
  ) => {
    previewRow.value = row;
    previewMode.value = "rows";
    // 先清空旧行并关闭弹窗：二次预览失败时不能继续展示上一个数据集的内容
    preview.value = null;
    previewDialog.value = false;
    aggregateResult.value = null;
    aggregateForm.group_by = row.columns[0] ?? "";
    aggregateForm.value_field = "";
    if (loading) loading.value = true;
    const seq = ++previewSeq.value;
    try {
      const res = await fetchPreview(row);
      if (seq !== previewSeq.value) return;
      if (res.ok) {
        preview.value = res.preview;
        previewDialog.value = true;
      } else if (res.kind === "network") {
        message(t("dataDataset.previewNetworkFailed"), { type: "error" });
      } else {
        message(String(res.detail || t("dataDataset.previewFailed")), {
          type: "warning"
        });
      }
    } finally {
      if (loading && seq === previewSeq.value) loading.value = false;
    }
  };

  return { onAggregateMetricChange, runAggregatePreview, openPreview };
}

/** 行明细 CSV 行（列头 + 逐行转义） */
function buildPreviewCsvLines(preview: PreviewResult) {
  const { columns, rows } = preview;
  return [
    columns.map(escapeCsvCell).join(","),
    ...rows.map(row => columns.map(col => escapeCsvCell(row[col])).join(","))
  ];
}

/** 聚合 CSV 行（序列 name/value 两列，与图表数据源一致） */
function buildAggregateCsvLines(result: AggregateResult, t: TFunction) {
  return [
    [t("dataDataset.groupName"), t("dataDataset.metricValue")]
      .map(escapeCsvCell)
      .join(","),
    ...result.series.map(item =>
      [escapeCsvCell(item.name), escapeCsvCell(item.value)].join(",")
    )
  ];
}

/**
 * 数据集执行预览（自 hook.tsx 抽出，只读展示弹窗）：行明细取数与 CSV 导出，
 * 聚合预览参数（分组/指标/数值字段/时间粒度，与看板卡片同款语义）与结果。
 * 状态与动作分别见 createPreviewState / createPreviewActions，本 hook 只做接线。
 */
export function useDatasetPreview({ t }: { t: TFunction }) {
  const state = createPreviewState();
  const actions = createPreviewActions({ t, state });

  /** 预览结果导出 CSV（行明细：列头 + 逐行转义） */
  const exportPreviewCsv = () => {
    if (!state.preview.value) return;
    downloadCsv(
      buildPreviewCsvLines(state.preview.value),
      `dataset-preview-${Date.now()}.csv`
    );
  };

  /** 聚合预览导出 CSV（序列 name/value 两列，与图表数据源一致） */
  const exportAggregateCsv = () => {
    if (!state.aggregateResult.value) return;
    downloadCsv(
      buildAggregateCsvLines(state.aggregateResult.value, t),
      `dataset-aggregate-${Date.now()}.csv`
    );
  };

  return {
    previewDialog: state.previewDialog,
    previewRow: state.previewRow,
    preview: state.preview,
    previewMode: state.previewMode,
    aggregateForm: state.aggregateForm,
    aggregateResult: state.aggregateResult,
    aggregateLoading: state.aggregateLoading,
    aggregateNumericColumns: state.aggregateNumericColumns,
    needsAggregateValue: state.needsAggregateValue,
    onAggregateMetricChange: actions.onAggregateMetricChange,
    runAggregatePreview: actions.runAggregatePreview,
    openPreview: actions.openPreview,
    exportPreviewCsv,
    exportAggregateCsv
  };
}
