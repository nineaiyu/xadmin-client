import { afterEach, describe, expect, it } from "vitest";
import { h, nextTick } from "vue";
import type { OperationButtonsRow } from "../components/ButtonOperation/src/types";
import { TABLE_HEADER_CELL_STYLE } from "@/utils/tableHeader";
import {
  dataColumn,
  mountPage,
  resetPageShellEnv,
  scopeAttrOf,
  unmountPages
} from "./pageShellHarness";

afterEach(() => {
  unmountPages();
  resetPageShellEnv();
});

const LIST_AUTH = { auth: { list: true }, api: {} };

describe("RePlusPage 页面壳：表格", () => {
  it("props 接线：数据源 / 加载 / 分页 / 尺寸 / 树形配置与自适应口径", async () => {
    const page = resetPageShellEnv();
    const shell = await mountPage({ props: LIST_AUTH });
    const columns = [dataColumn("name")];
    const pagination = { total: 41, pageSize: 20, currentPage: 2 };
    page.dataList.value = [{ pk: 1 }];
    page.loadingStatus.value = true;
    page.tablePagination.value = pagination;
    page.tableBarData.value = {
      size: "small",
      dynamicColumns: columns,
      renderClass: ""
    };
    await nextTick();

    const table = shell.table();
    expect(table.props("data")).toEqual([{ pk: 1 }]);
    expect(table.props("loading")).toBe(true);
    expect(table.props("pagination")).toEqual(pagination);
    expect(table.props("size")).toBe("small");
    expect(table.props("columns")).toEqual(columns);
    expect(table.props("headerCellStyle")).toBe(TABLE_HEADER_CELL_STYLE);
    expect(table.props("rowClassName")).toBe("row-viewed");
    expect(table.props("treeProps")).toEqual({
      hasChildren: "hasChildren",
      children: "children",
      checkStrictly: false
    });
    expect(table.props("adaptive")).toBe(true);
    expect(table.props("alignWhole")).toBe("center");
    expect(table.props("defaultExpandAll")).toBe(true);
    expect(table.props("rowKey")).toBe("pk");
    expect(table.props("tableLayout")).toBe("fixed");
  });

  it("自适应底部预留缺省 110；页面经 pureTableProps 覆写时原样到达表格", async () => {
    const shell = await mountPage({ props: LIST_AUTH });
    expect(shell.table().props("adaptiveConfig")).toEqual({
      offsetBottom: 110
    });

    const overridden = await mountPage({
      props: {
        ...LIST_AUTH,
        pureTableProps: { stripe: true, adaptiveConfig: { offsetBottom: 40 } }
      }
    });
    expect(overridden.table().props("adaptiveConfig")).toEqual({
      offsetBottom: 40
    });
    // pureTableProps 的其余项照常透传
    expect(overridden.stub("pure-table").attributes("stripe")).toBe("true");
  });

  it("事件：选择 / 分页 / 排序交给数据链路，行点击对外透传", async () => {
    const page = resetPageShellEnv();
    const shell = await mountPage({ props: LIST_AUTH });
    const table = shell.table();
    const row = { pk: 7 };
    const sort = { prop: "name", order: "ascending" };

    table.vm.$emit("selection-change", [row]);
    expect(page.handleSelectionChange).toHaveBeenCalledWith([row]);
    table.vm.$emit("page-size-change", 50);
    expect(page.handleSizeChange).toHaveBeenCalledWith(50);
    table.vm.$emit("page-current-change", 3);
    expect(page.handleCurrentChange).toHaveBeenCalledWith(3);
    table.vm.$emit("sort-change", sort);
    expect(page.handleSortChange).toHaveBeenCalledWith(sort);
    table.vm.$emit("row-click", row);
    expect(shell.wrapper.emitted("rowClick")).toEqual([[row]]);
  });

  it("列首帧隐藏：pending 时表格根节点带隐藏类，且与页面壳同作用域", async () => {
    const page = resetPageShellEnv();
    const shell = await mountPage({ props: LIST_AUTH });
    const root = shell.wrapper.find(".re-plus-page").element;
    const tableNode = shell.stub("pure-table");
    expect(tableNode.classes()).not.toContain("re-plus-table-layout-pending");

    page.tableLayoutPending.value = true;
    await nextTick();
    expect(tableNode.classes()).toContain("re-plus-table-layout-pending");
    // scoped 样式按页面壳的作用域属性命中；表格元素换了归属，规则就静默失效
    const scope = scopeAttrOf(root);
    expect(scope).toMatch(/^data-v-/);
    expect(tableNode.element.hasAttribute(scope)).toBe(true);

    page.tableLayoutPending.value = false;
    await nextTick();
    expect(tableNode.classes()).not.toContain("re-plus-table-layout-pending");
  });

  it("操作列插槽：按钮组收到解析后的行与当前尺寸，透传操作列配置，点击对外透传", async () => {
    const page = resetPageShellEnv();
    const buttons = [{ code: "edit" }, { code: "delete" }];
    const shell = await mountPage({
      props: {
        ...LIST_AUTH,
        operationButtonsProps: { width: 160, hideDetail: true },
        pureTableProps: { operationProbe: { row: {}, index: 2 } }
      }
    });
    page.dataList.value = [{ pk: 1 }, { pk: 2 }, { pk: 3 }];
    page.operationButtons.value = buttons as OperationButtonsRow[];
    page.tableBarData.value = {
      size: "large",
      dynamicColumns: [],
      renderClass: ""
    };
    await nextTick();

    const operation = shell.table().findComponent({ name: "ButtonOperation" });
    // 第三方 slot 传入的 row 退化为空对象时，按行号从当前页数据取真实行
    expect(operation.attributes("data-row")).toBe(JSON.stringify({ pk: 3 }));
    expect(operation.attributes("data-size")).toBe("large");
    expect(operation.attributes("data-width")).toBe("160");
    expect(operation.attributes("data-hide-detail")).toBe("true");
    expect(operation.attributes("data-codes")).toBe("edit|delete");

    const data = { code: "edit", row: { pk: 3 } };
    operation.vm.$emit("clickAction", data);
    expect(shell.wrapper.emitted("operationClickAction")).toEqual([[data]]);
  });

  it("操作列插槽：row 有内容时原样使用", async () => {
    const row = { pk: 9, name: "x" };
    const shell = await mountPage({
      props: {
        ...LIST_AUTH,
        pureTableProps: { operationProbe: { row, index: 0 } }
      }
    });
    const operation = shell.table().findComponent({ name: "ButtonOperation" });
    expect(operation.attributes("data-row")).toBe(JSON.stringify(row));
  });

  it("extOperation 插槽透传：收到解析后的行与当前尺寸", async () => {
    const row = { pk: 4 };
    const page = resetPageShellEnv();
    const shell = await mountPage({
      props: {
        ...LIST_AUTH,
        pureTableProps: { operationProbe: { row, index: 0 } }
      },
      slots: {
        extOperation: ({
          row: slotRow,
          size
        }: {
          row: unknown;
          size: string;
        }) =>
          h("span", {
            "data-probe": "ext-operation",
            "data-row": JSON.stringify(slotRow),
            "data-size": size
          })
      }
    });
    page.tableBarData.value.size = "small";
    await nextTick();

    const probe = shell.wrapper.find("[data-probe='ext-operation']");
    expect(probe.attributes("data-row")).toBe(JSON.stringify(row));
    expect(probe.attributes("data-size")).toBe("small");
  });

  it("列插槽透传：声明了 slot 的列按名转发 { row, size }，operation 与未声明的列不转发", async () => {
    const page = resetPageShellEnv();
    const seen: Array<{ name: string; scope: Record<string, unknown> }> = [];
    const slot =
      (name: string) =>
      (scope: Record<string, unknown>): unknown => {
        seen.push({ name, scope });
        return h("span", { "data-probe": `slot:${name}` });
      };
    const shell = await mountPage({
      props: LIST_AUTH,
      slots: { status: slot("status"), extra: slot("extra") }
    });

    page.listColumns.value = [
      dataColumn("name"),
      dataColumn("status", { slot: "status" }),
      dataColumn("ops", { slot: "operation" })
    ];
    await nextTick();

    expect(shell.stub("pure-table").attributes("data-slots")).toBe("status");
    expect(shell.wrapper.find("[data-probe='slot:status']").exists()).toBe(
      true
    );
    expect(shell.wrapper.find("[data-probe='slot:extra']").exists()).toBe(
      false
    );
    // 作用域除 row / size 外还带插槽名（key，由 <slot :key> 注入）
    expect(seen).toEqual([
      {
        name: "status",
        scope: { key: "status", row: { probe: "status" }, size: "default" }
      }
    ]);
  });

  it("tableBar=false：工具栏不渲染，表格照常渲染（二者是表格卡内的同级节点）", async () => {
    resetPageShellEnv();
    const shell = await mountPage({
      props: { ...LIST_AUTH, tableBar: false }
    });
    expect(shell.stub("table-bar").exists()).toBe(false);
    expect(shell.stub("pure-table").exists()).toBe(true);
    // 滚动容器属于工具栏行（随工具栏渲染与销毁），关闭后不留空壳
    expect(
      shell.wrapper.find(".re-plus-table-card .el-scrollbar").exists()
    ).toBe(false);
  });
});
