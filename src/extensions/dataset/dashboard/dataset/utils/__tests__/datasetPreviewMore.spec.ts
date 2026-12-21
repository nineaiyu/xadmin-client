import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ execute: vi.fn(), aggregate: vi.fn() }));
const messageMock = vi.hoisted(() => vi.fn());
const downloadBlobMock = vi.hoisted(() => vi.fn());

vi.mock("@/extensions/dataset/api/dataset/datasets", () => ({
  datasetApi: api
}));
vi.mock("@/utils/message", () => ({ message: messageMock }));
vi.mock("@/utils/download", () => ({ downloadBlob: downloadBlobMock }));

import type { DatasetItem } from "@/extensions/dataset/api/dataset/datasets";
import { useDatasetPreview } from "../datasetPreview";

/**
 * 数据集执行预览的口径：行明细取数的成功/失败分支与过期响应守卫、聚合参数
 * （分组 / 指标 / 数值字段 / 时间粒度）与结果、CSV 导出的字节内容与文件名。
 */

const t = (key: string) => key;

const row: DatasetItem = {
  pk: "ds-1",
  name: "数据集",
  description: "",
  bound_model: "identity.userinfo",
  columns: ["amount|number", "hidden|number", "name"],
  numeric_columns: ["amount|number", "hidden|number"],
  filters: [],
  ordering: "",
  row_limit: 100,
  config: {},
  visibility: "shared"
};

const previewPage = (columns = ["amount|number", "name"]) => ({
  code: 1000,
  data: { columns, rows: [{ "amount|number": 1 }], total: 1 }
});

/** 可手动敲定的 Promise（模拟慢响应） */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => {
    resolve = res;
  });
  return { promise, resolve };
}

/** 读回下载的 Blob 文本（ignoreBOM：Blob.text() 会吞掉 BOM 头，这里按字节解码） */
async function downloadText() {
  const [, blob] = downloadBlobMock.mock.calls.at(-1) as [string, Blob];
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.execute).mockResolvedValue(previewPage() as never);
  vi.mocked(api.aggregate).mockResolvedValue({
    code: 1000,
    data: { name: "g", series: [{ name: "A", value: 1 }] }
  } as never);
  vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
});

describe("数据集预览：行明细取数", () => {
  it("成功：写入预览、打开弹窗、复位模式与聚合态、按钮 loading 收放", async () => {
    const preview = useDatasetPreview({ t });
    preview.previewMode.value = "aggregate";
    preview.aggregateResult.value = { name: "stale", series: [] };
    preview.aggregateForm.value_field = "hidden|number";
    const loading = { value: false };

    await preview.openPreview(row, loading);

    expect(preview.preview.value).toEqual(previewPage().data);
    expect(preview.previewDialog.value).toBe(true);
    expect(preview.previewMode.value).toBe("rows");
    expect(preview.aggregateResult.value).toBeNull();
    expect(preview.aggregateForm.group_by).toBe("amount|number");
    expect(preview.aggregateForm.value_field).toBe("");
    expect(preview.aggregateForm.metric).toBe("count");
    expect(loading.value).toBe(false);
  });

  it("列清单为空时分组回落空串", async () => {
    const preview = useDatasetPreview({ t });

    await preview.openPreview({ ...row, columns: [] });

    expect(preview.aggregateForm.group_by).toBe("");
  });

  it("业务失败（无 detail）回落通用文案，弹窗不打开", async () => {
    vi.mocked(api.execute).mockResolvedValue({ code: 400 } as never);
    const preview = useDatasetPreview({ t });

    await preview.openPreview(row);

    expect(messageMock).toHaveBeenCalledWith("dataDataset.previewFailed", {
      type: "warning"
    });
    expect(preview.previewDialog.value).toBe(false);
    expect(preview.preview.value).toBeNull();
  });

  it("成功码但无数据按业务失败处理", async () => {
    vi.mocked(api.execute).mockResolvedValue({
      code: 1000,
      data: null,
      detail: ""
    } as never);
    const preview = useDatasetPreview({ t });

    await preview.openPreview(row);

    expect(messageMock).toHaveBeenCalledWith("dataDataset.previewFailed", {
      type: "warning"
    });
    expect(preview.previewDialog.value).toBe(false);
  });

  it("旧请求后到不覆盖新结果，也不复位新请求的按钮 loading", async () => {
    const slow = deferred<never>();
    vi.mocked(api.execute)
      .mockReturnValueOnce(slow.promise as never)
      .mockResolvedValueOnce(previewPage(["other"]) as never);
    const preview = useDatasetPreview({ t });
    const firstLoading = { value: false };
    const secondLoading = { value: false };

    const stale = preview.openPreview(row, firstLoading);
    await preview.openPreview({ ...row, pk: "ds-2" }, secondLoading);
    slow.resolve(previewPage() as never);
    await stale;

    expect(preview.preview.value).toEqual(previewPage(["other"]).data);
    expect(preview.previewDialog.value).toBe(true);
    expect(secondLoading.value).toBe(false);
    // 过期请求的 finally 不再复位自己的 loading（按钮已被新行取代）
    expect(firstLoading.value).toBe(true);
  });

  it("先清空旧预览：再次取数失败时不残留上一个数据集的内容", async () => {
    const preview = useDatasetPreview({ t });
    await preview.openPreview(row);
    expect(preview.previewDialog.value).toBe(true);

    vi.mocked(api.execute).mockResolvedValue({ code: 500 } as never);
    await preview.openPreview({ ...row, pk: "ds-2" });

    expect(preview.preview.value).toBeNull();
    expect(preview.previewDialog.value).toBe(false);
  });
});

describe("数据集预览：聚合参数与执行", () => {
  it("指标切到 sum/avg 时补首个数值候选；切回 count 清空取值列", async () => {
    const preview = useDatasetPreview({ t });
    await preview.openPreview(row);

    preview.aggregateForm.metric = "sum";
    preview.onAggregateMetricChange();
    expect(preview.aggregateForm.value_field).toBe("amount|number");
    expect(preview.needsAggregateValue.value).toBe(true);

    preview.aggregateForm.metric = "count";
    preview.onAggregateMetricChange();
    expect(preview.aggregateForm.value_field).toBe("");
    expect(preview.needsAggregateValue.value).toBe(false);
  });

  it("已有合法取值列时切换指标不改写", async () => {
    const preview = useDatasetPreview({ t });
    await preview.openPreview(row);
    preview.aggregateForm.value_field = "amount|number";

    preview.aggregateForm.metric = "avg";
    preview.onAggregateMetricChange();

    expect(preview.aggregateForm.value_field).toBe("amount|number");
  });

  it("数值候选只保留执行结果可见列；未预览时为空", async () => {
    const preview = useDatasetPreview({ t });
    expect(preview.aggregateNumericColumns.value).toEqual([]);

    await preview.openPreview(row);

    expect(preview.aggregateNumericColumns.value).toEqual(["amount|number"]);
  });

  it("无行时不发起聚合", async () => {
    const preview = useDatasetPreview({ t });

    await preview.runAggregatePreview();

    expect(api.aggregate).not.toHaveBeenCalled();
  });

  it("聚合成功写入结果；count 指标不传取值列与空时间粒度", async () => {
    const preview = useDatasetPreview({ t });
    await preview.openPreview(row);

    await preview.runAggregatePreview();

    expect(api.aggregate).toHaveBeenCalledWith("ds-1", {
      group_by: "amount|number",
      metric: "count",
      date_trunc: undefined,
      value_field: undefined
    });
    expect(preview.aggregateResult.value).toEqual({
      name: "g",
      series: [{ name: "A", value: 1 }]
    });
    expect(preview.aggregateLoading.value).toBe(false);
  });

  it("sum 指标与时间粒度按选择透传", async () => {
    const preview = useDatasetPreview({ t });
    await preview.openPreview(row);
    preview.aggregateForm.metric = "sum";
    preview.aggregateForm.value_field = "amount|number";
    preview.aggregateForm.date_trunc = "month";

    await preview.runAggregatePreview();

    expect(api.aggregate).toHaveBeenCalledWith("ds-1", {
      group_by: "amount|number",
      metric: "sum",
      date_trunc: "month",
      value_field: "amount|number"
    });
  });

  it("聚合业务失败：清空结果并提示服务端 detail", async () => {
    vi.mocked(api.aggregate).mockResolvedValue({
      code: 400,
      detail: "聚合字段不可用"
    } as never);
    const preview = useDatasetPreview({ t });
    await preview.openPreview(row);
    preview.aggregateResult.value = { name: "stale", series: [] };

    await preview.runAggregatePreview();

    expect(preview.aggregateResult.value).toBeNull();
    expect(messageMock).toHaveBeenCalledWith("聚合字段不可用", {
      type: "warning"
    });
  });

  it("聚合网络失败：清空结果并提示通用文案", async () => {
    vi.mocked(api.aggregate).mockRejectedValue(new Error("offline"));
    const preview = useDatasetPreview({ t });
    await preview.openPreview(row);

    await preview.runAggregatePreview();

    expect(preview.aggregateResult.value).toBeNull();
    expect(messageMock).toHaveBeenCalledWith("results.failed", {
      type: "warning"
    });
    expect(preview.aggregateLoading.value).toBe(false);
  });
});

describe("数据集预览：CSV 导出", () => {
  it("行明细导出：BOM + 表头 + 逐行转义，文件名带时间戳", async () => {
    const preview = useDatasetPreview({ t });
    await preview.openPreview(row);
    // 列名含逗号：表头同样走转义（加引号）
    preview.preview.value = {
      columns: ["a,b", "b"],
      rows: [
        { "a,b": "=1+1", b: "x,y" },
        { "a,b": 1, b: null }
      ],
      total: 2
    };

    preview.exportPreviewCsv();

    expect(downloadBlobMock).toHaveBeenCalledTimes(1);
    expect(downloadBlobMock.mock.calls[0][0]).toBe(
      "dataset-preview-1700000000000.csv"
    );
    expect((downloadBlobMock.mock.calls[0][1] as Blob).type).toBe(
      "text/csv;charset=utf-8"
    );
    // 对象 URL 延迟释放：同帧 revoke 在 Safari / WebKit 上会落成空文件
    expect(downloadBlobMock.mock.calls[0][2]).toBe(10_000);
    expect(await downloadText()).toBe('\uFEFF"a,b",b\r\n\'=1+1,"x,y"\r\n1,');
  });

  it("无预览时不导出", () => {
    const preview = useDatasetPreview({ t });

    preview.exportPreviewCsv();

    expect(downloadBlobMock).not.toHaveBeenCalled();
  });

  it("聚合导出：序列两列，表头取文案，文件名带时间戳", async () => {
    const preview = useDatasetPreview({ t });
    preview.aggregateResult.value = {
      name: "g",
      series: [
        { name: "A", value: 1 },
        { name: "B", value: 2 }
      ]
    };

    preview.exportAggregateCsv();

    expect(downloadBlobMock.mock.calls[0][0]).toBe(
      "dataset-aggregate-1700000000000.csv"
    );
    expect(await downloadText()).toBe(
      "\uFEFFdataDataset.groupName,dataDataset.metricValue\r\nA,1\r\nB,2"
    );
  });

  it("无聚合结果时不导出", () => {
    const preview = useDatasetPreview({ t });

    preview.exportAggregateCsv();

    expect(downloadBlobMock).not.toHaveBeenCalled();
  });

  it("返回的接口面与顺序", () => {
    const preview = useDatasetPreview({ t });

    expect(Object.keys(preview)).toEqual([
      "previewDialog",
      "previewRow",
      "preview",
      "previewMode",
      "aggregateForm",
      "aggregateResult",
      "aggregateLoading",
      "aggregateNumericColumns",
      "needsAggregateValue",
      "onAggregateMetricChange",
      "runAggregatePreview",
      "openPreview",
      "exportPreviewCsv",
      "exportAggregateCsv"
    ]);
  });
});
