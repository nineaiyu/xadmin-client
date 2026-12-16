import { describe, expect, it } from "vitest";
import type { FormItemRule } from "element-plus";

import {
  buildNodeAssignees,
  buildRules,
  buildValues,
  collectNodeAssignees,
  emptyValueFor,
  normalizeFormData,
  type FormField,
  type TFunction
} from "../startInstanceForm";

/**
 * 发起申请弹窗的表单口径单测：空值形态 / 提交载荷归一 / 校验规则 / 审批人节点映射。
 *
 * 校验规则与提交载荷直接决定后端条件运算与校验结果，抽成纯函数后在此守护。
 */

const t = ((key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key) as TFunction;

type RuleValidator = (
  rule: unknown,
  value: unknown,
  callback: (error?: Error) => void
) => void;

const pickRules = (fields: FormField[], key: string): FormItemRule[] =>
  (buildRules(fields, t)[`values.${key}`] as FormItemRule[] | undefined) ?? [];

describe("emptyValueFor / buildValues", () => {
  it("按控件类型给出空值形态", () => {
    expect(emptyValueFor({ key: "a", type: "text" })).toBe("");
    expect(emptyValueFor({ key: "a", type: "checkbox" })).toEqual([]);
    expect(emptyValueFor({ key: "a", type: "daterange" })).toEqual([]);
    expect(emptyValueFor({ key: "a", type: "table" })).toEqual([]);
    expect(emptyValueFor({ key: "a", type: "switch" })).toBe(false);
    expect(emptyValueFor({ key: "a", type: "number" })).toBeUndefined();
    expect(emptyValueFor({ key: "a", type: "user" })).toBe("");
    expect(emptyValueFor({ key: "a", type: "user", multiple: true })).toEqual(
      []
    );
  });

  it("切换流程（无 source）时全部取控件空值", () => {
    const fields: FormField[] = [
      { key: "amount", type: "number" },
      { key: "tags", type: "checkbox" },
      { key: "memo", type: "text" }
    ];
    expect(buildValues(fields)).toEqual({
      amount: undefined,
      tags: [],
      memo: ""
    });
  });

  it("重新提交回填：命中值原样保留，null/undefined 取控件空值", () => {
    const fields: FormField[] = [
      { key: "amount", type: "number" },
      { key: "memo", type: "text" },
      { key: "tags", type: "checkbox" }
    ];
    expect(
      buildValues(fields, { amount: "9", memo: null, tags: ["x", "y"] })
    ).toEqual({ amount: "9", memo: "", tags: ["x", "y"] });
  });
});

describe("normalizeFormData", () => {
  it("number 字段转数值，空串与空值落 null（不让 Number 产出 NaN）", () => {
    const fields: FormField[] = [{ key: "amount", type: "number" }];
    expect(normalizeFormData(fields, { amount: "12.5" })).toEqual({
      amount: 12.5
    });
    expect(normalizeFormData(fields, { amount: "0" })).toEqual({ amount: 0 });
    expect(normalizeFormData(fields, { amount: "" })).toEqual({ amount: null });
    expect(normalizeFormData(fields, {})).toEqual({ amount: null });
  });

  it("多值控件兜底空数组、switch 转布尔、多选 user 兜底数组", () => {
    const fields: FormField[] = [
      { key: "tags", type: "checkbox" },
      { key: "files", type: "upload" },
      { key: "enabled", type: "switch" },
      { key: "watchers", type: "user", multiple: true },
      { key: "owner", type: "user" }
    ];
    expect(
      normalizeFormData(fields, {
        tags: ["a"],
        files: "not-array",
        enabled: 1,
        watchers: "u1",
        owner: "u2"
      })
    ).toEqual({
      tags: ["a"],
      files: [],
      enabled: true,
      watchers: [],
      owner: "u2"
    });
  });

  it("文本控件缺省落空串（后端不接受 undefined）", () => {
    const fields: FormField[] = [{ key: "memo", type: "text" }];
    expect(normalizeFormData(fields, {})).toEqual({ memo: "" });
  });
});

describe("buildRules", () => {
  it("流程与标题必填，动态字段规则挂在 values.<key>", () => {
    const rules = buildRules(
      [{ key: "memo", type: "text", label: "备注", required: true }],
      t
    );
    const flowRules = rules.flow as FormItemRule[];
    const titleRules = rules.title as FormItemRule[];
    expect(flowRules[0].required).toBe(true);
    expect(titleRules[0].required).toBe(true);
    const fieldRules = rules["values.memo"] as FormItemRule[];
    expect(fieldRules).toHaveLength(1);
    expect(fieldRules[0].required).toBe(true);
    expect(String(fieldRules[0].message)).toContain("备注");
  });

  it("必填的多值控件声明 array 类型；switch 不参与必填", () => {
    const arrayRules = pickRules(
      [{ key: "tags", type: "checkbox", required: true }],
      "tags"
    );
    expect(arrayRules[0].type).toBe("array");
    const multiUserRules = pickRules(
      [{ key: "watchers", type: "user", multiple: true, required: true }],
      "watchers"
    );
    expect(multiUserRules[0].type).toBe("array");
    expect(
      pickRules([{ key: "enabled", type: "switch", required: true }], "enabled")
    ).toEqual([]);
    expect(pickRules([{ key: "memo", type: "text" }], "memo")).toEqual([]);
  });

  it("number 字段拦截非数值输入，空值与数字放行", () => {
    const rules = pickRules(
      [{ key: "amount", type: "number", label: "金额" }],
      "amount"
    );
    const validator = Reflect.get(rules[0], "validator") as RuleValidator;
    const errors: Array<Error | undefined> = [];
    const record = (error?: Error) => {
      errors.push(error);
    };
    validator(undefined, "abc", record);
    validator(undefined, "", record);
    validator(undefined, "3", record);
    validator(undefined, undefined, record);
    expect(errors[0]).toBeInstanceOf(Error);
    expect(String(errors[0]?.message)).toContain("金额");
    expect(errors.slice(1)).toEqual([undefined, undefined, undefined]);
  });
});

describe("审批人节点映射", () => {
  const nodes = [
    { order: 1, name: "部门负责人", pool: "dept" },
    { order: 2, name: "财务复核" }
  ];

  it("按节点 order 建空槽位（数字键转字符串）", () => {
    expect(buildNodeAssignees(nodes)).toEqual({ "1": [], "2": [] });
  });

  it("全部选齐时按节点归位", () => {
    const result = collectNodeAssignees(nodes, {
      "1": ["alice"],
      "2": ["bob", "carol"]
    });
    expect(result.missing).toBeNull();
    expect(result.nodeAssignees).toEqual({
      "1": ["alice"],
      "2": ["bob", "carol"]
    });
  });

  it("任一节点空选即返回该节点并清空载荷（由调用方提示并中止提交）", () => {
    const result = collectNodeAssignees(nodes, { "1": ["alice"] });
    expect(result.missing?.name).toBe("财务复核");
    expect(result.nodeAssignees).toEqual({});
  });
});
