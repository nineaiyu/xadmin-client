import { describe, expect, it, vi } from "vitest";

// 列装配会读 i18n（label 兜底）：只覆盖 useI18n，保留 createI18n 供 plugins/i18n 初始化
vi.mock("vue-i18n", async importOriginal => {
  const actual = await importOriginal<typeof import("vue-i18n")>();
  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key, te: () => false })
  };
});

import { useBaseColumns } from "../columns";
import type { SearchColumnsResult, SearchFieldsResult } from "@/api/types";
import type { PageColumn } from "../types";

type SearchField = SearchFieldsResult["data"][number];
type SearchColumn = SearchColumnsResult["data"][number];

const searchField = (overrides: Partial<SearchField> = {}): SearchField => ({
  key: "name",
  label: "名称",
  input_type: "input",
  help_text: "搜索提示",
  default: "默认值",
  choices: [],
  ...overrides
});

const searchColumn = (overrides: Partial<SearchColumn> = {}): SearchColumn => ({
  key: "name",
  label: "名称",
  input_type: "input",
  required: false,
  read_only: false,
  write_only: false,
  table_show: 1,
  ...overrides
});

const propsOf = (columns: PageColumn[]) => columns.map(column => column.prop);

describe("useBaseColumns 初始状态", () => {
  it("各列集合为空，getColumnData 为函数", () => {
    const base = useBaseColumns("zh-CN");

    expect(base.listColumns.value).toEqual([]);
    expect(base.detailColumns.value).toEqual([]);
    expect(base.searchColumns.value).toEqual([]);
    expect(base.addOrEditColumns.value).toEqual([]);
    expect(base.addOrEditRules.value).toEqual({});
    expect(base.searchDefaultValue.value).toEqual({});
    expect(base.addOrEditDefaultValue.value).toEqual({});
    expect(typeof base.getColumnData).toBe("function");
  });
});

describe("useBaseColumns 搜索字段装配", () => {
  it("按 search-fields 装配搜索列与默认值，回调拿到同一组响应式引用", async () => {
    const base = useBaseColumns("zh-CN");
    const apiFields = vi.fn().mockResolvedValue({ data: [searchField()] });
    const fieldsCallback = vi.fn();
    const columnsCallback = vi.fn();

    await base.getColumnData(null, apiFields, columnsCallback, fieldsCallback);

    const [item] = base.searchColumns.value;
    expect(item.prop).toBe("name");
    expect(item._column).toEqual(searchField());
    expect(item.tooltip).toBe("搜索提示");
    expect(item.valueType).toBe("input");
    expect(item.hideInForm).toBe(true);
    expect(item.hideInTable).toBe(true);
    // options 为计算引用，经响应式数组读取时按值展开
    expect(item.options).toEqual([]);
    expect(base.searchDefaultValue.value).toEqual({ name: "默认值" });
    expect(fieldsCallback).toHaveBeenCalledTimes(1);
    expect(fieldsCallback.mock.calls[0][0]).toEqual({
      searchDefaultValue: base.searchDefaultValue,
      searchColumns: base.searchColumns
    });
    expect(columnsCallback).not.toHaveBeenCalled();
  });

  it("分离请求以调用方参数发起（fieldsParams）", async () => {
    const base = useBaseColumns("zh-CN");
    const apiFields = vi.fn().mockResolvedValue({ data: [] });

    await base.getColumnData(null, apiFields, null, null, {}, { page: 2 });

    expect(apiFields).toHaveBeenCalledWith({ page: 2 });
  });
});

describe("useBaseColumns 表单 / 详情 / 列表列装配", () => {
  const payload = [
    searchColumn({ key: "name", table_show: 2 }),
    searchColumn({ key: "ro", read_only: true, table_show: 1 }),
    searchColumn({ key: "wo", write_only: true, table_show: 1 }),
    searchColumn({ key: "hidden", table_show: 0 }),
    searchColumn({
      key: "srt",
      table_show: 3,
      sortable: true,
      lookups: ["icontains"]
    })
  ];

  it("按元数据能力分流：只读不进表单、只写不进详情与列表", async () => {
    const base = useBaseColumns("zh-CN");
    const columnsCallback = vi.fn();
    const apiColumns = vi.fn().mockResolvedValue({ data: payload });

    await base.getColumnData(apiColumns, null, columnsCallback, null);

    expect(apiColumns).toHaveBeenCalledWith({});
    expect(propsOf(base.addOrEditColumns.value)).toEqual([
      "name",
      "wo",
      "hidden",
      "srt"
    ]);
    expect(propsOf(base.detailColumns.value)).toEqual([
      "name",
      "ro",
      "hidden",
      "srt"
    ]);
    expect(propsOf(base.listColumns.value)).toEqual(["ro", "name", "srt"]);
    expect(columnsCallback).toHaveBeenCalledTimes(1);
    expect(columnsCallback.mock.calls[0][0]).toEqual({
      listColumns: base.listColumns,
      detailColumns: base.detailColumns,
      addOrEditRules: base.addOrEditRules,
      addOrEditColumns: base.addOrEditColumns,
      addOrEditDefaultValue: base.addOrEditDefaultValue
    });
  });

  it("列形态：表单列带宽度与字数限制，详情列带列表兜底渲染", async () => {
    const base = useBaseColumns("zh-CN");
    const apiColumns = vi.fn().mockResolvedValue({
      data: [
        searchColumn({
          key: "name",
          max_length: 32,
          multiple: true
        })
      ]
    });

    await base.getColumnData(apiColumns, null);

    const formItem = base.addOrEditColumns.value[0];
    expect(formItem.minWidth).toBe(120);
    expect(formItem.fieldProps).toEqual({
      maxlength: 32,
      showWordLimit: true,
      multiple: true
    });
    expect(formItem.hideInSearch).toBe(true);
    expect(formItem.hideInTable).toBe(false);
    expect(formItem.showOverflowTooltip).toBe(true);
    expect(typeof formItem.cellRenderer).toBe("function");

    const detailItem = base.detailColumns.value[0];
    const listItem = base.listColumns.value[0];
    // 三处列各自克隆：相互独立（详情渲染器的改写不影响表单列）
    expect(formItem).not.toBe(detailItem);
    expect(listItem).not.toBe(detailItem);
  });

  it("表头排序与受控筛选：sortable 列标记 custom，lookups 透传", async () => {
    const base = useBaseColumns("zh-CN");
    const apiColumns = vi.fn().mockResolvedValue({ data: payload });

    await base.getColumnData(apiColumns, null);

    const srt = base.listColumns.value.find(column => column.prop === "srt");
    expect(srt?.sortable).toBe("custom");
    expect(srt?.lookups).toEqual(["icontains"]);
    const name = base.listColumns.value.find(column => column.prop === "name");
    expect(name?.sortable).toBeUndefined();
    expect(name?.lookups).toBeUndefined();
  });

  it("校验规则按全部列生成（含只读列），默认值仅记录元数据声明的列", async () => {
    const base = useBaseColumns("zh-CN");
    const apiColumns = vi.fn().mockResolvedValue({
      data: [
        searchColumn({ key: "name", required: true }),
        searchColumn({ key: "ro", read_only: true }),
        searchColumn({ key: "flagged", default: "x" }),
        searchColumn({ key: "plain" })
      ]
    });

    await base.getColumnData(apiColumns, null);

    expect(Object.keys(base.addOrEditRules.value).sort()).toEqual([
      "flagged",
      "name",
      "plain",
      "ro"
    ]);
    expect(base.addOrEditRules.value.name).toEqual(
      expect.arrayContaining([expect.objectContaining({ required: true })])
    );
    expect(base.addOrEditDefaultValue.value).toEqual({ flagged: "x" });
  });

  it("description 字段：表单切换为自适应文本域", async () => {
    const base = useBaseColumns("zh-CN");
    const apiColumns = vi.fn().mockResolvedValue({
      data: [searchColumn({ key: "description" })]
    });

    await base.getColumnData(apiColumns, null);

    const item = base.addOrEditColumns.value[0];
    expect(item.valueType).toBe("textarea");
    expect(item.fieldProps).toEqual({ autosize: { minRows: 3 } });
  });

  it("help_text：列表列表头带提示渲染器", async () => {
    const base = useBaseColumns("zh-CN");
    const apiColumns = vi.fn().mockResolvedValue({
      data: [searchColumn({ key: "name", help_text: "字段说明" })]
    });

    await base.getColumnData(apiColumns, null);

    const listItem = base.listColumns.value[0];
    expect(typeof listItem.headerRenderer).toBe("function");
    expect(() => (listItem.headerRenderer as () => unknown)()).not.toThrow();
  });

  it("单元格渲染：对象值降级为 JSON 文本并于开发态告警，标量直接输出", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const base = useBaseColumns("zh-CN");
    const apiColumns = vi.fn().mockResolvedValue({
      data: [searchColumn({ key: "name" })]
    });
    await base.getColumnData(apiColumns, null);
    const cellRenderer = base.listColumns.value[0].cellRenderer as NonNullable<
      PageColumn["cellRenderer"]
    >;
    const renderChildren = (row: Record<string, unknown>) => {
      const rendered = cellRenderer({ row } as Parameters<
        typeof cellRenderer
      >[0]);
      return typeof rendered === "string" ? rendered : rendered.children;
    };

    expect(renderChildren({ name: { a: 1 } })).toEqual(['{"a":1}']);
    // Vue 直写指令在渲染函数外会另告警，这里只看框架自身的降级提示
    const frameworkWarnings = warn.mock.calls.filter(([msg]) =>
      String(msg).includes("无列表渲染器")
    );
    expect(frameworkWarnings).toHaveLength(1);
    expect(renderChildren({ name: 5 })).toEqual([5]);
    warn.mockRestore();
  });

  it("重复装配不重复追加列（重取前就地清空）", async () => {
    const base = useBaseColumns("zh-CN");
    const apiColumns = vi
      .fn()
      .mockResolvedValue({ data: [searchColumn({ key: "name" })] });

    await base.getColumnData(apiColumns, null);
    await base.getColumnData(apiColumns, null);

    expect(propsOf(base.listColumns.value)).toEqual(["name"]);
    expect(propsOf(base.detailColumns.value)).toEqual(["name"]);
    expect(propsOf(base.addOrEditColumns.value)).toEqual(["name"]);
  });
});

describe("useBaseColumns 内联元数据（with_meta=1）", () => {
  it("只回搜索字段：字段一侧用内联载荷，列一侧仍走分离请求", async () => {
    const base = useBaseColumns("zh-CN");
    const apiColumns = vi.fn();
    const apiFields = vi.fn();
    const columnsCallback = vi.fn();
    const fieldsCallback = vi.fn();

    await base.getColumnData(
      apiColumns,
      apiFields,
      columnsCallback,
      fieldsCallback,
      {},
      {},
      { search_fields: [searchField()] }
    );

    expect(apiFields).not.toHaveBeenCalled();
    expect(propsOf(base.searchColumns.value)).toEqual(["name"]);
    expect(fieldsCallback).toHaveBeenCalledTimes(1);
    // 列一侧未内联：按分离请求补齐（请求失败仍触发回调，页面据此收尾）
    expect(apiColumns).toHaveBeenCalledTimes(1);
    expect(columnsCallback).toHaveBeenCalledTimes(1);
  });

  it("只回列：列一侧用内联载荷，字段一侧仍走分离请求", async () => {
    const base = useBaseColumns("zh-CN");
    const apiColumns = vi.fn();
    const apiFields = vi.fn();
    const columnsCallback = vi.fn();
    const fieldsCallback = vi.fn();

    await base.getColumnData(
      apiColumns,
      apiFields,
      columnsCallback,
      fieldsCallback,
      {},
      {},
      { search_columns: [searchColumn()] }
    );

    expect(apiColumns).not.toHaveBeenCalled();
    expect(propsOf(base.listColumns.value)).toEqual(["name"]);
    expect(columnsCallback).toHaveBeenCalledTimes(1);
    expect(apiFields).toHaveBeenCalledTimes(1);
    expect(fieldsCallback).toHaveBeenCalledTimes(1);
  });

  it("两侧都回：两个回调各触发一次，不发分离请求", async () => {
    const base = useBaseColumns("zh-CN");
    const apiColumns = vi.fn();
    const apiFields = vi.fn();
    const columnsCallback = vi.fn();
    const fieldsCallback = vi.fn();

    await base.getColumnData(
      apiColumns,
      apiFields,
      columnsCallback,
      fieldsCallback,
      {},
      {},
      { search_columns: [searchColumn()], search_fields: [searchField()] }
    );

    expect(apiColumns).not.toHaveBeenCalled();
    expect(apiFields).not.toHaveBeenCalled();
    expect(fieldsCallback).toHaveBeenCalledTimes(1);
    expect(columnsCallback).toHaveBeenCalledTimes(1);
  });

  it("内联缺一侧时，该侧仍走分离请求", async () => {
    const base = useBaseColumns("zh-CN");
    const apiColumns = vi.fn();
    const apiFields = vi.fn().mockResolvedValue({ data: [searchField()] });

    await base.getColumnData(
      apiColumns,
      apiFields,
      null,
      null,
      {},
      {},
      {
        search_columns: [searchColumn()]
      }
    );

    expect(apiFields).toHaveBeenCalledTimes(1);
    expect(apiColumns).not.toHaveBeenCalled();
    expect(propsOf(base.searchColumns.value)).toEqual(["name"]);
    expect(propsOf(base.listColumns.value)).toEqual(["name"]);
  });

  it("无元数据来源（无 api、无内联）：不触发任何回调", async () => {
    const base = useBaseColumns("zh-CN");
    const columnsCallback = vi.fn();
    const fieldsCallback = vi.fn();

    await base.getColumnData(null, null, columnsCallback, fieldsCallback);

    expect(columnsCallback).not.toHaveBeenCalled();
    expect(fieldsCallback).not.toHaveBeenCalled();
    expect(base.listColumns.value).toEqual([]);
    expect(base.searchColumns.value).toEqual([]);
  });
});
