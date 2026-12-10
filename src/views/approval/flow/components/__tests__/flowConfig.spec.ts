import { describe, expect, it } from "vitest";

import {
  buildFlowPayload,
  createEmptyNode,
  isNumericConditionValue,
  isValidRouteTarget,
  remapRouteTargets,
  toNodeRow,
  validateFlowConfig
} from "../flowConfig";

const basic = { name: "请假流程", code: "leave_x", is_active: true };

const field = {
  label: "天数",
  key: "days",
  type: "number",
  required: true,
  options: ""
};

const node = (overrides: Record<string, unknown> = {}) => ({
  ...createEmptyNode(),
  name: "初审",
  assignee_value: "alice",
  ...overrides
});

describe("isNumericConditionValue", () => {
  it("数值运算符接受数字与数字字符串，拒绝空串与非数字", () => {
    expect(isNumericConditionValue("gte", "1000")).toBe(true);
    expect(isNumericConditionValue("lt", " 2.5 ")).toBe(true);
    expect(isNumericConditionValue("gt", "")).toBe(false);
    expect(isNumericConditionValue("gt", "abc")).toBe(false);
  });

  it("非数值运算符不参与该校验", () => {
    expect(isNumericConditionValue("eq", "abc")).toBe(true);
    expect(isNumericConditionValue("in", "")).toBe(true);
  });
});

describe("validateFlowConfig", () => {
  it("通过合法配置", () => {
    expect(validateFlowConfig(basic, [node()])).toBeNull();
  });

  it("节点条件的数值运算符配错值时给出可读提示", () => {
    const bad = node({
      condition_field: "days",
      condition_op: "gte",
      condition_value: "三天"
    });
    expect(validateFlowConfig(basic, [bad])).toBe(
      "systemApprovalFlow.conditionValueNumericRequired"
    );
  });

  it("出口路由的数值条件同口径校验", () => {
    const ok = node({
      routes: [
        { condition: { field: "days", op: "lt", value: "3" }, target: 2 }
      ]
    });
    expect(validateFlowConfig(basic, [ok])).toBeNull();

    const bad = node({
      routes: [
        { condition: { field: "days", op: "lt", value: "三天" }, target: 2 }
      ]
    });
    expect(validateFlowConfig(basic, [bad])).toBe(
      "systemApprovalFlow.conditionValueNumericRequired"
    );
  });
});

describe("buildFlowPayload", () => {
  it("编辑时携带乐观锁基线，新增不携带", () => {
    const withBaseline = buildFlowPayload(
      basic,
      [field],
      [node()],
      "2026-10-05 10:00:00"
    );
    expect(withBaseline["base_updated_time"]).toBe("2026-10-05 10:00:00");

    const withoutBaseline = buildFlowPayload(basic, [field], [node()]);
    expect("base_updated_time" in withoutBaseline).toBe(false);
  });

  it("数值条件值转数值提交，非法值原样保留交由校验拦截", () => {
    const payload = buildFlowPayload(
      basic,
      [field],
      [
        node({
          condition_field: "days",
          condition_op: "gte",
          condition_value: " 3 "
        })
      ]
    );
    expect(payload.nodes[0].condition).toEqual({
      field: "days",
      op: "gte",
      value: 3
    });
  });
});

describe("节点抄送人（cc_users）", () => {
  it("编辑回显保留抄送人，保存载荷原样回传", () => {
    const row = toNodeRow({
      name: "会签",
      order: 1,
      cc_users: ["alice", " bob ", ""]
    });

    expect(row.cc_users).toEqual(["alice", "bob"]);

    const payload = buildFlowPayload(basic, [field], [row]);
    expect(payload.nodes[0].cc_users).toEqual(["alice", "bob"]);
  });

  it("接口缺 cc_users 时按空数组回显与提交（不产生 undefined 字段）", () => {
    const row = toNodeRow({ name: "初审", order: 1 });
    expect(row.cc_users).toEqual([]);
    expect(buildFlowPayload(basic, [field], [row]).nodes[0].cc_users).toEqual(
      []
    );
  });

  it("新建节点默认无抄送", () => {
    expect(createEmptyNode().cc_users).toEqual([]);
  });
});

describe("isValidRouteTarget", () => {
  it("目标必须落在当前节点之后且不越界", () => {
    expect(isValidRouteTarget(2, 1, 3)).toBe(true);
    expect(isValidRouteTarget(1, 1, 3)).toBe(false);
    expect(isValidRouteTarget(1, 2, 3)).toBe(false);
    expect(isValidRouteTarget(3, 2, 3)).toBe(true);
    expect(isValidRouteTarget(4, 2, 3)).toBe(false);
  });
});

describe("remapRouteTargets（顺序变更）", () => {
  const buildNodes = () => [
    node({ name: "A", routes: [{ condition: {}, target: 2 }] }),
    node({ name: "B", routes: [{ condition: {}, target: 3 }] }),
    node({ name: "C", routes: [] })
  ];

  it("上移/下移后仅保留仍指向后续节点的路由", () => {
    const nodes = buildNodes();
    const previous = nodes.slice();
    // A 下移一位：A↔B
    [nodes[0], nodes[1]] = [nodes[1], nodes[0]];
    remapRouteTargets(nodes, previous);

    // A 原本指向 B（旧 order 2）；B 现在 order 1 → 回跳，路由丢弃
    expect(nodes[1].name).toBe("A");
    expect(nodes[1].routes).toEqual([]);
    // B 原本指向 C（旧 order 3）；C 仍为 order 3 → 保留
    expect(nodes[0].name).toBe("B");
    expect(nodes[0].routes[0].target).toBe(3);
  });

  it("删除目标节点后指向它的路由被丢弃", () => {
    const nodes = buildNodes();
    const previous = nodes.slice();
    // 删除 B（index 1）：A 的 target=2 指向 B，应被丢弃
    nodes.splice(1, 1);
    remapRouteTargets(nodes, previous);

    expect(nodes.map(item => item.name)).toEqual(["A", "C"]);
    expect(nodes[0].routes).toEqual([]);
  });

  it("重映射后形成自环的路由丢弃", () => {
    const nodes = [
      node({ name: "A", routes: [{ condition: {}, target: 2 }] }),
      node({ name: "B" })
    ];
    const previous = nodes.slice();
    // 删除 B：A 唯一的路由目标消失 → 空
    nodes.splice(1, 1);
    remapRouteTargets(nodes, previous);
    expect(nodes[0].routes).toEqual([]);
  });

  it("合法目标保持原顺序语义（未变更时不改动）", () => {
    const nodes = buildNodes();
    const previous = nodes.slice();
    remapRouteTargets(nodes, previous);
    expect(nodes[0].routes[0].target).toBe(2);
    expect(nodes[1].routes[0].target).toBe(3);
  });
});

describe("并行网关与扩展表单", () => {
  it("fork 至少两条分支且其后需要汇聚节点", () => {
    const fork = node({
      name: "网关",
      node_type: "fork",
      routes: [{ condition: {}, target: 2 }]
    });
    const branchA = node({ name: "分支A" });
    expect(validateFlowConfig(basic, [fork, branchA])).toBe(
      "systemApprovalFlow.forkRoutesRequired"
    );

    const fork2 = node({
      name: "网关",
      node_type: "fork",
      routes: [
        { condition: {}, target: 2 },
        { condition: {}, target: 3 }
      ]
    });
    const join = node({ name: "汇聚", node_type: "join" });
    expect(
      validateFlowConfig(basic, [fork2, branchA, node({ name: "分支B" }), join])
    ).toBeNull();
    expect(
      validateFlowConfig(basic, [fork2, branchA, node({ name: "分支B" })])
    ).toBe("systemApprovalFlow.forkJoinRequired");
  });

  it("select 审批人无需填写值；节点载荷携带 node_type", () => {
    const selectNode = node({
      node_type: "approval",
      assignee_type: "select",
      assignee_value: ""
    });
    expect(validateFlowConfig(basic, [selectNode])).toBeNull();
    const payload = buildFlowPayload(basic, [], [selectNode]);
    expect(payload.nodes[0].node_type).toBe("approval");
    expect(payload.nodes[0].assignee_type).toBe("select");
  });

  it("表单字段属性（字典/明细列/长度）进入载荷", () => {
    const payload = buildFlowPayload(
      basic,
      [
        {
          label: "类型",
          key: "kind",
          type: "radio",
          required: true,
          options: "",
          dict: "flow_kind"
        },
        {
          label: "明细",
          key: "rows",
          type: "table",
          required: false,
          options: "",
          columns: [{ key: "name", label: "名称", type: "text" }]
        },
        {
          label: "说明",
          key: "note",
          type: "textarea",
          required: false,
          options: "",
          maxLength: 50,
          placeholder: "补充说明"
        }
      ],
      [node()]
    );
    expect(payload.form_schema[0]).toMatchObject({
      type: "radio",
      dict: "flow_kind"
    });
    expect(payload.form_schema[0].options).toBeUndefined();
    expect(payload.form_schema[1].columns).toEqual([
      { key: "name", label: "名称", type: "text" }
    ]);
    expect(payload.form_schema[2]).toMatchObject({
      max_length: 50,
      placeholder: "补充说明"
    });
  });
});
