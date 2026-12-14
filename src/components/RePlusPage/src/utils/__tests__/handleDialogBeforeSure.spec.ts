import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed } from "vue";
import {
  openDialogDrawer,
  type formDialogDrawerOptions
} from "../handle-dialog";

const mocks = vi.hoisted(() => ({
  addDialog: vi.fn(),
  addDrawer: vi.fn(),
  scrollToFirstError: vi.fn(),
  message: vi.fn()
}));

vi.mock("@/components/ReDialog/index", () => ({ addDialog: mocks.addDialog }));
vi.mock("@/components/ReDrawer/index", () => ({
  addDrawer: mocks.addDrawer
}));
vi.mock("@/hooks/useFormScrollToError", () => ({
  scrollToFirstError: mocks.scrollToFirstError
}));
vi.mock("@/utils/message", () => ({ message: mocks.message }));

/** 打开器收到的弹层选项（只声明断言用到的字段） */
type CapturedDialog = {
  props?: { formInline?: Record<string, unknown> };
  contentRenderer?: () => { ref?: { value?: unknown } };
  beforeSure?: unknown;
  onChange?: (data: {
    values?: Record<string, unknown>;
    column?: unknown;
  }) => void;
  [key: string]: unknown;
};

type BeforeSureCtx = {
  options: { props?: { formInline?: Record<string, unknown> } };
  index: number;
  closeLoading: () => void;
};
type BeforeSureFn = (
  done: () => void,
  ctx: BeforeSureCtx
) => Promise<void> | void;

type SaveArgs = Parameters<
  NonNullable<formDialogDrawerOptions["saveCallback"]>
>[0];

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

const dialog = () => mocks.addDialog.mock.calls[0][0] as CapturedDialog;

/** 弹层表单实例（contentRenderer 的 vnode ref）：注入 getRef / setActiveName */
function attachForm(refValue: unknown) {
  const vnode = dialog().contentRenderer?.();
  // h() 会把 ref 归一为 { i, r, k } 包装，原始 ref 在 r 上
  const rawRef = (vnode?.ref as { r?: { value?: unknown } } | undefined)?.r;
  if (rawRef) rawRef.value = refValue;
}

/** 表单字段实例：validate 回调 + 返回校验结果 */
function exposedForm(valid: boolean) {
  return {
    validate: vi.fn(async (cb?: (valid: boolean) => void) => {
      cb?.(valid);
      return valid;
    })
  };
}

async function runBeforeSure(
  formInline: Record<string, unknown> = { pk: 7, name: "masked" }
) {
  const done = vi.fn();
  const closeLoading = vi.fn();
  await (dialog().beforeSure as BeforeSureFn)(done, {
    options: { props: { formInline } },
    index: 0,
    closeLoading
  });
  return { done, closeLoading };
}

function openWithSave(overrides: Partial<formDialogDrawerOptions> = {}) {
  const saveCallback = vi.fn();
  const options = open({ saveCallback, ...overrides });
  return { options, saveCallback };
}

const lastSave = (saveCallback: ReturnType<typeof vi.fn>) =>
  saveCallback.mock.calls.at(-1)?.[0] as SaveArgs;

describe("openDialogDrawer 保存前校验", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("表单实例未就绪：收口 loading 后直接返回，不触发校验与保存", async () => {
    const { saveCallback } = openWithSave();

    const { done, closeLoading } = await runBeforeSure();

    expect(closeLoading).toHaveBeenCalledTimes(1);
    expect(done).not.toHaveBeenCalled();
    expect(saveCallback).not.toHaveBeenCalled();
  });

  it("校验失败：切到错误页签、收口 loading 并滚动聚焦首个错误字段", async () => {
    const exposed = exposedForm(false);
    const formInstance = {
      getRef: vi.fn(() => exposed),
      setActiveName: vi.fn()
    };
    const { saveCallback } = openWithSave();
    attachForm(formInstance);

    const { done, closeLoading } = await runBeforeSure();

    expect(exposed.validate).toHaveBeenCalledTimes(1);
    expect(formInstance.setActiveName).toHaveBeenCalledWith(0);
    expect(closeLoading).toHaveBeenCalledTimes(1);
    expect(mocks.scrollToFirstError).toHaveBeenCalledWith(exposed);
    expect(done).not.toHaveBeenCalled();
    expect(saveCallback).not.toHaveBeenCalled();
  });

  it("多页签表单：校验失败页签的下标对应实例下标", async () => {
    const first = exposedForm(true);
    const second = exposedForm(false);
    const formInstance = {
      getRef: vi.fn(() => ({ ...first, _allInstances: [first, second] })),
      setActiveName: vi.fn()
    };
    openWithSave();
    attachForm(formInstance);

    const { closeLoading } = await runBeforeSure();

    expect(first.validate).toHaveBeenCalledTimes(1);
    expect(second.validate).toHaveBeenCalledTimes(1);
    expect(formInstance.setActiveName).toHaveBeenCalledWith(1);
    expect(closeLoading).toHaveBeenCalledTimes(1);
    expect(mocks.scrollToFirstError).toHaveBeenCalledWith(second);
  });

  it("校验通过：提交载荷取表单内联值的深拷贝，交给保存回调", async () => {
    const exposed = exposedForm(true);
    const formInstance = { getRef: vi.fn(() => exposed) };
    const { options, saveCallback } = openWithSave();
    attachForm(formInstance);
    const formInline = { pk: 7, name: "masked", nested: { deep: 1 } };

    const { closeLoading } = await runBeforeSure(formInline);

    const args = lastSave(saveCallback);
    expect(args.formData).toEqual(formInline);
    expect(args.formData).not.toBe(formInline);
    expect(args.formData.nested).not.toBe(formInline.nested);
    expect(args.formRef).toBe(exposed);
    expect(args.closeLoading).toBe(closeLoading);
    expect(args.formOptions).toBe(options);
    expect(args.setActiveName).toEqual(expect.any(Function));
    expect(args.success).toEqual(expect.any(Function));
    expect(args.failed).toEqual(expect.any(Function));
    expect(args.done).toEqual(expect.any(Function));
  });

  it("beforeSubmit 改写提交载荷，并拿到表单上下文", async () => {
    const exposed = exposedForm(true);
    const formInstance = { getRef: vi.fn(() => exposed) };
    const beforeSubmit = vi.fn(
      async (
        _ctx: Parameters<
          NonNullable<formDialogDrawerOptions["beforeSubmit"]>
        >[0]
      ) => ({ name: "rewritten" })
    );
    const { options, saveCallback } = openWithSave({ beforeSubmit });
    attachForm(formInstance);

    await runBeforeSure({ pk: 7, name: "masked" });

    expect(beforeSubmit).toHaveBeenCalledTimes(1);
    const [submitArgs] = beforeSubmit.mock.calls[0];
    expect(submitArgs.formData).toEqual({ pk: 7, name: "masked" });
    expect(submitArgs.formOptions).toBe(options);
    // 弹层表单实例经 ref 包装（对象会被转成响应式代理），按成员判定
    expect(submitArgs.formRef.value?.getRef).toBe(formInstance.getRef);
    expect(lastSave(saveCallback).formData).toEqual({ name: "rewritten" });
  });

  it("提交前剔除联动隐藏列（按解析后的编辑列判断）", async () => {
    const exposed = exposedForm(true);
    const { saveCallback } = openWithSave({
      columns: {
        secret: { prop: "secret", hideInForm: computed(() => true) },
        visible: { prop: "visible", hideInForm: computed(() => false) }
      }
    });
    attachForm({ getRef: vi.fn(() => exposed) });

    await runBeforeSure({ name: "n", secret: "s", visible: "v" });

    expect(lastSave(saveCallback).formData).toEqual({
      name: "n",
      visible: "v"
    });
  });

  it("success / failed：提示、收口 loading，按需关闭弹层", async () => {
    const exposed = exposedForm(true);
    const { saveCallback } = openWithSave();
    attachForm({ getRef: vi.fn(() => exposed) });
    const { closeLoading } = await runBeforeSure();
    const args = lastSave(saveCallback);
    vi.clearAllMocks();

    args.success(undefined!);
    expect(mocks.message).toHaveBeenCalledWith("results.success", {
      type: "success"
    });
    expect(closeLoading).toHaveBeenCalledTimes(1);
    expect(args.done).toHaveBeenCalledTimes(1);

    args.success("自定义成功", false);
    expect(mocks.message).toHaveBeenLastCalledWith("自定义成功", {
      type: "success"
    });
    expect(args.done).toHaveBeenCalledTimes(1);

    args.failed("字段非法");
    expect(mocks.message).toHaveBeenLastCalledWith("results.failedWithDetail", {
      type: "error"
    });
    expect(args.done).toHaveBeenCalledTimes(1);

    args.failed("字段非法", true);
    expect(args.done).toHaveBeenCalledTimes(2);
  });

  it("setActiveName 转发到弹层表单实例", async () => {
    const exposed = exposedForm(true);
    const formInstance = {
      getRef: vi.fn(() => exposed),
      setActiveName: vi.fn()
    };
    const { saveCallback } = openWithSave();
    attachForm(formInstance);
    await runBeforeSure();

    lastSave(saveCallback).setActiveName?.(2);

    expect(formInstance.setActiveName).toHaveBeenCalledWith(2);
  });

  it("未提供保存回调时校验流程不抛错", async () => {
    const exposed = exposedForm(true);
    open();
    attachForm({ getRef: vi.fn(() => exposed) });

    await expect(runBeforeSure()).resolves.toBeDefined();
  });
});

describe("openDialogDrawer 表单变更透传", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("onChange：载荷 values 内再带 values 键时回写 formValue，并透传给页面回调", () => {
    const pageOnChange = vi.fn();
    const options = open({
      dialogDrawerOptions: { onChange: pageOnChange }
    });
    const data = { values: { values: { name: "changed" } }, column: {} };

    (dialog().onChange as (payload: typeof data) => void)(data);

    expect(options.formValue?.value).toEqual({ name: "changed" });
    expect(pageOnChange).toHaveBeenCalledWith(data);
  });

  it("onChange：常规内容组件载荷（values 即表单模型）保持 formValue 不变（现状）", () => {
    const options = open();
    const data = { values: { name: "changed" }, column: { prop: "name" } };

    (dialog().onChange as (payload: typeof data) => void)(data);

    expect(options.formValue?.value).toEqual({ pk: 7, name: "masked" });
  });

  it("onChange：无 values 时不动 formValue，未提供页面回调也不抛错", () => {
    const options = open();
    const before = { ...options.formValue?.value };

    (dialog().onChange as (payload: { column?: unknown }) => void)({
      column: { prop: "name" }
    });

    expect(options.formValue?.value).toEqual(before);
  });
});
