import { describe, expect, it, vi } from "vitest";
import type { VNode } from "vue";
import type { useI18n } from "vue-i18n";
import type { RecordType } from "plus-pro-components";

/**
 * 审批规则表单列构造特征测试：钉住列键顺序、标签词条、colProps 与各
 * renderField 产出的 vnode 形状 / 回写行为（草稿同步 + onChange）。
 */

vi.mock("element-plus", () => ({
  ElInputNumber: { name: "ElInputNumber" },
  ElOption: { name: "ElOption" },
  ElSelect: { name: "ElSelect" },
  ElSwitch: { name: "ElSwitch" }
}));
vi.mock("../../components/RulePathsEditor.vue", () => ({
  default: { name: "RulePathsEditor" }
}));
vi.mock("../../components/RuleLevelsField.vue", () => ({
  default: { name: "RuleLevelsField" }
}));
vi.mock("../../components/ApprovalRuleImpactField.vue", () => ({
  default: { name: "ApprovalRuleImpactField" }
}));

import {
  buildRuleFormColumns,
  createRuleImpactDraft,
  type RuleImpactDraft
} from "../ruleFormColumns";

type TFunction = ReturnType<typeof useI18n>["t"];
type ColumnHandler = (arg: { column: RecordType }) => RecordType;

const t = ((key: string) => key) as TFunction;
const COL_PROPS = { xs: 24, sm: 24, md: 24, lg: 24, xl: 24 };

function setup(canPreview = true) {
  const draft: RuleImpactDraft = createRuleImpactDraft();
  const columns = buildRuleFormColumns({ t, draft, canPreview });
  return { draft, columns };
}

/** 执行列处理器（等价于元数据协议在渲染前对 column 的就地加工） */
function apply(handler: ColumnHandler): RecordType {
  return handler({ column: {} });
}

function render(column: RecordType, value: unknown, onChange = vi.fn()): VNode {
  return (column.renderField as (v: unknown, cb: () => void) => VNode)(
    value,
    onChange
  );
}

describe("buildRuleFormColumns 列键与顺序", () => {
  it("返回六个列处理器且键顺序固定", () => {
    const { columns } = setup();
    expect(Object.keys(columns)).toEqual([
      "path_patterns",
      "methods",
      "priority",
      "is_active",
      "levels",
      "impact_preview"
    ]);
  });
});

describe("path_patterns 列", () => {
  it("标签 / colProps / 空值回退空数组，并把编辑值同步进草稿", () => {
    const { draft, columns } = setup();
    const column = apply(columns.path_patterns);
    expect(column.label).toBe("approvalRule.formPaths");
    expect(column.colProps).toEqual(COL_PROPS);

    const value: unknown = undefined;
    const onChange = vi.fn();
    const vnode = render(column, value, onChange);
    expect((vnode.type as { name?: string }).name).toBe("RulePathsEditor");
    expect(vnode.props?.modelValue).toEqual([]);

    const update = vnode.props?.["onUpdate:modelValue"] as (
      next: string[]
    ) => void;
    update(["^/a$", "^/b$"]);
    expect(draft.path_patterns).toEqual(["^/a$", "^/b$"]);
    expect(onChange).toHaveBeenCalledWith(["^/a$", "^/b$"]);
  });
});

describe("methods 列", () => {
  it("固定候选 GET..HEAD 顺序，多选回写草稿并透传 onChange", () => {
    const { draft, columns } = setup();
    const column = apply(columns.methods);
    expect(column.label).toBe("approvalRule.formMethods");
    expect(column.colProps).toEqual(COL_PROPS);

    const onChange = vi.fn();
    const vnode = render(column, undefined, onChange);
    expect((vnode.type as { name?: string }).name).toBe("ElSelect");
    expect(vnode.props).toMatchObject({
      modelValue: [],
      multiple: true,
      clearable: true,
      collapseTags: true,
      collapseTagsTooltip: true,
      placeholder: "approvalRule.methodsPlaceholder",
      class: "w-full"
    });

    // h() 把函数子节点归一为插槽对象（{ default: fn }）；这里只关心数组与插槽两种形态
    const children = vnode.children as VNode[] | { default: () => VNode[] };
    const optionNodes = Array.isArray(children) ? children : children.default();
    const options = optionNodes.map(item => ({
      type: (item.type as { name?: string }).name,
      props: item.props
    }));
    expect(options.map(item => item.props?.value)).toEqual([
      "GET",
      "POST",
      "PUT",
      "PATCH",
      "DELETE",
      "OPTIONS",
      "HEAD"
    ]);
    expect(options.every(item => item.type === "ElOption")).toBe(true);

    (vnode.props?.["onUpdate:modelValue"] as (next: string[]) => void)([
      "GET",
      "POST"
    ]);
    expect(draft.methods).toEqual(["GET", "POST"]);
    expect(onChange).toHaveBeenCalledWith(["GET", "POST"]);
  });
});

describe("priority 列", () => {
  it("数字输入回写，null 归一为 0 但 onChange 保留原值", () => {
    const { draft, columns } = setup();
    const column = apply(columns.priority);

    const vnode = render(column, undefined);
    expect((vnode.type as { name?: string }).name).toBe("ElInputNumber");
    expect(vnode.props).toMatchObject({
      modelValue: 0,
      min: 0,
      class: "w-full"
    });

    const onChange = vi.fn();
    const vnode2 = render(column, 5, onChange);
    expect(vnode2.props?.modelValue).toBe(5);

    (vnode2.props?.["onUpdate:modelValue"] as (next?: number) => void)(7);
    expect(draft.priority).toBe(7);
    expect(onChange).toHaveBeenCalledWith(7);

    // 清空输入：草稿回落 0，但 onChange 仍收到 undefined（既有行为，按现状钉住）
    (vnode2.props?.["onUpdate:modelValue"] as (next?: number) => void)(
      undefined
    );
    expect(draft.priority).toBe(0);
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });
});

describe("is_active 列", () => {
  it("undefined 视为启用；切换后草稿与 onChange 收布尔值", () => {
    const { draft, columns } = setup();
    const column = apply(columns.is_active);

    const vnode = render(column, undefined);
    expect((vnode.type as { name?: string }).name).toBe("ElSwitch");
    expect(vnode.props?.modelValue).toBe(true);

    const onChange = vi.fn();
    const vnode2 = render(column, false, onChange);
    expect(vnode2.props?.modelValue).toBe(false);

    (
      vnode2.props?.["onUpdate:modelValue"] as (
        next: string | number | boolean
      ) => void
    )("yes");
    expect(draft.is_active).toBe(true);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe("levels 列", () => {
  it("嵌套级次子表编辑值直接作为 onChange", () => {
    const { columns } = setup();
    const column = apply(columns.levels);
    expect(column.label).toBe("approvalRule.levels");
    expect(column.colProps).toEqual(COL_PROPS);

    const onChange = vi.fn();
    const vnode = render(column, undefined, onChange);
    expect((vnode.type as { name?: string }).name).toBe("RuleLevelsField");
    expect(vnode.props?.modelValue).toEqual([]);
    expect(vnode.props?.["onUpdate:modelValue"]).toBe(onChange);
  });
});

describe("impact_preview 列", () => {
  it("传递实时草稿与预览权限，渲染不接收表单值", () => {
    const { draft, columns } = setup(false);
    const column = apply(columns.impact_preview);
    expect(column.label).toBe("approvalRule.impactTitle");
    expect(column.colProps).toEqual(COL_PROPS);

    const vnode = render(column, "ignored");
    expect((vnode.type as { name?: string }).name).toBe(
      "ApprovalRuleImpactField"
    );
    expect(vnode.props?.draft).toBe(draft);
    expect(vnode.props?.allowed).toBe(false);
  });
});
