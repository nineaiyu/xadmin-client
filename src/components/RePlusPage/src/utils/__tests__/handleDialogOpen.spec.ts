import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  openDialogDrawer,
  type formDialogDrawerOptions
} from "../handle-dialog";
import AddOrEdit from "../../components/AddOrEdit.vue";

const mocks = vi.hoisted(() => ({
  addDialog: vi.fn(),
  addDrawer: vi.fn()
}));

vi.mock("@/components/ReDialog/index", () => ({ addDialog: mocks.addDialog }));
vi.mock("@/components/ReDrawer/index", () => ({
  addDrawer: mocks.addDrawer
}));
vi.mock("@pureadmin/utils", async importOriginal => {
  const actual = await importOriginal<typeof import("@pureadmin/utils")>();
  return { ...actual, deviceDetection: () => false };
});

/** 打开器收到的弹层选项（只声明断言用到的字段） */
type CapturedDialog = {
  title?: string;
  width?: string;
  size?: string;
  draggable?: boolean;
  sureBtnLoading?: boolean;
  fullscreen?: boolean;
  destroyOnClose?: boolean;
  fullscreenIcon?: boolean;
  closeOnClickModal?: boolean;
  mode?: string;
  props?: {
    formInline?: Record<string, unknown>;
    columns?: Array<Record<string, unknown>>;
    formProps?: Record<string, unknown>;
    tabsProps?: Record<string, unknown>;
  };
  contentRenderer?: () => { type?: unknown };
  beforeSure?: unknown;
  onChange?: unknown;
  [key: string]: unknown;
};

const t = (key: string) => key;

function open(overrides: Partial<formDialogDrawerOptions> = {}) {
  const options: formDialogDrawerOptions = {
    t,
    title: "表单",
    rawRow: { pk: 7, name: "masked" },
    rawColumns: [{ prop: "name", _column: { key: "name" } }],
    ...overrides
  };
  openDialogDrawer(options);
  return options;
}

const captured = (mock: ReturnType<typeof vi.fn>, index = 0) =>
  mock.mock.calls[index][0] as CapturedDialog;

const columnProps = (dialog: CapturedDialog) =>
  dialog.props?.columns?.map(column => column.prop);

/** jsdom 里 clientWidth 恒为 0：按用例给定视口宽度 */
function setViewportWidth(width: number) {
  Object.defineProperty(document.documentElement, "clientWidth", {
    configurable: true,
    value: width
  });
}

describe("openDialogDrawer 弹层装配", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setViewportWidth(1200);
  });

  afterEach(() => {
    setViewportWidth(0);
  });

  it("默认装配：标题 / 表单值 / 列 / 固定弹层选项 / 默认宽度档", () => {
    const options = open();

    expect(mocks.addDialog).toHaveBeenCalledTimes(1);
    expect(mocks.addDrawer).not.toHaveBeenCalled();
    const dialog = captured(mocks.addDialog);
    expect(dialog.title).toBe("表单");
    expect(dialog.props?.formInline).toEqual({ pk: 7, name: "masked" });
    expect(dialog.props?.formInline).not.toBe(options.rawRow);
    expect(columnProps(dialog)).toEqual(["name"]);
    // 未声明 formProps / tabsProps 时按空对象透传（mergeFormProps 不注入空 rules）
    expect(dialog.props?.formProps).toEqual({});
    expect(dialog.props?.tabsProps).toEqual({});
    expect(dialog).toMatchObject({
      draggable: true,
      sureBtnLoading: true,
      fullscreen: false,
      destroyOnClose: true,
      fullscreenIcon: true,
      closeOnClickModal: false
    });
    expect(dialog.width).toBe("960px");
    expect(dialog.size).toBe("960");
  });

  it("contentRenderer 渲染默认表单组件，且在渲染时读取 form（之后改写即时生效）", () => {
    const CustomForm = { name: "CustomForm" };
    const options = open();

    expect(captured(mocks.addDialog).contentRenderer?.().type).toBe(AddOrEdit);

    options.form = CustomForm as never;
    expect(captured(mocks.addDialog).contentRenderer?.().type).toBe(CustomForm);
  });

  it("动态属性表：row / props / formProps / tabsProps 的解析器以深拷贝上下文求值", () => {
    const rowResolver = vi.fn((ctx: Record<string, unknown>) => {
      ctx.mutated = true;
      return { extra: 1 };
    });
    const propsResolver = vi.fn(() => false);
    const formPropsResolver = vi.fn(() => "120px");
    const tabsPropsResolver = vi.fn(() => "card");
    const options = open({
      row: { extra: rowResolver },
      props: { showFooter: propsResolver },
      formProps: { labelWidth: formPropsResolver },
      tabsProps: { type: tabsPropsResolver }
    });

    const dialog = captured(mocks.addDialog);
    expect(dialog.props?.formInline).toEqual({
      pk: 7,
      name: "masked",
      extra: { extra: 1 }
    });
    // 解析器拿到的是深拷贝上下文：改写不回流到调用方选项
    expect(rowResolver.mock.calls[0][0]).not.toBe(options);
    expect(rowResolver.mock.calls[0][0].title).toBe("表单");
    expect(options.row).not.toHaveProperty("mutated");
    expect(dialog.props).toMatchObject({ showFooter: false });
    expect(formPropsResolver).toHaveBeenCalledTimes(1);
    expect(tabsPropsResolver).toHaveBeenCalledTimes(1);
    expect(dialog.props?.formProps).toEqual({ labelWidth: "120px" });
    expect(dialog.props?.tabsProps).toEqual({ type: "card" });
  });

  it("formValue：未传时按初始表单值创建，已传时原样复用", () => {
    const created = open();
    expect(created.formValue?.value).toEqual({ pk: 7, name: "masked" });
    expect(created.formValue?.value).not.toBe(created.rawRow);

    const given = { value: { from: "page" } } as never;
    const reused = open({ formValue: given });
    expect(reused.formValue).toBe(given);
  });

  it("columns 解析器：已下发列作为 column 上下文，未下发键给空列；返回空值/抛错不注入", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const seen: Record<string, Record<string, unknown>> = {};
    const options = open({
      columns: {
        name: ctx => {
          seen.name = {
            column: ctx.column,
            formValue: ctx.formValue?.value
          };
          return { prop: "name", label: "名称" };
        },
        grants: ctx => {
          seen.grants = {
            column: ctx.column,
            formValue: ctx.formValue?.value
          };
          return undefined;
        },
        broken: () => {
          throw new Error("resolver failed");
        },
        note: { prop: "note", label: "备注" }
      }
    });

    const dialog = captured(mocks.addDialog);
    expect(columnProps(dialog)).toEqual(["name", "note"]);
    expect(seen.name.column).toMatchObject({ prop: "name" });
    expect(seen.grants.column).toEqual({
      prop: "grants",
      _column: { key: "grants" }
    });
    // 列解析器拿到的是同一个 formValue 引用
    expect(seen.name.formValue).toBe(options.formValue?.value);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("编辑列按 prop 与原始列合并：同名后到者覆盖", () => {
    open({
      rawColumns: [
        { prop: "name", _column: { key: "name" }, label: "原始" },
        { prop: "code", _column: { key: "code" } }
      ],
      columns: {
        name: { prop: "name", label: "解析后" }
      }
    });

    const dialog = captured(mocks.addDialog);
    expect(dialog.props?.columns?.map(column => column.label)).toEqual([
      "解析后",
      undefined
    ]);
  });

  it("宽度：百分比 / vw 按视口换算，显式 px 取与最小宽度的较大者", () => {
    open({ rawRow: {}, dialogDrawerOptions: { width: "50%" } });
    expect(captured(mocks.addDialog).width).toBe("600px");
    expect(captured(mocks.addDialog).size).toBe("600");

    vi.clearAllMocks();
    setViewportWidth(1000);
    open({ rawRow: {}, dialogDrawerOptions: { width: "80vw" } });
    expect(captured(mocks.addDialog).width).toBe("800px");

    vi.clearAllMocks();
    setViewportWidth(1200);
    open({ rawRow: {}, dialogDrawerOptions: { width: "700px" } });
    expect(captured(mocks.addDialog).width).toBe("700px");

    vi.clearAllMocks();
    open({
      rawRow: {},
      minWidth: "1000px",
      dialogDrawerOptions: { width: "700px" }
    });
    expect(captured(mocks.addDialog).width).toBe("1000px");
  });

  it("窄屏回退：视口不足 minWidth + 32 时按 90vw 展示且不低于 320px", () => {
    setViewportWidth(600);
    open({ rawRow: {} });
    expect(captured(mocks.addDialog).width).toBe("540px");

    vi.clearAllMocks();
    setViewportWidth(300);
    open({ rawRow: {} });
    expect(captured(mocks.addDialog).width).toBe("320px");
  });

  it("mode=drawer 走抽屉打开器；未知 mode 回落弹窗", () => {
    open({ rawRow: {}, mode: "drawer" });
    expect(mocks.addDrawer).toHaveBeenCalledTimes(1);
    expect(mocks.addDialog).not.toHaveBeenCalled();

    vi.clearAllMocks();
    open({ rawRow: {}, mode: "popup" as never });
    expect(mocks.addDialog).toHaveBeenCalledTimes(1);
    expect(mocks.addDrawer).not.toHaveBeenCalled();
  });

  it("dialogDrawerOptions 在固定选项之后展开：可覆盖同名项，width/size 恒为框架计算值", () => {
    open({
      rawRow: {},
      title: "表单",
      dialogDrawerOptions: {
        draggable: false,
        title: "覆盖标题",
        width: "50%",
        closeOnClickModal: true
      }
    });

    const dialog = captured(mocks.addDialog);
    expect(dialog.draggable).toBe(false);
    expect(dialog.title).toBe("覆盖标题");
    expect(dialog.closeOnClickModal).toBe(true);
    // 页面传入的宽度参与计算，但 width / size 恒取计算后的最终值
    expect(dialog.width).toBe("600px");
    expect(dialog.size).toBe("600");
  });
});
