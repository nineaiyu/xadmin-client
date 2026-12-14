import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";

vi.mock("vue-i18n", async () => {
  // locale 必须是真实 ref：模板通过 proxyRefs 解包，普通对象会原样传给 formatList
  const { ref } = await import("vue");
  return {
    useI18n: () => ({
      t: (key: string, params?: Record<string, unknown>) =>
        params ? `${key}:${JSON.stringify(params)}` : key,
      // 多值连接符口径随界面语言：桩固定中文
      locale: ref("zh-CN")
    })
  };
});

import ImportValidateResult from "../ImportValidateResult.vue";

/**
 * 导入校验结果表：表格底座由裸 `el-table` 收口到 `DataTable`（统一表头样式 +
 * 可访问名），列声明与错误行映射口径不变。
 */

/** el-table 替身：暴露行数，转发默认插槽 */
const ElTableStub = {
  name: "ElTable",
  props: {
    data: { type: Array, default: () => [] },
    size: { type: String, default: "" },
    border: { type: Boolean, default: false },
    maxHeight: { type: [String, Number], default: "" }
  },
  template: '<div class="table-stub" :data-rows="data.length"><slot /></div>'
};

/** el-table-column 替身：attrs 落在根节点，便于断言列声明 */
const ElTableColumnStub = {
  name: "ElTableColumn",
  template: '<div class="col-stub"><slot :row="{}" /></div>'
};

/** el-alert 替身：标题走 title 插槽，正文走默认插槽 */
const ElAlertStub = {
  name: "ElAlert",
  props: { type: { type: String, default: "" } },
  template:
    '<div class="alert-stub" :data-type="type"><slot name="title" /><slot /></div>'
};

const mountResult = (
  overrides: Partial<InstanceType<typeof ImportValidateResult>["$props"]> = {}
) =>
  mount(ImportValidateResult, {
    props: {
      total: 3,
      validCount: 1,
      invalidCount: 2,
      errorsTruncated: false,
      errors: [
        { row: 2, field: "name", message: "必填" },
        { row: 3, field: "code", message: "重复" }
      ],
      ...overrides
    },
    global: {
      stubs: {
        "el-table": ElTableStub,
        "el-table-column": ElTableColumnStub,
        "el-alert": ElAlertStub
      }
    }
  });

describe("ImportValidateResult（导入校验结果表）", () => {
  it("迁移到 DataTable 后错误明细行仍按 errors 渲染", () => {
    const wrapper = mountResult();
    expect(wrapper.find(".table-stub").attributes("data-rows")).toBe("2");
  });

  it("三列口径不变（数据行 / 字段 / 错误信息）", () => {
    const wrapper = mountResult();
    const columns = wrapper.findAll(".col-stub");
    expect(columns).toHaveLength(3);
    expect(columns.map(column => column.attributes("prop"))).toEqual([
      "row",
      "field",
      "message"
    ]);
    expect(columns[0].attributes("label")).toBe("exportImport.validateRow");
  });

  it("字段名按源文件表头映射展示", () => {
    const wrapper = mountResult({
      fieldTitles: { name: "姓名", code: "编码" }
    });
    // 映射后仍保留两条明细（不因映射失败丢行）
    expect(wrapper.find(".table-stub").attributes("data-rows")).toBe("2");
  });

  it("汇总提示按总数 / 通过 / 失败三值渲染", () => {
    const wrapper = mountResult({ total: 5, validCount: 4, invalidCount: 1 });
    expect(wrapper.find(".alert-stub").text()).toContain(
      "exportImport.validateSummary"
    );
  });

  it("未命中列存在时才渲染提示条", () => {
    expect(mountResult().findAll(".alert-stub")).toHaveLength(1);
    expect(
      mountResult({ unmatchedColumns: ["备注"] }).findAll(".alert-stub")
    ).toHaveLength(2);
  });
});
