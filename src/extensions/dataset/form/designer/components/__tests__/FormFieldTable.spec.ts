import { mount } from "@vue/test-utils";
import { defineComponent, h, reactive } from "vue";
import { describe, expect, it, vi } from "vitest";

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

import FormFieldTable from "../FormFieldTable.vue";
import type { FormField } from "@/extensions/dataset/api/dataset/dform";

/* 表格只取 row-key 契约：列渲染交给 el-table（真实渲染由浏览器/E2E 覆盖），
   DataTable 换成记录 props 的桩，直接读它收到的 row-key 函数 */
const captured: { rowKey?: (row: FormField) => string } = {};

const DataTableStub = defineComponent({
  name: "DataTable",
  props: {
    rowKey: { type: Function, default: undefined },
    data: { type: Array, default: () => [] },
    label: { type: String, default: "" }
  },
  setup(props) {
    captured.rowKey = props.rowKey as (row: FormField) => string;
    return () => h("div");
  }
});

const stubs = {
  DataTable: DataTableStub,
  "el-table-column": { template: "<div />" },
  "el-input": { template: "<input />" },
  "el-switch": { template: "<div />" },
  "el-select": { template: "<div />" },
  "el-option": { template: "<div />" },
  "el-tag": { template: "<div />" },
  "el-button": { template: "<button />" },
  FormFieldOptionsDialog: { template: "<div />" }
};

const rowKeyOf = (fields: FormField[]) => {
  mount(FormFieldTable, { props: { fields }, global: { stubs } });
  const rowKey = captured.rowKey;
  if (!rowKey) throw new Error("DataTable 未收到 row-key");
  return rowKey;
};

describe("字段表行主键", () => {
  it("row-key 不取可编辑的 key：两行同 key 仍得到不同行主键", () => {
    const fields = reactive<FormField[]>([
      { key: "dup", label: "字段一", type: "input" },
      { key: "dup", label: "字段二", type: "input" }
    ]);
    const rowKey = rowKeyOf(fields);

    expect(typeof rowKey).toBe("function");
    expect(rowKey(fields[0])).not.toBe(rowKey(fields[1]));
  });

  it("行内改 key 与上下移都不改变行主键（行身份跟着行对象走）", () => {
    const first = reactive<FormField>({
      key: "first",
      label: "字段一",
      type: "input"
    });
    const second = reactive<FormField>({
      key: "second",
      label: "字段二",
      type: "input"
    });
    const rowKey = rowKeyOf([first, second]);
    const uidOfFirst = rowKey(first);
    const uidOfSecond = rowKey(second);

    first.key = "renamed";
    expect(rowKey(first)).toBe(uidOfFirst);

    // 上下移：数组换序不改行对象，行主键随之移动而不是按下标复用
    const reordered = [second, first];
    expect(rowKey(reordered[0])).toBe(uidOfSecond);
    expect(rowKey(reordered[1])).toBe(uidOfFirst);
  });
});
