import { describe, expect, it } from "vitest";

import * as facade from "../flowConfig";
import * as payload from "../flowConfigPayload";
import * as types from "../flowConfigTypes";
import * as validate from "../flowConfigValidate";

/** 拆分前的对外导出面（值导出；类型导出由 typecheck 守护）；新增 / 删除导出都必须同步此表 */
const VALUE_EXPORTS = [
  "APPROVE_TYPES",
  "ASSIGNEE_TYPES",
  "CONDITION_OPS",
  "FIELD_TYPES",
  "NODE_TYPES",
  "TIMEOUT_ACTIONS",
  "buildFlowPayload",
  "buildFormSchema",
  "buildNodesPayload",
  "conditionOpLabel",
  "createEmptyNode",
  "formatConditionValue",
  "isNumericConditionValue",
  "isValidRouteTarget",
  "parseConditionValue",
  "pickValue",
  "remapRouteTargets",
  "toNodeRow",
  "validateFlowConfig"
].sort();

describe("flowConfig 门面（拆分后导出面不变）", () => {
  it("门面导出与拆分前的导出清单一致", () => {
    expect(Object.keys(facade).sort()).toEqual(VALUE_EXPORTS);
  });

  it("门面导出 = 三个子模块导出的并集", () => {
    const union = [
      ...Object.keys(types),
      ...Object.keys(validate),
      ...Object.keys(payload)
    ].sort();
    expect(union).toEqual(VALUE_EXPORTS);
  });
});

describe("拆分后纯函数行为", () => {
  it("conditionOpLabel 命中枚举返回 i18n 文案，未知运算符原样返回", () => {
    const t = (key: string) => key;
    expect(types.conditionOpLabel("gte", t)).toBe(
      "systemApprovalFlow.conditionOpGte"
    );
    expect(types.conditionOpLabel("unknown", t)).toBe("unknown");
  });

  it("pickValue 取 choices 的标量 value，缺值回退默认", () => {
    expect(payload.pickValue({ value: "OR", label: "或签" }, "AND")).toBe("OR");
    expect(payload.pickValue({ value: null }, "AND")).toBe("AND");
    expect(payload.pickValue(null, "AND")).toBe("AND");
    expect(payload.pickValue("", "AND")).toBe("AND");
  });

  it("条件值回显与提交互为逆操作（in 与数值运算符）", () => {
    expect(validate.formatConditionValue(["a", "b"])).toBe("a,b");
    expect(validate.formatConditionValue(undefined)).toBe("");
    expect(validate.parseConditionValue("in", " a, b ,")).toEqual(["a", "b"]);
    expect(validate.parseConditionValue("gt", " 3 ")).toBe(3);
    expect(validate.parseConditionValue("gt", "三天")).toBe("三天");
  });

  it("buildFormSchema 过滤空 key 并保留字典 / 明细列", () => {
    const schema = payload.buildFormSchema([
      {
        label: "空行",
        key: "  ",
        type: "text",
        required: false,
        options: ""
      },
      {
        label: "",
        key: " kind ",
        type: "select",
        required: true,
        options: "",
        dict: "flow_kind"
      },
      {
        label: "规格",
        key: "size",
        type: "select",
        required: false,
        options: "S, M ,"
      }
    ]);
    expect(schema).toHaveLength(2);
    expect(schema[0]).toMatchObject({
      key: "kind",
      label: "kind",
      dict: "flow_kind"
    });
    expect(schema[1].options).toEqual(["S", "M"]);
  });
});
