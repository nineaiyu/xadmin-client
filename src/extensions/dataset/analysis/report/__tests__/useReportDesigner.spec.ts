import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("vue-router", () => ({
  useRoute: () => ({ query: { pk: "r1" } }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() })
}));
vi.mock("@/hooks/useDesignerGuard", () => ({ useDesignerGuard: vi.fn() }));
vi.mock("@/hooks/useSaveShortcut", () => ({ useSaveShortcut: vi.fn() }));
vi.mock("@/router/utils", () => ({ hasAuth: () => true }));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));
vi.mock("vue-i18n", async importOriginal => {
  const actual = await importOriginal<typeof import("vue-i18n")>();
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key })
  };
});
vi.mock("@/extensions/dataset/api/dataset/datasets", () => ({
  datasetApi: { list: vi.fn(), execute: vi.fn() },
  listRows: (body: { data?: { results?: unknown[] } }) =>
    body?.data?.results ?? []
}));
vi.mock("@/extensions/dataset/api/dataset/analysis", () => ({
  relatedPk: (value: string | { pk: string } | null) =>
    typeof value === "object" && value !== null
      ? value.pk
      : String(value ?? ""),
  reportApi: { retrieve: vi.fn(), partialUpdate: vi.fn() },
  runReport: vi.fn(),
  rollbackReport: vi.fn(),
  listReportVersions: vi.fn()
}));

import {
  datasetApi,
  type DatasetItem
} from "@/extensions/dataset/api/dataset/datasets";
import {
  listReportVersions,
  reportApi,
  rollbackReport,
  type ReportItem
} from "@/extensions/dataset/api/dataset/analysis";
import { useReportDesigner } from "../utils/useReportDesigner";
import { useReportDesignerCards } from "../utils/useReportDesignerCards";
import { useReportVersions } from "../utils/useReportVersions";

/**
 * 报表设计器接线层：装载 / 脏标记 / 保存 / 历史版本回滚。
 *
 * 三个 hook 在同一宿主组件内按页面顺序接线（设计态 → 卡片句柄 → 历史版本），
 * 断言点落在模板真实消费的字段上：填回的 report/dataset/design、dirty、
 * 保存后的 design_version、回滚成功后的弹窗关闭与画布刷新。
 */

const datasetItem = () =>
  ({
    pk: "d1",
    name: "数据集",
    columns: ["username", "gender"]
  }) as DatasetItem;

const reportItem = (): ReportItem => ({
  pk: "r1",
  name: "报表",
  dataset: "d1",
  mode: "rows",
  group_by: "",
  metric: "count",
  date_trunc: "",
  value_field: "",
  design: { columns: ["username"], table_limit: 20, components: [] },
  design_version: 2,
  frequency: "daily",
  send_time: "08:00",
  weekday: 0,
  month_day: 1,
  cron_expression: "",
  recipients: ["a@example.com"],
  notify_channels: ["email"],
  im_recipients: [],
  is_active: true,
  last_run_at: null,
  last_status: "",
  is_owner: true
});

const ok = <T>(data: T) => ({ code: 1000, detail: "", data });

let designer!: ReturnType<typeof useReportDesigner>;
let cards!: ReturnType<typeof useReportDesignerCards>;
let versions!: ReturnType<typeof useReportVersions>;
let refreshSpy!: ReturnType<typeof vi.fn<() => void>>;

const Host = defineComponent({
  setup() {
    designer = useReportDesigner();
    cards = useReportDesignerCards({
      dataset: designer.dataset,
      components: designer.components
    });
    refreshSpy = vi.fn<() => void>(() => cards.refreshData?.());
    versions = useReportVersions({
      t: (key: string) => key,
      report: designer.report,
      dataset: designer.dataset,
      design: designer.design,
      saving: designer.saving,
      dirty: designer.dirty,
      readonly: designer.readonly,
      datasetMissing: designer.datasetMissing,
      refresh: () => refreshSpy()
    });
    return () => h("div");
  }
});

const mountDesigner = () => mount(Host);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(reportApi.retrieve).mockResolvedValue(ok(reportItem()));
  vi.mocked(datasetApi.list).mockResolvedValue(
    ok({ results: [datasetItem()], total: 1 })
  );
});

describe("useReportDesigner：装载", () => {
  it("详情与数据集清单回填设计，loading 归位", async () => {
    mountDesigner();
    await flushPromises();
    expect(designer.loading.value).toBe(false);
    expect(designer.report.value?.pk).toBe("r1");
    expect(designer.dataset.value?.pk).toBe("d1");
    expect(designer.design.value.columns).toEqual(["username"]);
    expect(designer.columns.value).toEqual(["username"]);
    expect(designer.tableLimit.value).toBe(20);
    expect(designer.readonly.value).toBe(false);
  });

  it("数据集对当前用户不可见：置 datasetMissing 并保持 design 空态口径", async () => {
    vi.mocked(datasetApi.list).mockResolvedValue(ok({ results: [] }));
    mountDesigner();
    await flushPromises();
    expect(designer.datasetMissing.value).toBe(true);
    expect(designer.dataset.value).toBeNull();
    expect(designer.disabledTitle.value).toBe("dataReport.datasetUnavailable");
  });
});

describe("useReportDesigner：脏标记与保存", () => {
  it("设计变更标脏；保存成功清脏并回填版本号", async () => {
    vi.mocked(reportApi.partialUpdate).mockResolvedValue(
      ok({ ...reportItem(), design_version: 3 })
    );
    mountDesigner();
    await flushPromises();

    designer.onColumnsChange(["gender"]);
    expect(designer.dirty.value).toBe(true);

    await designer.save();
    expect(vi.mocked(reportApi.partialUpdate)).toHaveBeenCalledWith(
      "r1",
      expect.objectContaining({ base_version: 2 })
    );
    expect(designer.dirty.value).toBe(false);
    expect(designer.report.value?.design_version).toBe(3);
    expect(designer.columns.value).toEqual(["gender"]);
  });

  it("保存 RTT 内继续编辑：不清脏，提示用户再保存一次", async () => {
    let resolveSave!: (_value: unknown) => void;
    const saveResponse = new Promise<unknown>(resolve => {
      resolveSave = resolve;
    });
    vi.mocked(reportApi.partialUpdate).mockReturnValue(saveResponse as never);
    mountDesigner();
    await flushPromises();

    designer.onColumnsChange(["gender"]);
    const pending = designer.save();
    designer.onLimitChange(50);
    resolveSave(ok(reportItem()));
    await pending;

    expect(designer.dirty.value).toBe(true);
    expect(designer.tableLimit.value).toBe(50);
  });

  it("无编辑权限的只读态：保存不发起请求", async () => {
    vi.mocked(reportApi.retrieve).mockResolvedValue(
      ok({ ...reportItem(), is_owner: false })
    );
    mountDesigner();
    await flushPromises();

    expect(designer.readonly.value).toBe(true);
    expect(designer.disabledTitle.value).toBe("dataReport.readonlyHint");
    await designer.save();
    expect(vi.mocked(reportApi.partialUpdate)).not.toHaveBeenCalled();
  });
});

describe("useReportVersions：列表与回滚", () => {
  it("按需拉取版本列表；回滚成功后关闭弹窗并刷新画布", async () => {
    vi.mocked(listReportVersions).mockResolvedValue(
      ok([
        { pk: "r1", version: 1 },
        { pk: "r1", version: 2 }
      ])
    );
    vi.mocked(rollbackReport).mockResolvedValue(
      ok({
        ...reportItem(),
        design_version: 3,
        design: { columns: ["gender"], table_limit: 50, components: [] }
      })
    );
    mountDesigner();
    await flushPromises();

    versions.versionsVisible.value = true;
    expect(await versions.loadVersions()).toEqual([
      { pk: "r1", version: 1 },
      { pk: "r1", version: 2 }
    ]);
    expect(vi.mocked(listReportVersions)).toHaveBeenCalledWith("r1");

    designer.onColumnsChange(["username"]);
    await versions.onRollback(2);

    expect(versions.versionsVisible.value).toBe(false);
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(designer.dirty.value).toBe(false);
    expect(designer.columns.value).toEqual(["gender"]);
    expect(designer.report.value?.design_version).toBe(3);
  });

  it("回滚失败：保留草稿、不关闭弹窗、不刷新画布", async () => {
    vi.mocked(rollbackReport).mockResolvedValue({
      code: 1001,
      detail: "回滚失败",
      data: null
    } as never);
    mountDesigner();
    await flushPromises();

    designer.onColumnsChange(["gender"]);
    versions.versionsVisible.value = true;
    await versions.onRollback(9);

    expect(versions.versionsVisible.value).toBe(true);
    expect(refreshSpy).not.toHaveBeenCalled();
    expect(designer.dirty.value).toBe(true);
    expect(designer.columns.value).toEqual(["gender"]);
  });
});
