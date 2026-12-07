import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { createAddOrEditAction } from "../plusPageEdit";
import type { PlusPageFormApi } from "../plusPageFormApi";
import type { PageColumn, RePlusPageProps } from "../types";
import type { formDialogDrawerOptions, operationOptions } from "../handle";

const mocks = vi.hoisted(() => ({
  openDialogDrawer: vi.fn(),
  handleOperation: vi.fn(),
  applyServerErrors: vi.fn(() => 0)
}));

vi.mock("../handle", () => ({
  openDialogDrawer: mocks.openDialogDrawer,
  handleOperation: mocks.handleOperation
}));
vi.mock("../serverErrors", () => ({
  applyServerErrors: mocks.applyServerErrors
}));

type DialogOptions = formDialogDrawerOptions;
type SaveArgs = Parameters<NonNullable<DialogOptions["saveCallback"]>>[0];
type OperationOptions = operationOptions;
type SetupOptions = { props?: Record<string, unknown> };

function setup(options: SetupOptions = {}) {
  const api = {
    create: vi.fn(),
    partialUpdate: vi.fn(),
    detail: vi.fn(),
    destroy: vi.fn(),
    batchDestroy: vi.fn()
  } as PlusPageFormApi;
  const addOrEditColumns = ref<PageColumn[]>([
    { prop: "name", _column: { key: "name" } }
  ]);
  const addOrEditRules = ref<Record<string, unknown>>({
    name: [{ required: true }]
  });
  const addOrEditDefaultValue = ref<Record<string, unknown>>({ status: 1 });
  const handleGetData = vi.fn();
  const props = { addOrEditOptions: {}, ...options.props } as RePlusPageProps;
  const handleAddOrEdit = createAddOrEditAction({
    props,
    api,
    t: (key: string) => key,
    pageTitle: ref("systemUser"),
    addOrEditColumns,
    addOrEditRules,
    addOrEditDefaultValue,
    handleGetData
  });
  return {
    handleAddOrEdit,
    api,
    addOrEditColumns,
    addOrEditRules,
    addOrEditDefaultValue,
    handleGetData
  };
}

const openedDialog = () =>
  mocks.openDialogDrawer.mock.calls.at(-1)?.[0] as DialogOptions;

/** 打开弹层；`save` 以给定表单数据触发一次保存并交回两侧回调收到的实参 */
async function openDialog(
  isAdd: boolean | undefined,
  row: Record<string, unknown> | undefined,
  setupOptions: SetupOptions = {}
) {
  const ctx = setup(setupOptions);
  await ctx.handleAddOrEdit(isAdd, row);
  const done = vi.fn();
  const closeLoading = vi.fn();
  const formRef = { validate: vi.fn() };
  const setActiveName = vi.fn();
  const formOptions = { title: "表单上下文" } as DialogOptions;
  const save = (formData: Record<string, unknown>) => {
    const args: SaveArgs = {
      formData,
      done,
      closeLoading,
      formRef,
      formOptions,
      success: vi.fn(),
      failed: vi.fn(),
      setActiveName
    };
    openedDialog().saveCallback?.(args);
    expect(mocks.handleOperation).toHaveBeenCalledTimes(1);
    const operation = mocks.handleOperation.mock
      .calls[0][0] as OperationOptions;
    return {
      ...ctx,
      done,
      closeLoading,
      formRef,
      setActiveName,
      formOptions,
      operation
    };
  };
  return { ...ctx, save };
}

describe("createAddOrEditAction 打开弹层", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("缺省新增：标题取 buttons.add + 页面标题，初始值为默认值，不取原文", async () => {
    const { handleAddOrEdit, api, addOrEditDefaultValue } = setup();
    addOrEditDefaultValue.value = { status: 1, dept: 2 };

    await handleAddOrEdit();

    expect(mocks.openDialogDrawer).toHaveBeenCalledTimes(1);
    const dialog = openedDialog();
    expect(dialog.title).toBe("buttons.add systemUser");
    expect(dialog.isAdd).toBe(true);
    expect(dialog.rawRow).toEqual({ status: 1, dept: 2 });
    expect(api.detail).not.toHaveBeenCalled();
    expect(dialog.t("x")).toBe("x");
  });

  it("新增：行数据覆盖默认值", async () => {
    const { handleAddOrEdit } = setup();

    await handleAddOrEdit(true, { status: 9, name: "n" });

    expect(openedDialog().rawRow).toEqual({ status: 9, name: "n" });
  });

  it("编辑：标题取 buttons.edit，行数据的副本作为表单值", async () => {
    const { handleAddOrEdit, api } = setup();
    const row = { pk: 7, name: "n" };

    await handleAddOrEdit(false, row);

    const dialog = openedDialog();
    expect(dialog.title).toBe("buttons.edit systemUser");
    expect(dialog.isAdd).toBe(false);
    expect(dialog.rawRow).toEqual(row);
    expect(dialog.rawRow).not.toBe(row);
    // 未返回有效原文：按行数据打开
    expect(api.detail).toHaveBeenCalledWith(7, { mask: "false" });
  });

  it("addOrEditOptions.title 优先于页面标题", async () => {
    const { handleAddOrEdit } = setup({
      props: { addOrEditOptions: { title: "自定义" } }
    });

    await handleAddOrEdit();

    expect(openedDialog().title).toBe("buttons.add 自定义");
  });

  it("表单列 / 校验规则 / 自定义表单组件按引用透传", async () => {
    const Form = { name: "CustomForm" };
    const { handleAddOrEdit, addOrEditColumns, addOrEditRules } = setup({
      props: { addOrEditOptions: { form: Form as never } }
    });

    await handleAddOrEdit();

    const dialog = openedDialog();
    expect(dialog.rawColumns).toBe(addOrEditColumns.value);
    expect(dialog.rawFormProps?.rules).toBe(addOrEditRules.value);
    expect(dialog.form).toBe(Form);
    expect(Object.keys(dialog.rawFormProps ?? {})).toEqual(["rules"]);
  });

  it("addOrEditOptions.props 展开在最后：覆盖同名选项，其余选项原样透传", async () => {
    const { handleAddOrEdit } = setup({
      props: {
        addOrEditOptions: {
          props: {
            title: "覆盖标题",
            mode: "drawer",
            dialogDrawerOptions: { width: "50%" }
          }
        }
      }
    });

    await handleAddOrEdit();

    const dialog = openedDialog();
    expect(dialog.title).toBe("覆盖标题");
    expect(dialog.mode).toBe("drawer");
    expect(dialog.dialogDrawerOptions).toEqual({ width: "50%" });
    expect(dialog.isAdd).toBe(true);
  });
});

describe("createAddOrEditAction 编辑态取原文", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("有 pk 时经 detail(pk, { mask: 'false' }) 取原文并覆盖行数据", async () => {
    const { handleAddOrEdit, api } = setup();
    vi.mocked(api.detail).mockResolvedValue({
      code: 1000,
      data: { name: "full", secret: "plain" }
    } as never);

    await handleAddOrEdit(false, { pk: 7, name: "masked" });

    expect(api.detail).toHaveBeenCalledWith(7, { mask: "false" });
    expect(openedDialog().rawRow).toEqual({
      pk: 7,
      name: "full",
      secret: "plain"
    });
  });

  it("无 pk 时以 id 作为主键", async () => {
    const { handleAddOrEdit, api } = setup();

    await handleAddOrEdit(false, { id: "a1", name: "masked" });

    expect(api.detail).toHaveBeenCalledWith("a1", { mask: "false" });
  });

  it("行无主键时不请求原文", async () => {
    const { handleAddOrEdit, api } = setup();

    await handleAddOrEdit(false, { name: "masked" });

    expect(api.detail).not.toHaveBeenCalled();
    expect(openedDialog().rawRow).toEqual({ name: "masked" });
  });

  it("api 未提供 detail 时不请求原文", async () => {
    const { handleAddOrEdit, api } = setup();
    Reflect.deleteProperty(api, "detail");

    await handleAddOrEdit(false, { pk: 7, name: "masked" });

    expect(api.detail).toBeUndefined();
    expect(openedDialog().rawRow).toEqual({ pk: 7, name: "masked" });
  });

  it.each([
    ["请求抛错", () => Promise.reject(new Error("network down"))],
    ["响应为数组", () => Promise.resolve({ code: 1000, data: [{ pk: 7 }] })],
    ["业务码失败", () => Promise.resolve({ code: 1001, data: { pk: 7 } })],
    ["响应无数据", () => Promise.resolve({ code: 1000, data: null })]
  ])("%s：静默回退到行数据，弹层照常打开", async (_name, respond) => {
    const debug = vi
      .spyOn(console, "debug")
      .mockImplementation(() => undefined);
    const { handleAddOrEdit, api } = setup();
    vi.mocked(api.detail).mockImplementation((() => respond()) as never);

    await handleAddOrEdit(false, { pk: 7, name: "masked" });

    expect(openedDialog().rawRow).toEqual({ pk: 7, name: "masked" });
    expect(mocks.openDialogDrawer).toHaveBeenCalledTimes(1);
    // 仅请求抛错留调试信息
    expect(debug).toHaveBeenCalledTimes(_name === "请求抛错" ? 1 : 0);
    debug.mockRestore();
  });
});

describe("createAddOrEditAction 保存回调", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("新增保存走 api.create(formData)", async () => {
    const request = Promise.resolve({ code: 1000 });
    const { api, save } = await openDialog(true, undefined);
    vi.mocked(api.create).mockReturnValue(request as never);

    const { operation } = save({ name: "n" });

    expect(api.create).toHaveBeenCalledWith({ name: "n" });
    expect(operation.apiReq).toBe(request);
    expect(api.partialUpdate).not.toHaveBeenCalled();
  });

  it("编辑保存走 api.partialUpdate(pk, formData)", async () => {
    const request = Promise.resolve({ code: 1000 });
    const { api, save } = await openDialog(false, { pk: 7 });
    vi.mocked(api.partialUpdate).mockReturnValue(request as never);

    const { operation } = save({ pk: 7, name: "n" });

    expect(api.partialUpdate).toHaveBeenCalledWith(7, { pk: 7, name: "n" });
    expect(operation.apiReq).toBe(request);
    expect(api.create).not.toHaveBeenCalled();
  });

  it("编辑保存的表单数据无 pk 时以 id 作为主键", async () => {
    const { api, save } = await openDialog(false, { id: "a1" });

    save({ id: "a1", name: "n" });

    expect(api.partialUpdate).toHaveBeenCalledWith("a1", {
      id: "a1",
      name: "n"
    });
  });

  it("页面自定义 apiReq 优先：以其返回的请求为准，不再调用默认接口", async () => {
    const request = Promise.resolve({ code: 1000 });
    const apiReq = vi.fn(() => request);
    const { api, save } = await openDialog(true, undefined, {
      props: { addOrEditOptions: { apiReq: apiReq as never } }
    });

    const { operation, formOptions } = save({ name: "n" });

    expect(apiReq).toHaveBeenCalledTimes(1);
    expect(apiReq).toHaveBeenCalledWith({
      ...formOptions,
      formData: { name: "n" }
    });
    expect(operation.apiReq).toBe(request);
    expect(api.create).not.toHaveBeenCalled();
    expect(api.partialUpdate).not.toHaveBeenCalled();
  });

  it("页面自定义 apiReq 返回空值时回退默认请求", async () => {
    const apiReq = vi.fn(() => undefined);
    const { api, save } = await openDialog(true, undefined, {
      props: { addOrEditOptions: { apiReq: apiReq as never } }
    });

    save({ name: "n" });

    expect(apiReq).toHaveBeenCalledTimes(1);
    expect(api.create).toHaveBeenCalledWith({ name: "n" });
  });

  it("保存成功：先关闭弹层再刷新列表", async () => {
    const { save } = await openDialog(true, undefined);
    const { operation, done, handleGetData } = save({ name: "n" });
    const calls: string[] = [];
    done.mockImplementation(() => calls.push("done"));
    handleGetData.mockImplementation(() => calls.push("refresh"));

    operation.success?.();

    expect(calls).toEqual(["done", "refresh"]);
    expect(handleGetData).toHaveBeenCalledWith();
  });

  it("业务失败：errors 内联到表单并带页签切换回调", async () => {
    const { save } = await openDialog(true, undefined);

    const { operation, formRef, setActiveName } = save({ name: "" });

    operation.failed?.({ errors: { name: ["必填"] } } as never);

    expect(mocks.applyServerErrors).toHaveBeenCalledWith(
      formRef,
      { name: ["必填"] },
      { activateTab: setActiveName }
    );
  });

  it("请求异常：err.errors 内联到表单", async () => {
    const { save } = await openDialog(false, { id: "a1" });

    const { operation, formRef, setActiveName } = save({ id: "a1" });

    operation.exception?.({ errors: { name: ["非法"] } } as never);

    expect(mocks.applyServerErrors).toHaveBeenCalledWith(
      formRef,
      { name: ["非法"] },
      { activateTab: setActiveName }
    );
  });

  it("请求结束收口弹层 loading；handleOperation 只收到六个选项位", async () => {
    const { save } = await openDialog(true, undefined);

    const { operation, closeLoading } = save({});

    operation.requestEnd?.();

    expect(closeLoading).toHaveBeenCalledTimes(1);
    expect(Object.keys(operation).sort()).toEqual([
      "apiReq",
      "exception",
      "failed",
      "requestEnd",
      "success",
      "t"
    ]);
    expect(operation.t("k")).toBe("k");
    expect(operation.showSuccessMsg).toBeUndefined();
  });

  it("保存请求在保存时才求值：各弹层按各自的 isAdd 走接口", async () => {
    const { handleAddOrEdit, api } = setup();

    await handleAddOrEdit(true, undefined);
    await handleAddOrEdit(false, { pk: 7 });
    const [addDialog, editDialog] = mocks.openDialogDrawer.mock.calls.map(
      ([options]) => options as DialogOptions
    );
    const args: SaveArgs = {
      formData: {},
      done: vi.fn(),
      closeLoading: vi.fn(),
      formRef: undefined,
      formOptions: {} as DialogOptions,
      success: vi.fn(),
      failed: vi.fn()
    };
    editDialog.saveCallback?.({ ...args, formData: { pk: 7, name: "e" } });
    addDialog.saveCallback?.({ ...args, formData: { name: "a" } });

    expect(api.partialUpdate).toHaveBeenCalledWith(7, { pk: 7, name: "e" });
    expect(api.create).toHaveBeenCalledWith({ name: "a" });
  });
});
