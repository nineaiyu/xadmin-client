import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FORM_SPAN_FULL } from "@/utils/formSpan";

const state = vi.hoisted(() => ({
  getColumnData: vi.fn(),
  retrieve: vi.fn(),
  /** 表单容器实测宽度（0 = 尚未测量） */
  formWidth: { value: 0 }
}));

vi.mock("@/components/RePlusPage", () => ({
  useBaseColumns: () => ({ getColumnData: state.getColumnData }),
  handleOperation: vi.fn()
}));
vi.mock("plus-pro-components", () => ({
  PlusForm: {
    name: "PlusForm",
    props: ["columns", "modelValue", "defaultValues", "rules"],
    template: "<form><slot /></form>"
  }
}));
vi.mock("@vueuse/core", () => ({
  useMediaQuery: () => false,
  useElementSize: () => ({ width: state.formWidth })
}));
vi.mock("vue-i18n", () => ({
  createI18n: () => ({
    global: {
      t: (key: string) => key,
      locale: { value: "zh" },
      setLocaleMessage: vi.fn()
    }
  }),
  useI18n: () => ({ t: (key: string) => key })
}));

import SettingItem from "../SettingItem.vue";

/** 页面装饰器赋予的半宽列（与基本设置页 SPAN_HALF 同形） */
const HALF_SPAN = { xs: 24, sm: 24, md: 12, lg: 12, xl: 12 };

const decorateHalf = (column: Record<string, unknown>) => {
  column["colProps"] = HALF_SPAN;
};

const mountItem = () =>
  mount(SettingItem, {
    props: {
      api: {
        columns: vi.fn(),
        create: vi.fn(),
        retrieve: state.retrieve,
        partialUpdate: vi.fn()
      } as never,
      auth: { retrieve: true, partialUpdate: true },
      localeName: "settingA",
      columnDecorator: decorateHalf
    },
    global: { stubs: { "el-button": true, "el-alert": true } }
  });

const formColumns = (wrapper: ReturnType<typeof mountItem>) =>
  wrapper.findComponent({ name: "PlusForm" }).props("columns") as Array<{
    colProps: Record<string, number>;
  }>;

beforeEach(() => {
  vi.clearAllMocks();
  state.formWidth.value = 0;
  state.retrieve.mockResolvedValue({
    code: 1000,
    data: { A_ENABLED: true, B_LIMIT: 10 }
  });
  state.getColumnData.mockImplementation(
    (
      _api: unknown,
      _params: unknown,
      callback: (payload: {
        addOrEditRules: { value: Record<string, never> };
        addOrEditColumns: { value: unknown[] };
      }) => void
    ) => {
      callback({
        addOrEditRules: { value: {} },
        addOrEditColumns: {
          value: [
            { prop: "A_ENABLED", valueType: "radio", fieldProps: {} },
            { prop: "B_LIMIT", valueType: "input", fieldProps: {} }
          ]
        }
      });
      return Promise.resolve();
    }
  );
});

/**
 * 半宽列（栅格 12）依赖容器宽度：表单容器 < 760px 时半栏放不下
 * 260px 标签 + 控件，分段开关会溢出内容纸、数字框会被挤成一条缝，
 * 此时所有字段回退整行；宽容器保留页面装饰器的半宽列。
 */
describe("SettingItem 半宽列的容器宽度回退", () => {
  it("宽容器：保留页面装饰器的半宽列", async () => {
    state.formWidth.value = 900;
    const wrapper = mountItem();
    await flushPromises();

    const spans = formColumns(wrapper).map(column => column.colProps);
    expect(spans).toEqual([HALF_SPAN, HALF_SPAN]);
  });

  it("窄容器：所有字段回退整行", async () => {
    state.formWidth.value = 600;
    const wrapper = mountItem();
    await flushPromises();

    const spans = formColumns(wrapper).map(column => column.colProps);
    expect(spans).toEqual([FORM_SPAN_FULL, FORM_SPAN_FULL]);
  });

  it("未测量（宽度 0）：不提前回退，保持装饰器结果", async () => {
    const wrapper = mountItem();
    await flushPromises();

    const spans = formColumns(wrapper).map(column => column.colProps);
    expect(spans).toEqual([HALF_SPAN, HALF_SPAN]);
  });
});
