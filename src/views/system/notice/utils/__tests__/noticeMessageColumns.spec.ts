import { beforeEach, describe, expect, it, vi } from "vitest";
import { isVNode, ref, type Ref, type VNode } from "vue";
import type { RecordType } from "plus-pro-components";
import NoticeMessageEditor from "@/views/system/notice/components/NoticeMessageEditor.vue";
import { buildNoticeFormColumns } from "../noticeColumns";

const mocks = vi.hoisted(() => ({ confirm: vi.fn() }));

vi.mock("@/hooks/useConfirm", () => ({
  useConfirm:
    () =>
    async (...args: unknown[]) => {
      try {
        await mocks.confirm(...args);
        return true;
      } catch {
        return false;
      }
    }
}));
vi.mock("@/router/utils", () => ({ hasAuth: () => true }));
vi.mock("@/components/RePlusPage/src/components/WangEditor.vue", () => ({
  default: { name: "WangEditor", render: () => null }
}));

const t = (key: string) => key;

type FormColumn = Record<string, unknown> & {
  options?: unknown;
};

type EditorPayload = { messages: Ref<string | undefined>; files: string[] };

type EditorProps = {
  modelValue?: unknown;
  format?: unknown;
  minHeight?: number;
  onChange?: (payload: EditorPayload) => void;
};

type FormatChange = (value: unknown) => Promise<void>;

function buildFormValue(overrides: Record<string, unknown> = {}) {
  return ref<RecordType>({
    message_format: { value: "html", label: "富文本" },
    message: "",
    files: [],
    ...overrides
  });
}

function build() {
  return buildNoticeFormColumns({ t });
}

/** 调用正文列的 renderField，返回编辑器节点 */
function renderEditor(
  column: FormColumn,
  formValue: Ref<RecordType> | undefined,
  onChange: (value: unknown) => void
) {
  const renderField = column.renderField as (
    value: unknown,
    onChange: (value: unknown) => void
  ) => VNode;
  return renderField(formValue?.value.message, onChange);
}

/** 取正文格式列的 onChange */
function formatChange(column: FormColumn): FormatChange {
  const fieldProps = column.fieldProps as { onChange?: FormatChange };
  if (!fieldProps.onChange) throw new Error("正文格式列缺少 onChange");
  return fieldProps.onChange;
}

/** 当前生效格式的取值（原始选项值形态不限） */
const formatOf = (formValue: Ref<RecordType>) =>
  (formValue.value.message_format as { value: string }).value;

describe("公告表单正文格式列的确认形态与连续切换", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.confirm.mockResolvedValue("confirm");
  });

  function setup(overrides: Record<string, unknown> = {}) {
    const column: FormColumn = { fieldProps: {}, options: [] };
    const formValue = buildFormValue(overrides);
    build().message_format({ column, formValue, isAdd: true });
    return { formValue, change: formatChange(column) };
  }

  /** 模拟框架先写回新选项、再触发 change */
  async function switchTo(
    formValue: Ref<RecordType>,
    change: FormatChange,
    value: string
  ) {
    formValue.value.message_format = { value, label: value };
    await change({ value });
  }

  it("确认框的文案与形态", async () => {
    const { formValue, change } = setup({ message: "已有正文" });

    await switchTo(formValue, change, "markdown");

    expect(mocks.confirm).toHaveBeenCalledWith(
      "systemNotice.formatSwitchConfirm",
      {
        title: "systemNotice.formatSwitchTitle",
        type: "warning",
        confirmButtonText: "buttons.confirm"
      }
    );
  });

  it("格式未变化时直接返回：正文非空也不弹确认、不清空", async () => {
    const { formValue, change } = setup({ message: "已有正文" });

    await change({ value: "html" });

    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(formValue.value.message).toBe("已有正文");
  });

  it("取消切换恢复的是上一次生效的原始选项值（连同 label 原样写回）", async () => {
    const { formValue, change } = setup();
    const markdownOption = { value: "markdown", label: "Markdown" };
    formValue.value.message_format = markdownOption;
    await change({ value: "markdown" });
    formValue.value.message = "切换后写的正文";

    mocks.confirm.mockRejectedValueOnce(new Error("cancel"));
    await switchTo(formValue, change, "html");

    expect(formValue.value.message_format).toEqual(markdownOption);
    expect(formValue.value.message).toBe("切换后写的正文");
  });

  it("存量数据缺格式值时按富文本处理，取消切换回写富文本选项", async () => {
    const { formValue, change } = setup({
      message_format: undefined,
      message: "已有正文"
    });

    mocks.confirm.mockRejectedValueOnce(new Error("cancel"));
    await switchTo(formValue, change, "markdown");

    expect(formValue.value.message_format).toEqual({ value: "html" });
    expect(formValue.value.message).toBe("已有正文");
  });

  it("确认清空后再次切换不再弹确认", async () => {
    const { formValue, change } = setup({ message: "已有正文" });

    await switchTo(formValue, change, "markdown");
    await switchTo(formValue, change, "html");

    expect(mocks.confirm).toHaveBeenCalledTimes(1);
    expect(formatOf(formValue)).toBe("html");
  });
});

describe("公告表单正文列", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("无标签、独占整行；渲染正文编辑器并把附件回写表单", () => {
    const column: FormColumn = {};
    const formValue = buildFormValue();

    const result = build().message({ column, formValue });

    expect(result).toBe(column);
    expect(column.hasLabel).toBe(false);
    expect(column.colProps).toEqual({ xs: 24, sm: 24, md: 24, lg: 24, xl: 24 });

    const onChange = vi.fn();
    const vnode = renderEditor(column, formValue, onChange);
    expect(isVNode(vnode)).toBe(true);
    expect(vnode.type).toBe(NoticeMessageEditor);
    const props = vnode.props as EditorProps;
    expect(props.modelValue).toBe("");
    expect(props.format).toEqual({ value: "html", label: "富文本" });
    expect(props.minHeight).toBe(400);

    const messages = ref<string | undefined>("## 标题");
    props.onChange!({ messages, files: ["/media/upload/a.png"] });
    expect(onChange).toHaveBeenCalledWith(messages);
    expect(formValue.value.files).toEqual(["/media/upload/a.png"]);
  });

  it("Markdown 格式给编辑器留出更少的最小高度", () => {
    const column: FormColumn = {};
    const formValue = buildFormValue({
      message_format: { value: "markdown", label: "Markdown" }
    });

    build().message({ column, formValue });

    expect(
      (renderEditor(column, formValue, vi.fn()).props as EditorProps).minHeight
    ).toBe(320);
  });

  it("缺表单值时按富文本渲染且不抛错", () => {
    const column: FormColumn = {};

    build().message({ column });

    const props = renderEditor(column, undefined, vi.fn()).props as EditorProps;
    expect(props.format).toBe("html");
    expect(props.minHeight).toBe(400);
    const messages = ref<string | undefined>("正文");
    expect(() => props.onChange!({ messages, files: [] })).not.toThrow();
  });
});
