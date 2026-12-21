import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";

vi.mock("vue-i18n", async importOriginal => {
  const actual = await importOriginal<typeof import("vue-i18n")>();
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key, te: () => false })
  };
});

vi.mock("@/extensions/dataset/api/dataset/datasets", () => ({
  datasetApi: {
    meta: vi.fn(),
    retrieve: vi.fn(),
    create: vi.fn(),
    partialUpdate: vi.fn()
  }
}));

vi.mock("@/components/ReDialog", () => ({
  addDialog: vi.fn(),
  closeDialog: vi.fn()
}));
vi.mock("@/components/ReDialog/size", () => ({ dialogSize: (v: string) => v }));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));
vi.mock(
  "@/extensions/dataset/dashboard/dataset/components/DatasetForm.vue",
  () => ({
    default: { name: "DatasetForm", render: () => null }
  })
);

import { addDialog } from "@/components/ReDialog";
import { message } from "@/utils/message";
import { datasetApi } from "@/extensions/dataset/api/dataset/datasets";
import { useDatasetFormDialog } from "../datasetFormDialog";
import type { DatasetItem } from "@/extensions/dataset/api/dataset/datasets";

type DialogOptions = {
  contentRenderer: () => { props: { row: DatasetItem | null } };
};

/** 列表行：只含列表序列化器下发的字段（定义明细 filters / ordering 不在其中） */
const LIST_ROW: DatasetItem = {
  pk: "ds-1",
  name: "用户清单",
  description: "",
  bound_model: "identity.userinfo",
  columns: ["username"],
  filters: [],
  ordering: "",
  row_limit: 1000,
  config: { date_field: "created_time" },
  visibility: { value: "shared", label: "共享" }
};

/** retrieve 详情：补齐编辑弹窗回填所需的定义明细 */
const DETAIL: DatasetItem = {
  ...LIST_ROW,
  filters: [{ field: "is_active", op: "exact", value: true }],
  ordering: "-username"
};

/** 用最小宿主组件承载 composable（onMounted 需要组件上下文） */
async function setup() {
  const { createApp, defineComponent, h } = await import("vue");
  const bag: Record<string, unknown> = {};
  const host = defineComponent({
    setup(_, { expose }) {
      const api = useDatasetFormDialog({
        t: (key: string) => key,
        tableRef: ref({ handleGetData: vi.fn() })
      });
      bag.api = api;
      expose(api);
      return () => h("div");
    }
  });
  const root = document.createElement("div");
  const app = createApp(host);
  app.mount(root);
  await nextTick();
  app.unmount();
  return bag.api as ReturnType<typeof useDatasetFormDialog>;
}

function lastDialogRow(): DatasetItem | null {
  const options = (addDialog as ReturnType<typeof vi.fn>).mock.calls.at(
    -1
  )?.[0] as DialogOptions | undefined;
  return options ? options.contentRenderer().props.row : null;
}

describe("useDatasetFormDialog 编辑弹窗 retrieve-first", () => {
  beforeEach(() => {
    vi.mocked(addDialog).mockClear();
    vi.mocked(message).mockClear();
    vi.mocked(datasetApi.retrieve).mockReset();
    vi.mocked(datasetApi.meta).mockResolvedValue({
      code: 1000,
      data: { models: [], fields: {} }
    } as never);
  });

  it("编辑按 pk 取详情，弹窗拿到含 filters / ordering 的详情（不是列表行）", async () => {
    vi.mocked(datasetApi.retrieve).mockResolvedValue({
      code: 1000,
      data: DETAIL
    } as never);
    const { openDialog } = await setup();
    const loading = { value: false };

    await openDialog(LIST_ROW, loading);

    expect(datasetApi.retrieve).toHaveBeenCalledWith("ds-1");
    expect(addDialog).toHaveBeenCalledTimes(1);
    expect(lastDialogRow()).toBe(DETAIL);
    expect(lastDialogRow()?.filters).toHaveLength(1);
    expect(loading.value).toBe(false);
  });

  it("取详情网络失败：提示可读原因且不弹窗（loading 复位）", async () => {
    vi.mocked(datasetApi.retrieve).mockRejectedValue(new Error("offline"));
    const { openDialog } = await setup();
    const loading = { value: false };

    await openDialog(LIST_ROW, loading);

    expect(addDialog).not.toHaveBeenCalled();
    expect(message).toHaveBeenCalledWith("offline", { type: "error" });
    expect(loading.value).toBe(false);
  });

  it("取详情业务失败：用服务端 detail 提示，且不弹窗", async () => {
    vi.mocked(datasetApi.retrieve).mockResolvedValue({
      code: 1003,
      data: null,
      detail: "Only the creator can modify a dataset"
    } as never);
    const { openDialog } = await setup();

    await openDialog(LIST_ROW);

    expect(addDialog).not.toHaveBeenCalled();
    expect(message).toHaveBeenCalledWith(
      "Only the creator can modify a dataset",
      {
        type: "error"
      }
    );
  });

  it("新建路径不取详情，弹窗 row 为空", async () => {
    const { openDialog } = await setup();

    await openDialog(null);

    expect(datasetApi.retrieve).not.toHaveBeenCalled();
    expect(addDialog).toHaveBeenCalledTimes(1);
    expect(lastDialogRow()).toBeNull();
  });
});
