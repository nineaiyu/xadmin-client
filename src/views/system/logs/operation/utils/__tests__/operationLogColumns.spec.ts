import { describe, expect, it, vi } from "vitest";
import { isVNode, ref, type VNode } from "vue";
import type { PageColumn, PageTableColumn } from "@/components/RePlusPage";

/**
 * 操作日志列渲染特征测试（拆分前钉住现状）：
 * - 列表列：创建人跳转、方法+路径合并、慢请求标红、列宽调整；
 * - 详情抽屉列：request_uuid 可复制、exec_time 标红、changes 对照表、method 标签；
 * - parseChanges 的容错口径。
 */

const mocks = vi.hoisted(() => ({
  goUserDetail: vi.fn(),
  router: { push: vi.fn() }
}));

vi.mock("vue-router", () => ({ useRouter: () => mocks.router }));
vi.mock("@/views/system/hooks", () => ({
  goUserDetail: mocks.goUserDetail
}));
vi.mock("@/components/DataTable", () => ({
  default: { name: "DataTable" }
}));
vi.mock("@/components/RePlusPage", () => ({
  formatPageColumns: (
    columns: Array<Record<string, unknown>>,
    handlers: Record<string, (column: Record<string, unknown>) => void>
  ) => {
    columns.forEach(column => {
      const key = (column._column as { key?: string } | undefined)?.key;
      if (typeof key === "string") handlers[key]?.(column);
    });
    return columns;
  }
}));

import { parseChanges, useOperationLogColumns } from "../operationLogColumns";

const t = (key: string) => key;

type AnyColumn = PageTableColumn & PageColumn & Record<string, unknown>;

const column = (key: string, extra: Record<string, unknown> = {}): AnyColumn =>
  ({ _column: { key }, prop: key, ...extra }) as AnyColumn;

function setup(threshold = 1) {
  const slowThreshold = ref(threshold);
  const formats = useOperationLogColumns({ t, slowThreshold });
  return { slowThreshold, ...formats };
}

/** 取列表列处理器写入的 cellRenderer 并用最小 scope 调用 */
function renderListCell(columnValue: AnyColumn, row: Record<string, unknown>) {
  const renderer = columnValue.cellRenderer as (scope: {
    row: Record<string, unknown>;
  }) => VNode;
  return renderer({ row });
}

/** 取详情列处理器写入的 render 并调用 */
function renderDetailCell(columnValue: AnyColumn, value: unknown) {
  const render = columnValue.render as (value: unknown) => VNode;
  return render(value);
}

/** 汇总 VNode 的可读文本（含数组 children） */
function textOf(vnode: VNode): string {
  if (typeof vnode.children === "string") return vnode.children;
  if (Array.isArray(vnode.children)) {
    return vnode.children
      .map(child =>
        isVNode(child)
          ? textOf(child)
          : typeof child === "string" || typeof child === "number"
            ? String(child)
            : ""
      )
      .join("");
  }
  return "";
}

describe("useOperationLogColumns 列表列", () => {
  it("返回面只有两个格式化函数，且入参数组原样返回", () => {
    const { listColumnsFormat, detailColumnsFormat } = setup();
    expect(Object.keys({ listColumnsFormat, detailColumnsFormat })).toEqual([
      "listColumnsFormat",
      "detailColumnsFormat"
    ]);

    const columns = [column("creator")];
    expect(listColumnsFormat(columns)).toBe(columns);
    const detail = [column("request_uuid")];
    expect(detailColumnsFormat(detail)).toBe(detail);
  });

  it("creator：有用户名时渲染链接并跳转用户详情", () => {
    const { listColumnsFormat } = setup();
    const creator = column("creator");
    listColumnsFormat([creator]);

    const vnode = renderListCell(creator, {
      creator: { username: "alice", pk: 7 }
    });
    expect(isVNode(vnode)).toBe(true);
    expect(vnode.type).toBe("el-link");
    expect(textOf(vnode)).toBe("alice");

    (vnode.props?.onClick as () => void)();
    expect(mocks.goUserDetail).toHaveBeenCalledWith(mocks.router, 7);
  });

  it("creator：缺用户名时展示占位并仍按 creator.pk 跳转", () => {
    const { listColumnsFormat } = setup();
    const creator = column("creator");
    listColumnsFormat([creator]);

    const vnode = renderListCell(creator, { creator: { pk: "u-9" } });
    expect(textOf(vnode)).toBe("/");
    (vnode.props?.onClick as () => void)();
    expect(mocks.goUserDetail).toHaveBeenCalledWith(mocks.router, "u-9");
  });

  it("path：合并方法名与路径，method 列隐藏，状态码/模块列宽固定", () => {
    const { listColumnsFormat } = setup();
    const path = column("path");
    const method = column("method");
    const statusCode = column("status_code");
    const moduleColumn = column("module");
    listColumnsFormat([path, method, statusCode, moduleColumn]);

    const vnode = renderListCell(path, { method: "GET", path: "/api/x" });
    expect(vnode.type).toBe("span");
    expect(textOf(vnode)).toBe("GET: /api/x");

    expect(method.hide).toBe(true);
    expect(statusCode.minWidth).toBe(100);
    expect(moduleColumn.minWidth).toBe(200);
  });

  it("exec_time：三位小数格式化，空值占位，超阈值标红（严格大于）", () => {
    const { listColumnsFormat, slowThreshold } = setup(1);
    const execTime = column("exec_time");
    listColumnsFormat([execTime]);

    const normal = renderListCell(execTime, { exec_time: 0.1234 });
    expect(textOf(normal)).toBe("0.123s");
    expect(normal.props?.style).toBe("");

    const atThreshold = renderListCell(execTime, { exec_time: 1 });
    expect(atThreshold.props?.style).toBe("");

    const slow = renderListCell(execTime, { exec_time: 1.5 });
    expect(slow.props?.style).toContain("color:var(--el-color-danger)");

    const empty = renderListCell(execTime, { exec_time: null });
    expect(textOf(empty)).toBe("—");
    expect(empty.props?.style).toBe("");

    slowThreshold.value = 2;
    expect(renderListCell(execTime, { exec_time: 1.5 }).props?.style).toBe("");
  });

  it("未登记 key 的列保持原样", () => {
    const { listColumnsFormat } = setup();
    const untouched = column("other", { minWidth: 66 });
    listColumnsFormat([untouched]);
    expect(untouched).toEqual({
      _column: { key: "other" },
      prop: "other",
      minWidth: 66
    });
  });
});

describe("useOperationLogColumns 详情抽屉列", () => {
  it("request_uuid：有值展示值，空值占位", () => {
    const { detailColumnsFormat } = setup();
    const requestUuid = column("request_uuid");
    detailColumnsFormat([requestUuid]);

    expect(textOf(renderDetailCell(requestUuid, "abc-123"))).toBe("abc-123");
    expect(textOf(renderDetailCell(requestUuid, ""))).toBe("—");
    expect(textOf(renderDetailCell(requestUuid, null))).toBe("—");
  });

  it("exec_time：超阈值标红加粗，未超阈值不带样式", () => {
    const { detailColumnsFormat, slowThreshold } = setup(1);
    const execTime = column("exec_time");
    detailColumnsFormat([execTime]);

    const slow = renderDetailCell(execTime, 2.3456);
    expect(textOf(slow)).toBe("2.346s");
    expect(slow.props?.style).toEqual({
      color: "var(--el-color-danger)",
      fontWeight: 600
    });

    const normal = renderDetailCell(execTime, 1);
    expect(normal.props?.style).toEqual({
      color: undefined,
      fontWeight: undefined
    });

    slowThreshold.value = 5;
    expect(renderDetailCell(execTime, 2).props?.style).toEqual({
      color: undefined,
      fontWeight: undefined
    });
  });

  it("changes：设置跨两列并渲染 old/new 对照表", () => {
    const { detailColumnsFormat } = setup();
    const changes = column("changes");
    detailColumnsFormat([changes]);

    expect(changes.descriptionsItemProps).toEqual({ span: 2 });
    const vnode = renderDetailCell(
      changes,
      '{"name":{"old":"a","new":"b"},"age":{"old":1,"new":2}}'
    );
    expect(isVNode(vnode)).toBe(true);
    expect((vnode.type as { name?: string }).name).toBe("DataTable");
    expect(vnode.props).toMatchObject({
      data: [
        { field: "name", old: "a", new: "b" },
        { field: "age", old: "1", new: "2" }
      ],
      size: "small",
      border: true,
      label: "logsOperation.changes"
    });

    const slots = vnode.children as { default?: () => VNode[] };
    const tableColumns = slots.default?.() ?? [];
    expect(
      tableColumns.map(item => ({
        prop: item.props?.prop,
        label: item.props?.label,
        minWidth: item.props?.["min-width"],
        tooltip: item.props?.["show-overflow-tooltip"]
      }))
    ).toEqual([
      {
        prop: "field",
        label: "logsOperation.changesField",
        minWidth: "140",
        tooltip: true
      },
      {
        prop: "old",
        label: "logsOperation.changesOld",
        minWidth: "180",
        tooltip: true
      },
      {
        prop: "new",
        label: "logsOperation.changesNew",
        minWidth: "180",
        tooltip: true
      }
    ]);
  });

  it("changes：无有效内容时降级为占位文本", () => {
    const { detailColumnsFormat } = setup();
    const changes = column("changes");
    detailColumnsFormat([changes]);

    const vnode = renderDetailCell(changes, "not-json");
    expect(vnode.type).toBe("span");
    expect(textOf(vnode)).toBe("—");

    const emptyObject = renderDetailCell(changes, "{}");
    expect(textOf(emptyObject)).toBe("—");
  });

  it("method：以 plain 小标签展示，空值占位", () => {
    const { detailColumnsFormat } = setup();
    const method = column("method");
    detailColumnsFormat([method]);

    const vnode = renderDetailCell(method, "POST");
    expect(vnode.type).toBe("el-tag");
    expect(vnode.props).toMatchObject({ size: "small", effect: "plain" });
    expect(textOf(vnode)).toBe("POST");
    expect(textOf(renderDetailCell(method, null))).toBe("—");
  });

  it("未登记 key 的详情列保持原样", () => {
    const { detailColumnsFormat } = setup();
    const untouched = column("other", { render: undefined });
    detailColumnsFormat([untouched]);
    expect(untouched.render).toBeUndefined();
  });
});

describe("parseChanges", () => {
  it("对象形态按字段顺序输出字符串对照，空值占位", () => {
    expect(
      parseChanges({
        b: { old: null, new: 2 },
        a: { old: "x", new: undefined }
      })
    ).toEqual([
      { field: "b", old: "—", new: "2" },
      { field: "a", old: "x", new: "—" }
    ]);
  });

  it("字符串形态容错：合法 JSON 解析，非法 JSON 返回空数组", () => {
    expect(parseChanges('{"f":{"old":"1","new":"2"}}')).toEqual([
      { field: "f", old: "1", new: "2" }
    ]);
    expect(parseChanges("{broken")).toEqual([]);
  });

  it("非对象形态返回空数组", () => {
    expect(parseChanges(null)).toEqual([]);
    expect(parseChanges(undefined)).toEqual([]);
    expect(parseChanges(3)).toEqual([]);
    expect(parseChanges([{ old: 1 }])).toEqual([]);
    expect(parseChanges("[]")).toEqual([]);
  });
});
