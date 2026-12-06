import { h, type VNode } from "vue";
import { ElProgress, ElTag, ElTooltip } from "element-plus";
// 文件大小格式化统一走框架工具（与文件管理页同一实现，避免两套口径）
import { formatBytes } from "@pureadmin/utils";
import type { TableColumnRenderer } from "@pureadmin/table";
import type { PageTableColumn } from "@/components/RePlusPage";
import { statusTagProps } from "@/utils/dict";
import { ACTION_TAG_TYPE, normalizeProgress } from "./recordShared";

/** 装配列渲染所需的页面上下文 */
export interface RecordColumnsDeps {
  t: (key: string) => string;
  te: (key: string) => boolean;
  /** i18n 前缀：systemExportRecord / systemImportRecord */
  localePrefix: string;
  /** 文件大小字段键：导出记录 filesize / 导入记录 report_filesize */
  sizeKey: "filesize" | "report_filesize";
}

/** 单元格渲染器的入参：沿用列元数据 cellRenderer 的入参类型，这里只读 row */
type CellScope = TableColumnRenderer;

/** 文案解析：字典 label 优先，回退页面 i18n；两边都没有时不渲染原始 key */
type LabelResolver = (
  dictItem: { label?: string } | undefined,
  key: string
) => string;

/** 进度列：RUNNING 进度条，SUCCESS 100%，其余显示 — */
const renderProgress = ({ row }: CellScope): VNode => {
  const statusValue = row.status?.value ?? row.status;
  if (statusValue === "RUNNING") {
    return h(ElProgress, {
      percentage: normalizeProgress(row.progress),
      strokeWidth: 8,
      class: "w-full!"
    });
  }
  return h("span", statusValue === "SUCCESS" ? "100%" : "—");
};

/** 失败原因直接进列表（截断 + tooltip），排障不必再打开详情 */
const renderError = ({ row }: CellScope): VNode => {
  const detail = String(row.error ?? "");
  if (!detail) return h("span", "—");
  return h(ElTooltip, { content: detail, placement: "top" }, () =>
    h("span", { class: "block truncate" }, detail)
  );
};

/**
 * 状态列：字典驱动（DictChoiceField）——颜色/文案管理员可在数据字典维护；
 * 字典未配置回退枚举时无 color，由 statusTagProps 走本地映射兜底
 */
const createStatusCell =
  (localePrefix: string, label: LabelResolver) =>
  ({ row }: CellScope): VNode => {
    const statusValue = row.status?.value ?? row.status;
    return h(ElTag, statusTagProps(row.status), () =>
      label(row.status, `${localePrefix}.status${statusValue}`)
    );
  };

/**
 * 导入动作列（import_action 字典驱动）：color 优先彩色 tag（字典色统一
 * 走 statusTagProps，避免 ElTag 只换背景导致字体色与字典不一致），
 * 无色回退 ACTION_TAG_TYPE；label 字典优先回退页面 i18n
 */
const createActionCell =
  (localePrefix: string, label: LabelResolver) =>
  ({ row }: CellScope): VNode => {
    const action = row.action;
    const actionValue = action?.value ?? action;
    return h(ElTag, statusTagProps(action, ACTION_TAG_TYPE), () =>
      label(action, `${localePrefix}.action${actionValue}`)
    );
  };

/** 文件大小列：空值显示 —，否则按字节格式化 */
const createSizeCell =
  (sizeKey: RecordColumnsDeps["sizeKey"]) =>
  ({ row }: CellScope): VNode => {
    const size = row[sizeKey];
    return size === null || size === undefined
      ? h("span", "—")
      : h("span", formatBytes(size));
  };

/** 列渲染装配：按列 key（状态 / 动作 / 进度 / 错误信息 / 文件大小）挂单元格渲染器 */
export function createRecordColumnsFormat(deps: RecordColumnsDeps) {
  const { t, te, localePrefix, sizeKey } = deps;
  const label: LabelResolver = (dictItem, key) =>
    dictItem?.label ?? (te(key) ? t(key) : "—");
  const renderers: Record<string, (scope: CellScope) => VNode> = {
    status: createStatusCell(localePrefix, label),
    action: createActionCell(localePrefix, label),
    progress: renderProgress,
    error: renderError,
    [sizeKey]: createSizeCell(sizeKey)
  };
  return (columns: PageTableColumn[]): PageTableColumn[] => {
    columns.forEach(column => {
      const renderer = renderers[String(column._column?.key ?? "")];
      if (renderer) column.cellRenderer = renderer;
    });
    return columns;
  };
}
