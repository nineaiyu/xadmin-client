import { flushPromises, shallowMount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  message: vi.fn(),
  fetchAllRows: vi.fn()
}));

vi.mock("vue-i18n", async importOriginal => {
  const actual = await importOriginal<typeof import("vue-i18n")>();
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key })
  };
});
vi.mock("@/utils/message", () => ({ message: mocks.message }));
vi.mock("@/utils/fetchAllRows", () => ({ fetchAllRows: mocks.fetchAllRows }));
vi.mock("@/api/identity/role", () => ({
  roleApi: { list: Symbol("roleList") }
}));

import CardForm from "./CardForm.vue";
import type {
  DashboardCard,
  DatasetItem
} from "@/extensions/dataset/api/dataset/datasets";

const dataset = (dateField?: string): DatasetItem => ({
  pk: "ds-1",
  name: "数据集",
  description: "",
  bound_model: "demo.book",
  columns: ["name", "created_time"],
  filters: [],
  ordering: "",
  row_limit: 100,
  config: dateField ? { date_field: dateField } : {},
  visibility: "shared"
});

const card: DashboardCard = {
  id: "c1",
  dataset: "ds-1",
  title: "趋势",
  chart_type: "line",
  group_by: "name"
};

const mountForm = (ds: DatasetItem) =>
  shallowMount(CardForm, {
    props: { card, datasets: [ds] }
  });

beforeEach(() => {
  mocks.message.mockReset();
  mocks.fetchAllRows.mockResolvedValue({ code: 1000, data: { results: [] } });
});

describe("仪表盘折线卡日期字段校验", () => {
  it("数据集无日期字段：line 卡保存被拦截并提示", async () => {
    const wrapper = mountForm(dataset());
    await flushPromises();

    expect(wrapper.vm.getPayload()).toBeNull();
    expect(mocks.message).toHaveBeenCalledWith("dashboard.lineRequiresDate", {
      type: "warning"
    });
  });

  it("数据集配置日期字段：line 卡可正常保存", async () => {
    const wrapper = mountForm(dataset("created_time"));
    await flushPromises();

    expect(wrapper.vm.getPayload()).toMatchObject({
      chart_type: "line",
      group_by: "name"
    });
  });
});

/**
 * 回写口径：卡片草稿要与「已保存布局」逐字段可比（编辑态 dirty 按 JSON 对比）。
 * 原卡片没有 height / allowed_roles 时，表单补的默认值回写会被误判成用户改动。
 */
describe("仪表盘卡片草稿回写", () => {
  it("原卡片缺 height / allowed_roles：回写不补默认键", async () => {
    const wrapper = mountForm(dataset("created_time"));
    await flushPromises();

    const payload = wrapper.vm.getPayload();
    expect(payload).not.toBeNull();
    expect(payload).not.toHaveProperty("height");
    expect(payload).not.toHaveProperty("allowed_roles");
  });

  it("已配置高度 / 角色：照常回写（含清空角色的显式改动）", async () => {
    const wrapper = shallowMount(CardForm, {
      props: {
        card: { ...card, height: 320, allowed_roles: ["admin"] },
        datasets: [dataset("created_time")]
      }
    });
    await flushPromises();

    expect(wrapper.vm.getPayload()).toMatchObject({
      height: 320,
      allowed_roles: ["admin"]
    });
  });
});
