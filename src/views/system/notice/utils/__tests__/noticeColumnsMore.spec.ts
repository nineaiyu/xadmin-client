import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, ref, type ComputedRef, type VNode } from "vue";
import type { RecordType } from "plus-pro-components";
import { NoticeChoices } from "@/constants/notice";
import { buildNoticeFormColumns } from "../noticeColumns";
import { NOTICE_TARGET_AUTH } from "../noticeFormRules";

const mocks = vi.hoisted(() => ({ hasAuth: vi.fn() }));

vi.mock("@/hooks/useConfirm", () => ({
  useConfirm: () => async () => true
}));
vi.mock("@/router/utils", () => ({ hasAuth: mocks.hasAuth }));
vi.mock("@/components/RePlusPage/src/components/WangEditor.vue", () => ({
  default: { name: "WangEditor", render: () => null }
}));

const t = (key: string) => key;

type OptionEntry = {
  label: string;
  value: { value: string; color?: string | null };
  fieldItemProps?: { disabled?: boolean };
  fieldSlot?: () => VNode;
};

type FormColumn = Record<string, unknown> & {
  options?: unknown;
};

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

/** 解析列处理器持有的选项表（框架侧恒为 ComputedRef） */
function optionsOf(column: FormColumn): OptionEntry[] {
  const options = column.options;
  return (
    options && typeof options === "object" && "value" in options
      ? (options as ComputedRef<OptionEntry[]>).value
      : (options as OptionEntry[])
  ) as OptionEntry[];
}

/** 节点的首个子节点（兼容编译成数组或插槽对象的子节点） */
function firstChild(vnode: VNode): unknown {
  const children = vnode.children;
  const list =
    typeof children === "object" &&
    children !== null &&
    !Array.isArray(children) &&
    "default" in children
      ? (children as { default: () => unknown }).default()
      : children;
  return Array.isArray(list) ? list.flat()[0] : list;
}

describe("公告表单等级列", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("选项色取字典 color（style），无色回退 el-text 类型色", () => {
    // 字段插槽在渲染上下文之外调用时组件解析回退为标签名
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const column: FormColumn = {
      options: computed(() => [
        { label: "普通", value: { value: "info" } },
        { label: "重要", value: { value: "danger", color: "#f56c6c" } }
      ])
    };

    const result = build().level({ column });

    expect(result).toBe(column);
    const [info, danger] = optionsOf(column);
    const infoNode = info.fieldSlot!();
    expect(infoNode.type).toBe("el-text");
    expect(infoNode.props).toMatchObject({ type: "info" });
    expect(infoNode.props?.style).toBeUndefined();
    expect(firstChild(infoNode)).toBe("普通");
    const dangerNode = danger.fieldSlot!();
    expect(dangerNode.props).toMatchObject({
      type: "danger",
      style: { color: "#f56c6c" }
    });
    expect(firstChild(dangerNode)).toBe("重要");
  });

  it("普通数组 options 同样着色", () => {
    const column: FormColumn = {
      options: [{ label: "普通", value: { value: "info" } }]
    };

    build().level({ column });

    expect(optionsOf(column)[0].fieldSlot).toBeTypeOf("function");
  });
});

describe("公告表单附件与类型列", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasAuth.mockReturnValue(true);
  });

  it("附件列在表单内隐藏", () => {
    const column: Record<string, unknown> = {};

    const result = build().files({ column });

    expect(result).toBe(column);
    expect(column.hideInForm).toBe(true);
  });

  it("类型列：编辑态锁定；缺省 fieldProps 也补齐", () => {
    for (const column of [{}, { fieldProps: {} }]) {
      const result = build().notice_type({ column, isAdd: false });

      expect(result).toBe(column);
      expect((column.fieldProps as { disabled?: boolean }).disabled).toBe(true);
    }
  });

  it("类型列：新增态不锁定", () => {
    const column: FormColumn = { fieldProps: {}, options: [] };

    build().notice_type({ column, isAdd: true });

    expect(
      (column.fieldProps as { disabled?: boolean }).disabled
    ).toBeUndefined();
  });

  it("类型选项禁用跟随权限：公告恒禁用、通知需公告发布权限、其余需创建权限", () => {
    const owned = new Set<string>();
    mocks.hasAuth.mockImplementation((code: string) => owned.has(code));
    const option = (value: string) => ({ label: value, value: { value } });
    const typeOptions = () =>
      computed(() => [
        option(String(NoticeChoices.SYSTEM)),
        option(String(NoticeChoices.NOTICE)),
        option(String(NoticeChoices.USER))
      ]);
    const column: FormColumn = { options: typeOptions() };
    const partial: FormColumn = { options: typeOptions() };
    const disabledOf = (target: FormColumn) =>
      optionsOf(target).map(entry => entry.fieldItemProps?.disabled);

    build().notice_type({ column, isAdd: true });
    expect(disabledOf(column)).toEqual([true, true, true]);

    owned.add("announcement:SystemNotice");
    build().notice_type({ column: partial, isAdd: true });
    expect(disabledOf(partial)).toEqual([true, undefined, true]);
  });

  it("类型选项未被锁定时保留服务端下发的选项态", () => {
    mocks.hasAuth.mockReturnValue(true);
    const column: FormColumn = {
      options: computed(() => [
        {
          label: "通知",
          value: { value: String(NoticeChoices.NOTICE) },
          fieldItemProps: { disabled: false }
        }
      ])
    };

    build().notice_type({ column, isAdd: true });

    expect(optionsOf(column)[0].fieldItemProps).toEqual({ disabled: false });
  });
});

describe("公告表单接收对象列", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const targets: Array<[keyof ReturnType<typeof build>, number]> = [
    ["notice_user", NoticeChoices.USER],
    ["notice_dept", NoticeChoices.DEPT],
    ["notice_role", NoticeChoices.ROLE],
    ["notice_post", NoticeChoices.POST]
  ];

  it.each(targets)("%s：通知类型匹配且有对应搜索权限才显示", (key, target) => {
    const owned = new Set<string>();
    mocks.hasAuth.mockImplementation((code: string) => owned.has(code));
    const formValue = buildFormValue({ notice_type: { value: target } });

    const column: FormColumn = {};
    const result = build()[key]({ column, formValue });
    const hidden = column.hideInForm as ComputedRef<boolean>;
    expect(result).toBe(column);

    // 有类型、无权限 → 隐藏
    expect(hidden.value).toBe(true);
    // 权限齐备但类型不匹配 → 隐藏
    owned.add(NOTICE_TARGET_AUTH[target]);
    formValue.value.notice_type = { value: NoticeChoices.NOTICE };
    expect(hidden.value).toBe(true);
    // 类型与权限同时满足 → 显示
    formValue.value.notice_type = { value: target };
    expect(hidden.value).toBe(false);
    // 权限不是响应式依赖：显隐只在表单值变化时重新求值
    owned.clear();
    formValue.value.notice_type = { value: NoticeChoices.NOTICE };
    expect(hidden.value).toBe(true);
    formValue.value.notice_type = { value: target };
    expect(hidden.value).toBe(true);
  });

  it("缺表单值时隐藏", () => {
    mocks.hasAuth.mockReturnValue(true);

    const column: FormColumn = {};
    build().notice_user({ column });

    expect((column.hideInForm as ComputedRef<boolean>).value).toBe(true);
  });
});

describe("公告表单列处理器原样返回传入的列", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasAuth.mockReturnValue(true);
  });

  it("九个列处理器均回传同一个 column 对象", () => {
    const columns = build();
    const keys = Object.keys(columns) as Array<keyof typeof columns>;

    expect(keys).toHaveLength(9);
    for (const key of keys) {
      const column: FormColumn = { options: [] };
      const result = columns[key]({
        column,
        formValue: buildFormValue(),
        isAdd: true
      });
      expect(result).toBe(column);
    }
  });
});
