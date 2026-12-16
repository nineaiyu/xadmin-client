import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { VNode } from "vue";

const confirmMock = vi.hoisted(() => vi.fn());
const addDialogMock = vi.hoisted(() => vi.fn());

// 只替换 useI18n（断言词条 key）：单元格会连带引入 api → http → 全局 i18n 实例，
// 其余导出保持真身，避免 "No createI18n export is defined"
vi.mock("vue-i18n", async importOriginal => ({
  ...(await importOriginal<typeof import("vue-i18n")>()),
  useI18n: () => ({ t: (key: string) => key, te: () => true })
}));
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => confirmMock }));
vi.mock("@/components/ReDialog", () => ({ addDialog: addDialogMock }));
vi.mock("@/components/ReDialog/size", () => ({
  dialogSize: (size: string) => size
}));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));

import { createEmptyNode, type NodeRow, type RouteItem } from "../flowConfig";
import { NodeAssigneeValueCell, NodeCcUsersCell } from "../flowNodesCells";
import {
  appendNode,
  approverTypeOf,
  assigneeHint,
  buildRouteEditorContext,
  deleteNodeAt,
  isApproverType,
  moveNodeAt,
  writeAssigneeValue,
  writeCcUsers
} from "../utils/flowNodesOps";
import { useFlowNodesEditor } from "../utils/useFlowNodesEditor";

type DialogOptions = {
  title?: string;
  width?: unknown;
  draggable?: boolean;
  destroyOnClose?: boolean;
  closeOnClickModal?: boolean;
  contentRenderer?: () => VNode;
  beforeSure?: (done: () => void, utils: { closeLoading: () => void }) => void;
};

const node = (patch: Partial<NodeRow> = {}): NodeRow => ({
  ...createEmptyNode(),
  ...patch
});

const route = (target: number): RouteItem => ({ condition: {}, target });

const lastDialog = () =>
  addDialogMock.mock.calls.at(-1)?.[0] as DialogOptions | undefined;

describe("审批人类型归一", () => {
  it("只把 user / role / post 交给候选目录选择器", () => {
    expect(["user", "role", "post"].every(isApproverType)).toBe(true);
    // leader 只读解析、select 由发起人填、field 取表单字段，各有专属控件
    expect(["leader", "select", "field", ""].some(isApproverType)).toBe(false);
  });

  it("非法或缺失类型回退 role，占位符不会拼出不存在的词条", () => {
    expect(approverTypeOf("post")).toBe("post");
    expect(approverTypeOf("field")).toBe("role");
    expect(assigneeHint("field")).toBe("systemApprovalFlow.assigneeHint_field");
    expect(assigneeHint("")).toBe("systemApprovalFlow.assigneeHint_role");
  });
});

describe("审批人 / 抄送人取值回写", () => {
  it("多选数组按行号合并为逗号分隔串（服务端契约）", () => {
    const nodes = [node(), node()];
    writeAssigneeValue(nodes, 1, ["alice", "bob"]);
    expect(nodes[1].assignee_value).toBe("alice,bob");
    expect(nodes[0].assignee_value).toBe("");
    // 清空选择同样落到空串，而不是 undefined
    writeAssigneeValue(nodes, 0, ["carol"]);
    writeAssigneeValue(nodes, 0, []);
    expect(nodes[0].assignee_value).toBe("");
  });

  it("行号越界时静默忽略", () => {
    const nodes = [node()];
    expect(() => writeAssigneeValue(nodes, 3, ["alice"])).not.toThrow();
    expect(nodes[0].assignee_value).toBe("");
  });

  it("抄送人保持数组载荷，非数组归一为空数组", () => {
    const row = node();
    writeCcUsers(row, ["alice", 2]);
    expect(row.cc_users).toEqual(["alice", "2"]);
    writeCcUsers(row, null);
    expect(row.cc_users).toEqual([]);
  });
});

describe("节点增删移动", () => {
  it("追加节点为空节点默认值", () => {
    const nodes: NodeRow[] = [];
    appendNode(nodes);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toEqual(createEmptyNode());
  });

  it("删除首节点后指向后续节点的路由换算成新 order", () => {
    const nodes = [
      node({ name: "A", routes: [route(2)] }),
      node({ name: "B", routes: [route(3)] }),
      node({ name: "C" })
    ];
    deleteNodeAt(nodes, 0);

    expect(nodes.map(item => item.name)).toEqual(["B", "C"]);
    // B 原指向 C（旧 order 3）→ C 现在 order 2
    expect(nodes[0].routes).toEqual([route(2)]);
  });

  it("删除目标节点后指向它的路由被丢弃", () => {
    const nodes = [
      node({ name: "A", routes: [route(2)] }),
      node({ name: "B", routes: [route(3)] }),
      node({ name: "C" })
    ];
    deleteNodeAt(nodes, 1);

    expect(nodes.map(item => item.name)).toEqual(["A", "C"]);
    expect(nodes[0].routes).toEqual([]);
  });

  it("越界移动忽略，交换后回跳/自环路由丢弃", () => {
    const nodes = [
      node({ name: "A", routes: [route(2)] }),
      node({ name: "B", routes: [route(3)] }),
      node({ name: "C" })
    ];
    moveNodeAt(nodes, 0, -1);
    moveNodeAt(nodes, 2, 1);
    expect(nodes.map(item => item.name)).toEqual(["A", "B", "C"]);

    // A 下移一位：B 指向 C 的路由保留（C 仍是 order 3），A 指向 B 的路由变回跳被丢弃
    moveNodeAt(nodes, 0, 1);
    expect(nodes.map(item => item.name)).toEqual(["B", "A", "C"]);
    expect(nodes[0].routes).toEqual([route(3)]);
    expect(nodes[1].routes).toEqual([]);
  });
});

describe("路由编辑弹层初值", () => {
  const nodes = [
    node({ name: "初审", routes: [route(2)] }),
    node({ name: "复审", node_type: "fork" })
  ];

  it("给出序号、总数与节点选项（序号 → 名称）", () => {
    const context = buildRouteEditorContext(nodes, 1);
    expect(context.order).toBe(2);
    expect(context.count).toBe(2);
    expect(context.nodeOptions).toEqual([
      { order: 1, name: "初审" },
      { order: 2, name: "复审" }
    ]);
  });

  it("路由按节点副本下发，取消编辑不污染节点", () => {
    const context = buildRouteEditorContext(nodes, 0);
    expect(context.routes).toEqual([route(2)]);
    const original = nodes[0].routes[0].condition;
    expect(context.routes[0].condition).not.toBe(original);
  });

  it("并行网关节点允许留空条件，普通节点不允许", () => {
    expect(buildRouteEditorContext(nodes, 1).allowUnconditional).toBe(true);
    expect(buildRouteEditorContext(nodes, 0).allowUnconditional).toBe(false);
  });
});

describe("审批人 / 抄送人单元格渲染", () => {
  const mountAssignee = (row: NodeRow) =>
    mount(NodeAssigneeValueCell, {
      props: { row, nodes: [row], index: 0 }
    });

  it("非审批节点只渲染占位符（不渲染任何控件）", () => {
    const wrapper = mount(NodeCcUsersCell, {
      props: { row: node({ node_type: "fork" }) }
    });
    expect(wrapper.html()).toBe("<span>—</span>");
    expect(wrapper.find("input").exists()).toBe(false);
  });

  it("leader 由部门负责人解析：只读输入框带专用占位符", () => {
    const wrapper = mountAssignee(node({ assignee_type: "leader" }));
    const input = wrapper.find("input");
    expect(input.attributes("disabled")).toBeDefined();
    expect(input.attributes("placeholder")).toBe(
      "systemApprovalFlow.assigneeHint_leader"
    );
    expect(input.attributes("aria-label")).toBe(
      "systemApprovalFlow.assigneeValue"
    );
  });

  it("未知审批人类型回退 role 占位符的文本输入", () => {
    const wrapper = mountAssignee(node({ assignee_type: "unknown" }));
    expect(wrapper.find("input").attributes("placeholder")).toBe(
      "systemApprovalFlow.assigneeHint_role"
    );
  });
});

describe("节点操作接线", () => {
  it("确认后删除节点", async () => {
    confirmMock.mockResolvedValue(true);
    const { removeNode } = useFlowNodesEditor();
    const nodes = [node({ name: "A" }), node({ name: "B" })];

    await removeNode(nodes, 0);

    expect(confirmMock).toHaveBeenCalledWith(
      "systemApprovalFlow.removeNodeConfirm"
    );
    expect(nodes.map(item => item.name)).toEqual(["B"]);
  });

  it("取消确认不删除节点", async () => {
    confirmMock.mockResolvedValue(false);
    const { removeNode } = useFlowNodesEditor();
    const nodes = [node({ name: "A" }), node({ name: "B" })];

    await removeNode(nodes, 0);

    expect(nodes.map(item => item.name)).toEqual(["A", "B"]);
  });

  it("路由弹层参数不变；未取到路由时关闭 loading 且不回写", () => {
    const { openRouteEditor } = useFlowNodesEditor();
    const nodes = [node({ name: "初审", routes: [route(2)] }), node()];
    openRouteEditor(nodes, 0);

    const options = lastDialog()!;
    expect(options.title).toBe("systemApprovalFlow.routesTitle");
    expect(options.width).toBe("lg");
    expect(options.draggable).toBe(true);
    expect(options.destroyOnClose).toBe(true);
    expect(options.closeOnClickModal).toBe(false);
    expect(typeof options.contentRenderer).toBe("function");

    const closeLoading = vi.fn();
    const done = vi.fn();
    options.beforeSure!(done, { closeLoading });
    expect(closeLoading).toHaveBeenCalledTimes(1);
    expect(done).not.toHaveBeenCalled();
    expect(nodes[0].routes).toEqual([route(2)]);
  });
});
