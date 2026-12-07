// 必须位于首行：先登记环境替身，再加载夹具
import "./recordCenterMocks";
import { ElProgress, ElTag, ElTooltip } from "element-plus";
import { formatBytes } from "@pureadmin/utils";
import type { RecordType } from "plus-pro-components";
import type { TableColumnRenderer } from "@pureadmin/table";
import type { VNode } from "vue";
import type { PageTableColumn } from "@/components/RePlusPage";
import { afterEach, describe, expect, it } from "vitest";

import { normalizeProgress } from "../recordCenter";
import {
  mountCenter,
  unmountAll,
  type CenterFixture
} from "./recordCenterHarness";

/** 元数据列为 key 的表格列（组件按 `_column.key` 识别列） */
const column = (key: string): PageTableColumn => ({ _column: { key } });

/** 渲染某一列的单元格 */
const cell = (pane: CenterFixture, key: string, row: RecordType): VNode => {
  const [target] = pane.center.listColumnsFormat([column(key)]);
  const renderer = target?.cellRenderer;
  if (!renderer) throw new Error(`列 ${key} 没有单元格渲染器`);
  return renderer({ row } as TableColumnRenderer) as VNode;
};

/**
 * 取节点内容：原生节点的字符串子节点，或组件默认插槽的返回值
 * （给组件传的插槽函数会被 Vue 归一成 `{ default: fn }`）
 */
const contentOf = (node: VNode): unknown => {
  const children: unknown = node.children;
  if (typeof children === "function") return children();
  if (children && typeof children === "object" && "default" in children) {
    return (children.default as () => unknown)();
  }
  return children;
};

describe("下载中心列渲染", () => {
  afterEach(unmountAll);

  it("只改写已识别的列，其余列与数组本身原样返回", async () => {
    const pane = await mountCenter();
    const untouched = column("name");
    const columns = [
      column("status"),
      column("action"),
      column("progress"),
      column("error"),
      column("filesize"),
      untouched
    ];

    expect(pane.center.listColumnsFormat(columns)).toBe(columns);
    expect(
      columns.map(item => (item.cellRenderer ? "rendered" : "kept"))
    ).toEqual([
      "rendered",
      "rendered",
      "rendered",
      "rendered",
      "rendered",
      "kept"
    ]);
    expect(untouched).toBe(columns[5]);
  });

  describe("状态列", () => {
    it("渲染为字典色 tag：文案字典优先，回退页面 i18n", async () => {
      const pane = await mountCenter();

      const fromDict = cell(pane, "status", {
        status: { value: "FAILURE", label: "导出失败" }
      });
      expect(fromDict.type).toBe(ElTag);
      expect(fromDict.props).toMatchObject({ type: "danger" });
      expect(contentOf(fromDict)).toBe("导出失败");

      const fromLocale = cell(pane, "status", {
        status: { value: "RUNNING" }
      });
      expect(fromLocale.props).toMatchObject({ type: "primary" });
      expect(contentOf(fromLocale)).toBe("导出中");
    });

    it("字典配了颜色时用字典色（实心样式），不再按状态映射类型", async () => {
      const pane = await mountCenter();
      const node = cell(pane, "status", {
        status: { value: "CUSTOM", color: "#ff0000" }
      });

      expect(node.props).toMatchObject({ color: "#ff0000" });
      expect(node.props?.type).toBeUndefined();
    });

    it("未知状态且页面无对应文案时显示 —，类型回退 info", async () => {
      const pane = await mountCenter();
      const node = cell(pane, "status", { status: { value: "UNKNOWN" } });

      expect(node.props).toMatchObject({ type: "info" });
      expect(contentOf(node)).toBe("—");
    });

    it("兼容历史纯字符串状态", async () => {
      const pane = await mountCenter();
      const node = cell(pane, "status", { status: "SUCCESS" });

      expect(node.props).toMatchObject({ type: "success" });
      expect(contentOf(node)).toBe("成功");
    });
  });

  describe("导入动作列（仅导入记录页签有对应文案）", () => {
    it("字典有颜色用字典色，无颜色回退动作映射：新增为 success、更新为 primary", async () => {
      const pane = await mountCenter({ tab: "import" });

      expect(
        cell(pane, "action", { action: { value: "create" } }).props
      ).toMatchObject({ type: "success" });
      expect(
        cell(pane, "action", { action: { value: "update" } }).props
      ).toMatchObject({ type: "primary" });
      expect(
        cell(pane, "action", { action: { value: "delete" } }).props
      ).toMatchObject({ type: "info" });
      expect(
        cell(pane, "action", { action: { value: "x", color: "#00ff00" } }).props
      ).toMatchObject({ color: "#00ff00" });
    });

    it("文案字典优先，回退页面 i18n", async () => {
      const pane = await mountCenter({ tab: "import" });

      expect(
        contentOf(cell(pane, "action", { action: { label: "覆盖新增" } }))
      ).toBe("覆盖新增");
      expect(
        contentOf(cell(pane, "action", { action: { value: "create" } }))
      ).toBe("新增");
    });
  });

  describe("进度列", () => {
    it("执行中显示进度条，成功为 100%，其余状态显示 —", async () => {
      const pane = await mountCenter();

      const running = cell(pane, "progress", {
        status: { value: "RUNNING" },
        progress: 0.42
      });
      expect(running.type).toBe(ElProgress);
      expect(running.props).toMatchObject({
        percentage: 42,
        strokeWidth: 8,
        class: "w-full!"
      });

      const done = cell(pane, "progress", { status: { value: "SUCCESS" } });
      expect(done.type).toBe("span");
      expect(contentOf(done)).toBe("100%");

      const pending = cell(pane, "progress", { status: { value: "PENDING" } });
      expect(contentOf(pending)).toBe("—");
    });
  });

  describe("错误信息列", () => {
    it("为空时显示 —", async () => {
      const pane = await mountCenter();

      expect(contentOf(cell(pane, "error", { error: "" }))).toBe("—");
      expect(contentOf(cell(pane, "error", {}))).toBe("—");
    });

    it("有内容时截断展示，悬停看全文", async () => {
      const pane = await mountCenter();
      const detail = "第 3 行数据校验失败：名称重复";
      const node = cell(pane, "error", { error: detail });

      expect(node.type).toBe(ElTooltip);
      expect(node.props).toMatchObject({ content: detail, placement: "top" });
      const inner = contentOf(node) as VNode;
      expect(inner.type).toBe("span");
      expect(inner.props).toMatchObject({ class: "block truncate" });
      expect(contentOf(inner)).toBe(detail);
    });
  });

  describe("文件大小列", () => {
    it("导出记录读 filesize，空值显示 —，否则按字节格式化", async () => {
      const pane = await mountCenter();

      expect(contentOf(cell(pane, "filesize", { filesize: null }))).toBe("—");
      expect(contentOf(cell(pane, "filesize", { filesize: 2048 }))).toBe(
        formatBytes(2048)
      );
      expect(contentOf(cell(pane, "filesize", { filesize: 2048 }))).toBe(
        "2 KB"
      );
    });

    it("导入记录读 report_filesize", async () => {
      const pane = await mountCenter({ tab: "import" });

      expect(
        contentOf(cell(pane, "report_filesize", { report_filesize: 1536 }))
      ).toBe("1.5 KB");
    });
  });
});

describe("进度归一化", () => {
  it.each([
    ["0~1 的比值按百分比放大", 0.42, 42],
    ["整数 1 视为 1%（后端下发 0~100 整数）", 1, 1],
    ["0~100 的百分比原样取整", 66.6, 67],
    ["超过 100 截到 100", 150, 100],
    ["数字字符串可解析", "42", 42],
    ["缺省为 0", undefined, 0],
    ["非数字为 0", "abc", 0],
    ["负数为 0", -5, 0]
  ])("%s", (_case, value, expected) => {
    expect(normalizeProgress(value)).toBe(expected);
  });
});
